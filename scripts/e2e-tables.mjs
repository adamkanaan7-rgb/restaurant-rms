// Tables module browser test against a running app (npm run build && npm start) and the real Supabase project.
// Same QA accounts and env vars as e2e-phase1.mjs. Adds rows named "QA <time>"; remove afterwards in SQL:
//   delete from restaurant_tables where name like 'QA %'; delete from dining_areas where name like 'QA %';
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import assert from "node:assert";
const B = "http://localhost:3000";
const step = (m) => console.log("PASS", m);
const tag = `QA ${Date.now()}`;

async function signIn(page, email, password) {
  await page.goto(B + "/login");
  await page.fill("input[name=email]", email);
  await page.fill("input[name=password]", password);
  await page.locator("form button").last().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login")); // waiters land on /pos, managers on /
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await ctx.addCookies([{ name: "locale", value: "en", url: B }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // Waiter: no table editing
  await signIn(page, "qa-waiter@rms-test.invalid", process.env.QA_WAITER_PASSWORD);
  assert.ok(!(await page.locator("aside nav").innerText()).includes("Tables")); step("waiter has no Tables link");
  await page.goto(B + "/tables");
  await page.waitForURL(B + "/pos"); // redirect arrives after the loading screen step("waiter sent away from /tables");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login$/);

  // Owner builds an area and table
  await signIn(page, "qa-owner@rms-test.invalid", process.env.QA_OWNER_PASSWORD);
  await page.getByRole("link", { name: "Tables" }).click();
  await page.waitForURL(B + "/tables");
  const addCat = page.locator("form", { has: page.getByRole("button", { name: "Add area" }) });
  await addCat.locator("input[name=name]").fill(`${tag} area`);
  await addCat.getByRole("button").click();
  await page.getByRole("heading", { name: `${tag} area` }).waitFor(); step("area added");

  const addProd = page.locator("form", { has: page.getByRole("button", { name: "Add table" }) });
  await addProd.locator("select[name=area_id]").selectOption({ label: `${tag} area` });
  await addProd.locator("input[name=name]").fill(`${tag} T5`);
  await addProd.locator("input[name=seats]").fill("4");
  await addProd.getByRole("button").click();
  const prod = page.locator("form", { has: page.locator(`input[name=name][value="${tag} T5"]`) });
  await prod.waitFor();
  assert.equal(await prod.locator("input[name=seats]").inputValue(), "4"); step("table added");

  // Floor plan: drag the new table to the middle of its area's plan; it stays there after reload
  const areaSection = page.locator("section", { has: page.getByRole("heading", { name: `${tag} area` }) });
  const editor = areaSection.getByTestId("floor-editor");
  const tile = editor.getByRole("button", { name: new RegExp(`${tag} T5`) });
  await editor.scrollIntoViewIfNeeded(); // the mouse only reaches what is on screen
  const eb = await editor.boundingBox(), tb = await tile.boundingBox();
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST"),
    (async () => {
      await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
      await page.mouse.down();
      await page.mouse.move(eb.x + eb.width / 2, eb.y + eb.height / 2, { steps: 8 });
      await page.mouse.up();
    })(),
  ]);
  await page.reload();
  const left = parseFloat(await areaSection.getByTestId("floor-editor").getByRole("button", { name: new RegExp(`${tag} T5`) }).evaluate((el) => el.style.left));
  assert.ok(left > 35 && left < 55, `table should sit near the middle after reload, left=${left}%`); step(`table dragged on floor plan, saved (left ${left}%)`);

  await prod.locator("input[name=seats]").fill("6");
  await prod.getByRole("button", { name: "Save" }).click();
  await prod.getByText("Saved.").waitFor();
  await page.waitForTimeout(1000);
  assert.equal(await prod.locator("input[name=seats]").inputValue(), "6", "seats jumped back after save");
  await prod.locator("input[name=is_active]").uncheck();
  // "Saved." is still on screen from the previous save, so wait for this save's own request to finish
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), prod.getByRole("button", { name: "Save" }).click()]);
  await page.reload();
  assert.equal(await prod.locator("input[name=seats]").inputValue(), "6");
  assert.equal(await prod.locator("input[name=is_active]").isChecked(), false); step("seats edit and deactivate saved after reload");

  await addProd.locator("select[name=area_id]").selectOption({ label: `${tag} area` });
  await addProd.locator("input[name=name]").fill(`${tag} T5`);
  await addProd.locator("input[name=seats]").fill("2");
  await addProd.getByRole("button").click();
  assert.equal(await addProd.getByRole("status").innerText(), "Name already exists"); step("duplicate name refused");

  assert.deepEqual(errors, []); step("no browser errors");
  await browser.close();
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
