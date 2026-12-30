"use client";
import { SortSelect } from "@/components/shared/sort-select";
import { sortPeople, type SortKey } from "@/lib/sort-people";
import { AttendanceFix } from "@/components/hrms/attendance-fix";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { defaultPayOptions, type PayOptions } from "@/lib/hrms/pay-review";
import { profileLink } from "./employee-scope";
import { fmtINR } from "./resource-manager";
import type { previewRun } from "@/app/api/hrms/payroll/_lib/engine";

type Review = Awaited<ReturnType<typeof previewRun>>["review"];
type Run = {
  id: string;
  month: number;
  year: number;
  processed_at: string | null;
  review_plan?: { options: PayOptions };
};

export function PayrollReview({ run, close, saved }: { run: Run; close: () => void; saved: () => Promise<void> }) {
  const [options, setOptions] = useState(run.review_plan?.options ?? defaultPayOptions);
  const [review, setReview] = useState<Review>();
  // Late and half days the CEO or HR excused in this cycle, with the reason, by person.
  const [excused, setExcused] = useState<Record<string, { date: string; excused_from: string | null; regularization_reason: string | null }[]>>({});
  useEffect(() => {
    const c = review?.cycle;
    if (!c?.from || !c?.to) return;
    fetch(`/api/hrms/attendance/reason?excused=1&from=${c.from}&to=${c.to}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((j) => {
        const by: typeof excused = {};
        for (const it of j.items ?? []) (by[it.employee_id] ??= []).push(it);
        setExcused(by);
      })
      .catch(() => {});
  }, [review?.cycle?.from, review?.cycle?.to]);
  const [sort, setSort] = useState<SortKey>("id_asc");
  const [bulk, setBulk] = useState({ from: "", to: "", reason: "", ids: [] as string[] });
  const affected = (review?.rows ?? [])
    .filter((r) => bulk.ids.includes(r.id) && !r.excluded)
    .flatMap((r) =>
      (r.attendance?.unresolved ?? [])
        .filter((d) => d >= bulk.from && d <= bulk.to)
        .map((date) => ({
          id: r.id,
          date,
          rate: r.dailyGross * (r.attendance.halfMissing?.includes(date) ? 0.5 : 1),
        })),
    );
  const impact = affected.reduce((n, d) => n + d.rate, 0);
  function applyPaid() {
    if (
      dirty ||
      !affected.length ||
      !bulk.reason.trim() ||
      !window.confirm(
        "Pay " + affected.length + " unverified workdays? Review the recalculated draft before saving.",
      )
    )
      return;
    const gaps = { ...options.gaps };
    for (const { id, date } of affected)
      gaps[id] = { ...gaps[id], [date]: { decision: "paid", reason: bulk.reason.trim() } };
    change({ gaps });
    setBulk({ from: "", to: "", reason: "", ids: [] });
  }
  const [dirty, setDirty] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function change(patch: Partial<PayOptions>) {
    setOptions({ ...options, ...patch });
    setDirty(true);
    setError("");
  }
  async function submit(process: boolean) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/hrms/payroll/runs/" + run.id, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: process ? "process" : "preview",
          options,
          token: review?.token,
          revision: run.processed_at,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (process) {
        toast.success("Draft payslips saved");
        close();
        await saved();
      } else {
        setReview(json);
        setDirty(false);
        setConfirmed(false);
      }
    } catch (e) {
      setError((e as Error).message);
      setDirty(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>
            Payroll review · {run.month}/{run.year}
          </DialogTitle>
        </DialogHeader>
        <fieldset disabled={busy} className="space-y-4 min-w-0 text-sm">
          <div className="flex flex-wrap items-center gap-4">
            {(["attendance", "unpaid", "wfh"] as const).map((key, i) => (
              <label key={key} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={options[key]}
                  onChange={(e) => change({ [key]: e.target.checked })}
                />{" "}
                {["Absence and short days", "Unpaid leave", "WFH cuts"][i]}
              </label>
            ))}
            <label>
              Review missing days from{" "}
              <input
                type="date"
                className="rounded border p-1"
                value={options.from}
                onChange={(e) => change({ from: e.target.value })}
              />
            </label>
          </div>
          <p className="text-muted-foreground">
            Blank reviews the full cycle. Earlier missing days carry no absence deduction. Recorded absences, short
            days, unpaid leave and WFH remain in scope for the full cycle when enabled.
          </p>
          {review && (
            <>
              <div className="font-medium">
                {review.cycle.from} to {review.cycle.to} · {review.rows.filter((r) => !r.excluded).length} included
                · {review.rows.filter((r) => r.excluded).length} excluded · Net {fmtINR(review.net)}{" "}
                {dirty && " · Refresh required"}
              </div>
              {!!review.omitted?.length && (
                <details>
                  <summary>{review.omitted.length} outside payroll · freelancers or outside the cycle</summary>
                  {review.omitted.map((x) => (
                    <p key={x.id}>
                      <a className="underline" target="_blank" rel="noreferrer" href={profileLink(x.id, "exit")}>
                        {x.name}
                      </a>{" "}
                      · {x.reason}
                    </p>
                  ))}
                </details>
              )}
              {options.attendance && review.rows.some((r) => !r.excluded && r.attendance?.unresolved.length) && (
                <details className="rounded border p-2">
                  <summary>Resolve multiple missing workdays as paid</summary>
                  <fieldset disabled={dirty} className="grid gap-2 pt-2">
                    <div className="flex gap-3 flex-wrap">
                      {(["from", "to"] as const).map((k) => (
                        <label key={k}>
                          Range {k}{" "}
                          <input
                            type="date"
                            min={options.from || review.cycle.from}
                            max={review.cycle.to}
                            value={bulk[k]}
                            onChange={(e) => setBulk({ ...bulk, [k]: e.target.value })}
                          />
                        </label>
                      ))}
                    </div>
                    <div className="flex gap-3 flex-wrap">
                      {review.rows
                        .filter((r) => !r.excluded && r.attendance?.unresolved.length)
                        .map((r) => (
                          <label className="flex items-center gap-2" key={r.id}>
                            <input
                              type="checkbox"
                              checked={bulk.ids.includes(r.id)}
                              onChange={(e) =>
                                setBulk({
                                  ...bulk,
                                  ids: e.target.checked ? [...bulk.ids, r.id] : bulk.ids.filter((v) => v !== r.id),
                                })
                              }
                            />{" "}
                            {r.name} (
                            {r.attendance.unresolved.filter((d) => d >= bulk.from && d <= bulk.to).length})
                          </label>
                        ))}
                    </div>
                    <input
                      className="p-2 border rounded"
                      aria-label="Bulk payment reason"
                      value={bulk.reason}
                      placeholder="Why should these missing days be paid?"
                      maxLength={500}
                      onChange={(e) => setBulk({ ...bulk, reason: e.target.value })}
                    />
                    <p>
                      {affected.length} unresolved {affected.length === 1 ? "day" : "days"} · estimated gross
                      difference if paid instead of absent {fmtINR(impact)}. Existing attendance and decisions stay
                      unchanged.
                    </p>
                    <Button disabled={!bulk.reason.trim() || !affected.length} onClick={applyPaid}>
                      Apply paid days to review
                    </Button>
                  </fieldset>
                  {dirty && <p>Check payroll again to update missing days.</p>}
                </details>
              )}
              {review.open && (
                <p>Approval opens on the last day of the cycle. Refresh the draft after attendance is complete.</p>
              )}
              <p>
                Use adjustments only for documented after-tax corrections. Negative amounts reduce take-home pay.
              </p>
              <div className="flex justify-end">
                <SortSelect value={sort} onChange={setSort} keys={["id_asc", "id_desc", "name_asc", "name_desc"]} className="w-[170px] h-9" />
              </div>
              <div className="max-h-[43vh] overflow-auto divide-y">
                {sortPeople(review.rows, sort, { code: (r) => r.code, name: (r) => r.name }).map((r) => {
                  const item = options.adjustments[r.id];
                  const excluded = Object.hasOwn(options.exclusions ?? {}, r.id);
                  const coverage = r.attendance;
                  function exclude(reason?: string) {
                    const exclusions = { ...options.exclusions };
                    const adjustments = { ...options.adjustments };
                    if (reason === undefined) delete exclusions[r.id];
                    else {
                      exclusions[r.id] = reason;
                      delete adjustments[r.id];
                    }
                    change({ exclusions, adjustments });
                  }
                  function resolve(date: string, decision: string, reason = "") {
                    const entries = { ...options.gaps?.[r.id] };
                    if (decision === "paid" || decision === "absent") entries[date] = { decision, reason };
                    else delete entries[date];
                    change({ gaps: { ...options.gaps, [r.id]: entries } });
                  }
                  function adjust(amount: number, reason: string) {
                    const adjustments = { ...options.adjustments };
                    if (!amount && !reason) delete adjustments[r.id];
                    else adjustments[r.id] = { amount, reason };
                    change({ adjustments });
                  }
                  return (
                    <div key={r.id} className="grid gap-2 py-3 sm:grid-cols-[1fr_auto]">
                      <div>
                        <a
                          className="font-medium underline"
                          href={"/dashboard/hrms/employees/" + r.id}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {r.name}
                        </a>{" "}
                        · {excluded ? "Excluded" : fmtINR(r.net)}
                        <label className="flex gap-2 items-center mt-2">
                          <input
                            type="checkbox"
                            checked={excluded}
                            onChange={(ev) => exclude(ev.target.checked ? "" : undefined)}
                          />
                          Exclude from this cycle
                        </label>
                        {excluded && (
                          <input
                            className="border p-2 rounded w-full"
                            aria-label={"Exclusion reason for " + r.name}
                            maxLength={500}
                            value={options.exclusions?.[r.id] ?? ""}
                            placeholder="Required reason for exclusion"
                            onChange={(ev) => exclude(ev.target.value)}
                          />
                        )}
                        {!excluded && r.inactive && (
                          <label className="block text-amber-700">
                            Inactive without an exit date · verify employment or exclude
                            <input
                              className="w-full border rounded p-2"
                              placeholder="Why should this employee be included?"
                              value={options.inactiveReviews?.[r.id] ?? ""}
                              onChange={(ev) =>
                                change({
                                  inactiveReviews: { ...options.inactiveReviews, [r.id]: ev.target.value },
                                })
                              }
                            />
                          </label>
                        )}
                        {!excluded &&
                          r.service?.map((period) => {
                            const entry = options.service?.[period.id];
                            const current = entry?.stamp === period.stamp ? entry : undefined;
                            return (
                              <div key={period.id} className="my-2 space-y-2 border rounded p-2">
                                <a
                                  className="underline"
                                  href={profileLink(r.id, "exit")}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Prior service {period.from} to {period.to} · settlement {fmtINR(period.amount)}
                                </a>
                                <p>
                                  Including these days uses current salary and attendance terms. Check that the
                                  settlement did not already pay them. For partial payment or different terms,
                                  exclude and reconcile separately.
                                </p>
                                <select
                                  className="w-full border rounded p-2 bg-background"
                                  aria-label={"Prior salary " + period.from}
                                  value={current?.decision ?? ""}
                                  onChange={(ev) => {
                                    const service = { ...options.service };
                                    if (!ev.target.value) delete service[period.id];
                                    else
                                      service[period.id] = {
                                        stamp: period.stamp,
                                        decision: ev.target.value === "include" ? "include" : "settled",
                                        reason: "",
                                      };
                                    change({ service });
                                  }}
                                >
                                  <option value="">Review prior salary</option>
                                  <option value="settled">Fully paid in settlement</option>
                                  <option value="include">Unpaid · same salary and attendance rules</option>
                                </select>
                                {current && (
                                  <input
                                    className="w-full border rounded p-2"
                                    placeholder="Required settlement or verification reference"
                                    value={current.reason}
                                    onChange={(e) =>
                                      change({
                                        service: {
                                          ...options.service,
                                          [period.id]: { ...current, reason: e.target.value },
                                        },
                                      })
                                    }
                                  />
                                )}
                              </div>
                            );
                          })}
                        {!excluded && coverage && !r.noTimings && (
                          <div className="my-2">
                            <p>
                              {coverage.accounted} of {coverage.expected} scheduled days accounted for ·{" "}
                              {coverage.outside} unrecorded before cutoff
                            </p>
                            {coverage.short.length > 0 && (
                              <p>Recorded absence or short day · {coverage.short.join(", ")}</p>
                            )}
                            {coverage.unpaid.length > 0 && <p>Unpaid leave · {coverage.unpaid.join(", ")}</p>}
                            {options.attendance && coverage.missing.length > 0 && (
                              <details className="my-2">
                                <summary className="cursor-pointer text-purple-700">
                                  {coverage.unresolved.length} unresolved · Review {coverage.missing.length}{" "}
                                  missing workdays
                                </summary>
                                <a
                                  target="_blank"
                                  rel="noreferrer"
                                  className="underline"
                                  href={profileLink(r.id, "attendance")}
                                >
                                  Check attendance
                                </a>
                                {coverage.missing.map((date) => {
                                  const entry = options.gaps?.[r.id]?.[date];
                                  return (
                                    <div className="flex gap-2 flex-wrap items-center my-1" key={date}>
                                      {date}
                                      {coverage.halfMissing?.includes(date) && " · remaining half day"}
                                      <select
                                        aria-label={r.name + " " + date}
                                        className="p-1 rounded border bg-background"
                                        value={entry?.decision ?? ""}
                                        onChange={(ev) => resolve(date, ev.target.value)}
                                      >
                                        <option value="">Unresolved</option>
                                        <option value="absent">Confirmed absence</option>
                                        <option value="paid">
                                          {coverage.halfMissing?.includes(date)
                                            ? "Pay remaining half"
                                            : "Pay this day"}
                                        </option>
                                      </select>
                                      {entry?.decision === "paid" && (
                                        <input
                                          className="p-1 border rounded"
                                          aria-label={"Reason for " + date}
                                          value={entry.reason}
                                          placeholder="Why is this day paid?"
                                          onChange={(ev) => resolve(date, "paid", ev.target.value)}
                                        />
                                      )}
                                    </div>
                                  );
                                })}
                              </details>
                            )}
                          </div>
                        )}
                        {!excluded && r.issueKey && (
                          <div className="text-amber-700 my-2">
                            <a
                              href={profileLink(r.id, "wfh")}
                              target="_blank"
                              rel="noreferrer"
                              className="underline"
                            >
                              {r.issueKey}
                            </a>
                            <label className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={options.wfhReviews?.[r.id] === r.issueKey}
                                onChange={(ev) =>
                                  change({
                                    wfhReviews: {
                                      ...options.wfhReviews,
                                      [r.id]: ev.target.checked ? r.issueKey : "",
                                    },
                                  })
                                }
                              />
                              I checked these WFH dates and cuts
                            </label>
                          </div>
                        )}
                        {!excluded && (
                          <p className="text-xs text-muted-foreground">
                            LOP {r.lop} days · WFH cut {fmtINR(r.wfh)} · EMI {fmtINR(r.emi)} · Expenses{" "}
                            {fmtINR(r.expenses)} · Leave payout {fmtINR(r.payout)}
                          </p>
                        )}
                        {!excused[r.id]?.length ? null : (
                          <div className="mt-1 rounded-md bg-emerald-50 px-2 py-1.5 text-xs text-emerald-900">
                            <p className="font-medium">Excused {excused[r.id].length} {excused[r.id].length === 1 ? "day" : "days"} (paid as present)</p>
                            <ul className="mt-0.5 space-y-0.5">
                              {excused[r.id].map((x) => (
                                <li key={x.date}>
                                  {new Date(x.date + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                                  {x.excused_from === "half_day" ? " · half day" : x.excused_from === "late" ? " · late" : ""}
                                  {" · "}{x.regularization_reason || "No reason written (excused before reasons were asked)"}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        <p className="text-amber-700">
                          {r.warnings.join(" · ")}
                          {r.hasLeaveConflicts && (
                            <>
                              {" "}
                              <a
                                className="underline"
                                href={profileLink(r.id, "leaves")}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Review leave
                              </a>
                              {" · "}
                              <a
                                className="underline"
                                href={profileLink(r.id, "attendance")}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Review attendance
                              </a>
                            </>
                          )}
                        </p>
                        {r.conflictDates?.map(date=><div key={date}><AttendanceFix employee={r.id} date={date} label={"Correct attendance · "+date} refresh={()=>{setDirty(true);void submit(false)}}/></div>)}
                        <p className="text-destructive">{r.errors.join(" · ")}</p>
                      </div>
                      {!excluded && (
                        <div className="flex gap-1 items-center">
                          <input
                            aria-label={"Adjustment for " + r.name}
                            className="border p-2 rounded w-24"
                            type="number"
                            step=".01"
                            placeholder="Amount"
                            value={item?.amount ?? ""}
                            onChange={(e) => adjust(Number(e.target.value), item?.reason ?? "")}
                          />
                          <input
                            aria-label={"Reason for " + r.name}
                            className="border p-2 rounded w-36"
                            placeholder="Reason"
                            value={item?.reason ?? ""}
                            onChange={(e) => adjust(item?.amount ?? 0, e.target.value)}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {review && !dirty && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />I
              checked the attendance dates, deductions and warnings for this cycle.
            </label>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => submit(false)}>
              {busy ? "Checking…" : "Check payroll"}
            </Button>
            <Button
              disabled={
                !confirmed ||
                dirty ||
                !review ||
                review.rows.every((r) => r.excluded) ||
                review.rows.some((r) => r.errors.length > 0)
              }
              onClick={() => {
                if (window.confirm("Save draft payslips using these settings and replace any previous draft?"))
                  submit(true);
              }}
            >
              Save draft
            </Button>
          </div>
        </fieldset>
      </DialogContent>
    </Dialog>
  );
}
