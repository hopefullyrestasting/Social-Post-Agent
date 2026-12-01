# AGENTS.md — Social-Post-Agent (Al Rahma Warehouse)

This repository is the **reference product** for Al Rahma Warehouse and the seed
for a reusable agent factory. Treat the existing stack as fixed: extend it, do
not redesign or replace it.

## Stack (do not replace)

- **Next.js 16** App Router with `output: "export"` — static files in `out/`.
- **TypeScript** strict mode (`tsconfig.json`), path alias `@/*` → `src/*`.
- **Cloudflare Pages Functions** in `functions/api/` (GET-only today).
- **Cloudflare D1** binding `DB` → database `makhzan-al-rahma`.
- **Tailwind CSS v4** via `@tailwindcss/postcss`, Arabic RTL UI.
- Current branch of record: `fix/al-rahma-dashboard`. Do not merge to `main`
  without explicit approval.

## Repository map

| Path | Purpose |
| --- | --- |
| `src/app/` | Pages: `/` landing, `/dashboard` D1 dashboard (client component) |
| `src/lib/al-rahma/brand-core.ts` | **Single source of truth** for brand identity, contact, theme |
| `src/lib/al-rahma/arabic-copywriter.ts` | Arabic copy templates (brand/phone injected from config) |
| `src/lib/al-rahma/overlay-system.ts` | Pure SVG overlay (brand chip, packshot, availability, CTA, footer) |
| `src/lib/al-rahma/quality-gate.ts` | Pre-publish checks, including source verification |
| `src/lib/al-rahma/production-engine.ts` | Copy → SVG → Quality Gate orchestration (2 variants) |
| `src/lib/al-rahma/background-provider.ts` | Background seam: deterministic studio + optional env adapters |
| `src/components/al-rahma/` | Dashboard verify modal and 2-variant ad preview |
| `functions/api/db/` | Pages Functions: `stats`, `brands`, `products`, `research`, `research/ingest` |
| `functions/api/ai/product-composite.ts` | Disabled legacy reference-edit endpoint; product images are never sent to generative image models |
| `migrations/` | `0000_baseline.sql` (captured schema), `0001_product_research.sql` |
| `scripts/` | Test entrypoints run by `npm test` |
| `.opencode/skills/` | Project skills for D1/Pages, research, and ad composition |

## Hard constraints (non-negotiable)

1. **No Prisma and no SQLite.** No `prisma/`, no `DATABASE_URL`, no local
   `dev.db`. D1 is the only datastore. (`CONTRIBUTING.md` and `SECURITY.md` are
   inherited and partly stale — this file wins.)
2. **Never drop, truncate, or overwrite D1 tables or rows.** Migrations must be
   additive and idempotent (`CREATE ... IF NOT EXISTS`, `ADD COLUMN`). Never
   rewrite an already-applied migration. Never run destructive SQL against
   `makhzan-al-rahma`.
3. **Never hardcode brand names, phone numbers, or WhatsApp links outside
   `src/lib/al-rahma/brand-core.ts`.** Import `AL_RAHMA_BRAND_CONFIG`. The test
   suite enforces this with a filesystem scan.
4. **Immutable product asset — never send it to a generative image model.**
  Product photos may enter a segmentation/background-removal stage, but must
  never be passed to image-to-image, image-editing, or scene-generation models
  as pixels, references, or conditioning input. Generate a product-free scene
  from text/context only. Preserve uploaded source bytes unchanged as the visible
  RGB layer; keep segmentation output as a separate alpha-only mask. Attach the
  source SHA-256 to each creative and verify it again before PNG export. Do not
  run cleanup, recoloring, reflection, or destructive blend operations on the
  immutable layer; resizing must use an explicit, recorded transform. A missing
  mask or hash blocks export. Generated backgrounds record `containsProduct: false`,
  `aiComposite: false`, and `usedReference: false`; preserve the authentic
  source URL in D1. The disabled `/api/ai/product-composite` endpoint must not
  be re-enabled. If scene generation is unavailable, use a deterministic
  background plus the separate packshot layer.
5. **No unverified claims.** Benefits, usage, ingredients, and medical
   assertions may appear in output only when backed by a `verified` claim whose
   source is also `verified`.
6. **No invented prices, discounts, urgency, shipping promises, or stock.**
   Missing data must render as absent, not as a placeholder.
7. **No secrets in the repo or client bundle.** Configuration comes from
   Cloudflare bindings/environment, never from committed files.

## Design system — WhatsApp Status ads

- Canvas: **1080 × 1920** vertical (`portrait`), defined in
  `AL_RAHMA_BRAND_CONFIG.visual.format`.
- Scene: **photorealistic outdoor/editorial luxury** (9:16), generated from text
  and verified product context only. The scene must contain no product, logo, or
  text. Compose the separate authentic packshot over real, tactile environments
  with crisp natural golden-hour light and creamy cinematic depth of field.
  Category environments: marine/fresh perfumes → sunlit coastal
  sandstone with Mediterranean sea spray bokeh; oud/warm/oriental → dark basalt
  with golden-amber haze/incense smoke; skincare/botanicals → sun-dappled wet
  travertine with mint/leaves/dew; coffee/food → warm natural materials and
  appetizing category context. Keep the top 12% clear for the locale-positioned
  logo and the lower copy/contact zones quiet. No fake podiums, no generated
  text/watermarks/extra products.
- Product: keep original RGB and the segmentation Alpha Mask as separate layers
  with a SHA-256 check. Never include product pixels in scene-generation
  requests; never redraw, recolor, trim, or regenerate packaging. If segmentation
  or hash verification fails, the creative is not export-ready. If no scene
  model is available, use a deterministic background plate and the same original
  packshot layer.
- Typography/layout (agency-grade, no boxy containers): floating brand logo in
  the locale-leading top safe area (right for Arabic RTL, left for English LTR);
  central authentic product hero; all ad copy in the dedicated zone below the
  product; dual-tone 3D headline — Line 1 silver-white `#FFFFFF→#E2E8F0`
  (76px Cairo 900, depth shadow), Line 2 metallic gold `#FDE68A→#D97706→#92400E`
  (78px Cairo 900, bevel shadow), Line 3 crisp white `#F8FAFC` (42px Cairo 700,
  verified benefit, 4–6 words, no ellipsis); bottom atmospheric contact bar
  (dark navy/emerald vignette `rgba(6,24,38,0)→0.92`, single-line 42px Cairo
  lockup: brand/request in warm gold `#FBBF24` + phone in bold white). Strict
  **Arabic RTL** (`dir="rtl"`), Cairo/Tajawal; no faux-Arabic glyphs.

## D1 and API rules

- Every query is **parameterized** with `.bind(...)`; never interpolate user
  input into SQL.
- Validate and clamp inputs (`limit` 1–100, string length caps) before binding;
  return `400` on invalid input, `404` on missing records, generic `500` bodies.
- API responses keep the `{ success: boolean, ... }` envelope.
- New/changed schema always ships as a numbered additive migration in
  `migrations/`; apply with
  `npx wrangler d1 migrations apply makhzan-al-rahma --remote`.
- Read-only inspection only against production unless a change is explicitly
  approved.

## Verification protocol

Run **all** of these before every commit, in this order:

```powershell
npm test
npm run typecheck
npm run lint
npm run build
```

- `npm test` covers the BrandConfig contract, single-source guard, copy,
  Quality Gate, overlay, and mocked D1 endpoints.
- `npm run lint` must have **0 errors**; warnings must be justified.
- `npm run build` must produce `out/` successfully.
- Never commit with failing tests, and never bypass the single-source or
  Quality Gate checks.

## Definition of done

1. Code follows the constraints above and existing patterns.
2. All four verification commands pass.
3. `git status` contains only intended changes; secrets and build output
   (`out/`, `.next/`, `.wrangler/`) are not committed.
4. Preview deployment verified against real D1 (read-only) before claiming a
   behavior works.
5. Commit message states what changed and why; push to
   `origin/fix/al-rahma-dashboard` only.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
