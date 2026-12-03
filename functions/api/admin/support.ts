import { requireAdmin, noStore } from "./_admin";
import { tenantSettingKey } from "../_tenant";

interface Env { DB: D1Database; ADMIN_API_KEY?: string; }
const text = (value: unknown, limit = 500) => typeof value === "string" ? value.trim().slice(0, limit) : "";

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const denied = await requireAdmin(request, env); if (denied) return denied;
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return Response.json({success:false,error:"Invalid JSON."},{status:400}); }
  const tenantId = text(body.tenantId, 100); const action = text(body.action, 40);
  if (!tenantId || !action) return Response.json({success:false,error:"tenantId and action are required."},{status:400});
  const tenant = await env.DB.prepare("SELECT id, label FROM activation_keys WHERE id = ? LIMIT 1").bind(tenantId).first<{ id: string; label: string | null }>();
  if (!tenant) return Response.json({success:false,error:"Tenant not found."},{status:404});
  const now = Math.floor(Date.now()/1000);
  if (action === "set_status") {
    const status = text(body.status,20); if (!["active","revoked"].includes(status)) return Response.json({success:false,error:"Unsupported status."},{status:400});
    await env.DB.prepare("UPDATE activation_keys SET status = ? WHERE id = ?").bind(status,tenantId).run();
  } else if (action === "extend_expiry") {
    const days = Number(body.days); if (!Number.isInteger(days) || days < 1 || days > 3650) return Response.json({success:false,error:"days must be 1–3650."},{status:400});
    await env.DB.prepare("UPDATE activation_keys SET expires_at = MAX(COALESCE(expires_at, ?), ?) + ? WHERE id = ?").bind(now,now,days*86400,tenantId).run();
  } else if (action === "unlock_brand") {
    // Safe unlock: opens the brand so the tenant can lock a new one. Erases nothing.
    await env.DB.batch([
      env.DB.prepare("UPDATE activation_keys SET brand_locked = 0, locked_at = NULL WHERE id = ?").bind(tenantId),
      env.DB.prepare("UPDATE brand_profiles SET is_active = 0, updated_at = ? WHERE id = ?").bind(now, tenantId),
    ]);
  } else if (action === "reset_brand_lock") {
    const typedName = text(body.confirmName, 120);
    const tenantLabel = (tenant.label ?? "").trim();
    if (!tenantLabel) return Response.json({ success:false, error:"This customer has no name. Set a label before resetting the brand." }, { status:400 });
    if (typedName.toLowerCase() !== tenantLabel.toLowerCase()) return Response.json({ success:false, error:"Type the customer name exactly to confirm the brand reset." }, { status:400 });
    const statements: D1PreparedStatement[] = [
      env.DB.prepare(
        `UPDATE activation_keys
         SET brand_locked = 0,
             locked_brand_name = NULL,
             locked_industry = NULL,
             locked_logo_url = NULL,
             locked_brand_json = NULL,
             locked_at = NULL
         WHERE id = ?`,
      ).bind(tenantId),
      env.DB.prepare(
        "UPDATE brand_profiles SET is_active = 0, updated_at = ? WHERE id = ?",
      ).bind(now, tenantId),
    ];
    for (const key of [
      "brand_name",
      "industry",
      "brand_logo_url",
      "brand_description",
      "currency",
      "locale",
      "rtl",
      "contact_info",
    ]) {
      statements.push(
        env.DB.prepare(
          "UPDATE business_settings SET value = NULL, updated_at = ? WHERE tenant_key_id = ? AND key = ?",
        ).bind(now * 1000, tenantId, tenantSettingKey(tenantId, key)),
      );
    }
    await env.DB.batch(statements);
  } else if (action === "override_brand") {
    const brandName=text(body.brandName,120), industry=text(body.industry,120), logoUrl=text(body.logoUrl,2048);
    if (!brandName || !industry) return Response.json({success:false,error:"brandName and industry are required."},{status:400});
    const metadata=JSON.stringify({brandName,industry,logoUrl:logoUrl || null,contactInfo:body.contactInfo ?? null,locale:text(body.locale,16) || "en",rtl:body.rtl !== false});
    await env.DB.prepare("UPDATE activation_keys SET brand_locked=1, locked_brand_name=?, locked_industry=?, locked_logo_url=?, locked_brand_json=?, locked_at=? WHERE id=?").bind(brandName,industry,logoUrl || null,metadata,now,tenantId).run();
  } else if (action === "requeue_product" || action === "delete_product") {
    const productId=text(body.productId,100); if (!productId) return Response.json({success:false,error:"productId is required."},{status:400});
    const sql=action === "delete_product" ? "DELETE FROM products WHERE id=? AND tenant_key_id=?" : "UPDATE products SET last_advertised_at = NULL, updated_at = ? WHERE id=? AND tenant_key_id=?";
    await env.DB.prepare(sql).bind(...(action === "delete_product" ? [productId,tenantId] : [Date.now(),productId,tenantId])).run();
  } else if (action === "reset_queue") {
    await env.DB.prepare("UPDATE products SET last_advertised_at = NULL, updated_at = ? WHERE tenant_key_id = ?").bind(Date.now(),tenantId).run();
  } else if (action === "clear_generation_lease") {
    // Owner escape hatch for a worker that died while holding a future lease.
    // Scoped to one tenant row; never a bulk update.
    await env.DB.prepare("UPDATE activation_keys SET in_flight_until = NULL, last_generation_at = 0 WHERE id = ?").bind(tenantId).run();
  } else if (action === "set_theme") {
    const rawTheme = body.themeId;
    const themeId = rawTheme === null || rawTheme === undefined || rawTheme === "" ? null : text(rawTheme, 40).toLowerCase();
    if (themeId !== null && !/^[a-z0-9-]{1,40}$/.test(themeId)) return Response.json({ success:false, error:"themeId must be a lowercase slug of 1-40 characters, or null to clear it." }, { status:400 });
    await env.DB.prepare("UPDATE activation_keys SET theme_id = ? WHERE id = ?").bind(themeId, tenantId).run();
  } else if (action === "record_payment") {
    const amountCents = Number(body.amount_cents);
    const tier = Number(body.tier);
    const paidAt = Number(body.paid_at);
    const periodStart = body.period_start === undefined || body.period_start === null ? null : Number(body.period_start);
    const periodEnd = body.period_end === undefined || body.period_end === null ? null : Number(body.period_end);
    const currency = (text(body.currency, 3) || "USD").toUpperCase();
    if (!Number.isInteger(amountCents) || amountCents < 0 || amountCents > 100000000) return Response.json({ success:false, error:"amount_cents must be an integer between 0 and 100000000." }, { status:400 });
    if (!Number.isInteger(tier) || tier < 1 || tier > 99) return Response.json({ success:false, error:"tier must be an integer between 1 and 99." }, { status:400 });
    if (!Number.isInteger(paidAt) || paidAt < 0) return Response.json({ success:false, error:"paid_at must be epoch seconds." }, { status:400 });
    if (!/^[A-Z]{3}$/.test(currency)) return Response.json({ success:false, error:"currency must be a 3-letter code." }, { status:400 });
    if (periodStart !== null && (!Number.isInteger(periodStart) || periodStart < 0)) return Response.json({ success:false, error:"period_start must be epoch seconds." }, { status:400 });
    if (periodEnd !== null && (!Number.isInteger(periodEnd) || periodEnd < 0)) return Response.json({ success:false, error:"period_end must be epoch seconds." }, { status:400 });
    const statements: D1PreparedStatement[] = [
      env.DB.prepare("INSERT INTO payments (id, tenant_key_id, paid_at, amount_cents, currency, tier, period_start, period_end, source, external_ref, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
        .bind(crypto.randomUUID(), tenantId, paidAt, amountCents, currency, tier, periodStart, periodEnd, "manual", text(body.external_ref, 120) || null, now),
    ];
    // Access follows the money. A recorded period_end can only extend expiry, never shorten it.
    if (periodEnd !== null) statements.push(env.DB.prepare("UPDATE activation_keys SET expires_at = MAX(COALESCE(expires_at, 0), ?) WHERE id = ?").bind(periodEnd, tenantId));
    await env.DB.batch(statements);
  } else if (action === "delete_payment") {
    const paymentId = text(body.paymentId, 100);
    if (!paymentId) return Response.json({ success:false, error:"paymentId is required." }, { status:400 });
    await env.DB.prepare("DELETE FROM payments WHERE id = ? AND tenant_key_id = ?").bind(paymentId, tenantId).run();
  } else if (action === "send_notice") {
    const message = text(body.message, 500);
    if (!message) return Response.json({ success:false, error:"message is required." }, { status:400 });
    await env.DB.prepare("INSERT INTO tenant_notices (id, tenant_key_id, message, created_at, created_by, dismissed_at) VALUES (?,?,?,?,'admin',NULL)").bind(crypto.randomUUID(), tenantId, message, now).run();
  } else if (action === "dismiss_notice") {
    await env.DB.prepare("UPDATE tenant_notices SET dismissed_at = ? WHERE tenant_key_id = ? AND dismissed_at IS NULL").bind(now, tenantId).run();
  } else return Response.json({success:false,error:"Unsupported action."},{status:400});
  return Response.json({success:true,action,tenantId},{headers:noStore()});
};
