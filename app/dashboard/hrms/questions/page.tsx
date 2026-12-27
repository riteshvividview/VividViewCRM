"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "@/components/shared/fa-icons";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { Question } from "@/lib/dev/questions";

const OTHER = "__other__";

function Ask({ q, onDone }: { q: Question; onDone: () => void }) {
  const editing = q.status === "answered";
  const known = q.answer && q.options.includes(q.answer);
  const [pick, setPick] = useState<string>(editing ? (known ? q.answer! : OTHER) : "");
  const [text, setText] = useState(editing && !known ? q.answer ?? "" : "");
  const [note, setNote] = useState(q.note ?? "");
  const [busy, setBusy] = useState(false);
  const answer = q.kind === "text" || pick === OTHER ? text.trim() : pick;

  async function send() {
    setBusy(true);
    const r = await fetch("/api/hrms/questions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: q.id, answer, note }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { toast.error(j.error ?? "Could not send"); return; }
    toast.success("Answer sent");
    onDone();
  }

  return (
    <div className="space-y-3">
      {q.kind === "choice" && (
        <div className="grid gap-2" role="radiogroup" aria-label={q.question}>
          {[...q.options, ...(q.allow_other ? [OTHER] : [])].map((o) => (
            <label key={o} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm transition-colors", pick === o ? "border-primary bg-primary/5" : "hover:bg-muted/50")}>
              <input type="radio" name={q.id} className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]" checked={pick === o} onChange={() => setPick(o)} />
              <span>{o === OTHER ? "Something else (write it below)" : o}</span>
            </label>
          ))}
        </div>
      )}
      {(q.kind === "text" || pick === OTHER) && (
        <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Your answer" rows={3} maxLength={4000} aria-label="Your answer" />
      )}
      <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything to add? (optional)" rows={2} maxLength={4000} aria-label="Note" />
      <div className="flex justify-end">
        <Button size="sm" onClick={send} disabled={busy || !answer}>{busy ? "Sending…" : editing ? "Change answer" : "Send answer"}</Button>
      </div>
    </div>
  );
}

/** Questions from the developer. Shown only to the people the developer switched the tab on for. */
export default function QuestionsPage() {
  const [list, setList] = useState<Question[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState<string | null>(null);

  const load = useCallback(() => fetch("/api/hrms/questions").then(async (r) => {
    const j = await r.json().catch(() => ({}));
    if (r.ok) { setList(j.questions); setError(null); } else setError(r.status === 404 ? "This page isn't available." : j.error ?? "Could not load questions");
  }).catch(() => setError("Could not load questions")), []);
  useEffect(() => {
    load();
    window.addEventListener("vv:notification", load);
    return () => window.removeEventListener("vv:notification", load);
  }, [load]);

  if (error) return <p className="py-16 text-center text-sm text-muted-foreground">{error}</p>;
  if (!list) return <div className="flex justify-center py-24"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  const open = list.filter((q) => q.status === "open");
  const done = list.filter((q) => q.status === "answered");
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Questions" subtitle={open.length ? `${open.length} waiting for your answer` : "You're all caught up"} />
      {open.length === 0 && done.length === 0 && <p className="rounded-xl border border-dashed py-12 text-center text-sm text-muted-foreground">No questions right now.</p>}
      {open.map((q) => (
        <section key={q.id} className="space-y-3 rounded-xl border bg-card p-5 shadow-sm">
          <div>
            <h2 className="font-semibold">{q.question}</h2>
            {q.details && <p className="mt-1 text-sm text-muted-foreground">{q.details}</p>}
          </div>
          <Ask q={q} onDone={load} />
        </section>
      ))}
      {done.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground">Answered</h2>
          {done.map((q) => (
            <section key={q.id} className="space-y-2 rounded-xl border bg-card p-4">
              <p className="font-medium">{q.question}</p>
              {changing === q.id ? <Ask q={q} onDone={() => { setChanging(null); load(); }} /> : (
                <>
                  <p className="text-sm"><span className="text-muted-foreground">Your answer:</span> {q.answer}</p>
                  {q.note && <p className="text-sm text-muted-foreground">{q.note}</p>}
                  <div className="flex justify-end"><Button size="sm" variant="outline" onClick={() => setChanging(q.id)}>Change answer</Button></div>
                </>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
