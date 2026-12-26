const assert = require("node:assert/strict"),
  esbuild = require("esbuild");
(async () => {
  const ctx = { workspaceId: "zz", role: "super_admin", userId: "admin", employeeId: "boss" };
  const date = "2026-12-16",
    emp = "worker";
  let row = {
    id: "att",
    updated_at: "v1",
    status: "work_from_home",
    work_mode: "work_from_home",
    check_in: "2026-12-16T04:00:00Z",
    check_out: "2026-12-16T12:00:00Z",
    work_minutes: 480,
  };
  let locked = false,
    full = true,
    badAudit = false,
    stale = false,
    task = null;
  let join = "2026-01-01",
    past = false;
  const exceptions = [];
  const audit = [];
  const db = {
    rpc(name, args) {
      assert.equal(name, "hr_check_payroll_impact");
      assert.equal(args.ws, "zz");
      assert.equal(args.ack, null);
      return { error: locked ? { message: "Review approved payroll: December" } : null };
    },
    from(table) {
      let patch,
        one = false,
        filter = {};
      const b = {
        select() {
          return b;
        },
        eq(k, v) {
          filter[k] = v;
          return b;
        },
        not() {
          return b;
        },
        in(k, v) {
          if (k === "exception_type") exceptions.push(v);
          return b;
        },
        is() {
          return b;
        },
        gte() {
          return b;
        },
        lte() {
          return b;
        },
        or() {
          return b;
        },
        order() {
          return b;
        },
        range() {
          return b;
        },
        limit() {
          return b;
        },
        insert(v) {
          if (table === "hr_audit_logs") {
            if (badAudit) return { error: true };
            audit.push(v);
            return { error: null };
          }
          assert.equal(table, "hr_checklist_items");
          task = v;
          return b;
        },
        update(v) {
          if (table === "hr_attendance_exceptions") return b;
          assert.equal(table, "hr_attendance");
          patch = v;
          return b;
        },
        maybeSingle() {
          one = true;
          return b;
        },
        single() {
          one = true;
          return b;
        },
        then(ok, fail) {
          try {
            assert.equal(filter.workspace_id ?? task?.workspace_id, "zz");
            const data = {
              hr_holidays: { id: "holiday", date, holiday_type: "company" },
              hr_shifts: { id: "s" },
              hr_shift_assignments: null,
              hr_employees: one
                ? { id: emp, user_id: "user", full_name: "Usha", date_of_joining: join }
                : [{ id: emp }],
              hr_attendance: row,
              hr_attendance_exceptions: [],
              hr_attendance_breaks: [],
              hr_leave_applications: full
                ? [{ id: "lv", is_half_day: false, hr_leave_types: { name: "Paid" } }]
                : [],
              hr_exits:
                filter.status === "completed"
                  ? past
                    ? [{ id: "history" }]
                    : []
                  : [{ id: "open", status: "approved" }],
              hr_checklist_items: task,
              hr_payroll_runs: [{ id: "r", period_from: "2026-11-26", period_to: "2026-12-25" }],
              hr_payslips: [{ employee_id: emp, payroll_run_id: "r" }],
            }[table];
            assert.notEqual(data, undefined, table);
            if (patch) {
              assert.equal(filter.updated_at, row.updated_at);
              if (stale) return ok({ data: null });
              row = { ...row, ...patch };
            }
            ok({ data, error: null });
          } catch (e) {
            fail(e);
          }
        },
      };
      return b;
    },
  };
  const result = await esbuild.build({
    stdin: {
      contents:
        'export {POST as holiday} from "./app/api/hrms/attendance/holidays/route"; export {DELETE as removeHoliday} from "./app/api/hrms/attendance/holidays/[id]/route"; export {POST as assign} from "./app/api/hrms/attendance/shift-assignments/route";export {ingestPunches} from "./app/api/hrms/attendance/biometric/_lib/punches";export {POST as correct} from "./app/api/hrms/attendance/admin-correction/route";export {POST as create} from "./app/api/hrms/records/[resource]/route";export * from "./app/api/hrms/records/checklist-history";export * from "./app/api/hrms/attendance/_lib/payroll-lock"',
      resolveDir: process.cwd(),
    },
    bundle: true,
    platform: "node",
    write: false,
    plugins: [
      {
        name: "offline",
        setup(b) {
          b.onResolve({ filter: /automation$|helpers$|_notify$|settings$|^next\/server$/ }, (a) => ({
            path: a.path,
            namespace: "fake",
          }));
          b.onLoad({ filter: /.*/, namespace: "fake" }, () => ({
            contents: `
 export const getCycleRules=()=>({startDay:26}),MAX_PROCESS_DAYS=31,runAttendanceProcessing=()=>{throw Error("Locked day must not be reprocessed")}; export const adminClient=()=>db,getAuthContext=async()=>ctx,isMonthClosed=async()=>false,istToday=()=>"2026-12-25",isValidDateString=()=>true,isoToISTTime=()=> "09:30",isHR=()=>true,NextResponse=Response,notifyCreated=async()=>{},getHrmsFeatures=async()=>new Proxy({},{get:()=>true}),getActiveShift=()=>({}),computeCheckIn=()=>({late_minutes:0}),computeCheckOut=()=>({status:"half_day",early_leave_minutes:0,overtime_minutes:0}),timeToMinutes=()=>0,istDateTimeToISO=(d,t)=>new Date(d+"T"+t+":00+05:30").toISOString();`,
          }));
        },
      },
    ],
  });
  const mod = { exports: {} };
  new Function("module", "require", "db", "ctx", result.outputFiles[0].text)(mod, require, db, ctx);
  const { correct, create, previousEmployment, approvedDates } = mod.exports;
  const raw = [];
  const scanner = {
    from(table) {
      if (["hr_payroll_runs", "hr_payslips"].includes(table)) return db.from(table);
      const b = {
        upsert(data) {
          assert.equal(table, "hr_biometric_punches");
          raw.push(...data);
          return b;
        },
        select() {
          return b;
        },
        eq() {
          return b;
        },
        not() {
          return b;
        },
        in(k, v) {
          if (k === "exception_type") exceptions.push(v);
          return b;
        },
        not() {
          return b;
        },
        then(ok) {
          const data = {
            hr_biometric_punches: [{ id: "scan" }],
            hr_employees: [{ id: emp, attendance_number: "11" }],
            hr_attendance_monthly_closures: [],
            hr_attendance: [],
          }[table];
          assert(data);
          ok({ data });
        },
      };
      return b;
    },
  };
  const resultScan = await mod.exports.ingestPunches(
    scanner,
    "zz",
    "device",
    [{ date, pin: "11", time: "11:00" }],
    "admin",
  );
  assert.equal(raw.length, 1);
  assert.equal(resultScan.skipped_approved_payroll, 1);
  assert.deepEqual(resultScan.protected_dates, [date]);
  assert.equal(resultScan.days, 0);
  console.log("PASS late biometric scan preserved without changing approved attendance");
  const request = (body) => ({ json: async () => body });
  const call = (fields) => correct(request({ date, employee_id: emp, ...fields }));
  join = "2026-12-20";
  assert.equal((await call({ action: "review" })).status, 409);
  past = true;
  assert.equal((await call({ action: "review" })).status, 200);
  join = "2026-01-01";
  past = false;
  assert.equal((await mod.exports.holiday(request({ date, name: "Test holiday" }))).status, 409);
  assert.equal((await mod.exports.removeHoliday(request({}), { params: { id: "holiday" } })).status, 409);
  locked = true;
  assert.equal(
    (await mod.exports.assign(request({ employee_id: emp, shift_id: "s", effective_from: date }))).status,
    409,
  );
  locked = false;
  console.log("PASS employment periods, prior service, holiday create/delete and historical shift lock");
  const info = await (await call({ action: "review" })).json();
  assert.equal(info.full, true);
  const input = {
    revision: info.revision,
    action: "correct",
    status: "on_leave",
    mode: "office",
    reason: "Verified leave",
  };
  ctx.role = "hr";
  assert.equal((await call(input)).status, 403);
  ctx.role = "super_admin";
  ctx.employeeId = emp;
  assert.equal((await call(input)).status, 403);
  ctx.employeeId = "boss";
  assert.equal((await call({ ...input, reason: " " })).status, 400);
  assert.equal((await call({ ...input, revision: "old" })).status, 409);
  locked = true;
  assert.equal((await call(input)).status, 409);
  locked = false;
  badAudit = true;
  assert.equal((await call(input)).status, 503);
  badAudit = false;
  assert.equal(audit.length, 0);
  stale = true;
  assert.equal((await call(input)).status, 409);
  stale = false;
  assert.equal(audit.at(-1).action, "correction_refused");
  assert.equal(row.work_minutes, 480);
  assert.equal((await call(input)).status, 200);
  assert.deepEqual(exceptions, [["missing_checkout", "auto_marked_absent"]]);
  assert.equal(row.status, "on_leave");
  assert.equal(row.check_in, null);
  assert.equal(row.check_out, null);
  assert.equal(row.work_minutes, 0);
  assert(row.is_regularized);
  assert.equal(audit.at(-1).changes.before.work_minutes, 480);
  assert.equal((await call(input)).status, 409);
  full = false;
  const newDay = await (await call({ action: "review" })).json();
  const timed = {
    ...input,
    revision: newDay.revision,
    status: "present",
    start: "09:30",
    end: "17:30",
    mode: "work_from_home",
  };
  assert.equal((await call({ ...timed, end: "" })).status, 400);
  assert.equal((await call({ ...timed, end: "05:00" })).status, 400);
  const deniedOverride = await call(timed);
  assert.equal(deniedOverride.status, 409);
  const { confirmation } = await deniedOverride.json();
  assert(confirmation);
  assert.equal((await call({ ...timed, confirmOverride: confirmation })).status, 200);
  assert.equal(row.work_minutes, 480);
  assert.equal(row.status, "work_from_home");
  const check = await approvedDates(db, "zz", "2026-11-26", "2026-12-25");
  assert(check(emp, date));
  assert(check(emp, "2026-11-26"));
  assert(check(emp, "2026-12-25"));
  assert(!check(emp, "2026-12-26"));
  assert(!check("excluded", date));
  locked = true;
  const denied = await create(request({ employee_id: emp, from_date: date, to_date: date }), {
    params: { resource: "wfh-requests" },
  });
  assert.equal(denied.status, 409);
  locked = false;
  const r = await create(
    request({ kind: "offboarding", employee_id: emp, title: "Collect badge", lifecycle_exit_id: "forged" }),
    { params: { resource: "checklists" } },
  );
  assert.equal(r.status, 200);
  assert.equal((await r.json()).record.lifecycle_exit_id, "open");
  const history = [
    {
      id: "open",
      employee_id: emp,
      employment_started_on: "2026-01-01",
      last_working_day: "2026-04-30",
      next_joined_on: "2026-07-01",
    },
  ];
  assert(previousEmployment(task, history));
  assert(!previousEmployment({ ...task, employee_id: "other" }, history));
  const on = {
    employee_id: emp,
    kind: "onboarding",
    title: "Laptop",
    created_at: "2026-01-02",
    due_date: "2026-01-05",
  };
  assert(previousEmployment(on, history));
  assert(!previousEmployment({ ...on, due_date: "2026-07-05" }, history));
  console.log(
    "PASS admin correction, roles, audit failure, stale update, paid period boundaries, checklist creation and employment history",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
