// Menu module browser test against a running app (npm run build && npm start) and the real Supabase project.
// Same QA accounts and env vars as e2e-phase1.mjs. Adds rows named "QA <time>"; remove afterwards in SQL:
//   delete from modifiers where name like 'QA %'; delete from products where name like 'QA %'; delete from menu_categories where name like 'QA %';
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
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: "locale", value: "en", url: B }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // Waiter: no menu editing
  await signIn(page, "qa-waiter@rms-test.invalid", process.env.QA_WAITER_PASSWORD);
  assert.ok(!(await page.locator("aside nav").innerText()).includes("Menu")); step("waiter has no Menu link");
  await page.goto(B + "/menu");
  await page.waitForURL(B + "/pos"); // redirect arrives after the loading screen step("waiter sent away from /menu");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login$/);

  // Owner builds a category and product
  await signIn(page, "qa-owner@rms-test.invalid", process.env.QA_OWNER_PASSWORD);
  await page.getByRole("link", { name: "Menu" }).click();
  await page.waitForURL(B + "/menu");
  const addCat = page.locator("form", { has: page.getByRole("button", { name: "Add category" }) });
  await addCat.locator("input[name=name]").fill(`${tag} cat`);
  await addCat.getByRole("button").click();
  await page.getByRole("heading", { name: `${tag} cat` }).waitFor(); step("category added");

  const addProd = page.locator("form", { has: page.getByRole("button", { name: "Add product" }) });
  await addProd.locator("select[name=category_id]").selectOption({ label: `${tag} cat` });
  await addProd.locator("input[name=name]").fill(`${tag} khachapuri`);
  await addProd.locator("input[name=price]").fill("abc");
  await addProd.getByRole("button").click();
  assert.match(await addProd.getByRole("status").innerText(), /Price must be/); step("bad price refused");
  await addProd.locator("select[name=category_id]").selectOption({ label: `${tag} cat` });
  await addProd.locator("input[name=name]").fill(`${tag} khachapuri`);
  await addProd.locator("input[name=price]").fill("12,5");
  await addProd.getByRole("button").click();
  const prod = page.locator("form", { has: page.locator(`input[name=name][value="${tag} khachapuri"]`) });
  await prod.waitFor();
  assert.equal(await prod.locator("input[name=price]").inputValue(), "12.50"); step("product added, 12,5 stored as 12.50");

  await prod.locator("input[name=price]").fill("13.40");
  await prod.getByRole("button", { name: "Save" }).click();
  await prod.getByText("Saved.").waitFor();
  await page.waitForTimeout(1000);
  assert.equal(await prod.locator("input[name=price]").inputValue(), "13.40", "price jumped back after save");
  await prod.locator("input[name=is_active]").uncheck();
  // "Saved." is still on screen from the previous save, so wait for this save's own request to finish
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), prod.getByRole("button", { name: "Save" }).click()]);
  await page.reload();
  assert.equal(await prod.locator("input[name=price]").inputValue(), "13.40");
  assert.equal(await prod.locator("input[name=is_active]").isChecked(), false); step("price edit and deactivate saved after reload");

  await addProd.locator("select[name=category_id]").selectOption({ label: `${tag} cat` });
  await addProd.locator("input[name=name]").fill(`${tag} khachapuri`);
  await addProd.locator("input[name=price]").fill("5");
  await addProd.getByRole("button").click();
  assert.equal(await addProd.getByRole("status").innerText(), "Name already exists"); step("duplicate name refused");

  const catSection = page.locator("section", { has: page.getByRole("heading", { name: `${tag} cat` }) });
  const addExtra = catSection.locator("form", { has: page.getByRole("button", { name: "+ Extra" }) });
  await addExtra.locator("input[name=name]").fill(`${tag} cheese`);
  await addExtra.locator("input[name=price]").fill("2,5");
  await addExtra.getByRole("button").click();
  const extra = catSection.locator("form", { has: page.locator(`input[name=name][value="${tag} cheese"]`) });
  await extra.waitFor();
  assert.equal(await extra.locator("input[name=price]").inputValue(), "2.50"); step("extra added to category, 2,5 stored as 2.50");

  assert.deepEqual(errors, []); step("no browser errors");
  await browser.close();
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
