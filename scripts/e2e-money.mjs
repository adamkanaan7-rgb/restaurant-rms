// Phase 5 browser test (expenses, shifts, reports) against a running app and the real Supabase project.
// Same QA accounts, env vars and QA rows as e2e-pos.mjs.
// Remove afterwards: employee_shifts of QA accounts, expenses + expense_categories named 'QA %', then the e2e-pos cleanup.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import assert from "node:assert";
const B = "http://localhost:3000";
const step = (m) => console.log("PASS", m);
// Order screen: products sit behind their section button; extras, cancel, move, discount behind "⋯" / "More".
async function openFood(page) {
  if (await page.locator("form button", { hasText: "QA Khinkali" }).count()) return;
  await page.getByRole("link", { name: "QA Food", exact: true }).click();
  await page.waitForURL(/cat=/);
}
const openAll = (page) => page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
const cat = `QA Rent ${Date.now()}`;

async function signIn(page, email, password) {
  await page.goto(B + "/login");
  await page.fill("input[name=email]", email);
  await page.fill("input[name=password]", password);
  await page.locator("form button").last().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}
async function signOut(page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login$/);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await ctx.addCookies([{ name: "locale", value: "en", url: B }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const saved = (click) => Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), click]);
  const money = async (id) => Number((await page.getByTestId(id).innerText()).replace(/[^\d.-]/g, ""));

  // Waiter: shift button works, no money pages
  await signIn(page, "qa-waiter@rms-test.invalid", process.env.QA_WAITER_PASSWORD);
  for (const p of ["/reports", "/expenses"]) {
    await page.goto(B + p);
    await page.waitForURL(B + "/pos"); // redirect arrives after the loading screen
  }
  step("waiter cannot open reports or expenses");
  if (await page.getByTestId("on-shift").count()) await page.getByRole("button", { name: "End shift" }).click(); // left over from a failed run
  await page.getByRole("button", { name: "Start shift" }).click();
  await page.getByTestId("on-shift").waitFor(); step("waiter started shift");
  await signOut(page);

  // Owner: expenses
  await signIn(page, "qa-owner@rms-test.invalid", process.env.QA_OWNER_PASSWORD);
  await page.getByRole("link", { name: "Expenses", exact: true }).click();
  await page.waitForURL(/\/expenses$/);
  const before = await money("expense-total");
  const addCat = page.locator("form").filter({ has: page.getByRole("button", { name: "Add category" }) });
  await addCat.locator("input[name=name]").fill(cat);
  await saved(addCat.getByRole("button").click());
  await page.reload();
  const addExp = page.locator("form").filter({ has: page.getByRole("button", { name: "Add expense" }) });
  await addExp.locator("select[name=category_id]").selectOption({ label: cat });
  await addExp.locator("input[name=amount]").fill("45,50");
  await addExp.locator("input[name=note]").fill("QA test");
  await saved(addExp.getByRole("button").click());
  await page.reload();
  assert.equal((await money("expense-total")).toFixed(2), (before + 45.5).toFixed(2)); step("expense 45.50 added to total");
  const exp = page.getByTestId("expense").filter({ hasText: cat });
  await exp.locator("input[name=reason]").fill("entered by mistake");
  await exp.getByRole("button", { name: "Cancel" }).click();
  await exp.locator("input[name=reason]").waitFor({ state: "detached" });
  assert.equal((await money("expense-total")).toFixed(2), before.toFixed(2)); step("cancelled expense left the total, still listed");
  await addExp.locator("select[name=category_id]").selectOption({ label: cat });
  await addExp.locator("input[name=amount]").fill("10");
  await saved(addExp.getByRole("button").click());

  // Sell one lemonade so today has revenue
  await page.getByRole("link", { name: "Reports", exact: true }).click();
  await page.waitForURL(/\/reports$/);
  const rev0 = await money("revenue");
  await page.goto(B + "/pos");
  await page.getByRole("button", { name: /QA T1/ }).click();
  await page.waitForURL(/\/pos\/[0-9a-f-]{36}$/);
  await openFood(page);
  await page.getByRole("button", { name: /QA Lemonade/ }).click();
  await page.getByTestId("total").filter({ hasText: "4.50" }).waitFor();
  await page.getByRole("button", { name: /Cash/ }).click();
  await page.waitForURL(/\/receipt$/);

  // Report
  await page.goto(B + "/reports");
  assert.equal((await money("revenue")).toFixed(2), (rev0 + 4.5).toFixed(2)); step("report revenue went up by 4.50");
  assert.match(await page.getByTestId("top-items").innerText(), /QA Lemonade/); step("lemonade in top items");
  assert.match(await page.getByTestId("hours").innerText(), /QA Test Waiter/); step("waiter hours listed");
  const net = await money("net"), gross = await money("gross"), expenses = await money("expenses");
  assert.equal(net.toFixed(2), (gross - expenses).toFixed(2)); step("net = gross - expenses");
  const staff = page.getByTestId("staff-now").locator("li").filter({ hasText: "QA Test Waiter" });
  await staff.getByRole("button", { name: "End shift" }).click();
  await staff.waitFor({ state: "detached" }); step("manager ended the waiter's shift");
  await page.goto(B + "/");
  await page.getByTestId("today-numbers").waitFor(); step("home shows today's numbers");

  assert.deepEqual(errors, []); step("no browser errors");
  await browser.close();
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
