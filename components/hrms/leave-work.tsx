"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CalendarClock, ChevronDown, ExternalLink, ListChecks, Loader2, MessageSquare, Send } from "lucide-react";
import { toast } from "sonner";
import { AutoTextarea } from "@/components/shared/auto-textarea";
import { cn } from "@/lib/utils";

type Urgency = "overdue" | "during" | "before" | "later";
interface WorkTask { id: string; title: string; status: string; status_label: string; priority: string; due_date: string | null; on_hold: boolean; key: string | null; brand: string | null; urgency: Urgency }
interface Reply { id: string; body: string; created_at: string; author_name: string; mine: boolean }
interface Work {
  tasks: WorkTask[]; replies: Reply[]; replies_ready: boolean; can_reply: boolean;
  summary: { total: number; overdue: number; during: number; before: number; urgent: number; in_review: number };
}

const URGENCY: Record<Urgency, { label: string; cls: string }> = {
  overdue: { label: "Overdue", cls: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300" },
  during: { label: "Due during leave", cls: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300" },
  before: { label: "Due before leave", cls: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300" },
  later: { label: "Later", cls: "bg-muted text-muted-foreground" },
};
const PRIORITY: Record<string, string> = { urgent: "Urgent", high: "High", medium: "Medium", low: "Low" };
const QUICK = [
  "Please finish your pending tasks first, then I will approve this leave.",
  "Hand over your tasks to a teammate before you go, then I will approve it.",
  "Approved once the overdue tasks are done.",
];

const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const fmtTime = (t: string) => new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/**
 * Under a leave request: the applicant's unfinished tasks (how urgent they are for these
 * dates) and a reply thread between the applicant and whoever decides the leave.
 */
export function LeaveWork({ leaveId, mine, startOpen }: { leaveId: string; mine?: boolean; startOpen?: boolean }) {
  const [work, setWork] = useState<Work | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(!!startOpen);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/hrms/leaves/${leaveId}/work`);
    if (!res.ok) { setFailed(true); return; }
    setWork(await res.json());
  }, [leaveId]);
  useEffect(() => { load(); }, [load]);

  async function send(body = text) {
    if (!body.trim() || sending) return;
    setSending(true);
    const res = await fetch(`/api/hrms/leaves/${leaveId}/work`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) });
    const json = await res.json().catch(() => ({}));
    setSending(false);
    if (!res.ok) { toast.error(json.error ?? "Could not send the reply"); return; }
    setWork((w) => (w ? { ...w, replies: [...w.replies, json.reply] } : w));
    setText("");
    toast.success(mine ? "Reply sent" : "Reply sent to the employee");
  }

  if (failed) return null;
  if (!work) return <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Checking their tasks…</p>;
  const s = work.summary;

  return (
    <div className="mt-3 w-full rounded-lg border border-border bg-muted/30">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex min-h-0 w-full flex-wrap items-center gap-2 px-3 py-2 text-left">
        <ListChecks className="h-4 w-4 text-primary" />
        <span className="text-sm font-medium">{s.total === 0 ? "No pending tasks" : `${s.total} pending task${s.total === 1 ? "" : "s"}`}</span>
        {s.overdue > 0 && <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", URGENCY.overdue.cls)}>{s.overdue} overdue</span>}
        {s.during > 0 && <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", URGENCY.during.cls)}>{s.during} due during leave</span>}
        {s.urgent > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-600 dark:bg-red-900/20 dark:text-red-300">{s.urgent} high priority</span>}
        {work.replies.length > 0 && <span className="flex items-center gap-1 text-[11px] text-muted-foreground"><MessageSquare className="h-3 w-3" />{work.replies.length}</span>}
        <ChevronDown className={cn("ml-auto h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="space-y-3 border-t border-border px-3 py-3">
          {work.tasks.length > 0 && (
            <ul className="space-y-1.5">
              {work.tasks.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-2 rounded-md bg-background px-2.5 py-2 text-sm shadow-sm">
                  <a href={`/dashboard/actions/tasks?task=${t.id}`} target="_blank" rel="noreferrer" title={t.title}
                    className="flex min-h-0 min-w-0 basis-full items-center gap-2 font-medium hover:underline sm:flex-1 sm:basis-0">
                    {t.key && <span className="shrink-0 rounded bg-primary/10 px-1.5 text-[11px] font-medium text-primary">{t.key}</span>}
                    <span className="truncate">{t.title}</span>
                  </a>
                  {t.brand && <span className="text-[11px] text-muted-foreground">{t.brand}</span>}
                  <span className="text-[11px] text-muted-foreground">{t.status_label}{t.on_hold ? " · on hold" : ""}</span>
                  {PRIORITY[t.priority] && <span className={cn("text-[11px] font-medium", t.priority === "urgent" || t.priority === "high" ? "text-red-600 dark:text-red-400" : "text-muted-foreground")}>{PRIORITY[t.priority]}</span>}
                  <span className="flex items-center gap-1 text-[11px] text-muted-foreground"><CalendarClock className="h-3 w-3" />{t.due_date ? fmtDay(t.due_date) : "No deadline"}</span>
                  {t.urgency !== "later" && <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", URGENCY[t.urgency].cls)}>{URGENCY[t.urgency].label}</span>}
                  <a href={`/dashboard/actions/tasks?task=${t.id}`} target="_blank" rel="noreferrer" title="Open task" className="min-h-0 text-muted-foreground hover:text-foreground"><ExternalLink className="h-3.5 w-3.5" /></a>
                </li>
              ))}
            </ul>
          )}
          {s.overdue > 0 && !mine && (
            <p className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400"><AlertTriangle className="h-3.5 w-3.5" />Some work is already late. You can ask them to finish it first.</p>
          )}

          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Replies</p>
            {work.replies.length === 0 && <p className="mb-2 text-xs text-muted-foreground">{mine ? "No reply yet." : "No replies yet. Your reply goes straight to the employee."}</p>}
            <div className="space-y-1.5">
              {work.replies.map((r) => (
                <div key={r.id} className={cn("max-w-[85%] rounded-lg px-3 py-2 text-sm", r.mine ? "ml-auto bg-primary/10" : "bg-background shadow-sm")}>
                  <p className="whitespace-pre-wrap break-words">{r.body}</p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">{r.mine ? "You" : r.author_name} · {fmtTime(r.created_at)}</p>
                </div>
              ))}
            </div>
            {!work.replies_ready ? (
              <p className="mt-2 text-xs text-muted-foreground">Replies switch on after the database update is run.</p>
            ) : (
              <>
                {!mine && work.replies.length === 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {QUICK.map((q) => (
                      <button key={q} type="button" onClick={() => setText(q)} className="min-h-0 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary hover:text-primary">{q}</button>
                    ))}
                  </div>
                )}
                <div className="mt-2 flex items-end gap-2">
                  <AutoTextarea rows={1} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                    placeholder={mine ? "Reply to your manager…" : "Write a reply to the employee…"}
                    className="block min-h-[36px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" />
                  <button type="button" onClick={() => send()} disabled={!text.trim() || sending} aria-label="Send reply"
                    className="flex h-9 min-h-0 w-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground disabled:opacity-40">
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
