/**
 * Legacy endpoint for reference-conditioned product editing.
 *
 * Product photos must never enter a generative image-model request. Campaigns
 * now generate a background-only scene and keep the authentic packshot as a
 * separate SVG layer. This endpoint remains as a hard-disabled compatibility
 * response for older clients.
 */

export interface ProductCompositeEnv {
  AI?: {
    run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
  };
  GEMINI_API_KEY?: string;
  HF_TOKEN?: string;
}

export const onRequestPost: PagesFunction<ProductCompositeEnv> = async () =>
  Response.json(
    {
      success: false,
      error:
        "Reference-conditioned product editing is disabled. Use background-only scene generation with a separate authentic packshot layer.",
      fallback: true,
      provider: "unavailable",
      usedReference: false,
      containsProduct: false,
      aiComposite: false,
    },
    {
      status: 410,
      headers: { "Cache-Control": "no-store, max-age=0, must-revalidate" },
    },
  );