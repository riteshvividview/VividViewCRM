const { chromium } = require("playwright-core"),
  esbuild = require("esbuild"),
  assert = require("node:assert/strict");
(async () => {
  const js = esbuild.buildSync({
    stdin: {
      contents: `
import {createRoot} from "react-dom/client";
import {PayrollPayments} from "./components/hrms/payroll-payments";
import {PayrollReview} from "./components/hrms/payroll-review";
import {EmploymentActions} from "./components/hrms/employment-actions";
const mode=location.hash.slice(1);
createRoot(document.querySelector('main')).render(mode==='payment'?<PayrollPayments items={[{employee_id:"one",net_salary:100},{employee_id:"two",net_salary:50}]} people={[{id:"one",name:"One"},{id:"two",name:"Two"}]} paid={{two:{amount:50,reference:"old",at:"2026-01-04"}}} busy={false} submit={async(ids,reference,undo)=>{await fetch("/payment",{method:"POST",body:JSON.stringify({ids,reference,undo})});return true}}/>:mode==='pay'?<PayrollReview run={{id:"run",month:12,year:2026,processed_at:null}} close={()=>{}} saved={async()=>{}}/>:<EmploymentActions employee={{id:'emp',status:mode,date_of_exit:mode==='terminated'?'2025-01-01':null}} reload={async()=>{}}/>);`,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    jsx: "automatic",
    define: {
      "process.env.NODE_ENV": '"production"',
      "process.env.NEXT_PUBLIC_SUPABASE_URL": '"http://127.0.0.1:1"',
      "process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY": '"offline"',
    },
    bundle: true,
    write: false,
  }).outputFiles[0].text;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    for (const mode of ["pay", "payment", "terminated", "active"]) {
      const page = await browser.newPage();
      page.setDefaultTimeout(3500);
      const posts = [],
        errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("dialog", (d) => d.accept());
      await page.route("**/*", (route) => {
        const req = route.request();
        if (req.isNavigationRequest()) return route.fulfill({ contentType: "text/html", body: "<main></main>" });
        if (req.method() === "POST") posts.push(req.postDataJSON());
        return route.fulfill({
          json:
            mode === "pay"
              ? {
                  rows: [
                    {
                      id: "emp",
                      name: "Test",
                      dailyGross: 100,
                      net: 100,
                      lop: 0,
                      expenses: 0,
                      payout: 0,
                      emi: 0,
                      wfh: 0,
                      errors: [],
                      attendance: {
                        expected: 2,
                        accounted: 1,
                        missing: ["2026-12-25"],
                        short: [],
                        unpaid: [],
                        outside: 20,
                        unresolved: ["2026-12-25"],
                      },
                      issueKey: "WFH exception",
                      warnings: ["Check"],
                    },
                  ],
                  net: 100,
                  token: "test",
                  cycle: { from: "2026-11-26", to: "2026-12-25" },
                }
              : { assets: [], exits: [], tasks: [], expenses: [], loans: [], payouts: [] },
        });
      });
      await page.goto("http://127.0.0.1:3005/#" + mode);
      await page.addScriptTag({ content: js });
      const click = (name) => page.getByRole("button", { name, exact: true }).click();
      try {
        if (mode === "pay") {
          await page.locator("input[type=date]").fill("2026-12-24");
          await click("Check payroll");
          await page.getByText("Resolve multiple missing workdays as paid").click();
          await page.getByLabel("Range from").fill("2026-12-24");
          await page.getByLabel("Range to").fill("2026-12-25");
          await page.getByLabel("Test (1)", { exact: true }).check();
          await page.getByLabel("Bulk payment reason").fill("Bulk verified");
          await click("Apply paid days to review");
          await click("Check payroll");
          assert.equal(posts.at(-1).options.gaps.emp["2026-12-25"].reason, "Bulk verified");
          await page.getByLabel("Exclude from this cycle").check();
          await page.getByLabel("Exclusion reason for Test").fill("Hold");
          await page.getByLabel("Exclude from this cycle").uncheck();
          await page.getByText(/unresolved · Review/).click();
          await page.getByLabel("Test 2026-12-25").selectOption("paid");
          await page.getByLabel("Reason for 2026-12-25").fill("Verified");
          await page.getByLabel("I checked these WFH").check();
          await page.getByLabel("Adjustment for Test").fill("-100");
          await page.getByLabel("Reason for Test").fill("Test correction");
          await click("Check payroll");
          await page.getByText(/I checked the attendance/).click();
          await click("Save draft");
          await page.waitForTimeout(100);
          assert.equal(posts.at(-1).options.gaps.emp["2026-12-25"].reason, "Verified");
          assert.equal(posts.at(-1).options.wfhReviews.emp, "WFH exception");
          assert.equal(posts.at(-1).action, "process");
          assert.equal(posts.at(-1).options.adjustments.emp.amount, -100);
          assert.equal(posts.at(-1).options.from, "2026-12-24");
        } else if (mode === "payment") {
          await click("Select all remaining");
          await click("Review payments");
          await page.getByLabel("Payment reference").fill("Batch");
          await click("Confirm payments");
          await page.getByLabel("Payment reference").waitFor({ state: "hidden" });
          assert.deepEqual(posts[0], { ids: ["one"], reference: "Batch", undo: false });
          await click("Correct record");
          await page.getByLabel("Reason for correction").fill("Reference error");
          await click("Reopen payment");
          await page.getByLabel("Reason for correction").waitFor({ state: "hidden" });
          assert.deepEqual(posts[1], { ids: ["two"], reference: "Reference error", undo: true });
        } else {
          await page.getByLabel("Reason").fill("Test");
          if (mode === "active") await page.locator("input[type=date]").fill("2026-12-25");
          await click(mode === "active" ? "Start notice" : "Revive employee");
          await page.waitForTimeout(100);
          assert.equal(
            mode === "active" ? posts[0].status : posts[0].action,
            mode === "active" ? "approved" : "revive",
          );
        }
        assert.deepEqual(errors, []);
        console.log("PASS browser", mode);
      } catch (e) {
        console.log(errors, await page.locator("body").innerText());
        throw e;
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.log(e.message);
  process.exitCode = 1;
});
