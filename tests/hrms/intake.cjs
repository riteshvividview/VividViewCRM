const { PGlite } = require("@electric-sql/pglite"),
  fs = require("fs"),
  assert = require("node:assert/strict");
(async () => {
  const db = new PGlite();
  const [ws, actor, account, inv, shift, other] = Array.from(
    { length: 6 },
    () => crypto.randomUUID(),
  );
  await db.exec(`
create role anon;create role authenticated;create role service_role;
create schema auth;
create table auth.users(id uuid,email text,raw_app_meta_data jsonb);
create table workspaces(id uuid primary key);
create table profiles(user_id uuid primary key,workspace_id uuid,role text,full_name text,disabled boolean default false);
create table hr_departments(id uuid,workspace_id uuid);
create table hr_shifts(id uuid,workspace_id uuid,status text);
create table hr_shift_assignments(workspace_id uuid,employee_id uuid,shift_id uuid,effective_from date,created_by uuid);
create table hr_checklist_items(workspace_id uuid,employee_id uuid,kind text,title text,owner text,due_date date);
create table hr_employee_education(workspace_id uuid,employee_id uuid,qualification text,institution text);
create table hr_employee_work_history(workspace_id uuid,employee_id uuid,company_name text,designation text,start_date date,end_date date,is_current boolean);
create table hr_employees(id uuid primary key default gen_random_uuid(),workspace_id uuid,user_id uuid,employee_code text,designation text,department_id uuid,employment_type text,date_of_joining date,
 salary_ctc numeric,salary_basic numeric,status text,reporting_manager_id uuid,work_location text,full_name text,personal_email text,phone text,date_of_birth date,gender text,
 blood_group text,marital_status text,current_address text,permanent_address text,emergency_contact_name text,emergency_contact_phone text,
 emergency_contact_relation text,pan_number text,aadhaar_number text,uan_number text,bank_name text,bank_account_number text,bank_ifsc text);
insert into workspaces values('${ws}');
insert into profiles(user_id,workspace_id,role) values ('${actor}','${ws}','super_admin');
insert into auth.users values('${account}','zz@example.test','{"intake_id":"${inv}"}');
insert into hr_shifts values('${shift}','${ws}','active');
`);
  const sql = fs.readFileSync("RUN-ME-79-self-onboarding.sql", "utf8");
  await db.exec(sql);
  await db.exec(sql);
  await db.exec(
    `insert into hr_intake(id,workspace_id,created_by,state,email,answers) values('${inv}','${ws}','${actor}','submitted','zz@example.test','{"full_name":"Zz","qualification":"BA","institution":"Zz College","company_name":"Zz","previous_role":"Intern","pan_number":"ABCDE1234Z","salary_ctc":999999,"designation":"CEO"}');`,
  );
  const approve = (workspace = ws, key = shift) =>
    db.query("select hr_approve_intake($1,$2,$3,$4,$5)", [
      inv,
      workspace,
      actor,
      account,
      JSON.stringify({
        employee_code: "ZZ1",
        salary_ctc: 123,
        designation: "Writer",
        date_of_joining: "2026-12-26",
        shift_id: key,
      }),
    ]);
  for (const role of ["anon", "authenticated"]) {
    await db.exec("set role " + role);
    await assert.rejects(
      db.exec("select * from hr_intake"),
      /permission denied/,
    );
    await assert.rejects(approve(), /permission denied/);
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  await assert.rejects(approve(other), /Forbidden/);
  await assert.rejects(approve(ws, other), /Invalid company/);
  await db.exec("reset role;update profiles set disabled=true");
  await assert.rejects(approve(), /Forbidden/);
  await db.exec(
    "update profiles set disabled=false;alter table hr_checklist_items add constraint broken check(false)",
  );
  await assert.rejects(approve(), /broken/);
  assert.equal((await db.query("select * from hr_employees")).rows.length, 0);
  await db.exec(
    "alter table hr_checklist_items drop constraint broken; set role service_role",
  );
  await approve();
  await assert.rejects(approve(), /no rows/);
  await db.exec("reset role");
  const emp = (await db.query("select * from hr_employees")).rows[0];
  assert.equal(emp.designation, "Writer");
  assert.equal(Number(emp.salary_ctc), 123);
  for (const table of [
    "hr_employee_education",
    "hr_employee_work_history",
    "hr_shift_assignments",
    "hr_checklist_items",
  ]) {
    const rows = (await db.query("select * from " + table)).rows;
    assert.equal(rows.length, table === "hr_checklist_items" ? 2 : 1);
    assert.equal(rows[0].employee_id, emp.id);
  }
  assert.equal(
    (await db.query("select answers from hr_intake")).rows[0].answers,
    null,
  );
  await db.close();
  console.log(
    "PASS SQL 79 twice, permissions, invalid workspace/shift, disabled admin, rollback, approved details, history, shift, checklist and duplicate prevention",
  );
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
