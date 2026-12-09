import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const origin = "http://127.0.0.1:5195";
const api = "http://127.0.0.1:5095";
process.env.VITE_API_BASE_URL = api;
process.env.VITE_CROSSWORLD_IDENTITY_AUTHORITY = "legacy";

const id = "1".padStart(24, "0");
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const unsigned = encode({ alg: "HS256", typ: "JWT" }) + "." + encode({
  _id: id, sid: "1".padStart(64, "0"), iss: "crossworld-session", aud: "api",
  exp: Math.floor(Date.now() / 1000) + 300,
});
const token = unsigned + "." + createHmac("sha256", "workshop-only-synthetic-squash-signing-key")
  .update(unsigned).digest("base64url");

const root = resolve(import.meta.dirname, "..");
process.chdir(root);
const server = await createServer({
  root,
  server: { host: "127.0.0.1", port: 5195, strictPort: true },
});
let browser;
let page;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, ...(process.env.SQUASH_BROWSER_CHANNEL && { channel: process.env.SQUASH_BROWSER_CHANNEL }) });
  page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(60000);
  await page.route(api + "/auth/session", route => route.fulfill({
    json: { user: { _id: id, name: "Fixture Owner" }, token },
    headers: { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true" },
  }));
  await page.goto(origin + "/projects/workshop-work-proof/settings", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "GitHub repositories", exact: true }).click();
  await page.getByRole("button", { name: "Load repositories", exact: true }).click();
  const settings = page.getByRole("region", { name: "GitHub repositories", exact: true });
  await settings.getByRole("link", { name: "fixture/first", exact: true }).waitFor();
  await settings.getByLabel("GitHub installation").selectOption("10");
  await settings.getByLabel("Repository", { exact: true }).selectOption("102");
  await settings.getByRole("button", { name: "Add repository", exact: true }).click();
  await settings.getByText("Repository added.", { exact: true }).waitFor();
  await settings.getByRole("link", { name: "fixture/second", exact: true }).waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "GitHub repositories", exact: true }).click();
  await page.getByRole("button", { name: "Load repositories", exact: true }).click();
  await settings.getByRole("link", { name: "fixture/second", exact: true }).waitFor();
  await page.goto(origin + "/projects/workshop-work-proof/tickets/8", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Discussion", exact: true }).click();
  const evidence = page.getByRole("region", { name: "GitHub evidence", exact: true });
  await evidence.getByRole("button", { name: "Load GitHub evidence" }).click();
  await evidence.getByLabel("Repository", { exact: true }).selectOption("102");
  await evidence.getByText(/Deployments.*Deployed/).waitFor();
  await evidence.getByText(/Workflow runs.*success/).waitFor();
  await evidence.getByRole("button", { name: "Browse GitHub evidence" }).click();
  await evidence.getByRole("button", { name: "Attach reference" }).click();
  const commit = evidence.locator(".wm-attachment").filter({ hasText: "Synthetic commit" });
  await commit.getByRole("button", { name: "Remove reference" }).waitFor();
  assert.equal(await evidence.getByText(/Deployed/).count(), 1);
  await commit.getByRole("button", { name: "Remove reference" }).click();
  await commit.waitFor({ state: "hidden" });
  console.log("Headless GitHub settings and ticket evidence passed.");
} catch (error) {
  if (page) console.error(await page.locator("body").innerText({ timeout: 2000 }).catch(() => ""));
  throw error;
} finally {
  await browser?.close();
  await server.close();
}
