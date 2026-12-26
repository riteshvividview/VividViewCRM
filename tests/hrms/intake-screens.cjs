const { chromium } = require("playwright-core"),
  esbuild = require("esbuild"),
  assert = require("node:assert/strict");
(async () => {
  const js = esbuild.buildSync({
    stdin: {
      contents: `
 import {createRoot} from "react-dom/client"
 import Join from "./app/join/page"
 import {IntakeQueue,Review} from "./components/hrms/intake"
 const root=createRoot(document.querySelector("main"))
 root.render(location.hash?<Join/>:<IntakeQueue manual={()=>{}} review={row=>root.render(<Review row={row}/>)} />)`,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    jsx: "automatic",
    define: {
      "process.env.NEXT_PUBLIC_SUPABASE_URL": '"http://127.0.0.1:1"',
      "process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY": '"offline"',
      "process.env.NODE_ENV": '"production"',
    },
    bundle: true,
    write: false,
  }).outputFiles[0].text;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(4000);
    const token = "a".repeat(64),
      errors = [];
    page.on("pageerror", (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    const answers = {
      full_name: "Zz Person",
      phone: "9999999999",
      date_of_birth: "2001-01-01",
      current_address: "Zz office",
      emergency_contact_name: "Zz family",
      emergency_contact_relation: "Parent",
      emergency_contact_phone: "8888888888",
      pan_number: "abcde1234z",
      aadhaar_number: "234567890123",
      bank_name: "Zz bank",
      bank_account_number: "001234567",
      bank_ifsc: "ABCD0123456",
      confirm_account: "001234567",
      email: "zz@example.test",
    };
    let submitted = false;
    await page.route("**/*", (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.pathname === "/api/join") {
        const data = req.postDataBuffer().toString();
        if (data.includes("submit")) submitted = true;
        return route.fulfill({ json: { ok: true } });
      }
      if (url.pathname === "/api/hrms/intake")
        return route.fulfill({
          json:
            req.method() === "POST"
              ? { token }
              : url.search
                ? { answers, email: answers.email, documents: {} }
                : {
                    items: submitted
                      ? [{ id: "1", name: "Zz Person", state: "submitted" }]
                      : [],
                  },
        });
      return route.fulfill({ contentType: "text/html", body: "<main></main>" });
    });
    async function open(path) {
      await page.goto("http://localhost" + path);
      await page.addScriptTag({ content: "window.process={env:{}};" + js });
    }
    await open("/");
    await page.getByText("Generate onboarding link").click();
    assert.equal(
      await page.locator("input").inputValue(),
      "http://localhost/join#" + token,
    );
    await open("/join#" + token);
    for (const [key, v] of Object.entries(answers))
      await page.locator("[name=" + key + "]").fill(v);
    const png = { name: "card.png", mimeType: "image/png", buffer: Buffer.from("89504e470d0a1a0a00", "hex") };
    for (const slot of ["PAN front", "PAN back", "Aadhaar front", "Aadhaar back"])
      await page.locator(`[name="${slot}"]`).setInputFiles(png);
    await page.getByRole("button", { name: "Send code" }).click();
    await page.locator("[name=code]").fill("123456");
    await page.locator("[name=consent]").check();
    await page.getByText("Submit for review").click();
    await page.getByText("Details submitted").waitFor();
    assert(submitted);
    await open("/");
    await page.getByRole("button", { name: "Review" }).click();
    await page.getByText("Submitted by Zz Person").waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS mobile browser invitation, form, emailed-code UI, submission, review with mocked transport",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
