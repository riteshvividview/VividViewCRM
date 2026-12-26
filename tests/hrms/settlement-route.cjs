const esbuild = require("esbuild");
const assert = require("node:assert/strict");

(async () => {
  const existing = {
    id: "exit",
    employee_id: "employee",
    status: "completed",
    reason: "Original",
    fnf_status: "settled",
    fnf_amount: 5000,
    exit_interview_notes: "Notes",
  };
  const writes = [];
  let role = "super_admin";
  let notifications = 0;
  const db = {
    from() {
      return this;
    },
    select() {
      return this;
    },
    eq() {
      return this;
    },
    async maybeSingle() {
      return { data: { ...existing } };
    },
    rpc(name, args) {
      assert.equal(name, "hr_lifecycle");
      writes.push(args.patch);
      return this;
    },
    async single() {
      return { data: { ...existing, ...writes.at(-1) } };
    },
  };
  const result = await esbuild.build({
    entryPoints: ["app/api/hrms/records/[resource]/[id]/route.ts"],
    bundle: true,
    platform: "node",
    write: false,
    plugins: [
      {
        name: "isolate",
        setup(b) {
          b.onResolve({ filter: /helpers$|_notify$|settings$|^next\/server$/ }, (a) => ({
            path: a.path,
            namespace: "test",
          }));
          b.onLoad({ filter: /.*/, namespace: "test" }, () => ({
            contents: `
        export const NextResponse=Response;
        export const adminClient=()=>db;
        export const getAuthContext=async()=>({role:actor.role,workspaceId:"test",userId:"admin",employeeId:"employee"});
        export const isHR=r=>r==="super_admin";
        export const getHrmsFeatures=async()=>new Proxy({},{get:()=>true});
        export const notifyUpdated=async()=>{notify()};
      `,
          }));
        },
      },
    ],
  });
  const mod = { exports: {} };
  const state = {
    db,
    get role() {
      return role;
    },
    notify() {
      notifications++;
    },
  };
  new Function("module", "db", "actor", "notify", result.outputFiles[0].text)(mod, db, state, state.notify);
  const send = (body) =>
    mod.exports.PATCH({ json: async () => body }, { params: Promise.resolve({ resource: "exits", id: "exit" }) });
  for (const body of [
    {},
    { reason: "Original" },
    { ...existing, employee_id: undefined, fnf_amount: "5000.00" },
  ]) {
    const res = await send(JSON.parse(JSON.stringify(body)));
    assert.equal(res.status, 200);
    assert.equal((await res.json()).message, "No changes made");
  }
  for (const body of [
    { fnf_amount: 6000 },
    { fnf_status: "pending" },
    { fnf_status: "settled", fnf_amount: 5000 },
    { last_working_day: "2026-01-01" },
  ])
    assert.equal((await send(body)).status, 409);
  assert.equal(writes.length, 0);
  assert.equal(notifications, 0);
  assert.equal(
    (await send({ exit_interview_notes: "Edited", fnf_status: "settled", fnf_amount: "5000" })).status,
    200,
  );
  assert.deepEqual(Object.keys(writes[0]).sort(), ["exit_interview_notes", "expected", "payroll_ack"]);
  assert.equal(notifications, 1);
  role = "employee";
  assert.ok([403, 409].includes((await send({ exit_interview_notes: "Forbidden" })).status));
  assert.equal(writes.length, 1);
  console.log("PASS settled exit API, no-op, protected fields, duplicate, edit and staff refusal");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
