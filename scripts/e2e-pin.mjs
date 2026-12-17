// PIN login screens. Needs QA accounts active. The final PIN sign-in needs SUPABASE_SECRET_KEY;
// without it (local) the test stops after checking the number pad.
//   QA_OWNER_PASSWORD=... node scripts/e2e-pin.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import assert from "node:assert";
const B = "http://localhost:3000";
const step = (m) => console.log("PASS", m);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: "locale", value: "en", url: B }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(B + "/login");
  assert.equal(await page.getByRole("button", { name: "5", exact: true }).count(), 0); step("unknown device: email login only, no PIN pad");
  await page.fill("input[name=email]", "qa-owner@rms-test.invalid");
  await page.fill("input[name=password]", process.env.QA_OWNER_PASSWORD);
  await page.locator("form button").last().click();
  await page.waitForURL(B + "/");
  await page.goto(B + "/employees");
  await page.getByRole("button", { name: "Allow PIN login on this device" }).click();
  await page.getByText("PIN login is on for this device.").waitFor(); step("owner allowed this device");

  const row = page.locator("tr", { hasText: "QA Test Waiter" }).locator("form", { has: page.getByLabel("PIN (4 digits)") });
  await row.getByLabel("PIN (4 digits)").fill("12a4");
  assert.ok(await row.getByLabel("PIN (4 digits)").evaluate((i) => !i.checkValidity())); step("PIN must be 4 digits");
  await row.getByLabel("PIN (4 digits)").fill("9876");
  await row.getByRole("button", { name: "Save" }).click();
  await row.getByText("PIN set").waitFor(); step("owner set waiter PIN");
  const me = page.locator("tr", { hasText: "QA Test Owner" }).locator("form", { has: page.getByLabel("PIN (4 digits)") });
  await me.getByLabel("PIN (4 digits)").fill("9876");
  await me.getByRole("button", { name: "Save" }).click();
  await me.getByText(/already used/).waitFor(); step("same PIN for two people refused");

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login$/);
  await page.getByText("Enter your PIN").waitFor(); step("allowed device shows PIN pad after sign out");

  if (process.env.SUPABASE_SECRET_KEY) {
    for (const d of "9876") await page.getByRole("button", { name: d, exact: true }).click();
    await page.waitForURL(B + "/pos"); step("PIN 9876 signed in the waiter");
  }
  assert.deepEqual(errors, []); step("no browser errors");
  await browser.close();
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
