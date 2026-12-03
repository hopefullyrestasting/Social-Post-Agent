export type AdminTheme = { id: string; name: string; dot: string };

export const ADMIN_THEMES: AdminTheme[] = [
  { id: "ember", name: "Ember", dot: "#F97316" },
  { id: "ocean", name: "Ocean", dot: "#0EA5E9" },
  { id: "forest", name: "Forest", dot: "#16A34A" },
  { id: "sand", name: "Sand", dot: "#B98A4B" },
  { id: "slate", name: "Slate", dot: "#334155" },
  { id: "violet", name: "Violet", dot: "#7C3AED" },
];

export function adminTheme(id: string | null | undefined): AdminTheme | null {
  if (!id) return null;
  return ADMIN_THEMES.find((theme) => theme.id === id) ?? null;
}

export function money(cents: number | null | undefined, currency: string | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  const code = (currency || "USD").toUpperCase();
  const digits = cents % 100 === 0 ? 0 : 2;
  try {
    const amount = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(cents / 100);
    return amount + " " + code;
  } catch {
    return (cents / 100).toFixed(digits) + " " + code;
  }
}

export function dayLabel(seconds: number | null | undefined): string {
  if (!seconds) return "—";
  return new Date(seconds * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function daysLeft(seconds: number | null | undefined): number | null {
  if (!seconds) return null;
  return Math.ceil((seconds - Date.now() / 1000) / 86400);
}

export function sinceLabel(seconds: number | null | undefined): string {
  if (!seconds) return "Never generated";
  const mins = Math.max(0, Math.round((Date.now() / 1000 - seconds) / 60));
  if (mins < 1) return "just now";
  if (mins < 60) return mins + " min ago";
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours + " h ago";
  return Math.round(hours / 24) + " d ago";
}

export function initials(label: string | null | undefined, fallback: string): string {
  const words = (label || fallback || "?").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function avatarTint(seed: string): { background: string; color: string } {
  const tints = [
    { background: "#EFF4FF", color: "#1D4ED8" },
    { background: "#F3EEFF", color: "#6D28D9" },
    { background: "#ECFDF3", color: "#067647" },
    { background: "#FFF6E5", color: "#B54708" },
    { background: "#F1F5F9", color: "#334155" },
  ];
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) hash = (hash * 31 + seed.charCodeAt(index)) % 9973;
  return tints[hash % tints.length];
}

export function shortId(id: string): string {
  if (id.length <= 12) return id;
  return id.slice(0, 7) + "…" + id.slice(-4);
}
