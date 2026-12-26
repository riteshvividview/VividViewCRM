// Exercise the real route with an in-memory substitute for Supabase and mail.
const esbuild = require("esbuild"),
  assert = require("node:assert/strict");
const crypto = require("node:crypto");
const token = "a".repeat(64);
const row = {
  id: "one",
  token_hash: crypto.createHash("sha256").update(token).digest("hex"),
  state: "open",
  expires_at: "2099-01-01",
  sends: 0,
  attempts: 0,
  sent_at: null,
};
const db = {
  from() {
    let patch = null,
      match = true;
    return {
      select() {
        return this;
      },
      update(data) {
        patch = data;
        return this;
      },
      eq(k, v) {
        match &&= row[k] === v;
        return this;
      },
      gt(k, v) {
        match &&= row[k] > v;
        return this;
      },
      async maybeSingle() {
        if (!match) return { data: null };
        Object.assign(row, patch);
        return { data: { ...row } };
      },
    };
  },
};
let code;
const mock = {
  adminClient: () => db,
  sendEmail: async (o) => {
    code = o.htmlContent.match(/\d{6}/)[0];
  },
  isEmail: (s) => s.includes("@"),
  normEmail: (s) => s.toLowerCase(),
};
const source = esbuild.buildSync({
  entryPoints: ["app/api/join/route.ts"],
  bundle: true,
  platform: "node",
  write: false,
  external: [
    "../hrms/attendance/_lib/helpers",
    "@/lib/brevo/client",
    "@/lib/auth/server",
  ],
  define: { "process.env.SUPABASE_SERVICE_ROLE_KEY": '"offline"' },
}).outputFiles[0].text;
const mod = {};
new Function("module", "require", source)(mod, (name) =>
  name === "node:crypto" ? crypto : mock,
);
async function call(action, fields = {}) {
  const form = new FormData();
  for (const [key, v] of Object.entries({
    action,
    token,
    email: "zz@example.test",
    ...fields,
  }))
    form.set(key, v);
  return (
    await mod.exports.POST(
      new Request("http://localhost/api/join", { method: "POST", body: form }),
    )
  ).status;
}
(async () => {
  assert.equal(await call("check", { token: "b".repeat(64) }), 400);
  row.expires_at = "2000-01-01";
  assert.equal(await call("check"), 400);
  row.expires_at = "2099-01-01";
  assert.equal(await call("check"), 200);
  assert.equal(await call("send"), 200);
  assert.equal(await call("send"), 429);
  assert.equal(
    await call("submit", { code, email: "someone@example.test" }),
    400,
  );
  assert.equal(await call("submit", { code: "000000" }), 400);
  const answers = {
    code,
    full_name: "Zz Person",
    phone: "9999999999",
    date_of_birth: "2001-01-01",
    current_address: "Zz office",
    emergency_contact_name: "Zz family",
    emergency_contact_relation: "Parent",
    emergency_contact_phone: "8888888888",
    pan_number: "abcde1234z",
    aadhaar_number: "1234",
    bank_name: "Zz bank",
    bank_account_number: "001234567",
    bank_ifsc: "ABCD0123456",
    confirm_account: "001234567",
    consent: "yes",
    salary_ctc: 1234,
    role: "super_admin",
    workspace_id: "rogue",
  };
  assert.equal(
    await call("submit", { ...answers, aadhaar_number: "123456789012" }),
    400,
  );
  assert.equal(
    await call("submit", { ...answers, PAN: new Blob(["bad"]) }),
    400,
  );
  assert.equal(await call("submit", answers), 200);
  assert.equal(row.state, "submitted");
  assert.equal(row.answers.pan_number, "ABCDE1234Z");
  assert.equal(row.answers.permanent_address, answers.current_address);
  for (const key of ["salary_ctc", "role", "workspace_id", "code"])
    assert(!Object.hasOwn(row.answers, key));
  assert.equal(await call("submit", answers), 400);
  console.log(
    "PASS invitation API expiry, email binding, resend, validation, uploads, field isolation and replay",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
