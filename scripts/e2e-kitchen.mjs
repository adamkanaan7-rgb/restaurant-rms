// Kitchen browser test against a running app (npm run build && npm start) and the real Supabase project.
// Same QA accounts, env vars and QA rows as e2e-pos.mjs, plus station 'QA Grill' on 'QA Khinkali' (QA Lemonade: no station).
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
async function signOut(page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login$/);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: "locale", value: "en", url: B }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // A kitchen screen is already open (owner has kitchen rights) before the order is sent
  const ctx2 = await browser.newContext();
  await ctx2.addCookies([{ name: "locale", value: "en", url: B }]);
  const screen = await ctx2.newPage();
  screen.on("pageerror", (e) => errors.push(e.message));
  await signIn(screen, "qa-owner@rms-test.invalid", process.env.QA_OWNER_PASSWORD);
  await screen.goto(B + "/kitchen");

  // Waiter orders and sends
  await signIn(page, "qa-waiter@rms-test.invalid", process.env.QA_WAITER_PASSWORD);
  await page.goto(B + "/kitchen");
  await page.waitForURL(B + "/pos"); // redirect arrives after the loading screen step("waiter cannot open the kitchen screen (sent to POS)");
  await page.goto(B + "/pos");
  await page.getByRole("button", { name: /QA T1/ }).click();
  await page.waitForURL(/\/pos\/[0-9a-f-]{36}$/);
  const orderUrl = page.url();
  for (const [name, total] of [["QA Khinkali", "1.20"], ["QA Khinkali", "2.40"], ["QA Lemonade", "6.90"]]) {
    await openFood(page);
    await page.getByRole("button", { name: new RegExp(name) }).click();
    await page.getByTestId("total").filter({ hasText: total }).waitFor();
  }
  await page.getByRole("button", { name: "Send to kitchen" }).click();
  await page.getByTestId("kitchen-status").filter({ hasText: "New" }).waitFor();
  assert.equal(await page.getByTestId("kitchen-status").count(), 1, "lemonade has no station and must not be sent");
  assert.equal(await page.getByRole("button", { name: "Send to kitchen" }).count(), 0);
  step("sent: khinkali to kitchen, lemonade not");
  await screen.getByTestId("ticket").filter({ hasText: "QA T1" }).waitFor({ timeout: 10000 });
  step("open kitchen screen showed the new ticket by itself (no reload)");
  await ctx2.close();
  await signOut(page);

  // Cook (owner has kitchen rights) works the ticket on the QA Grill screen
  await signIn(page, "qa-owner@rms-test.invalid", process.env.QA_OWNER_PASSWORD);
  await page.getByRole("link", { name: "Kitchen display" }).click();
  await page.getByRole("link", { name: "QA Grill" }).click();
  await page.waitForURL(/station=/);
  const ticket = page.getByTestId("ticket").filter({ hasText: "QA T1" });
  await ticket.getByText("2 × QA Khinkali").waitFor();
  assert.ok(!(await ticket.innerText()).includes("Lemonade")); step("ticket on QA Grill screen: 2 × QA Khinkali, no lemonade");
  await ticket.getByRole("button", { name: "Start" }).click();
  await ticket.getByText("Cooking").waitFor(); step("cook started");
  await ticket.getByRole("button", { name: "Ready" }).click();
  await ticket.getByRole("button", { name: "Served" }).waitFor(); step("cook marked ready");
  await signOut(page);

  // Waiter sees Ready and serves
  await signIn(page, "qa-waiter@rms-test.invalid", process.env.QA_WAITER_PASSWORD);
  await page.goto(orderUrl);
  await page.getByTestId("kitchen-status").filter({ hasText: "Ready" }).waitFor();
  await page.getByRole("button", { name: "Served" }).click();
  await page.getByTestId("kitchen-status").filter({ hasText: "Served" }).waitFor(); step("waiter saw Ready and marked served");
  await signOut(page);

  await signIn(page, "qa-owner@rms-test.invalid", process.env.QA_OWNER_PASSWORD);
  await page.goto(B + "/kitchen");
  await page.waitForTimeout(500);
  assert.equal(await page.getByTestId("ticket").filter({ hasText: "QA T1" }).count(), 0); step("served ticket left the kitchen screen");

  assert.deepEqual(errors, []); step("no browser errors");
  await browser.close();
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
