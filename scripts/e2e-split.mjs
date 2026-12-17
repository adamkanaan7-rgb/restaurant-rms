// Separate bill + join tables browser test against a running app and the real Supabase project.
// Same QA accounts, env vars, QA rows and cleanup as e2e-pos.mjs.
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

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await ctx.addCookies([{ name: "locale", value: "en", url: B }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const total = (v) => page.getByTestId("total").filter({ hasText: v }).waitFor();
  const tap = async (name, v) => { await openFood(page); await page.getByRole("button", { name: new RegExp(name) }).click(); await total(v); };

  await page.goto(B + "/login");
  await page.fill("input[name=email]", "qa-owner@rms-test.invalid");
  await page.fill("input[name=password]", process.env.QA_OWNER_PASSWORD);
  await page.locator("form button").last().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));

  // QA T1: 2 khinkali + lemonade = 6.90; one khinkali to a separate bill
  await page.goto(B + "/pos");
  await page.getByRole("button", { name: /QA T1/ }).click();
  await page.waitForURL(/\/pos\/[0-9a-f-]{36}$/);
  const t1 = page.url();
  await tap("QA Khinkali", "1.20"); await tap("QA Khinkali", "2.40"); await tap("QA Lemonade", "6.90");
  const splitOne = async () => {
    await page.getByRole("link", { name: /Split bill/ }).click();
    await page.getByTestId("split").getByRole("button", { name: /QA Khinkali/ }).first().click();
    await page.getByTestId("split-total").filter({ hasText: "1.20" }).waitFor();
  };
  await splitOne(); step("split screen: tapped khinkali, separate bill 1.20");
  await page.getByRole("button", { name: /Undo split/ }).click();
  await total("6.90"); step("undo split: back to one bill 6.90");
  await splitOne();
  await page.getByRole("link", { name: /Done/ }).click();
  await total("5.70"); step("1 khinkali moved: main bill 5.70");
  await openAll(page); await page.getByTestId("bills").getByRole("link", { name: /Separate bill/ }).click();
  await total("1.20"); step("separate bill 1.20");
  await page.getByRole("button", { name: /Cash/ }).click();
  await page.waitForURL(/\/receipt$/);
  assert.match(await page.getByTestId("receipt").innerText(), /1 × QA Khinkali[\s\S]*1\.20/); step("separate bill paid, own receipt");

  // QA T2: lemonade, then join into QA T1
  await page.goto(B + "/pos");
  await page.getByRole("button", { name: /QA T2/ }).click();
  await page.waitForURL(/\/pos\/[0-9a-f-]{36}$/);
  await tap("QA Lemonade", "4.50");
  await openAll(page);
  const into = page.locator("select[name=into] option", { hasText: "QA T1" });
  await page.locator("select[name=into]").selectOption(await into.getAttribute("value"));
  await page.getByRole("button", { name: "Join with table" }).click();
  await page.waitForURL(t1);
  await total("10.20"); step("QA T2 joined into QA T1: 5.70 + 4.50 = 10.20");
  await page.getByRole("button", { name: /Cash/ }).click();
  await page.waitForURL(/\/receipt$/);
  await page.goto(B + "/pos");
  await page.getByRole("button", { name: /QA T2/ }).waitFor(); step("both tables free after paying");

  assert.deepEqual(errors, []); step("no browser errors");
  await browser.close();
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
