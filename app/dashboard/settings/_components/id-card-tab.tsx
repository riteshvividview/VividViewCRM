"use client";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPrint } from "@fortawesome/free-solid-svg-icons";

import { useEffect, useState } from "react";

type Card = {
  name: string; code: string; designation: string; department: string | null; company: string;
  joined: string; dob: string | null; blood: string | null; phone: string | null;
  emergency: string | null; type: string | null; photo: string | null; email: string | null;
};

const fmt = (d: string | null) =>
  d ? new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

export function useIdCard() {
  const [state, setState] = useState<{ loading: boolean; available: boolean; pending?: boolean; card?: Card }>({ loading: true, available: false });
  useEffect(() => {
    fetch("/api/me/id-card").then((r) => (r.ok ? r.json() : { available: false }))
      .then((d) => setState({ loading: false, ...d })).catch(() => setState({ loading: false, available: false }));
  }, []);
  return state;
}

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex justify-between gap-3 border-b border-slate-100 py-1.5 last:border-0">
      <span className="text-[11px] uppercase tracking-wider text-slate-400">{label}</span>
      <span className="text-right text-xs font-medium text-slate-800">{value || "—"}</span>
    </div>
  );
}

export function IdCardTab({ state }: { state: ReturnType<typeof useIdCard> }) {
  if (state.loading) return <p className="text-sm text-muted-foreground">Loading your ID card…</p>;
  if (!state.card)
    return (
      <p className="max-w-md text-sm text-muted-foreground">
        {state.pending ? "Your ID card will appear here once HR adds your role and joining date." : "No ID card is available for this account."}
      </p>
    );
  const c = state.card;
  return (
    <div className="flex flex-col items-center gap-6 lg:flex-row lg:items-start">
      <div id="vv-id-card" className="mx-auto w-full max-w-[340px] overflow-hidden lg:mx-0 rounded-2xl bg-white shadow-xl ring-1 ring-slate-200 print:shadow-none">
        <div className="relative h-32 bg-gradient-to-br from-blue-700 via-blue-600 to-indigo-700 px-5 pt-4 text-white">
          <div className="absolute -right-10 -top-10 h-36 w-36 rounded-full bg-white/10" />
          <div className="absolute -bottom-12 left-10 h-24 w-24 rounded-full bg-white/5" />
          <div className="relative flex items-center justify-between">
            <div className="flex items-center gap-2">
              <img src="/vividviewlogo.png" alt="" className="h-8 w-8 object-contain" />
              <span className="text-sm font-semibold tracking-wide">{c.company}</span>
            </div>
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest">Employee</span>
          </div>
        </div>
        <div className="relative z-10 -mt-14 flex flex-col items-center px-5">
          <div className="h-28 w-28 overflow-hidden rounded-2xl border-4 border-white bg-slate-100 shadow-md">
            {c.photo
              ? <img src={c.photo} alt={c.name} className="h-full w-full object-cover" />
              : <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-blue-100 to-indigo-100 text-3xl font-semibold text-blue-700">{initials(c.name)}</div>}
          </div>
          <h2 className="mt-3 text-center text-lg font-semibold text-slate-900">{c.name}</h2>
          <p className="text-center text-sm font-medium text-blue-700">{c.designation}</p>
          {c.department && <p className="text-center text-xs text-slate-500">{c.department}</p>}
          <div className="mt-3 rounded-lg bg-slate-900 px-4 py-1.5 font-mono text-sm font-semibold tracking-[0.2em] text-white">{c.code}</div>
        </div>
        <div className="mt-4 px-5 pb-4">
          <Row label="Joined" value={fmt(c.joined)} />
          <Row label="Blood group" value={c.blood} />
          <Row label="Date of birth" value={fmt(c.dob)} />
          <Row label="Phone" value={c.phone} />
          <Row label="Emergency" value={c.emergency} />
        </div>
        <div className="flex items-center justify-between bg-slate-50 px-5 py-2.5 text-[10px] text-slate-500">
          <span className="truncate">{c.email}</span>
          <span className="shrink-0 font-semibold text-blue-700">thevividview.in</span>
        </div>
      </div>
      <div className="w-full max-w-[340px] space-y-3 text-center text-sm text-muted-foreground lg:max-w-sm lg:text-left print:hidden">
        <p>This card is made from your HR record. Ask HR if anything on it is wrong.</p>
        <p>Your photo comes from your profile picture in the My profile tab.</p>
        <button type="button" onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">
          <FontAwesomeIcon icon={faPrint} /> Print or save as PDF
        </button>
      </div>
      <style>{`@media print { body * { visibility: hidden; } #vv-id-card, #vv-id-card * { visibility: visible; } #vv-id-card { position: fixed; left: 24px; top: 24px; } }`}</style>
    </div>
  );
}
