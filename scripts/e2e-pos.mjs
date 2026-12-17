// POS browser test against a running app (npm run build && npm start) and the real Supabase project.
// Same QA accounts and env vars as e2e-phase1.mjs. Needs QA menu/table rows first (as database owner):
//   area 'QA Hall' with tables 'QA T1', 'QA T2'; category 'QA Food' with 'QA Khinkali' 1.20 and 'QA Lemonade' 4.50, extra 'QA Cheese' 2.00.
// Remove afterwards: QA orders (discounts, item extras, items, payments), then the QA rows.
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

async function signIn(page, email, password) {
  await page.goto(B + "/login");
  await page.fill("input[name=email]", email);
  await page.fill("input[name=password]", password);
  await page.locator("form button").last().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login")); // waiters land on /pos, managers on /
}
async function tap(page, name, expectTotal) {
  await openFood(page);
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.getByTestId("total").filter({ hasText: expectTotal }).waitFor();
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: "locale", value: "en", url: B }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // Waiter takes the order
  await signIn(page, "qa-waiter@rms-test.invalid", process.env.QA_WAITER_PASSWORD);
  await page.getByRole("link", { name: "POS / Cashier" }).click();
  await page.getByRole("button", { name: /QA T1/ }).click();
  await page.waitForURL(/\/pos\/[0-9a-f-]{36}$/);
  step("waiter opened table QA T1");
  await tap(page, "QA Khinkali", "1.20");
  await tap(page, "QA Khinkali", "2.40");
  await tap(page, "QA Khinkali", "3.60");
  await tap(page, "QA Lemonade", "8.10");
  assert.match(await page.locator("main aside").innerText(), /3 × QA Khinkali/); step("3 × khinkali on one line, total 8.10");
  assert.equal(await page.getByRole("button", { name: /Cash/ }).count(), 1, "waiter should see Cash");
  assert.equal(await page.getByRole("button", { name: "Cancel" }).count(), 0, "waiter should not cancel items");
  assert.equal(await page.getByRole("button", { name: "Apply discount" }).count(), 0, "waiter should not give discounts");
  step("waiter sees Cash/Card, cannot cancel items or give discounts");
  await openAll(page);
  await page.locator("select[name=table_id]").selectOption({ label: "QA Hall · QA T2" });
  await page.getByRole("button", { name: "Move to table" }).click();
  await page.getByRole("heading", { name: /QA T2/ }).waitFor(); step("waiter moved order to QA T2");
  await page.getByRole("link", { name: /Back/ }).click();
  await page.getByRole("link", { name: /QA T2/ }).first().waitFor();
  await page.getByRole("button", { name: /QA T1/ }).waitFor(); step("QA T2 shows as open order, QA T1 free");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login$/);

  // Owner (cashier rights) takes split payment
  await signIn(page, "qa-owner@rms-test.invalid", process.env.QA_OWNER_PASSWORD);
  await page.goto(B + "/pos");
  await page.getByRole("link", { name: /QA T2 · 8.10/ }).click();
  await page.waitForURL(/\/pos\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "÷2" }).click();
  assert.equal(await page.getByRole("textbox", { name: "Amount" }).inputValue(), "4.05");
  await page.getByRole("button", { name: /Card/ }).click(); // guest 1 pays half by card
  await page.getByTestId("due").filter({ hasText: "4.05" }).waitFor(); step("÷2: first card pays 4.05, 4.05 left");

  await openAll(page);
  await page.locator("li", { hasText: "QA Lemonade" }).locator("input[name=reason]").fill("test");
  await page.locator("li", { hasText: "QA Lemonade" }).getByRole("button", { name: "Cancel" }).click();
  await page.locator("p[role=alert]").waitFor();
  assert.match(await page.locator("p[role=alert]").innerText(), /More is already paid/); step("cancel below paid amount refused");

  await page.getByRole("textbox", { name: "Amount" }).fill("5");
  await page.getByRole("button", { name: /Cash/ }).click();
  await page.locator("p[role=alert]").filter({ hasText: "more than due" }).waitFor(); step("overpay refused");

  await page.getByRole("button", { name: /Card/ }).click(); // big button pays all that is due
  await page.waitForURL(/\/receipt$/);
  const receipt = await page.getByTestId("receipt").innerText();
  assert.match(receipt, /8\.10/); assert.match(receipt, /Not a fiscal receipt/); step("second card pays the rest, receipt shown");
  await page.getByRole("link", { name: /Back/ }).click();
  await page.getByRole("button", { name: /QA T1/ }).waitFor(); step("table free again");

  // Takeaway opened by mistake: add, cancel item, cancel order
  await page.getByRole("button", { name: "Takeaway" }).click();
  await page.waitForURL(/\/pos\/[0-9a-f-]{36}$/);
  await tap(page, "QA Lemonade", "4.50");
  await openAll(page);
  const discForm = page.locator("form", { has: page.getByRole("button", { name: "Apply discount" }) });
  await discForm.locator("select[name=kind]").selectOption("percent");
  await discForm.locator("input[name=value]").fill("10");
  await discForm.locator("input[name=reason]").fill("regular guest");
  await discForm.getByRole("button").click();
  await page.getByTestId("total").filter({ hasText: "4.05" }).waitFor();
  assert.match(await page.getByTestId("discount").innerText(), /0\.45/); step("10% discount: 4.50 - 0.45 = 4.05");
  await openAll(page);
  const rmForm = page.locator("form", { has: page.getByRole("button", { name: "Remove discount" }) });
  await rmForm.locator("input[name=reason]").fill("test");
  await rmForm.getByRole("button").click();
  await page.getByTestId("total").filter({ hasText: "4.50" }).waitFor(); step("discount removed");
  await openAll(page);
  await page.locator("select[name=modifier_id]").selectOption({ label: "QA Cheese +2.00 ₾" });
  await page.getByRole("button", { name: "+ Extra" }).click();
  await page.getByTestId("total").filter({ hasText: "6.50" }).waitFor(); step("extra cheese added: 4.50 + 2.00 = 6.50");
  const extraLine = page.locator("main aside div.pl-4", { hasText: "+ QA Cheese" });
  await extraLine.locator("input[name=reason]").fill("no cheese");
  await extraLine.getByRole("button", { name: "Cancel" }).click();
  await page.getByTestId("total").filter({ hasText: "4.50" }).waitFor(); step("extra cancelled with reason");
  await openAll(page);
  await page.locator("li", { hasText: "QA Lemonade" }).locator("input[name=reason]").fill("wrong item");
  await page.locator("li", { hasText: "QA Lemonade" }).getByRole("button", { name: "Cancel" }).click();
  await page.getByTestId("total").filter({ hasText: "0.00" }).waitFor();
  assert.match(await page.locator("main aside").innerText(), /Cancelled: wrong item/); step("item cancelled with reason, still listed");
  await openAll(page);
  await page.locator("form", { has: page.getByRole("button", { name: "Cancel order" }) }).locator("input[name=reason]").fill("test order");
  await page.getByRole("button", { name: "Cancel order" }).click();
  await page.waitForURL(B + "/pos"); step("takeaway order cancelled");

  assert.deepEqual(errors, []); step("no browser errors");
  await browser.close();
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
