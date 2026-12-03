"use client";
import { useState } from "react";
import { ADMIN_THEMES } from "./theme";

const OVERLAY = "fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-[#0B1220]/40 px-4 py-10";
const PANEL = "w-full max-w-[440px] rounded-2xl border border-[#E6EAF2] bg-white p-5 shadow-[0_18px_50px_rgba(11,18,32,0.18)]";
const SECONDARY = "rounded-[10px] border border-[#E6EAF2] bg-white px-3.5 py-2 text-[12.5px] font-semibold text-[#3C4A66] hover:bg-[#F6F8FC]";
const DANGER = "rounded-[10px] bg-[#D92D20] px-3.5 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50";
const GREEN = "rounded-[10px] bg-[#0F8A4F] px-3.5 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50";
const BLUE = "rounded-[10px] bg-[#1D4ED8] px-3.5 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50";

function Head({ tone, glyph, title, subtitle, onClose }: { tone: "amber" | "red"; glyph: string; title: string; subtitle: string; onClose: () => void }) {
  const tile = tone === "amber" ? "bg-[#FFFAEB] text-[#B54708]" : "bg-[#FEF3F2] text-[#B42318]";
  return (
    <div className="flex items-start gap-3">
      <span className={"grid h-10 w-10 shrink-0 place-items-center rounded-[10px] text-[17px] font-bold " + tile}>{glyph}</span>
      <div className="min-w-0 flex-1">
        <h2 className="text-[14.5px] font-semibold text-[#0B1220]">{title}</h2>
        <p className="mt-0.5 text-[12.5px] text-[#5A6B8C]">{subtitle}</p>
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="text-[16px] leading-none text-[#8A99B5] hover:text-[#0B1220]">×</button>
    </div>
  );
}

export function SuspendDialog({ name, mode, busy, onCancel, onConfirm }: { name: string; mode: "suspend" | "activate"; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const suspending = mode === "suspend";
  return (
    <div className={OVERLAY} role="dialog" aria-modal="true">
      <div className={PANEL}>
        <Head
          tone={suspending ? "amber" : "red"}
          glyph={suspending ? "!" : "✓"}
          title={(suspending ? "Suspend " : "Activate ") + name + "?"}
          subtitle={suspending ? "They lose access immediately." : "Access is restored immediately."}
          onClose={onCancel}
        />
        <p className="mt-3 text-[12.5px] leading-relaxed text-[#3C4A66]">
          {suspending
            ? "Their key stops working and the studio shows a suspended message. You can turn them back on at any time."
            : "Their key works again on their next request. Nothing else about their account changes."}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={SECONDARY}>Cancel</button>
          <button type="button" onClick={onConfirm} disabled={busy} className={suspending ? DANGER : GREEN}>
            {busy ? "Working…" : (suspending ? "Suspend " : "Activate ") + name}
          </button>
        </div>
      </div>
    </div>
  );
}

export type ResetTarget = {
  label: string | null;
  locked_brand_name: string | null;
  locked_industry: string | null;
  locked_logo_url: string | null;
};

export function ResetBrandDialog({ tenant, busy, onCancel, onConfirm }: { tenant: ResetTarget; busy: boolean; onCancel: () => void; onConfirm: (confirmName: string) => void }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [typed, setTyped] = useState("");
  const name = (tenant.label || tenant.locked_brand_name || "this customer").trim();
  const matches = typed.trim().toLowerCase() === name.toLowerCase();
  const rows: Array<[string, string]> = [
    ["Brand name", tenant.locked_brand_name || ""],
    ["Industry", tenant.locked_industry || ""],
    ["Logo", tenant.locked_logo_url ? "On file" : ""],
    ["Description", ""],
    ["Currency and language", ""],
    ["Contact details", ""],
  ];
  return (
    <div className={OVERLAY} role="dialog" aria-modal="true">
      <div className={PANEL}>
        {step === 1 ? (
          <>
            <Head tone="red" glyph="✕" title={"Reset brand for " + name + "?"} subtitle="This deletes their brand identity." onClose={onCancel} />
            <ul className="mt-3 divide-y divide-[#E6EAF2] rounded-[10px] border border-[#E6EAF2]">
              {rows.map(([label, value]) => (
                <li key={label} className="flex items-center gap-2 px-3 py-2 text-[12px]">
                  <span className="text-[#B42318]">✕</span>
                  <span className="text-[#3C4A66]">{label}</span>
                  <span dir="auto" className="ml-auto truncate text-[#8A99B5]">{value}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 flex gap-2 rounded-[10px] bg-[#F6F8FC] px-3 py-2 text-[11.5px] text-[#5A6B8C]">
              <span className="text-[#1D4ED8]">i</span>
              <span>Kept: products, generated designs, the key, quota, billing and theme.</span>
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={onCancel} className={SECONDARY}>Cancel</button>
              <button type="button" onClick={() => setStep(2)} className={DANGER}>Continue</button>
            </div>
          </>
        ) : (
          <>
            <Head tone="amber" glyph="!" title="This cannot be undone" subtitle={name + "'s brand will be gone."} onClose={onCancel} />
            <p className="mt-3 text-[12.5px] leading-relaxed text-[#3C4A66]">
              The customer keeps their key and products, but must lock a brand again before they can generate.
            </p>
            <label className="mt-4 block text-[10.5px] font-semibold uppercase tracking-[0.075em] text-[#8A99B5]" htmlFor="reset-brand-confirm">
              Type the customer name to confirm
            </label>
            <input
              id="reset-brand-confirm"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              placeholder={name}
              autoComplete="off"
              dir="auto"
              className="mt-1.5 w-full rounded-[10px] border border-[#E6EAF2] px-3 py-2 text-[12.5px] outline-none focus:border-[#D92D20]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setStep(1)} className={SECONDARY}>Back</button>
              <button type="button" disabled={!matches || busy} onClick={() => onConfirm(typed.trim())} className={DANGER}>
                {busy ? "Deleting…" : "Delete brand data"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function MessageDialog({ name, busy, onCancel, onSend }: { name: string; busy: boolean; onCancel: () => void; onSend: (message: string) => void }) {
  const [message, setMessage] = useState("");
  const value = message.trim();
  return (
    <div className={OVERLAY} role="dialog" aria-modal="true">
      <div className={PANEL}>
        <Head tone="amber" glyph="✉" title={"Message " + name} subtitle="Shows at the top of their studio." onClose={onCancel} />
        <textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          maxLength={500}
          rows={4}
          dir="auto"
          placeholder="Write the message they will see."
          className="mt-3 w-full resize-y rounded-[10px] border border-[#E6EAF2] px-3 py-2 text-[12.5px] leading-relaxed outline-none focus:border-[#1D4ED8]"
        />
        <div className="mt-1 flex items-center justify-between text-[11px] text-[#8A99B5]">
          <span>They press Okay to clear it.</span>
          <span className="tabular-nums">{value.length}/500</span>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={SECONDARY}>Cancel</button>
          <button type="button" disabled={value.length === 0 || busy} onClick={() => onSend(value)} className={BLUE}>
            {busy ? "Sending…" : "Send message"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ThemePicker({ name, current, busy, onPick, onClose }: { name: string; current: string | null; busy: boolean; onPick: (themeId: string | null) => void; onClose: () => void }) {
  return (
    <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-[268px] rounded-2xl border border-[#E6EAF2] bg-white p-3 shadow-[0_16px_40px_rgba(11,18,32,0.16)]">
      <div className="flex items-center justify-between pb-2">
        <span className="text-[11.5px] font-semibold text-[#0B1220]">Theme</span>
        <span dir="auto" className="max-w-[140px] truncate text-[11px] text-[#8A99B5]">{name}</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {ADMIN_THEMES.map((theme) => (
          <button
            key={theme.id}
            type="button"
            disabled={busy}
            onClick={() => onPick(theme.id)}
            className={"flex items-center gap-2 rounded-[10px] border px-2.5 py-2 text-[12px] font-medium " + (current === theme.id ? "border-[#1D4ED8] bg-[#EFF4FF] text-[#1D4ED8]" : "border-[#E6EAF2] bg-white text-[#3C4A66] hover:bg-[#F6F8FC]")}
          >
            <span className="h-3 w-3 rounded-full" style={{ background: theme.dot }} />
            {theme.name}
            {current === theme.id ? <span className="ml-auto text-[#1D4ED8]">✓</span> : null}
          </button>
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" disabled={busy} onClick={() => onPick(null)} className="flex-1 rounded-[10px] border border-dashed border-[#C9D2E3] px-2.5 py-2 text-[12px] font-medium text-[#5A6B8C] hover:bg-[#F6F8FC]">None</button>
        <button type="button" onClick={onClose} className="rounded-[10px] border border-[#E6EAF2] px-2.5 py-2 text-[12px] font-medium text-[#5A6B8C] hover:bg-[#F6F8FC]">Close</button>
      </div>
    </div>
  );
}
