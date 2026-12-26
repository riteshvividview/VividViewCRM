const { PGlite } = require("@electric-sql/pglite"),
  assert = require("node:assert/strict"),
  fs = require("fs");
(async () => {
  const db = new PGlite(),
    sql = fs.readFileSync("RUN-ME-77-payroll-lifecycle.sql", "utf8");
  await db.exec(`
create role anon; create role authenticated; create role service_role;
create table profiles(workspace_id uuid,user_id uuid,role text);
create table hr_employees(id uuid,user_id uuid,workspace_id uuid,status text,date_of_joining date,date_of_exit date,resignation_date date,exit_reason text,exit_type text,updated_at timestamptz);
create table hr_exits(id uuid primary key default gen_random_uuid(),workspace_id uuid,employee_id uuid,exit_type text not null check(exit_type in ('resignation','retirement','contract_end','termination')),resignation_date date not null default current_date,last_working_day date,status text not null check(status in ('approved','completed','withdrawn','requested')),reason text,fnf_amount numeric,fnf_status text not null check(fnf_status in ('pending','settled')),exit_interview_notes text,created_at timestamptz default now(),updated_at timestamptz);
create table hr_checklist_items(workspace_id uuid,employee_id uuid,kind text,title text,owner text,due_date date,done boolean default false);
create table hr_audit_logs(workspace_id uuid,entity_type text,entity_id uuid,action text,performed_by uuid,description text,changes jsonb);
create table hr_payroll_runs(id uuid primary key,workspace_id uuid,status text,employee_count int,total_gross numeric,total_net numeric,total_deductions numeric,period_from date,period_to date,processed_at timestamptz,approved_by uuid,updated_at timestamptz);
create table hr_payslips(id uuid default gen_random_uuid(),workspace_id uuid,payroll_run_id uuid,employee_id uuid,status text,updated_at timestamptz,period_from date,period_to date,net_salary numeric(14,2) check(net_salary>=0));
create table hr_expense_claims(id uuid,workspace_id uuid,employee_id uuid,status text,amount numeric,payroll_run_id uuid,updated_at timestamptz);
create table hr_leave_payouts(like hr_expense_claims);
alter table hr_expense_claims add check(status in ('approved','pending','paid','rejected')), add foreign key(payroll_run_id) references hr_payroll_runs(id);
alter table hr_leave_payouts add check(status in ('pending','paid')), add foreign key(payroll_run_id) references hr_payroll_runs(id);
alter table hr_checklist_items add check(kind in ('offboarding','onboarding')),add check(owner in ('hr','it','finance','employee','manager'));
alter table hr_payslips add column month int,add column year int,add unique(employee_id,month,year);
create table hr_loans(id uuid,workspace_id uuid,employee_id uuid,status text,outstanding numeric,emi_amount numeric,updated_at timestamptz);`);
  await db.exec(sql);
  await db.exec(sql);
  const upgrade = fs.readFileSync("RUN-ME-78-payroll-review.sql", "utf8");
  await db.exec(upgrade);
  await db.exec(upgrade);
  const [w, a, e, r, l, c] = Array.from({ length: 6 }, () => crypto.randomUUID());
  const q = async (s, args = []) => (await db.query(s, args)).rows[0];
  await q("insert into profiles values($1,$2,'super_admin')", [w, a]);
  await q("insert into hr_employees(id,workspace_id,status,date_of_joining) values($1,$2,'active','2020-01-01')", [
    e,
    w,
  ]);
  const life = (op, p = {}, x = null) => q("select * from hr_lifecycle($1,$2,$3,$4,$5,$6)", [w, a, e, op, p, x]);
  await assert.rejects(q("select * from hr_lifecycle($1,$2,$3,'left','{}')", [crypto.randomUUID(), a, e]));
  const emp = () => q("select * from hr_employees");
  let x = await life("create", {
    status: "approved",
    resignation_date: "2020-12-01",
    last_working_day: "2021-01-01",
  });
  assert.equal((await emp()).status, "on_notice");
  await assert.rejects(life("create"));
  await life("edit", { status: "withdrawn" }, x.id);
  assert.equal((await emp()).date_of_exit, null);
  assert.equal((await q("select count(*)::int n from hr_checklist_items")).n, 0);
  await assert.rejects(life("create", { exit_type: "resignation", resignation_date: null }), /resignation date/);
  for (const exit_type of ["retirement", "termination", "contract_end"]) {
    const nonResignation = await life("create", {
      exit_type,
      resignation_date: null,
      status: "approved",
      last_working_day: "2021-01-01",
    });
    assert.equal(nonResignation.resignation_date, null);
    await life("edit", { status: "withdrawn" }, nonResignation.id);
  }
  await life("left");
  assert.equal((await emp()).status, "terminated");
  await life("revive", { reason: "error" });
  assert.equal((await emp()).date_of_exit, null);
  x = await life("create", { status: "approved", resignation_date: "2020-12-01", last_working_day: "2021-01-01" });
  await life("edit", { status: "completed" }, x.id);
  await assert.rejects(life("rehire", { reason: "return", joined: "2022-01-01" }));
  await life("edit", { fnf_status: "settled", fnf_amount: 100 }, x.id);
  const compiled = require("esbuild").buildSync({
    entryPoints: ["app/api/hrms/records/settled-exit.ts"],
    platform: "node",
    format: "cjs",
    write: false,
  });
  const helper = { exports: {} };
  new Function("module", compiled.outputFiles[0].text)(helper);
  const { settledExitNotes } = helper.exports;
  const settled = { status: "completed", fnf_status: "settled", fnf_amount: 100, reason: "original" };
  const echo = { ...settled, fnf_amount: "100.00", exit_interview_notes: "Updated notes" };
  const notes = settledExitNotes(settled, echo);
  assert.deepEqual(notes, { exit_interview_notes: "Updated notes" });
  assert.deepEqual(settledExitNotes(settled, settled), {});
  assert.deepEqual(settledExitNotes(settled, { ...settled, fnf_amount: "100.00" }), {});
  assert.equal(settledExitNotes(settled, { fnf_status: "settled", fnf_amount: 100 }), null);
  assert.equal(settledExitNotes(settled, { ...echo, fnf_amount: 200 }), null);
  assert.equal(settledExitNotes(settled, { ...echo, fnf_status: "pending" }), null);
  const edited = await life("edit", { ...notes, expected: "completed" }, x.id);
  assert.equal(edited.exit_interview_notes, "Updated notes");
  assert.equal(edited.fnf_status, "settled");
  assert.equal(Number(edited.fnf_amount), 100);
  console.log("PASS settled notes edit, duplicate settlement and protected amount");
  await assert.rejects(life("revive", { reason: "invalid" }));
  await life("rehire", { reason: "return", joined: "2022-01-01" });
  assert.equal((await emp()).status, "active");
  assert.equal((await q("select count(*)::int n from hr_exits where status='completed'")).n, 1);
  console.log(
    "PASS notice, withdrawal, duplicate prevention, mark left, revive, completed exit, settlement, rehire",
  );
  await q("insert into hr_payroll_runs(id,workspace_id,status) values($1,$2,'draft')", [r, w]);
  await q("insert into hr_loans values($1,$2,$3,'active',500,100,now())", [l, w, e]);
  await q("insert into hr_expense_claims values($1,$2,$3,'approved',50,null,now())", [c, w, e]);
  const p = {
    from: "2026-11-26",
    to: "2026-12-25",
    gross: 1050,
    deductions: 100,
    net: 950,
    slips: [{ workspace_id: w, payroll_run_id: r, employee_id: e, status: "draft", net_salary: 950 }],
    expenses: [{ id: c, employee_id: e, amount: 50 }],
    loans: [{ id: l, employee_id: e, emi_amount: 100, outstanding: 500 }],
    payouts: [],
  };
  const pay = (op, rev = null, plan = p) =>
    q("select hr_commit_payroll($1,$2,$3,$4,$5,$6)", [w, a, r, op, rev, plan]);
  await pay("process");
  const rev = (await q("select processed_at::text as rev from hr_payroll_runs")).rev;
  await assert.rejects(pay("process"));
  await assert.rejects(pay("process", rev, { ...p, slips: [{ ...p.slips[0], net_salary: -1 }] }));
  assert.equal((await q("select status from hr_payslips")).status, "draft");
  await q("update hr_loans set outstanding=400");
  await assert.rejects(pay("approve", rev));
  assert.equal((await q("select status from hr_expense_claims")).status, "approved");
  await q("update hr_loans set outstanding=500");
  await pay("approve", rev);
  await assert.rejects(pay("approve", rev));
  await assert.rejects(pay("delete", rev));
  assert.equal((await q("select status from hr_payslips")).status, "final");
  assert.equal(Number((await q("select outstanding from hr_loans")).outstanding), 400);
  console.log("PASS migration twice, stale revisions, draft rollback, approval rollback, EMI once, approval lock");
  const action = (op, patch) => q("select hr_employment_action($1,$2,$3,$4,$5)", [w, a, e, op, patch]);
  const departure = { exit_type: "contract_end", reason: "Term ended", last_working_day: "2023-05-01" };
  await assert.rejects(action("left", { ...departure, exit_type: "resignation" }));
  await assert.rejects(action("left", departure), /Review approved payroll/);
  departure.payroll_ack = "2026-11-26 to 2026-12-25";
  await action("left", departure);
  const prior = await q(
    "select id,updated_at::text as expected from hr_exits where exit_type='contract_end' and status='completed'",
  );
  assert.equal((await q("select resignation_date from hr_exits where id=$1", [prior.id])).resignation_date, null);
  await q("update hr_employees set user_id=$1", [a]);
  await assert.rejects(life("edit", { fnf_amount: 75, fnf_status: "settled" }, prior.id));
  await q("update hr_employees set user_id=null");
  await life("edit", { fnf_amount: 75, fnf_status: "settled" }, prior.id);
  await assert.rejects(action("correct", { ...prior, ...departure, fnf_amount: 80 }));
  await action("rehire", { payroll_ack: departure.payroll_ack, joined: "2024-01-01", reason: "Return" });
  const archived = await q(
    "select id,updated_at::text as expected, employment_started_on::text as start from hr_exits where id=$1",
    [prior.id],
  );
  assert.equal(archived.start, "2022-01-01");
  const correction = { ...archived, ...departure, fnf_amount: 80, reason: "Amount correction" };
  await assert.rejects(action("correct", { ...correction, last_working_day: "2024-01-02" }));
  await q("update profiles set role='hr'");
  await assert.rejects(action("correct", correction));
  await q("update profiles set role='super_admin'");
  await action("correct", correction);
  assert.equal((await emp()).date_of_exit, null);
  assert.equal((await q("select changes from hr_audit_logs where action='correct'")).changes.old_amount, 75);
  const run = crypto.randomUUID(),
    claim = crypto.randomUUID(),
    skip = crypto.randomUUID();
  await q("insert into hr_payroll_runs(id,workspace_id,status) values($1,$2,'draft')", [run, w]);
  await q("insert into hr_expense_claims values($1,$2,$3,'approved',50,null,now())", [claim, w, e]);
  await q("insert into hr_leave_payouts values($1,$2,$3,'pending',100,null,now())", [claim, w, e]);
  const other = crypto.randomUUID();
  const plan = {
    ...p,
    version: 2,
    gross: 2000,
    net: 1900,
    from: "2020-11-26",
    to: "2020-12-25",
    loans: [],
    slips: [
      {
        ...p.slips[0],
        payroll_run_id: run,
        period_from: "2020-11-26",
        period_to: "2020-12-25",
        month: 12,
        year: 2020,
      },
      { ...p.slips[0], payroll_run_id: run, employee_id: other, month: 12, year: 2020 },
    ],
    excluded: [{ id: skip, reason: "check" }],
    expenses: [{ id: claim, employee_id: e, amount: 50 }],
    payouts: [{ id: claim, employee_id: e, amount: 100 }],
  };
  await q("select hr_commit_payroll($1,$2,$3,'process',null,$4)", [w, a, run, plan]);
  const stamp = (await q("select processed_at::text as stamp from hr_payroll_runs where id=$1", [run])).stamp;
  const decide = (op, patch) => q("select hr_payroll_decision($1,$2,$3,$4,$5,$6)", [w, a, run, op, stamp, patch]);
  await assert.rejects(decide("approve", { ...plan, net: 1 }));
  await assert.rejects(q("select hr_commit_payroll($1,$2,$3,'approve',$4,$5)", [w, a, run, stamp, plan]));
  await decide("approve", plan);
  assert.equal(
    (await q("select status from hr_expense_claims where payroll_run_id=$1", [run])).status,
    "approved",
  );
  await assert.rejects(q("update hr_leave_payouts set payroll_run_id=$1,status='paid'", [r]), /approved payroll/);
  await assert.rejects(q("delete from hr_expense_claims where id=$1", [claim]), /approved payroll/);
  await assert.rejects(decide("pay", { reference: "" }));
  await assert.rejects(q("update hr_payslips set net_salary=1 where payroll_run_id=$1", [run]), /reservations/);
  await assert.rejects(
    q("insert into hr_payslips(workspace_id,payroll_run_id,status) values($1,$2,'draft')", [w, r]),
    /reservations/,
  );
  // Simulate administrative corruption outside the protected application path.
  await db.exec("alter table hr_payslips disable trigger protect_reviewed_slips");
  await q("update hr_payslips set net_salary=1 where payroll_run_id=$1", [run]);
  const payment = { reference: "bank mock", employee_ids: [e], payment_revision: 0 };
  await assert.rejects(decide("pay", payment), /payslips changed/);
  assert.equal((await q("select status from hr_leave_payouts")).status, "pending");
  await q("update hr_payslips set net_salary=950 where payroll_run_id=$1", [run]);
  await db.exec("alter table hr_payslips enable trigger protect_reviewed_slips");
  await assert.rejects(
    q("select hr_check_payroll_impact($1,$2,'2020-11-30','2020-12-25',null)", [w, e]),
    /Review approved payroll/,
  );
  await q("select hr_check_payroll_impact($1,$2,'2020-11-30','2020-12-25','2020-11-26 to 2020-12-25')", [w, e]);
  await decide("pay", payment);
  const state = () => q("select * from hr_payroll_runs where id=$1", [run]);
  assert.equal((await state()).payment_confirmed_at, null);
  assert.equal((await state()).employee_payments[e].amount, 950);
  await assert.rejects(decide("pay", payment));
  await assert.rejects(decide("pay", { ...payment, payment_revision: 1 }));
  await assert.rejects(decide("pay", { ...payment, payment_revision: 1, employee_ids: [skip] }));
  await decide("pay", { ...payment, payment_revision: 1, employee_ids: [other] });
  assert.ok((await state()).payment_confirmed_at);
  await decide("undo_payment", { ...payment, payment_revision: 2, reference: "Wrong confirmation" });
  assert.equal((await state()).payment_confirmed_at, null);
  assert.equal((await q("select status from hr_leave_payouts")).status, "pending");
  assert.equal(
    (await q("select status from hr_expense_claims where payroll_run_id=$1", [run])).status,
    "approved",
  );
  assert.equal((await q("select status from hr_payslips where employee_id=$1", [other])).status, "paid");
  await decide("pay", { ...payment, payment_revision: 3 });
  assert.equal((await q("select status from hr_payslips where payroll_run_id=$1", [run])).status, "paid");
  await assert.rejects(decide("pay", { reference: "duplicate" }));
  assert.equal((await q("select status from hr_leave_payouts")).status, "paid");
  const note = { reference: "Reviewed", employee_id: skip };
  await decide("resolve_exclusion", note);
  await assert.rejects(decide("resolve_exclusion", note));
  console.log(
    "PASS dated exit, rehire history, protected corrections, reservation, confirmation and exclusion resolution",
  );
  assert.equal(
    (await q("select count(*)::int n from hr_audit_logs where entity_type='employee' and action='undo_payment'"))
      .n,
    1,
  );
  console.log(
    "PASS payment revision, partial payment, correction, rollback guards and prior-period acknowledgement",
  );
  await db.close();
})().catch((e) => {
  console.error(e.message, e.where);
  process.exitCode = 1;
});
