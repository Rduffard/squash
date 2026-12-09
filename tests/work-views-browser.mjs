import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { chromium } from "playwright";
import { build, preview } from "vite";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const appOrigin = "http://127.0.0.1:5094";
const apiOrigin = "http://127.0.0.1:5087";
const projectId = "100000000000000000000001";
const endpoint = "/squash/projects/" + projectId;
const projectPath = "/projects/workshop-work-proof";
const subject = account => String(account).padStart(24, "0");
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
function token(account) {
  const unsigned = encode({ alg: "HS256", typ: "JWT" }) + "." + encode({
    _id: subject(account), sid: String(account).padStart(64, "0"), iss: "crossworld-session",
    aud: "api", exp: Math.floor(Date.now() / 1000) + 900,
  });
  return unsigned + "." + createHmac("sha256", "workshop-only-synthetic-squash-signing-key").update(unsigned).digest("base64url");
}

async function call(path, expected, { account = 1, method = "GET", body } = {}) {
  const response = await fetch(apiOrigin + endpoint + path, {
    method, headers: { Authorization: "Bearer " + token(account), "Content-Type": "application/json" },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, expected, await response.clone().text());
  return response.status === 204 ? null : response.json();
}

process.env.VITE_API_BASE_URL = appOrigin;
process.env.VITE_CROSSWORLD_IDENTITY_AUTHORITY = "legacy";
const outDir = await mkdtemp(join(tmpdir(), "squash-140-browser-"));
await build({ mode: "test", build: { outDir, emptyOutDir: false } });
const server = await preview({ build: { outDir }, preview: {
  host: "127.0.0.1", port: 5094, strictPort: true, proxy: { "/squash": apiOrigin },
} });
const browser = await chromium.launch({ headless: true });
const workTaxonomyPath = "/work-taxonomy";
const fixtureName = "SQ140-" + Date.now().toString(36);
const tag = fixtureName + "-tag";
const discipline = fixtureName + "-art";

async function openBrowser(account, viewport) {
  const context = await browser.newContext({ viewport });
  await context.route(appOrigin + "/auth/session", route => route.fulfill({
    json: { token: token(account), user: { _id: subject(account), name: "Fixture account " + account } },
  }));
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.setDefaultNavigationTimeout(30000);
  return page;
}

try {
  const previous = await call(workTaxonomyPath, 200);
  assert.ok(["Art", "Music", "Design", "Narrative"].every(name => previous.disciplines.includes(name)));
  const body = { previous, disciplines: [...previous.disciplines, discipline], tags: [...previous.tags, tag] };
  await call(workTaxonomyPath, 403, { account: 4, method: "PATCH", body });
  await call(workTaxonomyPath, 404, { account: 6 });
  const page = await openBrowser(1, { width: 1440, height: 900 });
  const visit = path => page.goto(appOrigin + projectPath + path);
  await visit("/settings");
  await page.getByRole("button", { name: "Work classifications", exact: true }).click();
  await page.getByLabel("Creative disciplines", { exact: true }).fill(body.disciplines.join(", "));
  await page.getByLabel("Project tags", { exact: true }).fill(body.tags.join(", "));
  await page.getByRole("button", { name: "Save work classifications" }).click();
  await page.getByText("Work classifications saved.", { exact: true }).waitFor();
  assert.deepEqual(await call(workTaxonomyPath, 200), { disciplines: body.disciplines, tags: body.tags });
  await call(workTaxonomyPath, 409, { method: "PATCH", body });
  await call("/work", 400, { method: "POST", body: { title: fixtureName, creativeDiscipline: "Unknown" } });

  async function create(title, extra = {}) {
    return call("/work", 201, { method: "POST", body: {
      title: fixtureName + " " + title, creativeDiscipline: discipline, labels: [tag], ...extra,
    } });
  }
  const eng = await create("Zebra engineering");
  const qa = await create("Yarrow QA", { discipline: "qa" });
  const bug = await create("Alpha bug", { type: "bug", severity: "major" });
  const secondBug = await create("Beta bug", { type: "bug", severity: "moderate" });
  const handoff = await create("Gamma handoff", { type: "bug", severity: "major" });
  const ready = await call("/work/" + handoff.id, 200, { method: "PATCH", body: { version: handoff.version, status: "ready" } });
  const working = await call("/work/" + handoff.id, 200, { method: "PATCH", body: { version: ready.version, status: "in_progress" } });
  await call("/work/" + handoff.id, 200, { method: "PATCH", body: {
    version: working.version, status: "review", implementationRevision: "fixture", implementationEvidence: "Browser fixture",
  } });
  await create("Filtered out", { labels: [] });
  const cases = [
    ["/backlog", "backlog", [bug, secondBug, handoff, qa, eng], {}],
    ["/engineering/list", "engineering-work", [bug, secondBug, handoff, eng], {}],
    ["/qa/list", "qa-work", [handoff, qa], {}],
    ["/engineering/bugs", "bugs", [bug, handoff], { queue: "all", severity: "major" }],
    ["/qa/validations", "qa-bugs", [handoff], { queue: "review", severity: "major" }],
  ];
  let pinnedPath;
  for (const [path, view, expected, extra] of cases) {
    const query = new URLSearchParams({ creativeDiscipline: discipline, tag, sort: "title", ...extra }).toString();
    const label = fixtureName + " " + view;
    await visit(path + "?" + query);
    await page.locator(".wm-saved-queries").waitFor({ state: "attached" });
    const sort = page.getByRole("combobox", { name: "Sort work" });
    if (!await sort.isVisible()) await page.getByRole("button", { name: /^Filters/ }).click();
    await page.getByRole("button", { name: "Save query", exact: true }).click();
    await page.getByLabel("Query name").fill(label);
    await page.locator(".wm-saved-queries form").getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Query saved to your account.", { exact: true }).waitFor();
    const saved = await call("/saved-queries?view=" + view, 200);
    const entry = saved.entries.find(candidate => candidate.name === label);
    assert.deepEqual(Object.fromEntries(new URLSearchParams(entry.query)), Object.fromEntries(new URLSearchParams(query)));
    assert.equal(entry.view, view);
    const table = page.locator(".wm-work-table");
    const expectedTitles = expected.map(item => item.title);
    await table.getByText(expectedTitles[0], { exact: true }).waitFor();
    const titles = () => table.locator("td .wm-item-title").allTextContents();
    assert.deepEqual((await titles()).filter(value => value.startsWith(fixtureName)), expectedTitles);
    await visit(path);
    const savedSelect = page.getByRole("combobox", { name: "Saved queries" });
    await page.locator(".wm-saved-queries").waitFor({ state: "attached" });
    if (!await savedSelect.isVisible()) await page.getByRole("button", { name: /^Filters/ }).click();
    await savedSelect.selectOption({ label });
    await table.getByText(expectedTitles[0], { exact: true }).waitFor();
    assert.deepEqual((await titles()).filter(value => value.startsWith(fixtureName)), expectedTitles);
    await page.getByRole("button", { name: "Pin to explorer", exact: true }).click();
    const link = page.getByRole("link", { name: label, exact: true });
    await link.waitFor();
    const href = await link.getAttribute("href");
    await link.click();
    await page.reload();
    await table.getByText(expectedTitles[0], { exact: true }).waitFor();
    assert.deepEqual((await titles()).filter(value => value.startsWith(fixtureName)), expectedTitles);
    assert.deepEqual(await table.locator(".wm-ticket-id").allTextContents(), expected.map(item => "#" + item.number));
    await call("/saved-queries/" + entry.id, 404, { account: 4 });
    await call("/saved-queries/" + entry.id, 404, { account: 4, method: "PATCH", body: { pinned: false } });
    if (!pinnedPath) pinnedPath = href;
    const unpin = page.getByRole("button", { name: "Unpin from explorer", exact: true });
    if (!await unpin.isVisible()) await page.getByRole("button", { name: /^Filters/ }).click();
    await unpin.click();
    await link.waitFor({ state: "detached" });
    assert.equal((await call("/saved-queries/" + entry.id, 200)).pinned, false);
    console.log(view + ": saved fields and order, pin, reload, ownership and unpin passed");
  }

  const viewer = await openBrowser(4, { width: 390, height: 844 });
  await viewer.goto(appOrigin + pinnedPath);
  await viewer.getByText("Saved view unavailable.", { exact: true }).waitFor();
  assert.equal(await viewer.locator(".wm-work-table").count(), 0);
  const outsider = await openBrowser(6, { width: 390, height: 844 });
  await outsider.goto(appOrigin + pinnedPath);
  await outsider.getByText("Project unavailable", { exact: true }).waitFor();
  await call("/work", 404, { account: 6 });
  const mobile = await openBrowser(1, { width: 390, height: 844 });
  await mobile.goto(appOrigin + pinnedPath);
  await mobile.locator(".wm-work-table").getByText(bug.title, { exact: true }).waitFor();
  await mobile.getByRole("button", { name: /^Filters/ }).click();
  assert.equal(await mobile.getByRole("combobox", { name: "Sort work" }).inputValue(), "title");
  assert.equal(await mobile.getByRole("combobox", { name: "Filter by tag" }).inputValue(), tag);
  assert.equal((await call("/work/" + qa.id, 200)).discipline, "qa");
  assert.equal((await call("/work/" + bug.id, 200)).creativeDiscipline, discipline);
  await call("/saved-queries", 400, { method: "POST", body: { view: "backlog", name: "invalid severity", query: "severity=major" } });
  console.log("Taxonomy conflict, permission denial, narrow layout and canonical work records passed");
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
  await rm(outDir, { recursive: true, force: true });
}
