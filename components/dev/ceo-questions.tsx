"use client";

import { useCallback, useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCopy, faPlus, faSpinner, faTrash, faXmark } from "@fortawesome/free-solid-svg-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { Question } from "@/lib/dev/questions";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const STATUS: Record<Question["status"], string> = { open: "Waiting for the CEO", answered: "Answered", closed: "Closed" };

async function call(body: Record<string, unknown>) {
  const r = await fetch("/api/dev/questions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Could not save");
  return j;
}

/** Ask the CEO questions; answers come back here. The HRMS tab itself is switched on in Features ("Questions for the CEO"). */
/** Every question with its answer, ready to paste to the developer. */
function copyAnswers(list: Question[]) {
  const out = list.map((q) => ({
    question: q.question, status: q.status, answer: q.answer, note: q.note,
    answered_by: q.answered_by_name ?? null, answered_at: q.answered_at, asked_at: q.created_at,
  }));
  navigator.clipboard.writeText(JSON.stringify(out, null, 2))
    .then(() => toast.success("Answers copied"))
    .catch(() => toast.error("Could not copy"));
}

export function CeoQuestions() {
  const [list, setList] = useState<Question[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [details, setDetails] = useState("");
  const [kind, setKind] = useState<"choice" | "text">("choice");
  const [options, setOptions] = useState<string[]>(["", ""]);
  const [other, setOther] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => fetch("/api/dev/questions").then(async (r) => {
    const j = await r.json().catch(() => ({}));
    if (r.ok) { setList(j.questions); setError(null); } else setError(j.error ?? "Could not load questions");
  }).catch(() => setError("Could not load questions")), []);
  useEffect(() => {
    load();
    window.addEventListener("vv:notification", load);
    return () => window.removeEventListener("vv:notification", load);
  }, [load]);

  async function ask() {
    setBusy(true);
    try {
      await call({ action: "ask", question, details, kind, options, allow_other: other });
      toast.success("Question sent");
      setQuestion(""); setDetails(""); setOptions(["", ""]); setKind("choice"); setOther(true);
      load();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  async function act(id: string, action: "close" | "reopen" | "delete") {
    if (action === "delete" && !window.confirm("Delete this question and its answer?")) return;
    try { await call({ action, id }); load(); } catch (e) { toast.error((e as Error).message); }
  }

  if (error) return <p className="py-16 text-center text-sm text-muted-foreground">{error}</p>;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        The CEO sees these in HRMS, under Questions, and answers by picking an option or typing. Turn the tab on or off in Features, under &quot;Questions for the CEO&quot;.
      </p>

      <div className="space-y-3 rounded-lg border bg-card p-4">
        <p className="font-medium">Ask a question</p>
        <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="The question, in one line" maxLength={500} aria-label="Question" />
        <Textarea value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Background, if it helps (optional)" rows={2} maxLength={4000} aria-label="Details" />
        <div className="flex gap-2 text-sm">
          {(["choice", "text"] as const).map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)}
              className={cn("rounded-md border px-3 py-1.5", kind === k ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted")}>
              {k === "choice" ? "Options to pick" : "Written answer"}
            </button>
          ))}
        </div>
        {kind === "choice" && (
          <div className="space-y-2">
            {options.map((o, i) => (
              <div key={i} className="flex gap-2">
                <Input value={o} onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Option ${i + 1}`} maxLength={200} aria-label={`Option ${i + 1}`} />
                {options.length > 2 && (
                  <Button type="button" variant="ghost" size="icon" aria-label="Remove option" onClick={() => setOptions(options.filter((_, j) => j !== i))}>
                    <FontAwesomeIcon icon={faXmark} className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {options.length < 8 && (
                <Button type="button" variant="outline" size="sm" onClick={() => setOptions([...options, ""])}><FontAwesomeIcon icon={faPlus} className="mr-1.5 h-3 w-3" />Add option</Button>
              )}
              <label className="flex items-center gap-2 text-sm text-muted-foreground"><Switch checked={other} onCheckedChange={setOther} aria-label="Allow another answer" />Let the CEO write another answer</label>
            </div>
          </div>
        )}
        <div className="flex justify-end">
          <Button size="sm" onClick={ask} disabled={busy || question.trim().length < 3}>{busy ? "Sending…" : "Send to the CEO"}</Button>
        </div>
      </div>

      {!!list?.length && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">{list.filter((q) => q.status === "answered").length} of {list.length} answered</p>
          <Button size="sm" variant="outline" onClick={() => copyAnswers(list)}>
            <FontAwesomeIcon icon={faCopy} className="mr-1.5 h-3.5 w-3.5" />Copy answers as JSON
          </Button>
        </div>
      )}
      {!list ? (
        <div className="py-12 text-center text-muted-foreground"><FontAwesomeIcon icon={faSpinner} spin className="h-5 w-5" /></div>
      ) : list.length === 0 ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">No questions yet.</p>
      ) : list.map((q) => (
        <div key={q.id} className="rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-medium">{q.question}</p>
              {q.details && <p className="mt-0.5 text-sm text-muted-foreground">{q.details}</p>}
              {q.kind === "choice" && <p className="mt-1 text-xs text-muted-foreground">Options: {q.options.join(" · ")}{q.allow_other ? " · or another answer" : ""}</p>}
            </div>
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium",
              q.status === "answered" ? "bg-emerald-100 text-emerald-700" : q.status === "open" ? "bg-amber-100 text-amber-700" : "bg-muted text-muted-foreground")}>{STATUS[q.status]}</span>
          </div>
          {q.answer && (
            <div className="mt-3 rounded-md bg-emerald-50 p-3 text-sm dark:bg-emerald-900/20">
              <p><span className="font-medium">{q.answered_by_name ?? "CEO"}:</span> {q.answer}</p>
              {q.note && <p className="mt-1 text-muted-foreground">{q.note}</p>}
              {q.answered_at && <p className="mt-1 text-xs text-muted-foreground">{when(q.answered_at)}</p>}
            </div>
          )}
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            {q.status !== "closed" && <Button size="sm" variant="outline" onClick={() => act(q.id, "close")}>{q.status === "answered" ? "Resolved, close it" : "Close"}</Button>}
            {q.status !== "open" && <Button size="sm" variant="outline" onClick={() => act(q.id, "reopen")}>Ask again</Button>}
            <Button size="sm" variant="ghost" className="text-red-600" onClick={() => act(q.id, "delete")} aria-label="Delete question"><FontAwesomeIcon icon={faTrash} className="h-3.5 w-3.5" /></Button>
          </div>
        </div>
      ))}
    </div>
  );
}
