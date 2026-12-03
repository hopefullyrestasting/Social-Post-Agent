import { authenticateTenant, nowSeconds } from "../_tenant";

interface Env { DB: D1Database; ADMIN_API_KEY?: string }

const noStore = () => ({ "Cache-Control": "no-store, max-age=0, must-revalidate" });

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateTenant(request, env);
  if (!auth.ok) return auth.response;
  const row = await env.DB.prepare(
    "SELECT id, message, created_at FROM tenant_notices WHERE tenant_key_id = ? AND dismissed_at IS NULL ORDER BY created_at DESC LIMIT 1",
  ).bind(auth.tenant.id).first<{ id: string; message: string; created_at: number }>();
  return Response.json(
    { success: true, notice: row ? { id: row.id, message: row.message, createdAt: row.created_at } : null },
    { headers: noStore() },
  );
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateTenant(request, env);
  if (!auth.ok) return auth.response;
  let body: { id?: unknown } = {};
  try { body = (await request.json()) as { id?: unknown }; } catch { body = {}; }
  const id = typeof body.id === "string" ? body.id.trim().slice(0, 80) : "";
  if (!id) return Response.json({ success: false, error: "A notice id is required." }, { status: 400, headers: noStore() });
  const result = await env.DB.prepare(
    "UPDATE tenant_notices SET dismissed_at = ? WHERE tenant_key_id = ? AND id = ? AND dismissed_at IS NULL",
  ).bind(nowSeconds(), auth.tenant.id, id).run();
  return Response.json({ success: true, dismissed: (result.meta?.changes ?? 0) > 0 }, { headers: noStore() });
};
