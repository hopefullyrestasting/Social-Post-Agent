import assert from "node:assert/strict";
import { onRequest as apiMiddleware } from "../functions/api/_middleware";
import { onRequestPost as provision } from "../functions/api/tenant/provision";
import { onRequestGet as tenantMe } from "../functions/api/tenant/me";
import { onRequestPost as lockBrand } from "../functions/api/tenant/lock-brand";
import { onRequestPost as uploadAsset } from "../functions/api/assets/upload";
import { onRequestGet as getProducts } from "../functions/api/db/products";
import { onRequestPost as postProducts } from "../functions/api/db/products";
import { onRequestGet as getCampaigns } from "../functions/api/db/campaigns";
import { onRequestPost as runCampaign } from "../functions/api/db/campaigns/run";
import { onRequestGet as getStats } from "../functions/api/db/stats";
import { onRequestGet as getSettings, onRequestPost as postSettings } from "../functions/api/db/settings";
import {
  generationStateFromRow,
  leaseGenerationSlot,
  parseTenantBrandStylePreference,
  persistTenantBrandStylePreference,
  readTenantBrandStylePreference,
  releaseGenerationSlot,
  tenantSettingKey,
  type TenantEnv,
} from "../functions/api/_tenant";

type BV = string | number | null;
type Row = Record<string, unknown>;

class MockStmt {
  values: BV[] = [];
  constructor(public sql: string, private db: MockDB) {}
  bind(...v: BV[]) { this.values = v; return this; }
  async first<T>(): Promise<T | null> {
    this.db.calls.push(this.sql);
    return this.db.first<T>(this.sql, this.values);
  }
  async all<T>(): Promise<{ results: T[] }> {
    this.db.calls.push(this.sql);
    return { results: this.db.all<T>(this.sql, this.values) };
  }
  async run(): Promise<{ success: boolean; meta: { changes: number } }> {
    this.db.calls.push(this.sql);
    return this.db.run(this.sql, this.values);
  }
}

class MockDB {
  calls: string[] = [];
  activationKeys: Row[] = [];
  brands: Row[] = [];
  products: Row[] = [];
  assets: Row[] = [];
  campaigns: Row[] = [];
  creatives: Row[] = [];
  promotions: Row[] = [];
  settings: Row[] = [];
  quotaLedger: Row[] = [];
  researchClaims: Row[] = [];
  sources: Row[] = [];
  stockChecks: Row[] = [];

  prepare(sql: string) { return new MockStmt(sql, this); }
  async batch(stmts: MockStmt[]) {
    const out = [];
    for (const s of stmts) out.push(await s.run());
    return out;
  }

  first<T>(sql: string, v: BV[]): T | null {
    const s = sql.toLowerCase();
    if (s.includes("from activation_keys") && s.includes("key_hash = ?")) {
      return (this.activationKeys.find((r) => r.key_hash === v[0]) ?? null) as T | null;
    }
    if (s.includes("from activation_keys") && s.includes("id = ?")) {
      return (this.activationKeys.find((r) => r.id === v[0]) ?? null) as T | null;
    }
    if (s.includes("count(*)") && s.includes("activation_keys")) {
      return { count: this.activationKeys.length } as T;
    }
    if (s.includes("from business_settings") && s.includes("tenant_key_id = ?")) {
      return (this.settings.find((row) =>
        row.key === v[0] && row.tenant_key_id === v[1],
      ) ?? null) as T | null;
    }
    if (s.includes("from brands") && s.includes("slug = ?")) {
      return (this.brands.find((r) => r.slug === v[0]) ?? null) as T | null;
    }
    if (s.includes("from brands") && s.includes("order by created_at asc limit 1")) {
      return (this.brands[0] ?? null) as T | null;
    }
    if (s.includes("from products p") && s.includes("join brands b") && s.includes("where p.id = ?")) {
      const id = v[0]; const tenant = v[1];
      const p = this.products.find((r) => r.id === id && (!tenant || r.tenant_key_id === tenant));
      if (!p) return null;
      const b = this.brands.find((r) => r.id === p.brand_id) ?? {};
      return { ...p, brand_arabic: b.name_arabic, brand_slug: b.slug } as T;
    }
    if (s.includes("from products") && s.includes("where id = ?")) {
      const id = v[0]; const tenant = s.includes("tenant_key_id = ?") ? v[1] : null;
      return (this.products.find((r) => r.id === id && (!tenant || r.tenant_key_id === tenant)) ?? null) as T | null;
    }
    if (s.includes("from products") && s.includes("tenant_key_id = ?") && s.includes("sku = ?")) {
      return (this.products.find((r) => r.tenant_key_id === v[0] && r.sku === v[1]) ?? null) as T | null;
    }
    if (s.includes("from products") && s.includes("tenant_key_id = ?") && s.includes("lower(name_arabic) = lower(?)")) {
      return (this.products.find((r) => r.tenant_key_id === v[0] && String(r.name_arabic).toLowerCase() === String(v[1]).toLowerCase()) ?? null) as T | null;
    }
    if (s.includes("select id from products where id = ?")) {
      const p = this.products.find((r) => r.id === v[0] && (!s.includes("tenant_key_id") || r.tenant_key_id === v[1]));
      return (p ? { id: p.id } : null) as T | null;
    }
    if (s.includes("count(*)") && s.includes("from products")) {
      const tenant = s.includes("tenant_key_id = ?") ? v[0] : null;
      const rows = this.products.filter((r) => !tenant || r.tenant_key_id === tenant);
      return { count: rows.length } as T;
    }
    if (s.includes("count(*)") && s.includes("brands")) return { count: this.brands.length } as T;
    if (s.includes("count(*)") && s.includes("product_assets")) {
      const tenant = s.includes("tenant_key_id = ?") ? v[v.length-1] : null;
      let rows = this.assets.filter((r) => !tenant || r.tenant_key_id === tenant);
      if (s.includes("image_type = 'reference'")) rows = rows.filter((r)=>r.image_type==='reference' && r.image_url);
      return { count: rows.length } as T;
    }
    if (s.includes("count(*)") && s.includes("campaigns")) {
      const tenant = s.includes("tenant_key_id = ?") ? v[0] : null;
      return { count: this.campaigns.filter((r) => !tenant || r.tenant_key_id === tenant).length } as T;
    }
    if (s.includes("count(*)") && s.includes("creatives")) {
      const tenant = s.includes("tenant_key_id = ?") ? v[0] : null;
      return { count: this.creatives.filter((r) => !tenant || r.tenant_key_id === tenant).length } as T;
    }
    return null;
  }

  all<T>(sql: string, v: BV[]): T[] {
    const s = sql.toLowerCase();
    if (s.includes("from products p") && s.includes("limit ? offset ?")) {
      const tenantIdx = s.indexOf("p.tenant_key_id = ?") >= 0 ? 0 : -1;
      const tenant = tenantIdx >= 0 ? v[tenantIdx] : null;
      const limit = Number(v[v.length - 2] ?? 50);
      const offset = Number(v[v.length - 1] ?? 0);
      return this.products.filter((r) => !tenant || r.tenant_key_id === tenant).slice(offset, offset + limit).map((p) => {
        const b = this.brands.find((r) => r.id === p.brand_id) ?? {};
        return { ...p, brand_arabic: b.name_arabic, brand_english: b.name_english, brand_slug: b.slug, image_url: null, image_source: null } as T;
      });
    }
    if (s.includes("select distinct category")) return [] as T[];
    if (s.includes("from campaigns")) {
      const tenant = s.includes("tenant_key_id = ?") ? v[0] : null;
      return this.campaigns.filter((r) => !tenant || r.tenant_key_id === tenant) as T[];
    }
    if (s.includes("from product_assets")) {
      const tenant = s.includes("tenant_key_id = ?") ? v[v.length - 1] : null;
      return this.assets.filter((r) => !tenant || r.tenant_key_id === tenant) as T[];
    }
    if (s.includes("from creatives")) {
      // campaigns.ts binds [...campaignIds, tenantId], so the tenant is last.
      const tenant = s.includes("tenant_key_id = ?") ? v[v.length - 1] : null;
      return this.creatives.filter((r) => !tenant || r.tenant_key_id === tenant) as T[];
    }
    if (s.includes("from business_settings") && s.includes("key in (")) {
      return this.settings
        .filter((row) => v.includes(row.key))
        .map((row) => ({ key: row.key, value: row.value })) as T[];
    }
    return [] as T[];
  }

  run(sql: string, v: BV[]) {
    const s = sql.toLowerCase();
    if (s.startsWith("insert into activation_keys")) {
      // INSERT (id,key_hash,label,status,created_at,expires_at,brand_locked,quota_total,quota_used)
      this.activationKeys.push({ id: v[0], key_hash: v[1], label: v[2], status: 'active', created_at: v[3], expires_at: v[4], brand_locked: 0, locked_brand_name: null, locked_industry: null, locked_logo_url: null, locked_brand_json: null, locked_at: null, quota_total: v[5] ?? 0, quota_used: 0 });
      return { success: true, meta: { changes: 1 } };
    }
    if (s.startsWith("update activation_keys") && s.includes("locked_brand_name")) {
      const id = v[v.length - 1];
      const row = this.activationKeys.find((r) => r.id === id);
      if (row && row.brand_locked !== 1) {
        Object.assign(row, { locked_brand_name: v[0], locked_industry: v[1], locked_logo_url: v[2], locked_brand_json: v[3], locked_at: v[4], brand_locked: 1 });
        return { success: true, meta: { changes: 1 } };
      }
      return { success: true, meta: { changes: 0 } };
    }
    if (s.startsWith("update activation_keys") && s.includes("locked_logo_url = ?")) {
      const row = this.activationKeys.find((r) => r.id === v[1]);
      if (row) row.locked_logo_url = v[0];
      return { success: true, meta: { changes: 1 } };
    }
    // Atomic generation lease (migrations/0004_tenant_generation_lease.sql).
    if (s.startsWith("update activation_keys") && s.includes("in_flight_until = ?") && s.includes("last_generation_at = ?")) {
      const row = this.activationKeys.find((r) => r.id === v[2]);
      if (!row || row.status !== "active") return { success: true, meta: { changes: 0 } };
      const free = row.in_flight_until === null || row.in_flight_until === undefined || Number(row.in_flight_until) <= Number(v[3]);
      const cooled = row.last_generation_at === null || row.last_generation_at === undefined || Number(row.last_generation_at) <= Number(v[4]);
      if (!free || !cooled) return { success: true, meta: { changes: 0 } };
      row.in_flight_until = v[0];
      row.last_generation_at = v[1];
      return { success: true, meta: { changes: 1 } };
    }
    if (s.startsWith("update activation_keys") && s.includes("set in_flight_until = null")) {
      const row = this.activationKeys.find((r) => r.id === v[0]);
      if (row && Number(row.in_flight_until) === Number(v[1])) {
        row.in_flight_until = null;
        return { success: true, meta: { changes: 1 } };
      }
      return { success: true, meta: { changes: 0 } };
    }
    if (s.startsWith("insert into brands")) {
      const keys = sql.match(/\(([^)]+)\)/)?.[1]?.split(",").map((x) => x.trim()) ?? [];
      const row: Row = {}; keys.forEach((k,i)=>row[k]=v[i]);
      if (!row.identity_status) row.identity_status = 'needs_verification';
      this.brands.push(row);
      return { success: true, meta: { changes: 1 } };
    }
    if (s.startsWith("insert into products")) {
      const keys = sql.match(/\(([^)]+)\)/)?.[1]?.split(",").map((x) => x.trim().replace(/"/g, "")) ?? [];
      const row: Row = {};
      // map bind params to placeholders in order
      const placeholders = (sql.toLowerCase().split("values")[1]||"").split(")")[0];
      const cols: string[] = [];
      let vi=0;
      for (const k of keys) {
        // detect if this key position is literal in values by counting ? in order
        cols.push(k);
      }
      // simple: assign by key order but only for ? slots
      const valSlots = placeholders.split(",").map(x=>x.trim());
      let bi=0;
      for (let i=0;i<keys.length;i++){ const slot=valSlots[i]||"?"; if(slot==="?"||slot.includes("?")) { row[keys[i]]=v[bi++]; } else { row[keys[i]]=slot.replace(/'/g,""); } }
      if (row.verification_status===undefined) row.verification_status='needs_verification';
      this.products.push(row);
      return { success: true, meta: { changes: 1 } };
    }
    if (s.startsWith("update products") && s.includes("set")) {
      const id = v[v.length - 1];
      const row = this.products.find((r) => r.id === id);
      if (row) { row.updated_at = Date.now(); }
      return { success: true, meta: { changes: row ? 1 : 0 } };
    }
    if (s.startsWith("insert into product_assets")) {
      const keys = sql.match(/\(([^)]+)\)/)?.[1]?.split(",").map((x) => x.trim()) ?? [];
      const row: Row = {}; keys.forEach((k, i) => (row[k] = v[i])); this.assets.push(row);
      return { success: true, meta: { changes: 1 } };
    }
    if (s.startsWith("update product_assets")) {
      return { success: true, meta: { changes: 0 } };
    }
    if (s.startsWith("insert into campaigns")) {
      const keys = sql.match(/\(([^)]+)\)/)?.[1]?.split(",").map((x) => x.trim()) ?? [];
      const row: Row = {}; keys.forEach((k, i) => (row[k] = v[i])); this.campaigns.push(row);
      return { success: true, meta: { changes: 1 } };
    }
    if (s.startsWith("insert into creatives")) {
      const keys = sql.match(/\(([^)]+)\)/)?.[1]?.split(",").map((x) => x.trim()) ?? [];
      const row: Row = {}; keys.forEach((k, i) => (row[k] = v[i])); this.creatives.push(row);
      return { success: true, meta: { changes: 1 } };
    }
    if (s.startsWith("insert into quota_ledger")) {
      this.quotaLedger.push({ tenant_key_id: v[1], delta: v[3], reason: v[4] });
      return { success: true, meta: { changes: 1 } };
    }
    if (s.startsWith("insert into business_settings") || s.startsWith("update business_settings")) {
      const current = this.settings.find((row) => row.key === v[0]);
      if (current && current.tenant_key_id !== v[3]) {
        return { success: true, meta: { changes: 0 } };
      }
      if (current) Object.assign(current, { value: v[1], tenant_key_id: v[3] });
      else this.settings.push({ key: v[0], value: v[1], tenant_key_id: v[3] });
      return { success: true, meta: { changes: 1 } };
    }
    return { success: true, meta: { changes: 0 } };
  }
}

function ctx(env: any, url: string, init: RequestInit = {}) {
  const req = new Request(url, init);
  return { request: req, env, params: {}, data: undefined, next: async () => new Response(""), waitUntil() {}, passThroughOnException() {} } as any;
}
async function json(res: Response) { return res.json() as Promise<any>; }

async function provisionKey(db: MockDB, label: string) {
  const res = await provision(ctx({ DB: db, ADMIN_API_KEY: "admin" }, "https://x/api/tenant/provision", { method: "POST", headers: { "content-type": "application/json", "x-admin-key": "admin" }, body: JSON.stringify({ label }) }));
  const body = await json(res);
  assert.equal(res.status, 200, JSON.stringify(body));
  return body.access_key as string;
}

/** Runs a handler through the real /api middleware with ADMIN_API_KEY bound. */
async function throughApiMiddleware(
  handler: (context: any) => Promise<Response> | Response,
  db: MockDB,
  url: string,
  init: RequestInit = {},
) {
  const base = ctx({ DB: db, ADMIN_API_KEY: "admin" }, url, init);
  return apiMiddleware({ ...base, next: async () => handler(base) } as any);
}

function imageForm(name: string) {
  const form = new FormData();
  form.append("imageFile", new File([new Uint8Array([137, 80, 78, 71])], `${name}.png`, { type: "image/png" }));
  form.append("autoCreate", "true");
  return form;
}

function logoForm(name = "logo") {
  const form = new FormData();
  form.append("imageFile", new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], `${name}.png`, { type: "image/png" }));
  form.append("autoCreate", "true");
  form.append("autoCutout", "true");
  form.append("assetRole", "logo");
  return form;
}

async function run() {
  const db = new MockDB();

  // Valid key
  const keyA = await provisionKey(db, "A");
  const meA = await tenantMe(ctx({ DB: db }, "https://x/api/tenant/me", { headers: { "x-access-key": keyA } }));
  assert.equal(meA.status, 200);

  // Invalid key
  const bad = await tenantMe(ctx({ DB: db }, "https://x/api/tenant/me", { headers: { "x-access-key": "arh_bad" } }));
  assert.equal(bad.status, 401);

  // Expired key
  const keyExp = await provisionKey(db, "Exp");
  const rowExp = db.activationKeys.find((r) => r.label === "Exp")!;
  rowExp.expires_at = Math.floor(Date.now() / 1000) - 10;
  const expRes = await tenantMe(ctx({ DB: db }, "https://x/api/tenant/me", { headers: { "x-access-key": keyExp } }));
  assert.equal(expRes.status, 403);
  const expBody = await json(expRes);
  assert.equal(expBody.code, "access_key_expired");

  // Lock brand once, then 403 on company/industry change
  const lock1 = await lockBrand(ctx({ DB: db }, "https://x/api/tenant/lock-brand", { method: "POST", headers: { "content-type": "application/json", "x-access-key": keyA }, body: JSON.stringify({ brand_name: "Acme", industry: "Bakery" }) }));
  assert.equal(lock1.status, 200);
  const lock2 = await lockBrand(ctx({ DB: db }, "https://x/api/tenant/lock-brand", { method: "POST", headers: { "content-type": "application/json", "x-access-key": keyA }, body: JSON.stringify({ brand_name: "Acme", industry: "Bakery" }) }));
  assert.equal(lock2.status, 200);
  const lock3 = await lockBrand(ctx({ DB: db }, "https://x/api/tenant/lock-brand", { method: "POST", headers: { "content-type": "application/json", "x-access-key": keyA }, body: JSON.stringify({ brand_name: "Other", industry: "Bakery" }) }));
  assert.equal(lock3.status, 403);
  const lock3Body = await json(lock3);
  assert.equal(lock3Body.code, "brand_locked");

  // Unlimited generation for active non-expired key (no quota-cap failure) - simulate by checking stats/campaign access not quota-blocked; runCampaign may fail for missing product but not quota
  // We'll assert provisioned key with quota_total 0 is accepted and tenant/me shows active
  const keyU = await provisionKey(db, "Unlimited");
  await lockBrand(ctx({ DB: db }, "https://x/api/tenant/lock-brand", { method: "POST", headers: { "content-type": "application/json", "x-access-key": keyU }, body: JSON.stringify({ brand_name: "U", industry: "Retail" }) }));
  const meU = await json(await tenantMe(ctx({ DB: db }, "https://x/api/tenant/me", { headers: { "x-access-key": keyU } })));
  assert.equal(meU.tenant.status, "active");

  // Two-key isolation: products/assets/campaigns/creatives
  const keyB = await provisionKey(db, "B");
  await lockBrand(ctx({ DB: db }, "https://x/api/tenant/lock-brand", { method: "POST", headers: { "content-type": "application/json", "x-access-key": keyB }, body: JSON.stringify({ brand_name: "Beta", industry: "Industrial" }) }));
  // create product under A
  const pA = await postProducts(ctx({ DB: db }, "https://x/api/db/products", { method: "POST", headers: { "content-type": "application/json", "x-access-key": keyA }, body: JSON.stringify([{ name_arabic: "منتج أ", category: "food" }]) }));
  assert.equal(pA.status, 200);
  const pB = await postProducts(ctx({ DB: db }, "https://x/api/db/products", { method: "POST", headers: { "content-type": "application/json", "x-access-key": keyB }, body: JSON.stringify([{ name_arabic: "منتج ب", category: "industrial" }]) }));
  assert.equal(pB.status, 200);
  const listA = await json(await getProducts(ctx({ DB: db }, "https://x/api/db/products?limit=10", { headers: { "x-access-key": keyA } })));
  const listB = await json(await getProducts(ctx({ DB: db }, "https://x/api/db/products?limit=10", { headers: { "x-access-key": keyB } })));
  assert.ok(listA.products.every((p: any) => p.name_arabic !== "منتج ب"));
  assert.ok(listB.products.every((p: any) => p.name_arabic !== "منتج أ"));

  // assets isolation via DB state
  db.assets.push({ id: "a1", tenant_key_id: db.activationKeys.find((r)=>r.label==="A")!.id, product_id: "pa", image_type:"reference", image_url:"https://x/a.png" });
  db.assets.push({ id: "b1", tenant_key_id: db.activationKeys.find((r)=>r.label==="B")!.id, product_id: "pb", image_type:"reference", image_url:"https://x/b.png" });
  const statsA = await json(await getStats(ctx({ DB: db }, "https://x/api/db/stats", { headers: { "x-access-key": keyA } })));
  const statsB = await json(await getStats(ctx({ DB: db }, "https://x/api/db/stats", { headers: { "x-access-key": keyB } })));
  assert.equal(statsA.stats.referenceImages, 1);
  assert.equal(statsB.stats.referenceImages, 1);

  // campaigns/creatives isolation
  db.campaigns.push({ id: "cA", tenant_key_id: db.activationKeys.find((r)=>r.label==="A")!.id });
  db.campaigns.push({ id: "cB", tenant_key_id: db.activationKeys.find((r)=>r.label==="B")!.id });
  db.creatives.push({ id: "crA", tenant_key_id: db.activationKeys.find((r)=>r.label==="A")!.id });
  db.creatives.push({ id: "crB", tenant_key_id: db.activationKeys.find((r)=>r.label==="B")!.id });
  const campA = await json(await getCampaigns(ctx({ DB: db }, "https://x/api/db/campaigns", { headers: { "x-access-key": keyA } })));
  const campB = await json(await getCampaigns(ctx({ DB: db }, "https://x/api/db/campaigns", { headers: { "x-access-key": keyB } })));
  const cA = campA.campaigns || campA.data || [];
  const cB = campB.campaigns || campB.data || [];
  assert.ok(cA.every((c:any)=>c.id!=="cB"));
  assert.ok(cB.every((c:any)=>c.id!=="cA"));

  // Auto-create product from uploaded image under locked tenant industry
  const fd = new FormData();
  fd.append("imageFile", new File([new Uint8Array([137,80,78,71])], "industrial-pump.png", { type: "image/png" }));
  fd.append("autoCreate", "true");
  const up = await uploadAsset(ctx({ DB: db }, "https://x/api/assets/upload", { method: "POST", headers: { "x-access-key": keyB }, body: fd }));
  const upBody = await json(up);
  if(up.status!==200){console.error(upBody); console.error(db.products);}
  assert.equal(up.status, 200, JSON.stringify(upBody));
  assert.equal(upBody.success, true);
  assert.equal(upBody.autoCreated, true);
  assert.ok(upBody.product?.id);
  const created = db.products.find((p) => p.id === upBody.product.id);
  assert.ok(created);
  assert.equal(created.tenant_key_id, db.activationKeys.find((r)=>r.label==="B")!.id);

  // Logo file upload -> usable asset URL -> one-time brand lock.
  const keyLogo = await provisionKey(db, "LogoFlow");
  const logoUpload = await uploadAsset(ctx({ DB: db }, "https://x/api/assets/upload", { method: "POST", headers: { "x-access-key": keyLogo }, body: logoForm() }));
  const logoBody = await json(logoUpload);
  assert.equal(logoUpload.status, 200, JSON.stringify(logoBody));
  assert.equal(logoBody.assetRole, "logo");
  assert.equal(logoBody.cutout.requested, false, "logo uploads must skip cutout");
  const logoUrl = logoBody.asset?.usable_url;
  assert.equal(typeof logoUrl, "string");
  assert.ok(logoUrl.startsWith("data:image/png;base64,"));
  const logoLock = await lockBrand(ctx({ DB: db }, "https://x/api/tenant/lock-brand", { method: "POST", headers: { "content-type": "application/json", "x-access-key": keyLogo }, body: JSON.stringify({ brand_name: "Logo Co", industry: "Retail", logo_url: logoUrl }) }));
  const logoLockBody = await json(logoLock);
  assert.equal(logoLock.status, 200, JSON.stringify(logoLockBody));
  assert.equal(logoLockBody.tenant.brand.logoUrl, logoUrl);
  const logoKeyRow = db.activationKeys.find((r) => r.label === "LogoFlow")!;
  assert.equal(logoKeyRow.locked_logo_url, logoUrl);
  const logoMe = await json(await tenantMe(ctx({ DB: db }, "https://x/api/tenant/me", { headers: { "x-access-key": keyLogo } })));
  assert.equal(logoMe.tenant.brand.logoUrl, logoUrl);

  // Invalid logo references are rejected by the brand-lock contract.
  const badLogoLock = await lockBrand(ctx({ DB: db }, "https://x/api/tenant/lock-brand", { method: "POST", headers: { "content-type": "application/json", "x-access-key": keyU }, body: JSON.stringify({ brand_name: "Unique Co", industry: "Retail", logo_url: "javascript:alert(1)" }) }));
  const badLogoBody = await json(badLogoLock);
  assert.equal(badLogoLock.status, 400);
  assert.equal(badLogoBody.code, "invalid_logo");

  // Provisioning metadata is namespaced per key and returned by tenant/me.
  const metaRes = await provision(ctx({ DB: db, ADMIN_API_KEY: "admin" }, "https://x/api/tenant/provision", { method: "POST", headers: { "content-type": "application/json", "x-admin-key": "admin" }, body: JSON.stringify({ label: "Meta", notes: "Reseller handoff", copy_kind: "marketing", expires_in_days: 30, brand_defaults: { brand_name: "Meta Store", industry: "Retail", locale: "ms", rtl: false, support_contact: "support@example.test" } }) }));
  const metaBody = await json(metaRes);
  assert.equal(metaRes.status, 200, JSON.stringify(metaBody));
  assert.equal(metaBody.provisioning.copy_kind, "marketing");
  assert.equal(metaBody.provisioning.brand_defaults.brand_name, "Meta Store");
  const metaMe = await json(await tenantMe(ctx({ DB: db }, "https://x/api/tenant/me", { headers: { "x-access-key": metaBody.access_key } })));
  assert.equal(metaMe.tenant.provisioning.notes, "Reseller handoff");
  assert.equal(metaMe.tenant.provisioning.brand_defaults.locale, "ms");
  assert.equal(metaMe.tenant.provisioning.brand_defaults.rtl, false);

  // --- Middleware: one-time brand setup works with the tenant key ----------
  const keyLock = await provisionKey(db, "LockViaMiddleware");
  const lockViaKey = await throughApiMiddleware(
    lockBrand,
    db,
    "https://x/api/tenant/lock-brand",
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-access-key": keyLock },
      body: JSON.stringify({ brand_name: "Lock Co", industry: "Retail" }),
    },
  );
  const lockViaKeyBody = await json(lockViaKey);
  assert.equal(lockViaKey.status, 200, JSON.stringify(lockViaKeyBody));
  assert.equal(lockViaKeyBody.tenant.brand_locked, true);

  // --- Middleware: tenant access keys authorize normal studio writes --------
  // ADMIN_API_KEY is bound here, but a valid annual key is enough for uploads
  // and product creation. This is the dashboard's production failure mode.
  const tenantUpload = await throughApiMiddleware(
    uploadAsset,
    db,
    "https://x/api/assets/upload",
    { method: "POST", headers: { "x-access-key": keyA }, body: imageForm("tenant-key-upload") },
  );
  const tenantUploadBody = await json(tenantUpload);
  assert.equal(tenantUpload.status, 200, JSON.stringify(tenantUploadBody));
  assert.equal(tenantUploadBody.success, true);
  assert.equal(tenantUploadBody.autoCreated, true);

  const tenantProducts = await throughApiMiddleware(
    postProducts,
    db,
    "https://x/api/db/products",
    {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${keyA}` },
      body: JSON.stringify([{ name_arabic: "منتج بمفتاح الوصول", category: "food" }]),
    },
  );
  const tenantProductsBody = await json(tenantProducts);
  assert.equal(tenantProducts.status, 200, JSON.stringify(tenantProductsBody));

  const cookieUpload = await throughApiMiddleware(
    uploadAsset,
    db,
    "https://x/api/assets/upload",
    {
      method: "POST",
      headers: { cookie: `al_rahma_access_key=${encodeURIComponent(keyB)}` },
      body: imageForm("cookie-upload"),
    },
  );
  const cookieUploadBody = await json(cookieUpload);
  assert.equal(cookieUpload.status, 200, JSON.stringify(cookieUploadBody));

  // Missing/invalid/expired keys report the real reason, never "admin key".
  const missingKey = await throughApiMiddleware(
    uploadAsset,
    db,
    "https://x/api/assets/upload",
    { method: "POST", body: imageForm("missing-key") },
  );
  const missingBody = await json(missingKey);
  assert.equal(missingKey.status, 401);
  assert.equal(missingBody.code, "access_key_required");
  assert.doesNotMatch(String(missingBody.error), /admin key/i);

  const invalidKey = await throughApiMiddleware(
    postProducts,
    db,
    "https://x/api/db/products",
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-access-key": "arh_invalid" },
      body: JSON.stringify([{ name_arabic: "منتج غير مصرح", category: "food" }]),
    },
  );
  const invalidBody = await json(invalidKey);
  assert.equal(invalidKey.status, 401);
  assert.equal(invalidBody.code, "access_key_invalid");
  assert.doesNotMatch(String(invalidBody.error), /admin key/i);

  const expiredKey = await throughApiMiddleware(
    uploadAsset,
    db,
    "https://x/api/assets/upload",
    { method: "POST", headers: { "x-access-key": keyExp }, body: imageForm("expired") },
  );
  const expiredBody = await json(expiredKey);
  assert.equal(expiredKey.status, 403);
  assert.equal(expiredBody.code, "access_key_expired");

  // Provisioning remains admin-only even for a valid tenant key.
  const tenantProvision = await throughApiMiddleware(
    provision,
    db,
    "https://x/api/tenant/provision",
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-access-key": keyA },
      body: JSON.stringify({ label: "Tenant cannot provision" }),
    },
  );
  const tenantProvisionBody = await json(tenantProvision);
  assert.equal(tenantProvision.status, 401);
  assert.equal(tenantProvisionBody.code, "admin_key_required");

  // --- Generation status is derived safely from persisted lease fields -------
  const now = Math.floor(Date.now() / 1000);
  assert.equal(
    generationStateFromRow(
      { in_flight_until: now - 10, last_generation_at: now - 60 },
      now,
      3,
    ).state,
    "idle",
    "an expired lease is stale, not busy",
  );
  const runningState = generationStateFromRow(
    { in_flight_until: now + 42, last_generation_at: now },
    now,
    3,
  );
  assert.equal(runningState.state, "running");
  assert.equal(runningState.retryAfterSeconds, 42);
  assert.equal(
    generationStateFromRow(
      { in_flight_until: null, last_generation_at: now - 1 },
      now,
      3,
    ).state,
    "cooldown",
  );

  // --- Atomic lease: no duplicate runs, stale lease reclaimable -------------
  const keyLease = await provisionKey(db, "LeaseFlow");
  const leaseRow = db.activationKeys.find((r) => r.label === "LeaseFlow")!;
  const leaseEnv = { DB: db } as any;
  const idleMe = await json(
    await tenantMe(ctx({ DB: db }, "https://x/api/tenant/me", { headers: { "x-access-key": keyLease } })),
  );
  assert.equal(idleMe.tenant.generation.state, "idle");
  assert.equal(idleMe.tenant.generation.busy, false);

  const firstLease = await leaseGenerationSlot(leaseEnv, leaseRow.id as string);
  assert.equal(firstLease.acquired, true);
  assert.equal(firstLease.reason, "acquired");
  const busyMe = await json(
    await tenantMe(ctx({ DB: db }, "https://x/api/tenant/me", { headers: { "x-access-key": keyLease } })),
  );
  assert.equal(busyMe.tenant.generation.state, "running");
  assert.equal(busyMe.tenant.generation.busy, true);
  assert.ok(busyMe.tenant.generation.retry_after_seconds >= 1);

  const duplicateLease = await leaseGenerationSlot(leaseEnv, leaseRow.id as string);
  assert.equal(duplicateLease.acquired, false);
  assert.equal(duplicateLease.reason, "running");
  assert.ok(duplicateLease.retryAfterSeconds >= 1);

  // A worker that died left a future lease; once it expires the slot is free.
  leaseRow.in_flight_until = Math.floor(Date.now() / 1000) - 5;
  leaseRow.last_generation_at = Math.floor(Date.now() / 1000) - 60;
  const reclaimed = await leaseGenerationSlot(leaseEnv, leaseRow.id as string);
  assert.equal(reclaimed.acquired, true, "stale lease must be reclaimable");
  await releaseGenerationSlot(leaseEnv, leaseRow.id as string, reclaimed.leaseUntil + 1);
  assert.equal(leaseRow.in_flight_until, reclaimed.leaseUntil, "mismatched release is ignored");
  await releaseGenerationSlot(leaseEnv, leaseRow.id as string, reclaimed.leaseUntil);
  assert.equal(leaseRow.in_flight_until, null);

  // A concurrent HTTP run receives a precise 429, not a silent duplicate.
  const keyRunLease = await provisionKey(db, "RunLease");
  await lockBrand(ctx({ DB: db }, "https://x/api/tenant/lock-brand", {
    method: "POST",
    headers: { "content-type": "application/json", "x-access-key": keyRunLease },
    body: JSON.stringify({ brand_name: "Run Co", industry: "Retail" }),
  }));
  const runRow = db.activationKeys.find((r) => r.label === "RunLease")!;
  const held = await leaseGenerationSlot(leaseEnv, runRow.id as string);
  assert.equal(held.acquired, true);
  const blocked = await runCampaign(ctx({ DB: db }, "https://x/api/db/campaigns/run", {
    method: "POST",
    headers: { "content-type": "application/json", "x-access-key": keyRunLease },
    body: JSON.stringify({ mode: "basic", count: 1 }),
  }));
  assert.equal(blocked.status, 429);
  const blockedBody = await json(blocked);
  assert.equal(blockedBody.code, "generation_rate_limited");
  assert.ok(blockedBody.retry_after_seconds >= 1);
  assert.equal(
    blocked.headers.get("Retry-After"),
    String(blockedBody.retry_after_seconds),
  );
  assert.match(String(blockedBody.error), /seconds/);
  await releaseGenerationSlot(leaseEnv, runRow.id as string, held.leaseUntil);

  // --- Persisted creatives feed the dashboard gallery -----------------------
  const galleryKey = await provisionKey(db, "GalleryFlow");
  const galleryTenantId = db.activationKeys.find((r) => r.label === "GalleryFlow")!.id;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><rect width="1080" height="1920" fill="white"/></svg>';
  const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  db.campaigns.push({
    id: "gallery-c1",
    tenant_key_id: galleryTenantId,
    campaign_date: "2026-11-25",
    status: "completed",
    total_products: 1,
    total_images: 2,
    created_at: 100,
  });
  for (const variant of [1, 2]) {
    db.creatives.push({
      id: `gc${variant}`,
      tenant_key_id: galleryTenantId,
      product_id: "gp1",
      campaign_id: "gallery-c1",
      variant_number: variant,
      image_url: dataUri,
      headline_arabic: "عرض مميز",
      copy_arabic: "جاهز للنشر",
      created_at: 100,
    });
  }
  const galleryBody = await json(
    await getCampaigns(ctx({ DB: db }, "https://x/api/db/campaigns?limit=20", {
      headers: { "x-access-key": galleryKey },
    })),
  );
  assert.equal(galleryBody.success, true);
  const persisted = (galleryBody.campaigns as any[]).find((c) => c.id === "gallery-c1");
  assert.ok(persisted, "persisted campaign must be returned to the gallery");
  assert.equal(persisted.creatives.length, 2, "two creatives per product");
  assert.ok(
    persisted.creatives.every((c: any) => String(c.image_url).startsWith("data:image/svg+xml")),
    "gallery previews use the stored SVG data URI",
  );
  assert.deepEqual(
    persisted.creatives.map((c: any) => c.variant_number).sort(),
    [1, 2],
  );
  const otherGallery = await json(
    await getCampaigns(ctx({ DB: db }, "https://x/api/db/campaigns?limit=20", {
      headers: { "x-access-key": keyA },
    })),
  );
  assert.ok(
    !(otherGallery.campaigns as any[]).some((c) => c.id === "gallery-c1"),
    "gallery data remains tenant scoped",
  );

  const tenantAId = String(db.activationKeys.find((row) => row.label === "A")?.id);
  const tenantBId = String(db.activationKeys.find((row) => row.label === "B")?.id);
  const preferenceEnv = { DB: db } as unknown as TenantEnv;
  const savedPreference = await postSettings(ctx({ DB: db }, "https://x/api/db/settings", {
    method: "POST",
    headers: { "content-type": "application/json", "x-access-key": keyB },
    body: JSON.stringify({
      brand_style_preference: { preferredSlot: 2, layoutPreference: "contextual" },
    }),
  }));
  assert.equal(savedPreference.status, 200, "locked tenant may save visual preferences");
  const loadedPreference = await json(await getSettings(ctx(
    { DB: db },
    "https://x/api/db/settings",
    { headers: { "x-access-key": keyB } },
  )));
  assert.deepEqual(loadedPreference.settings.brand_style_preference, {
    preferredSlot: 2,
    layoutPreference: "contextual",
  });
  const unlockedKey = await provisionKey(db, "PreferenceUnlocked");
  const unlockedPreference = await postSettings(ctx({ DB: db }, "https://x/api/db/settings", {
    method: "POST",
    headers: { "content-type": "application/json", "x-access-key": unlockedKey },
    body: JSON.stringify({
      brand_style_preference: { preferredSlot: 1, layoutPreference: "centered" },
    }),
  }));
  assert.equal(unlockedPreference.status, 403, "visual preferences require the one-time brand lock");

  await persistTenantBrandStylePreference(preferenceEnv, tenantAId, {
    preferredSlot: 2,
    layoutPreference: "contextual",
  });
  await persistTenantBrandStylePreference(preferenceEnv, tenantBId, {
    preferredSlot: 1,
    layoutPreference: "centered",
  });
  assert.deepEqual(
    await readTenantBrandStylePreference(preferenceEnv, tenantAId),
    { preferredSlot: 2, layoutPreference: "contextual" },
  );
  assert.deepEqual(
    await readTenantBrandStylePreference(preferenceEnv, tenantBId),
    { preferredSlot: 1, layoutPreference: "centered" },
  );
  assert.deepEqual(
    parseTenantBrandStylePreference({ preferredSlot: 1, layoutPreference: "contextual" }),
    { preferredSlot: 1, layoutPreference: "contextual" },
    "slot and layout preferences are independent hints",
  );
  const collisionKey = tenantSettingKey("collision-tenant", "brand_style_preference");
  db.settings.push({
    key: collisionKey,
    value: '{"preferredSlot":2}',
    tenant_key_id: tenantBId,
  });
  await assert.rejects(
    persistTenantBrandStylePreference(preferenceEnv, "collision-tenant", { preferredSlot: 1 }),
    /Unable to persist tenant brand style preference/,
  );
  assert.equal(
    db.settings.find((row) => row.key === collisionKey)?.value,
    '{"preferredSlot":2}',
    "a preference collision must not overwrite another tenant's setting",
  );

  console.log("multi-tenant phase4 tests passed");
}

run().catch((e) => { console.error(e); process.exitCode = 1; });
