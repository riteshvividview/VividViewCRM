const esbuild = require("esbuild"),
  assert = require("node:assert/strict"),
  path = require("path");
(async () => {
  const result = await esbuild.build({
    stdin: {
      contents:
        'export * from "./app/api/hrms/payroll/_lib/engine"; export {markAttendanceOnLeave} from "./app/api/hrms/leaves/_lib";',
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
  const existing = new Map([["2026-12-23", "half_day"]]);
  const mock = {
    from(table) {
      assert.equal(table, "hr_attendance");
      return {
        upsert(rows, options) {
          assert.equal(options.onConflict, "employee_id,date");
          for (const row of rows)
            if (!existing.has(row.date) || !options.ignoreDuplicates) existing.set(row.date, row.status);
        },
      };
    },
  };
  await mod.exports.markAttendanceOnLeave(mock, "w", "a", ["2026-12-23", "2026-12-24"]);
  assert.deepEqual([...existing.values()], ["half_day", "on_leave"]);
  const RealDate = Date;
  global.Date = class TestDate extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : ["2026-12-25T12:00:00Z"]));
    }
  };
  const staff = {
    id: "a",
    status: "active",
    full_name: "Test",
    salary_ctc: 360000,
    bank_account_number: "test",
    date_of_joining: "2024-01-01",
  };
  const people = [
    staff,
    { ...staff, id: "b", time_type: "no_timings" },
    { ...staff, id: "c", employment_type: "freelancer" },
  ];
  const leaves = [
    {
      employee_id: "a",
      from_date: "2026-12-23",
      to_date: "2026-12-23",
      hr_leave_types: { is_paid: false },
    },
  ];
  const att = [{ employee_id: "a", date: "2026-12-24", status: "present", work_mode: "work_from_home" }];
  let archive = [];
  let claimTest = false,
    wfhStatus = "approved";
  const db = {
    from(table) {
      let field = "";
      const api = new Proxy(
        {},
        {
          get(_, name) {
            if (name === "then")
              return (resolve) => {
                let data = [];
                if (table === "hr_payroll_settings")
                  data = {
                    cycle_start_day: 26,
                    pf_enabled: false,
                    esi_enabled: false,
                    pt_enabled: false,
                    tds_enabled: false,
                    wfh_cut_percent: 20,
                  };
                if (table === "hr_exits") data = archive;
                if (table === "hr_shifts") data = null;
                if (table === "hr_employees") data = field.includes("salary_ctc") ? people : people.slice(0, 2);
                if (table === "hr_attendance" && field !== "employee_id") data = att;
                if (table === "hr_wfh_requests" && field !== "employee_id")
                  data = [
                    {
                      employee_id: "a",
                      from_date: "2026-12-24",
                      to_date: "2026-12-24",
                      status: wfhStatus,
                      cut_percent: 10,
                    },
                  ];
                if (table === "hr_leave_applications" && field !== "employee_id") data = leaves;
                if (claimTest && ["hr_expense_claims", "hr_loans", "hr_leave_payouts"].includes(table))
                  data = [{ id: table, employee_id: "a", amount: 10, emi_amount: 10, outstanding: 50 }];
                resolve({ data, error: null });
              };
            return (...args) => {
              if (name === "select") field = args[0];
              return api;
            };
          },
        },
      );
      return api;
    },
  };
  const options = {
    attendance: true,
    unpaid: true,
    wfh: true,
    from: "2026-12-24",
    adjustments: {},
    gaps: { a: { "2026-12-25": { decision: "absent", reason: "" } } },
  };
  const run = (o) => previewRun(db, "w", { year: 2026, month: 12, id: "run" }, { ...options, ...o });
  const first = await run({});
  assert.equal(first.plan.slips.length, 2);
  assert.equal(first.plan.slips[0].days_lop, 2);
  assert.equal(first.plan.slips[0].wfh_cut, 100);
  assert.equal(first.plan.slips[0].net_salary, 27900);
  assert.equal(first.plan.slips[1].net_salary, 30000);
  assert.equal((await run({ attendance: false })).plan.slips[0].net_salary, 28900);
  assert.equal((await run({ unpaid: false })).plan.slips[0].net_salary, 28900);
  assert.equal((await run({ wfh: false })).plan.slips[0].net_salary, 28000);
  assert.equal(
    (await run({ adjustments: { a: { amount: -500, reason: "Test" } } })).plan.slips[0].net_salary,
    27400,
  );
  await assert.rejects(run({ adjustments: { a: { amount: -500, reason: "" } } }));
  await assert.rejects(run({ from: "2026-11-25" }));
  assert.equal(first.review.token, (await run({})).review.token);
  assert.deepEqual((await run({ gaps: {} })).review.rows[0].attendance.unresolved, ["2026-12-25"]);
  assert.equal(
    (await run({ gaps: { a: { "2026-12-25": { decision: "paid", reason: "verified" } } } })).plan.slips[0]
      .net_salary,
    28900,
  );
  att.push({ employee_id: "a", date: "2026-12-23", status: "half_day" });
  const conflict = (await run({})).review.rows[0];
  assert.equal(conflict.hasLeaveConflicts, true);
  assert.ok(conflict.warnings.some((w) => w.includes("2026-12-23 (half day)")));
  att.pop();
  att.push({ employee_id: "a", date: "2026-12-23", status: "on_leave", check_out: "2026-12-23T17:00:00Z" });
  assert.ok((await run({})).review.rows[0].errors.some((e) => e.includes("2026-12-23")));
  att.pop();
  assert.ok(conflict.errors.some((e) => e.includes("2026-12-23")));
  const leave = leaves[0];
  const day = { employee_id: "a", date: leave.from_date, status: "absent" };
  att.push(day);
  for (const [paid, half, status, loss] of [
    [true, false, "absent", 0],
    [false, false, "absent", 1],
    [true, true, "absent", 0.5],
    [false, true, "absent", 1],
    [true, true, "half_day", 0],
    [false, true, "half_day", 0.5],
  ]) {
    leave.hr_leave_types.is_paid = paid;
    leave.is_half_day = half;
    day.status = status;
    const result = await run({});
    assert.equal(result.plan.slips[0].days_lop, 1 + loss);
    assert.deepEqual(result.review.rows[0].errors, []);
  }
  day.work_mode = "work_from_home";
  // Full day at 10% plus half a day at the 20% company rate.
  assert.equal((await run({})).plan.slips[0].wfh_cut, 200);
  att.pop();
  assert.equal(
    (
      await run({
        from: day.date,
        gaps: { a: { ...options.gaps.a, [day.date]: { decision: "absent", reason: "" } } },
      })
    ).plan.slips[0].days_lop,
    2,
  );
  delete leave.is_half_day;
  leaves.push({ ...leave, employee_id: "b" });
  assert.equal((await run({})).plan.slips[1].days_lop, 1);
  leaves.pop();
  leaves.push({ ...leave, from_date: att[0].date, to_date: att[0].date, hr_leave_types: { is_paid: true } });
  const remote = await run({});
  assert.equal(remote.plan.slips[0].wfh_cut, 0);
  assert.ok(remote.review.rows[0].errors.some((e) => e.includes(att[0].date)));
  leaves.pop();
  leaves.push({ ...leave });
  assert.ok((await run({})).review.rows[0].errors.some((e) => e.includes(day.date)));
  leaves.pop();
  att.push({ ...day, date: "2026-12-02", status: "half_day", work_mode: "office" });
  assert.equal((await run({})).plan.slips[0].days_lop, 2.5);
  att.pop();
  // Reproduce the five dates from the fictional December fixture.
  const original = att.splice(0);
  staff.salary_ctc = 600000;
  leaves.length = 0;
  for (const [d, paid, half, status] of [
    [10, false, false, "absent"],
    [11, false, false, "half_day"],
    [14, false, true, "half_day"],
    [15, true, false, "absent"],
    [16, true, false, "work_from_home"],
  ]) {
    const date = "2026-12-" + d;
    leaves.push({
      employee_id: "a",
      from_date: date,
      to_date: date,
      is_half_day: half,
      hr_leave_types: { is_paid: paid },
    });
    att.push({ employee_id: "a", date, status });
  }
  const usha = () =>
    run({
      gaps: {
        a: {
          "2026-12-25": { decision: "paid", reason: "verified" },
          "2026-12-24": { decision: "paid", reason: "verified" },
        },
      },
    });
  const conflictPreview = await usha();
  assert.deepEqual(conflictPreview.review.rows[0].conflictDates, ["2026-12-11", "2026-12-16"]);
  assert.equal(conflictPreview.plan.slips[0].net_salary, 45833.33);
  leaves[1].is_half_day = true;
  const validLeave = leaves.pop();
  assert.equal((await usha()).plan.slips[0].net_salary, 46333.33);
  leaves.push(validLeave);
  att.at(-1).status = "on_leave";
  const resolved = await usha();
  assert.equal(resolved.plan.slips[0].net_salary, 46666.67);
  assert.deepEqual(resolved.review.rows[0].conflictDates, []);
  att.splice(0, att.length, ...original);
  leaves.splice(0, leaves.length, leave);
  staff.salary_ctc = 360000;
  console.log("PASS Usha Dec 10/11/14/15/16, both WFH and valid paid leave outcomes");
  staff.bank_account_number = "";
  assert.equal(first.review.token, (await run({})).review.token);
  wfhStatus = "pending";
  const mismatch = await run({});
  assert.equal(mismatch.plan.slips[0].wfh_cut, 200);
  assert.ok(mismatch.review.rows[0].errors.includes("Review WFH exceptions"));
  assert.deepEqual((await run({ wfhReviews: { a: mismatch.review.rows[0].issueKey } })).review.rows[0].errors, []);
  wfhStatus = "approved";
  att.push(
    { employee_id: "a", date: "2026-12-01", status: "absent" },
    { employee_id: "a", date: "2026-12-02", status: "half_day" },
  );
  assert.equal((await run({})).plan.slips[0].days_lop, 3.5);
  staff.status = "inactive";
  assert.ok((await run({})).review.rows[0].errors.some((s) => s.includes("Inactive")));
  assert.deepEqual((await run({ inactiveReviews: { a: "verified" } })).review.rows[0].errors, []);
  staff.status = "active";
  staff.date_of_joining = "2026-12-20";
  archive = [
    {
      id: "exit",
      employee_id: "a",
      employment_started_on: "2024-01-01",
      last_working_day: "2026-12-05",
      next_joined_on: staff.date_of_joining,
      fnf_amount: 500,
      fnf_status: "settled",
    },
  ];
  const previous = (await run({})).review.rows[0];
  assert.ok(previous.errors.some((s) => s.includes("prior service")));
  const choice = { stamp: previous.service[0].stamp, reason: "verified", decision: "include" };
  const combined = await run({ service: { exit: choice } });
  assert.equal(combined.plan.slips[0].days_worked, 12.5);
  assert.equal(combined.plan.slips[0].net_salary, 12400);
  assert.equal(
    (await run({ service: { exit: { ...choice, decision: "settled" } } })).plan.slips[0].net_salary,
    3900,
  );
  archive.push({
    ...archive[0],
    id: "second",
    employment_started_on: "2026-12-10",
    last_working_day: "2026-12-12",
  });
  archive[0].next_joined_on = "2026-12-10";
  const multi = (await run({})).review.rows[0].service;
  const service = Object.fromEntries(multi.map((x) => [x.id, { ...choice, stamp: x.stamp }]));
  const multiple = await run({ service });
  assert.deepEqual(multiple.review.rows[0].errors, []);
  assert.equal(multiple.plan.slips[0].days_worked, 15.5);
  assert.equal(multiple.plan.slips[0].net_salary, 15400);
  archive.pop();
  archive[0].next_joined_on = staff.date_of_joining;
  archive[0].fnf_amount = 501;
  assert.ok((await run({ service: { exit: choice } })).review.rows[0].errors.length);
  archive = [];
  att.splice(1);
  staff.date_of_joining = "2024-01-01";
  staff.salary_ctc = 0;
  const second = await run({});
  assert.ok(second.review.rows[0].errors.includes("Missing salary"));
  await assert.rejects(run({ exclusions: { a: " " } }));
  claimTest = true;
  const skipped = await run({ exclusions: { a: "Salary pending" } });
  assert.equal(skipped.plan.slips.length, 1);
  assert.equal(skipped.plan.net, 30000);
  for (const key of ["expenses", "loans", "payouts"]) assert.deepEqual(skipped.plan[key], []);
  assert.deepEqual(skipped.review.rows[0].errors, []);
  assert.notEqual(second.review.token, first.review.token);
  console.log(
    "PASS December coverage, unpaid leave, WFH override, no timings, freelancer, adjustment, missing pay and stale input",
  );
})().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
