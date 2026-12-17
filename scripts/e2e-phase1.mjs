// Phase 1 browser test against a running app (npm run build && npm start) and the real Supabase project.
// Needs Playwright installed and the QA accounts. Passwords come from env vars, never from this file:
//   QA_OWNER_PASSWORD=... QA_WAITER_PASSWORD=... node scripts/e2e-phase1.mjs
// It changes the QA waiter (role -> cashier, inactive); reset afterwards in SQL:
//   update employees set role_id='waiter', is_active=true where full_name='QA Test Waiter';
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright"); // require() so a globally installed Playwright is found too
import assert from "node:assert";
const pw = { owner: process.env.QA_OWNER_PASSWORD, waiter: process.env.QA_WAITER_PASSWORD };
const B = "http://localhost:3000";
const OWNER = "qa-owner@rms-test.invalid", WAITER = "qa-waiter@rms-test.invalid";
const step = (m) => console.log("PASS", m);

async function signIn(page, email, password) {
  await page.goto(B + "/login");
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', password);
  await page.locator("form button").last().click();
}
const navText = async (page) => (await page.locator("aside nav").innerText());

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext()).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(B + "/");
  assert.match(page.url(), /\/login$/); step("signed-out visitor sent to /login");
  assert.ok((await page.content()).includes("შესვლა")); step("Georgian is default");

  await signIn(page, OWNER, "wrong-password-123");
  await page.getByRole("alert").waitFor();
  assert.match(page.url(), /\/login/); step("wrong password refused");

  // Waiter
  await signIn(page, WAITER, pw.waiter);
  await page.waitForURL(B + "/pos"); // waiters land on the POS
  let nav = await navText(page);
  assert.ok(!nav.includes("თანამშრომლები"), "waiter should not see Employees"); step("waiter signed in, no Employees link");
  await page.goto(B + "/employees");
  await page.waitForURL(B + "/pos"); // redirect arrives after the loading screen step("waiter sent away from /employees");
  await page.getByRole("button", { name: "გასვლა" }).click();
  await page.waitForURL(/\/login$/);
  await page.goto(B + "/");
  assert.match(page.url(), /\/login$/); step("waiter sign-out works");

  // Owner, switch to English
  await signIn(page, OWNER, pw.owner);
  await page.waitForURL(B + "/");
  await page.getByRole("button", { name: "РУС" }).click();
  await page.getByRole("button", { name: "Выйти" }).waitFor();
  assert.ok((await navText(page)).includes("Сотрудники")); step("Russian language works");
  await page.getByRole("button", { name: "ENG" }).click();
  await page.getByRole("button", { name: "Sign out" }).waitFor();
  nav = await navText(page);
  assert.ok(nav.includes("Employees")); step("owner signed in, language switched to English, Employees link shown");

  await page.getByRole("link", { name: "Employees" }).click();
  await page.waitForURL(B + "/employees");
  const row = page.locator("tr", { hasText: "QA Test Waiter" }).locator("form", { has: page.locator("select[name=role_id]") });
  await row.locator("select[name=role_id]").selectOption("cashier");
  await row.getByRole("button", { name: "Save" }).click();
  await row.getByRole("status").waitFor();
  assert.equal(await row.getByRole("status").innerText(), "Saved."); step("owner changed waiter's role to Cashier");
  await page.waitForTimeout(1000);
  assert.equal(await row.locator("select[name=role_id]").inputValue(), "cashier", "role dropdown jumped back after save");
  step("role dropdown still shows Cashier after save");

  await row.locator("input[name=is_active]").uncheck();
  await row.getByRole("button", { name: "Save" }).click();
  await page.locator("tr", { hasText: "QA Test Waiter" }).getByText("Inactive").waitFor();
  await page.reload();
  assert.equal(await page.locator("tr", { hasText: "QA Test Waiter" }).locator("select[name=role_id]").inputValue(), "cashier", "deactivating reverted the role");
  step("owner deactivated waiter, role kept as Cashier");

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login$/);
  await page.getByRole("button", { name: "ქარ" }).click(); // back to Georgian for the next person
  await page.getByRole("button", { name: "ქარ", pressed: true }).waitFor();

  await signIn(page, WAITER, pw.waiter);
  await page.waitForURL(/\/login\?error=inactive/);
  assert.ok((await page.content()).includes("არააქტიურია")); step("deactivated waiter refused with message");
  await page.goto(B + "/employees");
  assert.match(page.url(), /\/login/); step("deactivated waiter cannot open pages");

  assert.deepEqual(errors, []); step("no browser errors");
  await browser.close();
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
