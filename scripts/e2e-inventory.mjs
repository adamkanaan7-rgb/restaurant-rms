// Stock browser test against a running app (npm run build && npm start) and the real Supabase project.
// Same QA accounts, env vars and QA rows as e2e-pos.mjs (QA Hall/QA T1, QA Khinkali 1.20).
// Remove afterwards: stock_movements + recipe_items of ingredients named 'QA %', those ingredients, then the e2e-pos cleanup.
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
const name = `QA Flour ${Date.now()}`;

async function signIn(page, email, password) {
  await page.goto(B + "/login");
  await page.fill("input[name=email]", email);
  await page.fill("input[name=password]", password);
  await page.locator("form button").last().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await ctx.addCookies([{ name: "locale", value: "en", url: B }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const saved = (click) => Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), click]);

  await signIn(page, "qa-waiter@rms-test.invalid", process.env.QA_WAITER_PASSWORD);
  await page.goto(B + "/inventory");
  await page.waitForURL(B + "/pos"); // redirect arrives after the loading screen step("waiter cannot open stock");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login$/);

  await signIn(page, "qa-owner@rms-test.invalid", process.env.QA_OWNER_PASSWORD);
  await page.getByRole("link", { name: "Inventory" }).click();
  await page.waitForURL(/\/inventory$/);
  const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add ingredient" }) });
  await add.locator("input[name=name]").fill(name);
  await add.locator("input[name=low_stock]").fill("2");
  await saved(add.getByRole("button").click());
  const row = page.getByTestId("stock-row").filter({ hasText: name });
  await row.getByText("0 kg").waitFor(); step("ingredient added, stock 0 kg");

  const record = async (kind, q, cost) => {
    await row.locator("select[name=kind]").selectOption(kind);
    await row.locator("input[name=quantity]").fill(q);
    if (cost) await row.locator("input[name=unit_cost]").fill(cost);
    await saved(row.getByRole("button", { name: "Record" }).click());
  };
  await record("purchase", "5", "2,40");
  await row.getByText("5 kg").waitFor(); step("bought 5 kg");
  await record("waste", "1");
  await row.getByText("4 kg").waitFor(); step("waste 1 kg = 4 kg");
  await record("count", "3,5");
  await row.getByText("3.5 kg").waitFor(); step("counted 3.5 kg");
  await record("waste", "-1");
  await row.getByText("Quantity must be").waitFor(); step("negative quantity refused");

  // Recipe: 1 QA Khinkali uses 0.75 kg (test value)
  await page.locator("select[name=product]").selectOption({ label: "QA Khinkali" });
  await page.getByRole("button", { name: "Show" }).click();
  await page.waitForURL(/product=/);
  const recipe = page.getByTestId("recipe");
  await recipe.locator("select[name=ingredient_id]").selectOption({ label: `${name} (kg)` });
  await recipe.locator("input[name=quantity]").last().fill("0.75");
  await saved(recipe.getByRole("button", { name: "Add" }).click());
  await recipe.locator("input[name=quantity][aria-label=Qty]").waitFor(); step("recipe line added");

  // Sell 2 khinkali and pay in full: 3.5 - 1.5 = 2 kg, which is at the warn level
  await page.goto(B + "/pos");
  await page.getByRole("button", { name: /QA T1/ }).click();
  await page.waitForURL(/\/pos\/[0-9a-f-]{36}$/);
  for (const total of ["1.20", "2.40"]) {
    await openFood(page);
    await page.getByRole("button", { name: /QA Khinkali/ }).click();
    await page.getByTestId("total").filter({ hasText: total }).waitFor();
  }
  await page.getByRole("button", { name: /Cash/ }).click();
  await page.waitForURL(/\/receipt$/);
  await page.goto(B + "/inventory");
  await row.getByText("2 kg").waitFor(); step("paid order deducted 1.5 kg");
  assert.match(await page.getByTestId("low-stock").innerText(), new RegExp(name)); step("low stock warning shown");
  assert.match(await page.getByTestId("moves").innerText(), /Sold/); step("sale listed in last movements");

  assert.deepEqual(errors, []); step("no browser errors");
  await browser.close();
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
