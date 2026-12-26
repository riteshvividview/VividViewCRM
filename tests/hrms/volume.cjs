const esbuild = require("esbuild"),
  assert = require("node:assert/strict"),
  path = require("path");
(async () => {
  const result = await esbuild.build({
    stdin: {
      contents:
        'export * from "./app/api/hrms/payroll/_lib/engine"; export {runAttendanceProcessing} from "./app/api/hrms/attendance/_lib/automation";',
      resolveDir: process.cwd(),
    },
    platform: "node",
    bundle: true,
    write: false,
    plugins: [
      {
        name: "offline",
        setup(b) {
          b.onResolve({ filter: /^(next\/headers|@supabase\/|@\/lib\/auth\/fast)/ }, (a) => ({
            path: a.path,
            namespace: "empty",
          }));
          b.onLoad({ filter: /.*/, namespace: "empty" }, () => ({ contents: "module.exports={};" }));
        },
      },
    ],
  });
  const mod = { exports: {} };
  new Function("module", "require", result.outputFiles[0].text)(mod, require);
  const { previewRun } = mod.exports;
  const { runAttendanceProcessing } = mod.exports;
  const people = Array.from({ length: 120 }, (_, i) => ({
    id: "worker" + String(i).padStart(3, "0"),
    status: "active",
    full_name: "Example " + i,
    employee_code: "ZZ" + i,
    bank_account_number: "test",
    date_of_joining: "2020-01-01",
    salary_ctc: 360000,
  }));
  const dates = Array.from({ length: 30 }, (_, i) =>
    new Date(Date.UTC(2024, 10, 26 + i)).toISOString().slice(0, 10),
  );
  const shift = {
    id: "S",
    is_flexible: true,
    working_days: [0, 1, 2, 3, 4, 5, 6],
    half_day_threshold_minutes: 200,
    full_day_threshold_minutes: 400,
    overtime_threshold_minutes: 540,
  };
  const records = {
    hr_employees: people,
    hr_attendance: [],
    hr_attendance_breaks: [],
    hr_leave_applications: [],
    hr_wfh_requests: [],
    hr_expense_claims: [],
    hr_shifts: [shift],
  };
  for (const { id: employee_id } of people)
    dates.forEach((date, d) => {
      const id = employee_id + date,
        remote = d >= 10 && d < 20;
      const entry = {
        id,
        date,
        employee_id,
        status: "present",
        check_in: date + "T09:00:00+05:30",
        check_out: date + "T18:00:00+05:30",
        work_mode: remote ? "work_from_home" : "office",
      };
      if (d < 10) {
        records.hr_leave_applications.push({
          employee_id,
          id,
          from_date: date,
          to_date: date,
          hr_leave_types: { is_paid: d !== 9 },
          status: "approved",
        });
        records.hr_expense_claims.push({ id, employee_id, amount: 1, status: "approved" });
        Object.assign(entry, { status: "on_leave", check_in: null, check_out: null });
      } else {
        if (remote)
          records.hr_wfh_requests.push({
            id,
            employee_id,
            from_date: date,
            to_date: date,
            status: "approved",
            cut_percent: 10,
          });
        records.hr_attendance_breaks.push({
          id,
          attendance_id: id,
          break_start: date + "T12:00:00+05:30",
          break_end: date + "T12:30:00+05:30",
        });
      }
      records.hr_attendance.push(entry);
    });
  const updated = new Map(),
    pages = new Set();
  let fail = false;
  const db = {
    from(t) {
      let single = false,
        start = 0,
        limit = 1000,
        patch = null,
        key,
        fields,
        ids;
      const q = new Proxy(
        {},
        {
          get(_, k) {
            if (k === "then")
              return (ok) => {
                if (patch) {
                  assert.equal(t, "hr_attendance");
                  updated.set(key, patch);
                  return ok({ error: null });
                }
                if (t === "hr_payroll_settings")
                  return ok({
                    data: {
                      cycle_start_day: 26,
                      pf_enabled: false,
                      esi_enabled: false,
                      pt_enabled: false,
                      tds_enabled: false,
                      wfh_cut_percent: 20,
                    },
                  });
                if (fail && t === "hr_attendance" && start === 1000)
                  return ok({ error: { message: "missing page" } });
                let list = records[t] ?? [];
                if (t === "hr_attendance_breaks") list = list.filter((r) => ids.has(r.attendance_id));
                if (fields === "employee_id") list = [];
                if (t === "hr_attendance" && list.length) pages.add(start);
                return ok({ data: single ? (list[0] ?? null) : list.slice(start, start + limit), error: null });
              };
            return (...a) => {
              if (k === "range") {
                start = a[0];
                limit = Math.min(1000, a[1] - start + 1);
              }
              if (k === "maybeSingle") single = true;
              if (k === "update") patch = a[0];
              if (k === "eq" && a[0] === "id") key = a[1];
              if (k === "in" && a[0] === "attendance_id") {
                assert(a[1].length <= 100);
                ids = new Set(a[1]);
              }
              if (k === "select") fields = a[0];
              if (k === "insert") assert.equal(t, "hr_audit_logs");
              return q;
            };
          },
        },
      );
      return q;
    },
  };
  const cycle = { id: "zz", year: 2024, month: 12 };
  const preview = () =>
    previewRun(db, "test", cycle, {
      attendance: true,
      unpaid: true,
      wfh: true,
      from: dates[0],
      adjustments: {},
      gaps: {},
    });
  const automate = await runAttendanceProcessing(db, "test", dates[0], dates.at(-1), "manager");
  assert.equal(updated.size, 2400);
  assert.equal(automate.records_updated, 2400);
  for (const r of records.hr_attendance)
    if (updated.has(r.id)) {
      Object.assign(r, updated.get(r.id));
      assert.equal(r.work_minutes, 510);
    }
  pages.clear();
  const { plan, review } = await preview();
  assert.equal(pages.size, 8);
  assert.equal(plan.slips.length, 120);
  assert.equal(plan.expenses.length, 1200);
  for (const row of review.rows) assert.deepEqual(row.errors, []);
  for (const s of plan.slips) {
    assert.equal(s.days_lop, 1);
    assert.equal(s.wfh_cut, 1000);
    assert.equal(s.net_salary, 28010);
  }
  assert.equal(plan.net, 3361200);
  assert.equal((await preview()).review.token, review.token);
  records.hr_attendance.at(-1).status = "absent";
  const changed = await preview();
  assert.equal(changed.plan.net, 3360200);
  assert.notEqual(changed.review.token, review.token);
  fail = true;
  await assert.rejects(preview(), /missing page/);
  console.log(
    "PASS 120 employees, 3600 attendance days, 2400 breaks, 1200 each leave/WFH/expenses, 120 slips, total 3361200, last page change and failed page",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
