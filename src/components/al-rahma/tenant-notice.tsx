"use client";
import { useCallback, useEffect, useState } from "react";
import { accessKeyHeaders } from "@/lib/al-rahma/access-key";
import type { LanguageCode } from "@/lib/al-rahma/i18n";

type Notice = { id: string; message: string; createdAt: number };

export default function TenantNotice({ language }: { language: LanguageCode }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const copy = language === "ar"
    ? { title: "رسالة من الفريق", okay: "حسناً" }
    : { title: "Message from the team", okay: "Okay" };

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/tenant/notices", {
        headers: { Accept: "application/json", ...accessKeyHeaders() },
        cache: "no-store",
      });
      if (!response.ok) { setNotice(null); return; }
      const data = (await response.json()) as { notice?: Notice | null };
      setNotice(data.notice ?? null);
    } catch { setNotice(null); }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { void load(); }, 60000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function dismiss() {
    if (!notice) return;
    setBusy(true);
    try {
      await fetch("/api/tenant/notices", {
        method: "POST",
        headers: accessKeyHeaders({ "Content-Type": "application/json", Accept: "application/json" }),
        body: JSON.stringify({ id: notice.id }),
      });
    } finally {
      setBusy(false);
      setNotice(null);
    }
  }

  if (!notice) return null;

  return (
    <section role="status" aria-live="polite" className="border-b border-[#FEDF89] bg-[#FFFAEB]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-start gap-3 px-5 py-3">
        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#FEDF89] text-[13px] font-bold text-[#B54708]">!</span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-bold text-[#B54708]">{copy.title}</p>
          <p dir="auto" className="mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[#7A3E00]">{notice.message}</p>
        </div>
        <button type="button" disabled={busy} onClick={() => void dismiss()} className="rounded-[10px] bg-[#B54708] px-3.5 py-2 text-[12.5px] font-bold text-white disabled:opacity-60">{copy.okay}</button>
      </div>
    </section>
  );
}
