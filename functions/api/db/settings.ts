import { z } from "zod";
import {
  authenticateLockedTenant,
  parseTenantBrandStylePreference,
  persistTenantBrandStylePreference,
  readTenantBrandStylePreference,
  resolveTenantScope,
  tenantSettingKey,
} from "../_tenant";

/**
 * GET /api/db/settings
 * POST /api/db/settings (protected by admin middleware)
 *
 * Persists business settings in D1 (business_settings key/value table),
 * including tenant-scoped brand style preferences and brand_logo_url.
 */

interface Env {
  DB: D1Database;
  REQUIRE_ACCESS_KEY?: string;
}

const MAX_LOGO_LENGTH = 500 * 1024; // ~500KB for data URI/string

const postSchema = z
  .object({
    brand_logo_url: z
      .union([
        z.string().trim().max(MAX_LOGO_LENGTH),
        z.null(),
      ])
      .optional(),
    brand_style_preference: z.unknown().optional(),
  })
  .strict();

function isAllowedLogoValue(value: string): boolean {
  if (value.length === 0) return true;
  if (/^https?:\/\//i.test(value)) return value.length <= 2048;
  if (/^data:image\/png;base64,/i.test(value)) return value.length <= MAX_LOGO_LENGTH;
  return false;
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const scope = await resolveTenantScope(request, env);
  if (!scope.ok) return scope.response;

  try {
    const keys = scope.tenantId
      ? [tenantSettingKey(scope.tenantId, "brand_logo_url"), "brand_logo_url", "brand_logo_data_uri"]
      : ["brand_logo_url", "brand_logo_data_uri"];
    const placeholders = keys.map(() => "?").join(",");
    const rows = await env.DB.prepare(
      `SELECT key, value, updated_at FROM business_settings WHERE key IN (${placeholders})`,
    )
      .bind(...keys)
      .all<{ key: string; value: string | null; updated_at: number | null }>();

    const tenantNamespaced = scope.tenantId
      ? tenantSettingKey(scope.tenantId, "brand_logo_url")
      : null;
    const settings: Record<string, string | null> = {
      brand_logo_url: null,
    };
    for (const row of rows.results) {
      if (tenantNamespaced && row.key === tenantNamespaced) {
        settings.brand_logo_url = row.value;
      } else if (row.key === "brand_logo_url" && !settings.brand_logo_url) {
        settings.brand_logo_url = row.value;
      } else if (
        row.key === "brand_logo_data_uri" &&
        !settings.brand_logo_url
      ) {
        settings.brand_logo_url = row.value;
      }
    }

    const brandStylePreference = scope.tenantId
      ? await readTenantBrandStylePreference(env, scope.tenantId)
      : null;
    return Response.json({
      success: true,
      settings: {
        ...settings,
        brand_style_preference: brandStylePreference,
      },
    });
  } catch (error) {
    console.error("Failed to load business settings from D1.", error);
    return Response.json(
      { success: false, error: "Unable to load settings from D1." },
      { status: 500 },
    );
  }
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const scope = await resolveTenantScope(request, env);
  if (!scope.ok) return scope.response;

  let payload: unknown;
  try {
    const text = await request.text();
    payload = text ? JSON.parse(text) : {};
  } catch {
    return Response.json(
      { success: false, error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  const parsed = postSchema.safeParse(payload);
  if (!parsed.success) {
    return Response.json(
      { success: false, error: "Invalid settings payload." },
      { status: 400 },
    );
  }

  const raw = parsed.data.brand_logo_url;
  let brandStylePreference:
    | ReturnType<typeof parseTenantBrandStylePreference>
    | undefined;
  try {
    brandStylePreference = parseTenantBrandStylePreference(
      parsed.data.brand_style_preference,
    );
  } catch (error) {
    return Response.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Invalid brand style preference.",
      },
      { status: 400 },
    );
  }

  if (raw === undefined && brandStylePreference === undefined) {
    return Response.json(
      { success: false, error: "No supported settings were provided." },
      { status: 400 },
    );
  }

  if (brandStylePreference !== undefined && !scope.tenantId) {
    return Response.json(
      { success: false, error: "A tenant-scoped access key is required for brand style preferences." },
      { status: 403 },
    );
  }
  if (brandStylePreference !== undefined) {
    const locked = await authenticateLockedTenant(request, env);
    if (!locked.ok) return locked.response;
  }

  const value = raw === undefined || raw === null ? "" : raw.trim();
  if (raw !== undefined && value && !isAllowedLogoValue(value)) {
    return Response.json(
      {
        success: false,
        error:
          "brand_logo_url must be an https URL or a PNG data URI (data:image/png;base64,...) up to 500KB.",
      },
      { status: 400 },
    );
  }

  const settingKey = scope.tenantId
    ? tenantSettingKey(scope.tenantId, "brand_logo_url")
    : "brand_logo_url";

  try {
    if (brandStylePreference !== undefined && scope.tenantId) {
      await persistTenantBrandStylePreference(
        env,
        scope.tenantId,
        brandStylePreference,
      );
    }
    if (raw !== undefined) {
      await env.DB.prepare(
        `INSERT INTO business_settings (key, value, updated_at, tenant_key_id)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, tenant_key_id = excluded.tenant_key_id`,
      )
        .bind(settingKey, value || null, Date.now(), scope.tenantId)
        .run();
    }

    return Response.json({
      success: true,
      settings: {
        ...(raw === undefined ? {} : { brand_logo_url: value || null }),
        ...(brandStylePreference === undefined
          ? {}
          : { brand_style_preference: brandStylePreference }),
      },
    });
  } catch (error) {
    console.error("Failed to save business settings to D1.", error);
    return Response.json(
      { success: false, error: "Unable to save settings to D1." },
      { status: 500 },
    );
  }
};
