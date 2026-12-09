import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { chromium } from "playwright";
import { build, preview } from "vite";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const appOrigin = "http://127.0.0.1:" + (process.env.SQUASH_BROWSER_PORT || "5094");
const apiOrigin = "http://127.0.0.1:" + (process.env.WORKSHOP_TEST_PORT || "5087");
let projectId = "";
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
  const response = await fetch(apiOrigin + "/squash/projects" + (projectId ? "/" + projectId : "") + path, {
    method, headers: { Authorization: "Bearer " + token(account), "Content-Type": "application/json" },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, expected, await response.clone().text());
  return response.status === 204 ? null : response.json();
}

process.env.VITE_API_BASE_URL = appOrigin;
process.env.VITE_CROSSWORLD_IDENTITY_AUTHORITY = "legacy";
const outDir = await mkdtemp(join(tmpdir(), "squash-141-browser-"));
await build({ mode: "test", build: { outDir, emptyOutDir: false } });
const server = await preview({ build: { outDir }, preview: {
  host: "127.0.0.1", port: Number(new URL(appOrigin).port), strictPort: true, proxy: { "/squash": apiOrigin },
} });
const browser = await chromium.launch({ headless: true });

async function openBrowser(account, viewport, hasTouch = false) {
  const context = await browser.newContext({ viewport, hasTouch, isMobile: hasTouch });
  await context.route(appOrigin + "/auth/session", route => route.fulfill({
    json: { token: token(account), user: { _id: subject(account), name: "Fixture account " + account } },
  }));
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.setDefaultNavigationTimeout(30000);
  return page;
}

const matrix = [
  ["Finished sprint", -14, -7, "Keep completed work visible"],
  ["Current sprint", 0, 0, "Deliver the current goal"],
  ["Next sprint", 7, 14, "Prepare next work"],
];
function date(offset) {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offset)).toISOString().slice(0, 10);
}

try {
  const project = await call("", 201, { method: "POST", body: { name: "SQ141 Sprint Workspace " + Date.now() } });
  projectId = project._id;
  await call("/members", 200, { method: "POST", body: { email: "fixture-2@example.com", role: "worker" } });
  const plan = () => call("/sprints", 200);
  const work = (title, extra = {}) => call("/work", 201, { method: "POST", body: { title, ...extra } });
  const release = await work("Fixture release", { type: "release" });
  const item = await work("Assign me", { parentId: release.id, dueDate: date(9), priority: "high" });
  const carry = await work("Carry me", { parentId: release.id });
  const done = await work("Complete history", { parentId: release.id, status: "done" });
  const page = await openBrowser(1, { width: 1440, height: 1000 });
  const sprintPath = appOrigin + "/projects/" + project.slug + "/sprints";
  await page.goto(sprintPath);
  await page.getByText("No sprints are active today.", { exact: true }).waitFor();
  await page.getByRole("region", { name: "Unscheduled work" }).getByRole("button", { name: /Assign me/ }).waitFor();
  for (const [name, start, end, goal] of matrix) {
    await page.getByRole("button", { name: "Add sprint", exact: true }).click();
    await page.getByLabel("Sprint name").fill(name);
    await page.getByLabel("Start date").fill(date(start));
    await page.getByLabel("End date").fill(date(end));
    await page.getByLabel("Sprint goal").fill(goal);
    await page.getByRole("button", { name: "Save sprint" }).click();
    await page.getByRole("article", { name }).getByText(goal, { exact: true }).waitFor();
  }
  let snapshot = await plan();
  const [ended, active, future] = snapshot.sprints;
  const assignment = ticket => "/sprints/assignments/" + ticket.id;
  for (const ticket of [carry, done]) {
    await call(assignment(ticket), 204, { method: "PUT", body: { revision: (await plan()).revision, sprintId: ended.id } });
  }
  await call(assignment(item), 409, { method: "PUT", body: { revision: snapshot.revision, sprintId: active.id } });
  await call(assignment(item), 403, { account: 2, method: "PUT", body: { revision: (await plan()).revision, sprintId: active.id } });
  await call("/sprints", 404, { account: 6 });
  snapshot = await plan();
  const legacyEdit = { revision: snapshot.revision, name: active.name, startDate: active.startDate, endDate: active.endDate };
  assert.equal((await call("/sprints/" + active.id, 200, { method: "PATCH", body: legacyEdit })).goal, active.goal);
  await page.reload();
  const activeCard = page.getByRole("article", { name: active.name, exact: true });
  const history = page.getByRole("article", { name: ended.name, exact: true });
  const unscheduled = page.getByRole("region", { name: "Unscheduled work" });
  await history.getByText("1 of 2 tickets complete", { exact: true }).waitFor();
  await history.getByRole("button", { name: "Edit " + ended.name }).click();
  await history.getByLabel("Sprint goal").fill("Preserve sprint history");
  await history.getByRole("button", { name: "Save sprint" }).click();
  await history.getByText("Preserve sprint history", { exact: true }).waitFor();
  const draggable = unscheduled.locator("li").filter({ hasText: "Assign me" });
  await draggable.dragTo(activeCard.getByRole("heading", { name: active.name }));
  await activeCard.getByRole("button", { name: /Assign me/ }).first().waitFor();
  assert.equal((await plan()).assignments[item.id], active.id);
  const select = activeCard.getByRole("combobox", { name: /Destination for .*Assign me/ });
  await select.focus();
  await page.keyboard.press("u");
  assert.equal(await select.inputValue(), "unscheduled");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await unscheduled.getByRole("button", { name: /Assign me/ }).first().waitFor();
  assert.equal((await plan()).assignments[item.id], undefined);

  const unscheduledSelect = unscheduled.getByRole("combobox", { name: /Destination for .*Assign me/ });
  await unscheduledSelect.selectOption(active.id);
  const edit = { ...legacyEdit, revision: (await plan()).revision };
  await call("/sprints/" + active.id, 400, { method: "PATCH", body: { ...edit, goal: "x".repeat(501) } });
  await call("/sprints/" + active.id, 200, { method: "PATCH", body: { ...edit, goal: null } });
  await unscheduled.getByRole("button", { name: /Move .*Assign me/ }).click();
  await page.getByRole("alert").filter({ hasText: "Review the latest sprint plan" }).waitFor();
  assert.equal((await plan()).assignments[item.id], undefined);
  assert.equal((await plan()).sprints.find(sprint => sprint.id === active.id).goal, null);

  const mobile = await openBrowser(1, { width: 390, height: 844 }, true);
  await mobile.goto(sprintPath);
  const mobileHistory = mobile.getByRole("article", { name: ended.name, exact: true });
  await mobileHistory.getByRole("combobox", { name: /Destination for .*Carry me/ }).selectOption(future.id);
  await mobileHistory.getByRole("button", { name: /Move .*Carry me/ }).tap();
  await mobile.getByRole("article", { name: future.name }).getByRole("button", { name: /Carry me/ }).first().waitFor();
  await mobileHistory.getByText("1 of 1 tickets complete", { exact: true }).waitFor();
  assert.equal((await plan()).assignments[done.id], ended.id);
  assert.equal((await plan()).assignments[carry.id], future.id);
  for (const original of [item, carry, done]) {
    const current = await call("/work/" + original.id, 200);
    for (const key of ["parentId", "dueDate", "startDate", "priority", "status", "assigneeId", "version"]) {
      assert.equal(current[key], original[key], key);
    }
  }
  const viewer = await openBrowser(2, { width: 1280, height: 800 });
  await viewer.goto(sprintPath);
  await viewer.getByRole("article", { name: ended.name }).waitFor();
  assert.equal(await viewer.getByRole("button", { name: "Add sprint" }).count(), 0);
  assert.equal(await viewer.locator("li[draggable=true]").count(), 0);
  assert.equal(await viewer.getByRole("combobox", { name: /Destination for/ }).count(), 0);
  console.log("Sprint workspace passed: empty and populated sections, goal persistence, drag, keyboard, touch, carryover, history, permissions, stale revisions and unchanged work fields.");
} finally {
  await browser.close();
  await new Promise(resolve => server.httpServer.close(resolve));
  await rm(outDir, { recursive: true, force: true });
}
