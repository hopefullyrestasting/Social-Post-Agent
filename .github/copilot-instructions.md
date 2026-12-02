# Copilot instructions — Social-Post-Agent (PostCraft by iDesign)

## What this is
- PostCraft by iDesign: multi-tenant SaaS that turns a shop's product photos into 1080x1920 social ad creatives.
- Users: small shops, marketing agencies, graphic designers, product sellers. Arabic-first, six UI languages.
- One activation key (`arh_…`) = one isolated workspace (tenant). Every query is scoped to that tenant.

## Stack (fixed — extend it, never replace it)
- Next.js 16.4.6 App Router with `output: "export"` → static `out/`.
- React 19, TypeScript strict, Tailwind v4, zod for request validation.
- Cloudflare Pages + Pages Functions in `functions/api/` + D1 binding `DB` + optional `AI` binding.
- No Prisma, no SQLite, no Node server, no second database.
- `CONTRIBUTING.md`, `SECURITY.md` and `.env.example` come from a different project (Prisma, MuAPI). Ignore them. `AGENTS.md` is partly stale (it says "GET-only" and names a branch of record); this file wins.

## Deploy reality
- A push to `main` deploys to production in minutes. There is no staging. Production is the test target.
- `npm run build` runs `next build`, which type-checks. One type error fails the deploy; the site then stays on the last good build.
- Never push to `main`. Work on a branch and open a PR. The owner merges.

## What the app draws vs what the model draws
- The image model generates the background plate only: no text, no product, no logo, no packaging.
- The app draws every word, headline, badge, price, offer, CTA, footer and the brand mark as SVG (`src/lib/al-rahma/overlay-system.ts`), then composites the authentic product cutout on top.
- Never ask a model to render text, Arabic copy, prices, or packaging. Never let it redraw or re-label a product.

## Styles
- Four art directions live in `functions/api/ai/studio-scene.ts` (`ART_DIRECTION_STYLES`): Coastal Sunlit Stone & Caustics, Botanical Horizon Reflection, Noir Basalt & Golden Rim-Light, Architectural Brand Frame.
- The two creatives of one product must use different styles; `variantStylePair()` enforces it. Keep that guarantee.
- Style lock: the tenant's style preference is stored once per tenant in `business_settings` under `<tenantId>:brand_style_preference` (`_tenant.ts`). The brand identity itself is locked once per key by `/api/tenant/lock-brand` and the tenant cannot change it afterwards.
- Adding a style = entry in `ART_DIRECTION_STYLES` + id in `ART_DIRECTION_STYLE_IDS` + label map, with the tests updated in the same commit.

## Hard constraints
1. Do not add, change or call `/admin` or `/api/admin/*` without the owner's explicit approval. Admin routes accept only `ADMIN_API_KEY`, never a tenant key.
2. No secrets in code, commits, logs or error messages. Secrets are Pages secrets only (`ADMIN_API_KEY`, `GEMINI_API_KEY`, `REMOVE_BG_API_KEY`, `PAYHIP_API_KEY`, `RESEND_API_KEY`).
3. Bindings only: `env.DB`, `env.AI`, `env.PRODUCT_ASSETS`. No Cloudflare REST API calls, no wrangler from code, no new binding without asking.
4. Migrations are additive only. Highest applied is `0008`; a new one is `0009_…`. Never edit an applied migration. Use `CREATE TABLE IF NOT EXISTS` and `ALTER TABLE … ADD COLUMN`. Never drop, truncate, rename or backfill existing rows.
5. Never touch D1 rows that do not belong to the current tenant: every read and write filters `tenant_key_id = ?`.
6. Free tier only. No paid API, no new provider, no paid image model without asking. Reuse the existing fallback chain.
7. No brand strings (names, phones, WhatsApp links, colors, contact text) outside `src/lib/al-rahma/brand-core.ts`. Import `AL_RAHMA_BRAND_CONFIG` or `IDESIGN_STUDIO_CONFIG`. `npm test` scans for violations.

## Conventions to copy
- D1: `await env.DB.prepare("… WHERE tenant_key_id = ?").bind(id).first<T>()` / `.all<T>()` / `.run()`. Bound parameters only, never string-built SQL. Check `result.success` and `result.meta.changes`.
- Tenant scope in every handler: `const scope = await resolveTenantScope(request, env); if (!scope.ok) return scope.response;` then filter on `scope.tenantId`.
- Response shape: success `{ success: true, … }`; failure `Response.json({ success: false, code?, error: "human message" }, { status })`. Never leak provider errors, stack traces or internal IDs.
- Validation: a zod schema at the top of the handler, unknown fields rejected, list limits clamped (1–100).
- Cache: `noStore()` headers on anything tenant-specific.
- i18n: `src/lib/al-rahma/i18n.ts` holds six locales (`ar, en, ms, fr, de, zh`); only `ar` is RTL. Use `translate()` and `languageDirection()`. Never hardcode UI strings in a component; add a dictionary key.
- Naming: kebab-case files, PascalCase components, one responsibility per lib module.

## Repo map
- `src/app/page.tsx` landing, `src/app/dashboard/page.tsx` studio (client component), `src/app/admin/page.tsx` admin console.
- `functions/api/db/*` tenant data, `functions/api/assets/*` upload/match/store, `functions/api/ai/*` model calls, `functions/api/tenant/*` key and brand lock, `functions/api/admin/*` admin-key only.
- `functions/api/_auth.ts` and `_middleware.ts` are the auth gate. `_tenant.ts` holds key hashing, scope, quota and the generation lease.
- `src/lib/al-rahma/*` is pure logic: no fetch, no D1. Copywriting, overlays, design rules, quality gate, export.
- `functions/api/db/campaigns/run.ts` is the generation pipeline (2 creatives per product). It is 1,400 lines; change it in small, tested steps.
- `migrations/` is the D1 schema. `scripts/test-*.ts` is the suite behind `npm test`.

## Working protocol
- Read the file before editing it. Quote the exact current lines you are changing.
- List the files you will touch before touching them.
- One logical change per commit. Conventional message: `fix: …` or `feat(scope): …`.
- No new dependency without asking. Current deps: jszip, next, react, react-dom, xlsx, zod.
- Run the checks and paste the raw output tail: `npm run typecheck && npm run lint && npm test && npm run build`.
- Label every claim: VERIFIED (you ran it), READ (you saw it in the file), ASSUMED (neither).
- Stop after the same error twice and report what you tried. Do not keep pushing fixes at a red build.
- Never push to `main`.
