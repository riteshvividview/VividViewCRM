"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { profileLink } from "./employee-scope";
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });
const fmtINR = (n: number) => rupees.format(n);

type Payment = { amount: number; reference: string; at: string };
export type PaymentMap = Record<string, Payment>;
type Item = { employee_id: string; net_salary: number };
export function PayrollPayments({
  revision,
  items,
  people,
  paid,
  busy,
  submit,
}: {
  revision?: number;
  items: Item[];
  people: { id: string; name: string; code?: string }[];
  paid: PaymentMap;
  busy: boolean;
  submit: (ids: string[], ref: string, undo: boolean) => Promise<boolean>;
}) {
  const [reviewing, setReviewing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [undo, setUndo] = useState("");
  const [reference, setReference] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  useEffect(() => {
    setReviewing(false);
    setUndo("");
    setReference("");
    setSelected((ids) => ids.filter((id) => !paid[id]));
  }, [revision]);
  const remaining = items.filter((s) => !paid[s.employee_id]);
  const chosen = items.filter((s) =>
    undo ? s.employee_id === undo : !paid[s.employee_id] && selected.includes(s.employee_id),
  );
  const amount = (list: Item[]) => fmtINR(list.reduce((n, s) => n + Number(s.net_salary), 0));
  const name = (id: string) => people.find((p) => p.id === id)?.name || id;
  const code = (id: string) => people.find((p) => p.id === id)?.code ?? "";
  const visible = items
    .filter(
      ({ employee_id: id }) =>
        (filter === "all" || (filter === "paid") === !!paid[id]) &&
        (name(id) + " " + code(id)).toLowerCase().includes(search.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(!!paid[a.employee_id]) - Number(!!paid[b.employee_id]) ||
        name(a.employee_id).localeCompare(name(b.employee_id)),
    );
  const selectable = visible.filter((s) => !paid[s.employee_id]);
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-lg border p-3 text-sm">
      {!reviewing && !undo && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>
              {remaining.length} unpaid · {amount(remaining)}
            </strong>
            {!!selectable.length && !undo && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSelected([...new Set([...selected, ...selectable.map((i) => i.employee_id)])])}
              >
                {search.trim() ? "Select matching unpaid" : "Select all remaining"}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Input
              className="min-w-0"
              type="search"
              aria-label="Search payments"
              placeholder="Name or employee code"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="rounded-md border bg-background px-2"
              aria-label="Payment status"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">All</option>
              <option value="unpaid">Unpaid</option>
              <option value="paid">Paid</option>
            </select>
          </div>
          <div className="max-h-[38dvh] overflow-auto divide-y">
            {!visible.length && <p className="p-2">No matching payments</p>}
            {visible.map(({ employee_id: id, net_salary }) => (
              <div
                key={id}
                className={
                  "flex flex-wrap gap-2 p-2 items-center " +
                  (selected.includes(id) ? "bg-purple-100 dark:bg-purple-950" : "")
                }
              >
                {!paid[id] && !undo && (
                  <input
                    className="size-5 cursor-pointer accent-purple-700"
                    type="checkbox"
                    aria-label={"Select " + name(id)}
                    checked={selected.includes(id)}
                    onChange={(e) =>
                      setSelected(e.target.checked ? [...selected, id] : selected.filter((v) => v !== id))
                    }
                  />
                )}
                <a
                  href={profileLink(id, "payroll")}
                  target="_blank"
                  rel="noreferrer"
                  className="underline min-w-0 break-words"
                >
                  {name(id)} {code(id)}
                </a>
                <span>{fmtINR(net_salary)}</span>
                {paid[id] && (
                  <>
                    <span className="text-muted-foreground break-all">
                      Paid · {new Date(paid[id].at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })} ·{" "}
                      {paid[id].reference}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setUndo(id);
                        setSelected([]);
                        setReference("");
                      }}
                    >
                      Correct record
                    </Button>
                  </>
                )}
              </div>
            ))}
          </div>
          {!!remaining.length && (
            <>
              <strong aria-live="polite" className="block h-6 truncate tabular-nums">
                {chosen.length} selected · {amount(chosen)}
              </strong>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" disabled={!chosen.length} onClick={() => setSelected([])}>
                  Clear
                </Button>
                <Button size="sm" disabled={!chosen.length} onClick={() => setReviewing(true)}>
                  Review payments
                </Button>
              </div>
            </>
          )}
        </>
      )}
      {(reviewing || undo) && (
        <>
          <h3 className="font-semibold">{undo ? "Correct recorded payment" : "Verify cleared transfers"}</h3>
          <ul className="max-h-[35dvh] overflow-auto divide-y" aria-label="Selected employees">
            {chosen.map((s) => (
              <li className="flex justify-between gap-3 py-2" key={s.employee_id}>
                <span className="break-words min-w-0">
                  {name(s.employee_id)} {code(s.employee_id)}
                </span>
                <strong>{fmtINR(s.net_salary)}</strong>
              </li>
            ))}
          </ul>
          <p>
            {undo
              ? "Reopen " +
                name(undo) +
                " as unpaid only if recorded in error. Reference " +
                paid[undo]?.reference +
                " stays in the audit log."
              : "Confirm " + chosen.length + " cleared payments totalling " + amount(chosen) + "."}{" "}
            This does not move money or change EMIs.
          </p>
          <Input
            maxLength={200}
            value={reference}
            aria-label={undo ? "Reason for correction" : "Payment reference"}
            placeholder={undo ? "Reason for correction" : "Bank transfer reference"}
            onChange={(e) => setReference(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setReviewing(false);
                setUndo("");
                setReference("");
              }}
            >
              {undo ? "Cancel" : "Back"}
            </Button>
            <Button
              disabled={!reference.trim() || !chosen.length}
              onClick={async () => {
                if (
                  await submit(
                    chosen.map((s) => s.employee_id),
                    reference.trim(),
                    !!undo,
                  )
                ) {
                  setReviewing(false);
                  setSelected([]);
                  setUndo("");
                  setReference("");
                }
              }}
            >
              {undo ? "Reopen payment" : "Confirm payments"}
            </Button>
          </div>
        </>
      )}
    </fieldset>
  );
}
