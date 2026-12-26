// Offline: backup leave approvers and the one-person HRMS preview.
const assert = require("node:assert");
const esbuild = require("esbuild");
const load = (file) => {
  const mod = {};
  const code = esbuild.buildSync({ entryPoints: [file], bundle: true, write: false, platform: "node", format: "cjs", external: ["@supabase/*"] }).outputFiles[0].text;
  new Function("module", "exports", "require", code)(mod, {}, require);
  return mod.exports;
};
const a = load("lib/hrms/approvers.ts");
const map = { all: ["boss2"], design: ["jahnavi"], dev: ["lead1", "jahnavi"] };
assert.deepEqual(a.approversFor(map, "design").sort(), ["boss2", "jahnavi"]);
assert.deepEqual(a.approversFor(map, "sales"), ["boss2"], "a department without its own approver still has the all-departments one");
assert.deepEqual(a.approversFor({}, "design"), [], "nobody chosen: CEOs only");
assert.deepEqual(a.scopeOf(map, "jahnavi"), { all: false, departments: ["design", "dev"] });
assert.deepEqual(a.scopeOf(map, "boss2"), { all: true, departments: [] });
assert.deepEqual(a.scopeOf(map, "someone"), { all: false, departments: [] });
assert.deepEqual(a.scopeOf(map, null), { all: false, departments: [] });

const m = load("lib/rbac/modules.ts");
const dev = m.HRMS_PREVIEW_USERS[0];
assert.equal(m.HRMS_PREVIEW_USERS.length, 1, "HRMS preview is for one person only");
assert.equal(m.isComingSoonApp("hrms", "super_admin"), false);
assert.equal(m.isComingSoonApp("hrms", "employee"), true, "staff still see Coming soon");
assert.equal(m.isComingSoonApp("hrms", "employee", "someone-else"), true);
assert.equal(m.isComingSoonApp("hrms", "employee", dev), false, "the developer can open HRMS");
assert.equal(m.isComingSoonApp("tasks", "employee", "anyone"), false);
console.log("PASS backup approvers by department, all-department approvers, no approvers, one-person HRMS preview");
