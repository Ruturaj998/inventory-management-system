import { writeFileSync, statSync, existsSync } from "node:fs";
import { spawnSync, execFileSync } from "node:child_process";
import { request } from "node:http";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright-core";
import { createServer } from "node:net";
test("Stockroom desktop, mobile and inventory integrity", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "stockroom-"));
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((r) => socket.close(r));
  const base = "http://127.0.0.1:" + port;
  const access = join(dir, "accounts.txt");
  writeFileSync(access, "old credentials", { mode: 0o644 });
  const child = spawn(process.execPath, ["server.mjs"], {
    windowsHide: true,
    env: {
      ...process.env,
      NODE_ENV: "test",
      DEMO: "1",
      TRUSTED_PROXY_IPS: "127.0.0.1",
      ADMIN_PASSWORD: "",
      ADMIN_EMAIL: "",
      PORT: String(port),
      PUBLIC_ORIGIN: base,
      STOCK_DB: join(dir, "test.sqlite"),
      ACCESS_FILE: access,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const closed = once(child, "close");
  let browser;
  t.after(async () => {
    await browser?.close();
    child.kill();
    await closed;
    rmSync(dir, { recursive: true, force: true });
  });
  await Promise.race([
    once(child.stdout, "data"),
    closed.then(() => {
      throw Error("Server exited");
    }),
  ]);
  if (process.platform === "win32") {
    const acl = execFileSync("icacls.exe", [access], { encoding: "utf8" });
    assert(!acl.includes("(I)"));
    assert(acl.includes("(F)"));
  } else assert.equal(statSync(access).mode & 0o777, 0o600);
  await new Promise((resolve, reject) => {
    const req = request(
      base + "/api/login",
      {
        method: "POST",
        headers: { Origin: base, "Content-Type": "application/json" },
      },
      (res) => {
        assert.equal(res.statusCode, 413);
        res.resume();
        res.on("end", resolve);
      },
    );
    req.on("error", reject);
    req.write("x".repeat(16000));
  });
  const failedLogin = async (ip, email = "missing@example.test") =>
    (
      await fetch(base + "/api/login", {
        method: "POST",
        headers: {
          Origin: base,
          "Content-Type": "application/json",
          "X-Real-IP": ip,
        },
        body: JSON.stringify({ email }),
      })
    ).status;
  for (let i = 0; i < 20; i++)
    assert.equal(await failedLogin("192.0.2.1"), 401);
  assert.equal(await failedLogin("192.0.2.1"), 429);
  assert.equal(await failedLogin("192.0.2.2"), 401);
  assert.equal(await failedLogin("192.0.2.1", "other@example.test"), 401);
  const accounts = readFileSync(access, "utf8")
    .split("\n")
    .map((l) => l.split(" "));
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  page.setDefaultTimeout(4000);
  page.on("pageerror", (e) => console.error(e.message));
  page.on("dialog", (d) => d.accept());
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const visible = (text) =>
    page.getByText(text, { exact: true }).first().waitFor();
  async function login(index) {
    await page.goto(base);
    await page
      .getByText(index ? "Staff" : "Administrator", { exact: true })
      .first()
      .click();
    await page.fill("[name=email]", accounts[index][0]);
    await page.fill("[name=password]", accounts[index][1]);
    await click("Sign in to Stockroom  →");
    await page.getByRole("heading", { name: "Overview" }).waitFor();
  }
  await login(0);
  await page.evaluate(() => document.fonts.ready);
  if (process.env.SCREENSHOT)
    await page.screenshot({ path: process.env.SCREENSHOT });
  await click("Inventory");
  await page.locator("[data-do=product]").click();
  const form = page.locator("dialog form");
  for (const [name, value] of Object.entries({
    name: "Test product",
    sku: "XYZ",
    barcode: "MS-204",
    category: "Test",
    qty: "9",
    bin: "C2",
    cost: "10",
    price: "15",
  }))
    await form.locator("[name=" + name + "]").fill(value);
  await click("Save product");
  await page.waitForSelector("dialog", { state: "hidden" });
  await page.reload();
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  await page.fill("#search", "XYZ");
  await click("Test product · XYZ");
  await click("Update stock");
  await click("Stock out");
  await form.locator("[name=qty]").fill("10");
  await click("Save movement");
  await page.waitForSelector("#alert:not(:empty)");
  await form.locator("[name=qty]").fill("2");
  await click("Save movement");
  await page.waitForSelector("dialog", { state: "hidden" });
  const post = (action, data) =>
    page.request.post(base + "/api/" + action, {
      headers: { Origin: base },
      data: { ...data, key: crypto.randomUUID() },
    });
  const state = async () =>
    await (await page.request.get(base + "/api/state")).json();
  assert.equal((await state()).products.at(-1).qty, 7);
  assert.equal(
    (await state()).orders[0].expected,
    Temporal.Now.plainDateISO("Asia/Kolkata").add({ days: 5 }).toString(),
  );
  await click("Stock movements");
  await page.locator("table [data-do=view]").first().click();
  await click("Update stock");
  await form.getByText("Adjustment", { exact: true }).click();
  await click("Close");
  const inline = page.locator("main form[data-api=move]");
  await inline.locator("[name=product]").selectOption("4");
  assert.equal(
    await inline.locator(".projection").innerText(),
    "On hand 8 → 9 units",
  );
  await inline.getByText("Adjustment", { exact: true }).click();
  assert.equal(
    (await post("move", { kind: "Received", qty: 2, product: 4 })).status(),
    200,
  );
  await inline.locator("[name=qty]").fill("6");
  await click("Save movement");
  await page.getByText(/Stock changed/).waitFor();
  assert.equal((await state()).products[3].qty, 10);
  await click("Stock in");
  await page.route("**/api/state", (route) => route.abort(), { times: 1 });
  await click("Save movement");
  await visible("Reload workspace");
  await click("Reload workspace");
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  assert.equal((await state()).products[3].qty, 11);
  await click("Suppliers");
  await click("Atlas Electronics");
  await click("Create order");
  await click("Save order");
  await visible("PO-1049");
  const results = await Promise.all([
    post("receive", { id: 1049 }),
    post("receive", { id: 1049 }),
  ]);
  assert.deepEqual(results.map((r) => r.status()).sort(), [200, 409]);
  assert.equal((await state()).products[0].qty, 7);
  await click("Reports");
  await visible("Sales by product");
  await click("Settings");
  await click("Sign out");
  await page.waitForSelector("[name=email]");
  await login(1);
  assert.equal((await post("archive", { id: 1 })).status(), 403);
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  // Feed the decoder result into the camera path without needing webcam permission.
  await page.route(
    "**/assets/esm-*.js",
    (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: "export class BrowserMultiFormatReader {async decodeFromVideoDevice(id,video,callback){callback({getText:()=> 'MS-204'});return {stop(){}}}}",
      }),
    { times: 1 },
  );
  await click("Scan barcode");
  await visible("Barcode detected");
  assert.equal(await form.locator("[name=product]").inputValue(), "9");
  await click("Close");
  await page.reload();
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  await click("Scan barcode");
  await page.fill("[name=code]", "MS-204");
  await click("Find product");
  await visible("Choose a product");
  await click("Wireless mouse · SKU MS-204");
  await click("Save movement");
  await page.waitForSelector("dialog", { state: "hidden" });
  assert.equal((await state()).products[0].qty, 8);
});

test("admin reset never seeds an unrelated database", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "reset-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "blank.sqlite"),
    access = join(dir, "accounts.txt");
  writeFileSync(file, "");
  for (const password of ["short", "new-fixture-password"]) {
    const result = spawnSync(
      process.execPath,
      ["reset-admin.mjs", "admin@stockroom.example"],
      {
        env: {
          ...process.env,
          NEW_ADMIN_PASSWORD: password,
          STOCK_DB: file,
          ACCESS_FILE: access,
        },
        windowsHide: true,
      },
    );
    assert.notEqual(result.status, 0);
    assert.equal(statSync(file).size, 0);
    assert.equal(existsSync(access), false);
  }
});
