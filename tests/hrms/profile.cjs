const { chromium } = require("playwright-core");
const esbuild = require("esbuild");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");
const id = "00000000-0000-4000-8000-000000000001";
const employee = {
  id,
  employee_code: "ZZ-01",
  full_name: "Demo Employee",
  designation: "Designer",
  status: "active",
  employment_type: "full_time",
  date_of_joining: "2025-03-01",
  profiles: { full_name: "Demo Employee" },
  work_location: "office",
};
const build = async () =>
  (
    await esbuild.build({
      stdin: {
        contents: `
import {createRoot} from "react-dom/client";
import {EmployeeDetail} from "./components/hrms/employee-detail";
import {ProfileProvider} from "./lib/supabase/profile-context";
import Payroll from "./app/dashboard/hrms/payroll/page";
import Exits from "./app/dashboard/hrms/exits/page";
import Expenses from "./app/dashboard/hrms/expenses/page";
const push=history.pushState.bind(history);
history.pushState=(...args)=>{push(...args);window.dispatchEvent(new Event("popstate"))};
createRoot(document.querySelector("main")).render(<ProfileProvider profile={{role:"super_admin",features:location.hash==="#disabled"?[]:["hrms_comp_off","hrms_helpdesk","hrms_loans"]}} allowedModuleIds={["hrms_core","hrms_self_service","hrms_performance","hrms_hiring"]}>{location.pathname.endsWith("payroll")?<Payroll/>:location.pathname.endsWith("exits")?<Exits/>:location.pathname.endsWith("expenses")?<Expenses/>:<EmployeeDetail id="${id}"/>}</ProfileProvider>);`,
        loader: "tsx",
        resolveDir: process.cwd(),
      },
      jsx: "automatic",
      bundle: true,
      write: false,
      define: { "process.env.NODE_ENV": '"production"' },
      plugins: [
        {
          name: "offline",
          setup(b) {
            b.onResolve({ filter: /^(next\/(navigation|link)|@\/lib\/supabase\/client)$/ }, (a) => ({
              path: a.path,
              namespace: "offline",
            }));
            b.onLoad({ filter: /.*/, namespace: "offline" }, (a) => ({
              resolveDir: process.cwd(),
              contents:
                a.path === "next/link"
                  ? 'export default "a"'
                  : a.path === "next/navigation"
                    ? `
import {useSyncExternalStore} from "react";
const subscribe=f=>{addEventListener("popstate",f);return ()=>removeEventListener("popstate",f)};
export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore(subscribe,()=>location.search));
export const usePathname=()=>location.pathname;
export const useRouter=()=>({push:url=>location.assign(url)});
`
                    : `
export function createClient(){return {auth:{getUser:async()=>({data:{user:{id:"admin"}}})},from(table){
const chain=new Proxy({},{get:(_,k)=>k==="then"?ok=>ok({data:table==="profiles"?{role:"super_admin",workspace_id:"zz"}:[]}):()=>chain});return chain;
}}}
`,
            }));
          },
        },
      ],
    })
  ).outputFiles[0].text;
(async () => {
  const js = await build();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1120, height: 850 } });
  page.setDefaultTimeout(5000);
  const errors = [],
    calls = [],
    writes = [];
  page.on("dialog", (dialog) => dialog.accept());
  page.on("pageerror", (e) => errors.push(e.message));
  let duplicateTest = false,
    duplicatePosts = 0,
    overrideDone = false;
  let fixed = false,
    stale = false;
  await page.route("**/*", (route) => {
    const r = route.request(),
      url = new URL(r.url()),
      p = url.pathname;
    if (r.isNavigationRequest())
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><html><body style="padding:20px;background:#f7f8fb;font-family:Inter,Arial"><main></main></body>',
      });
    if (process.env.HRMS_TEST_CSS && /^[-.a-zA-Z0-9_]+\.woff2$/.test(path.basename(p))) {
      const font = path.join(process.env.HRMS_TEST_CSS, "../media", path.basename(p));
      if (fs.existsSync(font)) return route.fulfill({ path: font, contentType: "font/woff2" });
    }
    if (!p.startsWith("/api/hrms/")) return route.abort();
    calls.push(p + url.search);
    if (p.endsWith("/payroll/runs"))
      return route.fulfill({
        json: {
          runs: [
            { id: "draft", status: "draft", month: 1, year: 2027, employee_count: 0, total_net: 0 },
            {
              id: "previous",
              month: 12,
              year: 2026,
              status: "approved",
              employee_count: 2,
              total_net: 39200.25,
              payment_revision: stale ? 1 : 0,
              employee_payments: stale
                ? { second: { amount: 14200.25, reference: "already-paid", at: "2027-01-01" } }
                : {},
              review_plan: {
                version: 2,
                excluded: [{ id: "held", reason: "Salary under review" }],
                evidence: {
                  people: [
                    { id, name: "Demo Employee" },
                    { id: "second", name: "Second Employee", code: "ZZ471" },
                    { id: "held", name: "Held Employee" },
                  ],
                },
                slips: [
                  { employee_id: id, net_salary: 25000 },
                  { employee_id: "second", net_salary: 14200.25 },
                ],
              },
            },
          ],
        },
      });
    if (p.endsWith("/runs/previous") && r.postDataJSON().action === "pay" && !stale) {
      stale = true;
      return route.fulfill({ status: 409, json: { error: "Payment records changed. Refresh the run first" } });
    }
    if (p.endsWith("/runs/previous")) {
      writes.push(r.postDataJSON());
      return route.fulfill({ json: { ok: true } });
    }
    if (p.endsWith("/attendance/admin-correction")) {
      const input = r.postDataJSON();
      assert.equal(input.employee_id, id);
      if (input.date === "2027-01-06") {
        if (input.action === "review")
          return route.fulfill({
            json: {
              name: "Demo Employee",
              start: "09:00",
              end: "12:00",
              mode: "office",
              status: "present",
              full: false,
              leaves: [],
              revision: "2",
            },
          });
        if (!input.confirmOverride)
          return route.fulfill({
            status: 409,
            json: { confirmation: "verify", error: "Shift rules give absent for 180 minutes." },
          });
        assert.equal(input.confirmOverride, "verify");
        overrideDone = true;
        return route.fulfill({ json: { ok: true } });
      }
      assert.equal(input.date, "2027-01-05");
      if (input.action === "review")
        return route.fulfill({
          json: {
            name: "Demo Employee",
            start: "09:00",
            end: "18:00",
            mode: "work_from_home",
            status: "work_from_home",
            full: true,
            leaves: ["Paid leave"],
            revision: "1",
          },
        });
      assert.equal(input.reason, "Wrong WFH");
      assert.equal(input.status, "on_leave");
      fixed = true;
      return route.fulfill({ json: { ok: true } });
    }
    if (p.endsWith("/runs/draft")) {
      const options = r.postDataJSON().options;
      const done = options.gaps?.[id]?.["2027-01-04"]?.decision === "paid";
      writes.push(r.postDataJSON());
      return route.fulfill({
        json: {
          cycle: { from: "2026-12-26", to: "2027-01-25" },
          net: 25000,
          rows: [
            {
              id,
              name: "Demo Employee",
              dailyGross: 1000,
              net: 25000,
              lop: 0,
              wfh: 0,
              expenses: 0,
              payout: 0,
              emi: 0,
              hasLeaveConflicts: true,
              conflictDates: fixed ? (overrideDone ? [] : ["2027-01-06"]) : ["2027-01-05"],
              warnings: ["Check approved leave against attendance on 2027-01-05 (absent)"],
              errors: done ? [] : ["Resolve missing workdays"],
              attendance: {
                expected: 20,
                accounted: 19,
                outside: 0,
                short: [],
                unpaid: [],
                missing: ["2027-01-04"],
                unresolved: done ? [] : ["2027-01-04"],
              },
            },
          ],
        },
      });
    }
    const prior = {
      id: "prior",
      last_working_day: "2025-01-01",
      next_joined_on: "2025-02-01",
      status: "completed",
      fnf_status: "settled",
    };
    if (duplicateTest && p.endsWith("/records/checklists")) {
      if (r.method() === "POST") {
        duplicatePosts++;
        return route.fulfill({ status: 409, json: { error: "Duplicate" } });
      }
      return route.fulfill({
        json: {
          records: [
            "Accept resignation & confirm last working day",
            "Knowledge transfer / handover",
            "Recover laptop, ID card & assets",
            "Revoke system & email access",
            "Exit interview",
            "Full & final settlement",
            "Issue relieving & experience letter",
          ].map((title) => ({ employee_id: id, title })),
        },
      });
    }
    const tasks = [
      {
        employee,
        employee_id: id,
        id: "old",
        kind: "offboarding",
        title: "Previous badge",
        prior_exit: prior,
        lifecycle_exit_id: "prior",
        done: false,
        owner: "hr",
      },
      {
        employee,
        employee_id: id,
        id: "new",
        kind: "offboarding",
        title: "Current badge",
        done: false,
        owner: "hr",
      },
    ];
    const records =
      p.endsWith("/records/checklists") && url.searchParams.get("kind") === "offboarding"
        ? tasks
        : p.endsWith("/records/exits")
          ? [
              {
                id: "exit",
                employee_id: id,
                employee,
                status: "completed",
                exit_type: "termination",
                last_working_day: "2026-01-15",
                fnf_status: "settled",
                fnf_amount: 500,
                reason: "Original",
                exit_interview_notes: "Before",
              },
            ]
          : p.endsWith("expenses")
            ? [
                {
                  id: "claim",
                  employee_id: id,
                  employee,
                  category: "travel",
                  amount: 1450,
                  expense_date: "2026-12-12",
                  status: "pending",
                },
              ]
            : [];
    if (r.method() !== "GET") {
      writes.push(r.postDataJSON());
      if (writes.at(-1).action === "left" && !writes.at(-1).payroll_ack)
        return route.fulfill({
          status: 409,
          json: { error: "Review approved payroll: 2025-12-26 to 2026-01-25" },
        });
      return route.fulfill({ json: { record: records[0] } });
    }
    return route.fulfill({
      json: p.includes("/records/")
        ? { me: { employeeId: "admin", isHR: true }, records }
        : p.endsWith("tax-statement")
          ? { employee, months: [], payslips: [], totals: {} }
          : p.endsWith("audit-logs")
            ? { audit_logs: [] }
            : p.endsWith("payslips")
              ? {
                  payslips: [
                    {
                      id: "slip",
                      employee,
                      month: 12,
                      year: 2026,
                      status: "final",
                      gross_salary: 26000,
                      total_deductions: 1000,
                      net_salary: 25000,
                    },
                  ],
                }
              : p.endsWith("payouts")
                ? { due: [], payouts: [] }
                : p.endsWith("balances")
                  ? { balances: [] }
                  : url.searchParams.has("settlement")
                    ? { assets: [], expenses: [], exits: [prior], loans: [], payouts: [], tasks }
                    : { employee, canEdit: true },
    });
  });
  async function open(p) {
    await page.goto("http://127.0.0.1:3005/dashboard/hrms/" + p);
    if (process.env.HRMS_TEST_CSS) {
      const dir = process.env.HRMS_TEST_CSS;
      for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".css")))
        await page.addStyleTag({
          content: fs.readFileSync(path.join(dir, file), "utf8").replace(/@import "[^"]+";/g, ""),
        });
    }
    await page.addScriptTag({ content: js });
  }
  async function capture(n) {
    if (process.env.HRMS_TEST_CAPTURE)
      await page.screenshot({ path: path.join(process.env.HRMS_TEST_CAPTURE, n + ".png"), fullPage: true });
  }
  try {
    await open("expenses");
    const link = await page.getByRole("link", { name: "Demo Employee" }).getAttribute("href");
    assert.equal(link, "/dashboard/hrms/employees/" + id + "?tab=records&section=expenses");
    await open(link.split("/hrms/")[1]);
    await page
      .getByText(/^travel$/i)
      .first()
      .waitFor();
    await capture("records");
    await page.getByRole("button", { name: /New Claim/i }).click();
    assert.equal(await page.locator("#employee_id").count(), 0);
    await page.locator("#amount").fill("120");
    await capture("form");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /save|create/i })
      .click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(writes[0].employee_id, id);
    for (const [label, key] of Object.entries({
      Assets: "assets",
      Loans: "loans",
      Tax: "tax-declarations",
      "Work from home": "wfh-requests",
      "Comp-off": "comp-offs",
      Goals: "goals",
      Reviews: "reviews",
      Onboarding: "checklists",
      Offboarding: "checklists",
      Helpdesk: "tickets",
    })) {
      const query =
        "/api/hrms/records/" +
        key +
        "?" +
        (key === "checklists" ? "kind=" + label.toLowerCase() + "&" : "") +
        "employee_id=" +
        id;
      await Promise.all([
        page.waitForResponse((r) => r.url().endsWith(query)),
        page
          .getByRole("navigation", { name: "Employee records" })
          .getByRole("link", { name: label, exact: true })
          .click(),
      ]);
      if (label === "Offboarding") {
        await page.getByText(/Previous employment.*1 still open/).waitFor();
        duplicateTest = true;
        const btn = page.getByText("Apply standard checklist");
        await Promise.all([page.waitForResponse((r) => r.url().includes("/records/checklists?")), btn.click()]);
        await page.waitForFunction(() =>
          Array.from(document.querySelectorAll("button")).some(
            (b) => b.textContent.includes("Apply standard checklist") && !b.disabled,
          ),
        );
        assert.equal(duplicatePosts, 0);
        duplicateTest = false;
        assert.equal(await page.getByText("0/1 done").count(), 2);
      }
    }
    assert(calls.some((u) => u.includes("tax-statement?") && u.endsWith("employee_id=" + id)));
    const tab = (label) => page.getByRole("tab", { name: label, exact: true }).click();
    await tab("Payroll");
    await page.getByText("Dec 2026").first().click();
    await page.getByRole("dialog").waitFor();
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await tab("Attendance");
    assert((await page.getByText("Review corrections").getAttribute("href")).endsWith("employee_id=" + id));
    await tab("Leaves");
    assert((await page.getByText("Apply for employee").getAttribute("href")).endsWith("employee_id=" + id));
    await tab("Employment & exit");
    assert(
      (await page.getByText(/Assigned assets/).getAttribute("href")).includes(id + "?tab=records&section=assets"),
    );
    await page.getByText(/Open offboarding tasks.*1/).waitFor();
    assert(
      (await page.getByText(/Previous employment.*1 unfinished/).getAttribute("href")).endsWith(
        "section=offboarding",
      ),
    );
    await capture("employment");
    await page.getByRole("button", { name: "Mark as left", exact: true }).click();
    const departure = page.getByRole("dialog");
    await departure.getByLabel("Exit type").selectOption("resignation");
    await departure.getByLabel("Last working day").fill("2026-01-15");
    await departure.getByLabel("Resignation date").fill("2026-01-01");
    await departure.getByLabel("Reason").fill("Test exit");
    await departure.getByRole("button", { name: "Mark as left" }).click();
    await departure.waitFor({ state: "hidden" });
    assert.equal(writes.at(-1).payroll_ack, "2025-12-26 to 2026-01-25");
    assert.equal(writes.at(-1).action, "left");
    assert.equal(writes.at(-1).last_working_day, "2026-01-15");
    assert.equal(writes.at(-1).exit_type, "resignation");
    assert.equal(writes.at(-1).resignation_date, "2026-01-01");
    await tab("Activity");
    await page.getByText("No matching entries.").waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await tab("Records");
    await page.getByLabel("Record type").selectOption("expenses");
    await page
      .getByText(/^travel$/i)
      .first()
      .waitFor();
    await capture("mobile");
    if (process.env.HRMS_TEST_CSS)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const count = calls.length;
    await open("employees/" + id + "?tab=records&section=loans#disabled");
    await page.getByText(/This section is unavailable/).waitFor();
    assert(!calls.slice(count).some((url) => url.includes("/records/loans")));
    await page.setViewportSize({ width: 1120, height: 850 });
    await open("exits");
    await page.getByTitle("Edit", { exact: true }).first().click();
    const editDialog = page.getByRole("dialog");
    const beforeSave = writes.length;
    await editDialog.getByRole("button", { name: "Save", exact: true }).click();
    await editDialog.waitFor({ state: "hidden" });
    assert.equal(writes.length, beforeSave);
    await page.getByTitle("Edit", { exact: true }).first().click();
    await editDialog.getByLabel("Exit interview notes").fill("Reviewed");
    assert.equal(await editDialog.locator("#fnf_amount,#fnf_status").count(), 0);
    await editDialog.getByRole("button", { name: "Save", exact: true }).click();
    await editDialog.waitFor({ state: "hidden" });
    assert.deepEqual(writes.at(-1), { exit_interview_notes: "Reviewed" });
    console.log("PASS Exits tab sends only changed notes on a settled exit");
    await open("payroll");
    await page.getByText(/unresolved exclusions from approved payroll/).waitFor();
    await page.getByText(/outstanding exclusions/).click();
    assert.equal(
      await page.getByText("Held Employee").getAttribute("href"),
      "/dashboard/hrms/employees/held?tab=payroll",
    );
    await page.getByRole("button", { name: "Payments", exact: true }).click();
    const firstRow = page.getByLabel("Select Demo Employee");
    const secondRow = page.getByLabel("Select Second Employee");
    for (const width of [1440, 1366, 390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await firstRow.scrollIntoViewIfNeeded();
      const before = await secondRow.boundingBox();
      await firstRow.check();
      assert.equal((await secondRow.boundingBox()).y, before.y);
      await secondRow.check();
      await page.getByText(/2 selected.*39,200.25/).waitFor();
      await firstRow.uncheck();
      await secondRow.uncheck();
    }
    await page.getByLabel("Search payments").fill("zz471");
    assert.equal(await firstRow.count(), 0);
    await page.getByText("Select matching unpaid").click();
    assert(await secondRow.isChecked());
    await page.getByLabel("Payment status").selectOption("paid");
    await page.getByText("No matching payments").waitFor();
    await page.getByLabel("Payment status").selectOption("all");
    await page.getByLabel("Search payments").fill("");
    await page.getByText("Select all remaining").click();
    await secondRow.uncheck();
    await page.getByText("Review payments").click();
    await page.getByText("Back", { exact: true }).click();
    assert(await firstRow.isChecked());
    assert(!(await secondRow.isChecked()));
    await page.getByText("Review payments").click();
    const chosen = await page.getByLabel("Selected employees").innerText();
    assert(chosen.includes("Demo Employee") && !chosen.includes("Second Employee"));
    await page.getByLabel("Payment reference").fill("ZZ-STALE");
    await page.getByText("Confirm payments", { exact: true }).click();
    await page.getByText(/already-paid/).waitFor();
    assert(await firstRow.isChecked());
    assert.equal(await secondRow.count(), 0);
    await page.getByText("Review payments").click();
    assert.equal(await page.getByLabel("Payment reference").inputValue(), "");
    await page.getByLabel("Payment reference").fill("ZZ-BATCH");
    await page.getByText("Confirm payments", { exact: true }).click();
    await page.getByLabel("Payment reference").waitFor({ state: "hidden" });
    assert.equal(writes.at(-1).payment_revision, 1);
    assert.equal(writes.at(-1).action, "pay");
    assert.deepEqual(writes.at(-1).employee_ids, [id]);
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Review", exact: true }).click();
    await page.getByText("Check payroll", { exact: true }).click();
    await page.getByText("Resolve multiple missing workdays as paid").click();
    await page.getByLabel("Range from").fill("2027-01-04");
    await page.getByLabel("Range to").fill("2027-01-04");
    await page.getByLabel("Demo Employee (1)", { exact: true }).check();
    await page.getByLabel("Bulk payment reason").fill("Verified");
    if (process.env.HRMS_TEST_CSS)
      assert(await page.getByRole("dialog").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await capture("payroll-mobile");
    await page.getByText("Apply paid days to review").click();
    await page.getByText("Check payroll", { exact: true }).click();
    await page.getByText(/I checked the attendance/).waitFor();
    assert.equal(writes.at(-1).options.gaps[id]["2027-01-04"].reason, "Verified");
    assert.equal(
      await page.getByText("Review leave", { exact: true }).getAttribute("href"),
      "/dashboard/hrms/employees/" + id + "?tab=leaves",
    );
    const correct = page.getByLabel("Correct attendance 2027-01-05");
    await correct.click();
    const saveFix = page.getByText("Keep leave and clear work");
    assert(await saveFix.isDisabled());
    await page.getByLabel("Correction reason").fill("Wrong WFH");
    await saveFix.click();
    await correct.waitFor({ state: "hidden" });
    await page.getByLabel("Correct attendance 2027-01-06").click();
    await page.getByLabel("Correction reason").fill("Approved client visit");
    const overrideSave = page.getByText("Save correction", { exact: true });
    await overrideSave.click();
    const acknowledgement = page.getByLabel("I confirm the attendance override");
    await acknowledgement.waitFor();
    assert(await overrideSave.isDisabled());
    await acknowledgement.check();
    await overrideSave.click();
    await overrideSave.waitFor({ state: "hidden" });
    assert(overrideDone);
    console.log("PASS existing checklist not duplicated, shift override requires confirmation");
    assert(fixed);
    console.log("PASS prior exclusions, payment payload, mobile payroll review and leave links");
    assert.deepEqual(errors, []);
    console.log(
      "PASS profile navigation, employee-specific forms, 11 sections, payslip, attendance, leave, settlement and activity",
    );
  } catch (e) {
    console.error(errors, await page.locator("body").innerText());
    throw e;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
