import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { build } from "vite";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

const backend = resolve(process.env.SQUASH_BACKEND_DIR || "../crossworld_backend");
const require = createRequire(resolve(backend, "package.json"));
const { startTestMongo } = await import(pathToFileURL(resolve(backend, "tests/support/mongo-fixture.mjs")));
const { startHttp, stopHttp } = await import(pathToFileURL(resolve(backend, "tests/helpers/http.mjs")));
process.env.JWT_SECRET = "disposable-squash-browser-fixture";
const express = require("express");
const mongoose = require("mongoose");
const app = express();
app.use(express.json());
for (const mod of ["auth", "users", "squash"]) {
  app.use("/" + mod, require(resolve(backend, "src/modules", mod, "routes")));
}
const dist = await mkdtemp(resolve(tmpdir(), "squash-browser-"));
const evidence = process.env.SQUASH_BROWSER_EVIDENCE;
async function screenshot(page, name, fullPage = false) {
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: resolve(evidence, name + ".png"), fullPage });
}

const cardWithTitle = (page, title) => page.locator(".wm-card").filter({
  has: page.getByRole("button", { name: title, exact: true }),
});
const openCardActions = async (page, title) => {
  const actions = cardWithTitle(page, title).getByTitle("Ticket actions", { exact: true });
  if (!await actions.evaluate(summary => summary.parentElement.open)) await actions.click();
};
function simulateTabReturn(page, elapsed) {
  // Headless Chromium leaves both tabs visible. Deliver the same lifecycle events to the real page.
  return page.evaluate(age => {
    let hidden = true;
    const wallClock = Date.now.bind(Date);
    const monotonicClock = performance.now.bind(performance);
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => hidden ? "hidden" : "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
    Date.now = () => wallClock() + age;
    Object.defineProperty(performance, "now", { configurable: true, value: () => monotonicClock() + age });
    hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  }, elapsed);
}
app.use(express.static(dist));
app.get(/^(?!\/(?:auth|users|squash)\b).*/, (_req, res) => res.sendFile(resolve(dist, "index.html")));
app.use(require("celebrate").errors(), require(resolve(backend, "src/core/middleware/errorHandler")));

const hooks = [];
let server;
let browser;
try {
  const { uri } = await startTestMongo({ after: hook => hooks.push(hook) });
  await mongoose.connect(uri);
  server = await startHttp(app);
  const origin = "http://127.0.0.1:" + server.address().port;
  process.env.VITE_API_BASE_URL = origin;
  await build({ build: { outDir: dist, emptyOutDir: false } });
  const credentials = { email: "browser@example.com", password: "Fixture-test-123!" };
  const signup = await fetch(origin + "/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...credentials, name: "Browser Owner" }),
  });
  assert.equal(signup.status, 201);
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const enterCredentials = async () => {
    await page.getByLabel("Email").fill(credentials.email);
    await page.getByLabel("Password").fill(credentials.password);
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await page.waitForURL(origin + "/dashboard");
    await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
  };
  await page.goto(origin + "/");
  await page.getByRole("heading", { name: /make work\s+click\./i }).waitFor();
  const linty = page.getByRole("img", { name: /Linty/ });
  await linty.locator("canvas").waitFor();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.locator('.sq-entry-scene[data-motion="off"]').waitFor();
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.locator('.sq-entry-scene[data-motion="on"]').waitFor();
  await page.getByRole("link", { name: "Enter Squash", exact: true }).click();
  await page.waitForURL("**/login");
  await page.getByRole("heading", { name: "Sign in to Squash", exact: true }).waitFor();
  await page.getByLabel("Email").fill(credentials.email);
  await page.getByLabel("Password").fill("Wrong-password-123!");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.getByRole("alert").waitFor();
  assert.equal(new URL(page.url()).pathname, "/login");
  await enterCredentials();
  await page.getByRole("heading", { name: "No projects yet", exact: true }).waitFor();

  const logoutUrl = origin + "/auth/session/logout";
  const finishLogout = Promise.withResolvers();
  await page.route(logoutUrl, async route => {
    await finishLogout.promise;
    await route.continue();
  }, { times: 1 });
  const logoutStarted = page.waitForRequest(logoutUrl);
  const logoutFinished = page.waitForResponse(logoutUrl);
  try {
    await page.getByRole("button", { name: "Logout", exact: true }).click();
    await logoutStarted;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByRole("button", { name: "Log in", exact: true }).isVisible(), false);
  } finally {
    finishLogout.resolve();
  }
  await logoutFinished;
  await page.waitForURL("**/login");
  await enterCredentials();

  await page.getByRole("navigation", { name: "Application navigation", exact: true })
    .getByRole("link", { name: "Projects", exact: true }).click();
  await page.waitForURL("**/dashboard/projects");
  await page.getByRole("button", { name: /new project/i }).click();
  const createProjectDialog = page.getByRole("dialog", { name: "Create project", exact: true });
  await createProjectDialog.getByLabel("Name", { exact: true }).fill("Disposable release check");
  const [createdProject] = await Promise.all([
    page.waitForResponse(response =>
      response.url() === origin + "/squash/projects" && response.request().method() === "POST"),
    createProjectDialog.getByRole("button", { name: "Create project", exact: true }).click(),
  ]);
  const project = await createdProject.json();
  const selectedPath = origin + "/dashboard/work/" + project._id;
  const overviewPath = selectedPath + "?view=overview";
  const row = page.getByRole("link", { name: new RegExp("^" + project.name) });
  await row.click();
  await page.waitForURL(overviewPath);
  await page.getByRole("heading", { name: project.name, exact: true }).waitFor();
  await page.getByRole("heading", { name: "No work items yet", exact: true }).waitFor();
  await screenshot(page, "01-empty-overview");
  await page.getByRole("group", { name: "Engineering", exact: true })
    .getByRole("button", { name: "Work", exact: true }).click();
  await page.getByLabel("Kanban board", { exact: true }).waitFor();
  const root = origin + "/squash/projects/" + project._id + "/work";
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem("cw_auth")).token);
  const auth = { Authorization: "Bearer " + token };
  const Project = require(resolve(backend, "src/modules/squash/projects/model"));
  // Existing records did not store visibility or a per-member role mapping.
  await Project.updateOne({ _id: project._id }, { $unset: { visibility: "", memberRoles: "", accessRevision: "" } });
  const publicPage = await browser.newPage();
  const share = origin + "/public/project/" + project._id;
  await publicPage.goto(share);
  await publicPage.getByRole("heading", { name: "Project unavailable" }).waitFor();
  await page.getByRole("button", { name: "Project settings", exact: true }).click();
  const settings = page.getByRole("dialog");
  await settings.getByRole("button", { name: "Visibility", exact: true }).click();
  await settings.getByRole("combobox").selectOption("public");
  const saveVisibility = settings.getByRole("button", { name: "Save visibility" });
  assert.equal(await saveVisibility.isEnabled(), false);
  await settings.getByLabel("Public summary", { exact: true }).fill("This summary is deliberately published");
  await settings.getByRole("checkbox").check();
  await saveVisibility.click();
  await settings.getByRole("link", { name: "Open public project page" }).waitFor();
  await publicPage.reload();
  await publicPage.getByRole("heading", { name: project.name, exact: true }).waitFor();
  await publicPage.getByText("This summary is deliberately published", { exact: true }).waitFor();
  await settings.getByRole("combobox").selectOption("private");
  const privatized = page.waitForResponse(response =>
    response.url() === root.replace(/\/work$/, "/visibility") && response.request().method() === "PATCH");
  await saveVisibility.click();
  assert.equal((await privatized).status(), 200);
  await publicPage.reload();
  await publicPage.getByRole("heading", { name: "Project unavailable" }).waitFor();
  await publicPage.close();
  await settings.getByRole("button", { name: "Close dialog" }).click();

  const createFixture = async data => {
    const response = await page.request.post(root, { data, headers: auth });
    assert.equal(response.status(), 201);
    return response.json();
  };
  assert.equal((await fetch(root)).status, 401);
  const member = { email: "member@example.com", password: credentials.password };
  const registration = await page.request.post(origin + "/auth/signup", { data: { ...member, name: "Fixture Member" } });
  assert.equal(registration.status(), 201);
  const signIn = await page.request.post(origin + "/auth/signin", { data: member });
  const registered = await registration.json();
  const memberAuth = { Authorization: "Bearer " + (await signIn.json()).token };
  assert.equal((await page.request.get(root, { headers: memberAuth })).status(), 404);
  const memberPage = await browser.newPage();
  await memberPage.goto(origin + "/dashboard/work/" + project._id);
  await memberPage.waitForURL("**/login");
  await memberPage.getByLabel("Email").fill(member.email);
  await memberPage.getByLabel("Password").fill(member.password);
  await memberPage.getByRole("button", { name: "Log in", exact: true }).click();
  await memberPage.waitForURL("**/dashboard/**");
  await memberPage.goto(origin + "/dashboard/work/" + project._id);
  await memberPage.getByText("Project unavailable", { exact: true }).waitFor();
  await Project.updateOne({ _id: project._id }, { $addToSet: { members: registered._id } });
  await memberPage.reload();
  await memberPage.getByLabel("Kanban board").waitFor();
  const ownerGraph = await page.request.get(root, { headers: auth });
  const memberGraph = await page.request.get(root, {
    headers: { ...memberAuth, "If-None-Match": ownerGraph.headers().etag },
  });
  assert.equal(memberGraph.status(), 200);
  const legacyMembership = await memberGraph.json();
  assert.equal(legacyMembership.role, "worker");
  assert.equal(legacyMembership.canAddMembers, false);
  await page.getByRole("button", { name: "Project settings", exact: true }).click();
  const roleSelector = settings.getByRole("combobox", { name: "Role for Fixture Member" });
  assert.equal(await roleSelector.inputValue(), "worker");
  const roleChanged = page.waitForResponse(response => response.url().includes("/members/") &&
    response.request().method() === "PATCH");
  await roleSelector.selectOption("viewer");
  assert.equal((await roleChanged).status(), 200);
  const viewerGraph = await page.request.get(root, { headers: memberAuth });
  assert.equal((await viewerGraph.json()).role, "viewer");
  const workerChanged = page.waitForResponse(response => response.url().includes("/members/") && response.request().method() === "PATCH");
  await roleSelector.selectOption("worker");
  assert.equal((await workerChanged).status(), 200);
  await memberPage.getByRole("button", { name: "Refresh", exact: true }).click();
  const newItem = memberPage.getByRole("button", { name: "+ New item", exact: true });
  await newItem.click();
  const memberTitle = memberPage.getByLabel("Title", { exact: true });
  await memberTitle.fill("Independent QA unsaved draft");
  await memberPage.getByLabel("Status", { exact: true }).selectOption("ready");
  const revokeMember = async () => {
    page.once("dialog", dialog => dialog.accept());
    const revoked = page.waitForResponse(response => response.url().includes("/members/") &&
      response.request().method() === "DELETE");
    await settings.getByRole("button", { name: "Revoke access for Fixture Member" }).click();
    assert.equal((await revoked).status(), 200);
    assert.equal((await page.request.get(root, { headers: memberAuth })).status(), 404);
    assert.equal((await page.request.post(root, { headers: memberAuth, data: { title: "Unauthorized" } })).status(), 404);
    await settings.getByRole("button", { name: "Close dialog" }).click();
  };
  await revokeMember();
  await memberPage.getByText("Project unavailable", { exact: true }).waitFor({ timeout: 20000 });
  assert.equal(await memberPage.getByLabel("Kanban board").count(), 0);
  const recoverDraft = memberPage.getByRole("button", { name: "Recover draft", exact: true });
  const discardDraft = memberPage.getByRole("button", { name: "Discard draft", exact: true });
  const retainedNotice = memberPage.getByText("Access changed. Unsaved work is retained in this tab.");
  const memberEditor = memberPage.getByRole("dialog");
  await retainedNotice.waitFor();
  assert.equal(await memberEditor.count(), 0);
  assert.equal(await recoverDraft.count(), 0);
  assert.equal(await memberPage.getByRole("option", { name: project.name }).count(), 0);
  assert.equal(await memberPage.evaluate(() =>
    JSON.stringify({ ...localStorage, ...sessionStorage }).includes("Independent QA unsaved draft")), false);
  const restoreMember = async (role = "worker") => {
    await page.getByRole("button", { name: "Project settings", exact: true }).click();
    await settings.getByLabel("Crossworld account email").fill(member.email);
    await settings.locator("select[name=role]").selectOption(role);
    await settings.getByRole("button", { name: "Add member", exact: true }).click();
    await roleSelector.waitFor();
    await settings.getByRole("button", { name: "Close dialog" }).click();
  };
  await restoreMember("viewer");
  await memberPage.getByLabel("Kanban board").waitFor({ timeout: 25000 });
  assert.equal(await recoverDraft.count(), 0);
  await page.getByRole("button", { name: "Project settings", exact: true }).click();
  await roleSelector.selectOption("worker");
  await recoverDraft.waitFor({ timeout: 25000 });
  assert.equal(await memberEditor.count(), 0);
  await recoverDraft.click();
  assert.equal(await memberTitle.inputValue(), "Independent QA unsaved draft");
  const recoveryGraph = await (await page.request.get(root, { headers: auth })).json();
  assert.equal(recoveryGraph.items.some(item => item.title === "Independent QA unsaved draft"), false);
  await memberEditor.getByRole("button", { name: "Create item", exact: true }).click();
  await memberEditor.waitFor({ state: "hidden" });
  const committedDraft = await (await page.request.get(root, { headers: auth })).json();
  const committedItems = committedDraft.items.filter(item => item.title === "Independent QA unsaved draft");
  assert.equal(committedItems.length, 1);
  assert.equal(committedItems[0].status, "ready");
  await newItem.click();
  assert.equal(await memberTitle.inputValue(), "");
  await memberEditor.getByRole("button", { name: "Close dialog" }).click();

  const assignedDraft = await createFixture({ title: "Assigned draft fixture", assigneeId: registered._id });
  await memberPage.getByRole("button", { name: "Refresh", exact: true }).click();
  await memberPage.getByRole("button", { name: assignedDraft.title, exact: true }).click();
  await memberTitle.fill("Retained edit");
  await memberEditor.getByText("Scheduling and labels", { exact: true }).click();
  await memberEditor.getByLabel("Labels", { exact: true }).fill("unsaved-label");
  await revokeMember();
  await memberPage.getByText("Project unavailable", { exact: true }).waitFor({ timeout: 20000 });
  assert.equal(await memberEditor.count(), 0);
  assert.equal(await recoverDraft.count(), 0);
  assert.equal(await memberPage.getByText(assignedDraft.title, { exact: true }).count(), 0);
  assert.equal((await page.request.patch(root + "/" + assignedDraft.id, {
    headers: memberAuth, data: { title: "Unauthorized edit", version: assignedDraft.version },
  })).status(), 404);
  assert.equal((await page.request.patch(root + "/" + assignedDraft.id, {
    headers: auth, data: { title: "Owner updated item", version: assignedDraft.version },
  })).status(), 200);
  await restoreMember();
  await recoverDraft.click({ timeout: 25000 });
  assert.equal(await memberTitle.inputValue(), "Retained edit");
  assert.equal(await memberEditor.getByLabel("Labels", { exact: true }).inputValue(), "unsaved-label");
  await memberEditor.getByRole("button", { name: "Save changes" }).click();
  await memberEditor.getByRole("alert").filter({ hasText: "This item changed while the draft was retained" }).waitFor();
  assert.equal(await memberTitle.inputValue(), "Retained edit");
  const updatedByOwner = await (await page.request.get(root + "/" + assignedDraft.id, { headers: auth })).json();
  assert.equal(updatedByOwner.title, "Owner updated item");
  await memberEditor.getByRole("button", { name: "Close dialog" }).click();
  await recoverDraft.waitFor();
  await discardDraft.click();

  await newItem.click();
  await memberTitle.fill("Discard on logout");
  await page.getByRole("button", { name: "Project settings", exact: true }).click();
  await revokeMember();
  await retainedNotice.waitFor({ timeout: 20000 });
  await memberPage.getByRole("button", { name: "Logout", exact: true }).click();
  await memberPage.waitForURL("**/login");
  await restoreMember();
  const loginAs = async account => {
    await memberPage.getByLabel("Email").fill(account.email);
    await memberPage.getByLabel("Password").fill(account.password);
    await memberPage.getByRole("button", { name: "Log in", exact: true }).click();
    await memberPage.waitForURL(origin + "/dashboard");
    await memberPage.goto(origin + "/dashboard/work/" + project._id);
    await memberPage.getByLabel("Kanban board").waitFor();
    assert.equal(await recoverDraft.count(), 0);
  };
  await loginAs(credentials);
  await memberPage.getByRole("button", { name: "Logout", exact: true }).click();
  await memberPage.waitForURL("**/login");
  await loginAs(member);
  await newItem.click();
  assert.equal(await memberTitle.inputValue(), "");
  await memberEditor.getByRole("button", { name: "Close dialog" }).click();
  await newItem.click();
  await memberTitle.fill("Discard on reload");
  await page.getByRole("button", { name: "Project settings", exact: true }).click();
  await revokeMember();
  await retainedNotice.waitFor({ timeout: 20000 });
  await memberPage.reload();
  await memberPage.getByText("Project unavailable", { exact: true }).waitFor();
  assert.equal(await retainedNotice.count(), 0);
  await restoreMember();
  await newItem.click({ timeout: 25000 });
  assert.equal(await memberTitle.inputValue(), "");
  await page.getByRole("button", { name: "Project settings", exact: true }).click();
  await revokeMember();
  await memberPage.close();
  console.log("Work draft revocation, recovery, stale revision, discard, logout, account switch and reload checks passed");
  const prerequisite = await createFixture({ title: "Required ticket" });
  const parent = await createFixture({ title: "Parent objective", type: "objective" });
  const blocked = await createFixture({ title: "Blocked browser ticket", prerequisiteIds: [prerequisite.id] });
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  const blockedTitle = page.getByRole("button", { name: blocked.title, exact: true });
  const doneLane = page.locator('.wm-lane[data-status="done"]');
  await cardWithTitle(page, blocked.title).getByTitle("Drag to move").dragTo(doneLane.getByRole("heading"));
  await page.getByRole("alert").filter({ hasText: "Outstanding prerequisites" }).waitFor();
  await openCardActions(page, blocked.title);
  const selector = page.getByLabel("Move " + blocked.title, { exact: true });
  assert.equal(await selector.inputValue(), "backlog");
  await selector.selectOption("done");
  await page.getByRole("alert").filter({ hasText: prerequisite.title }).waitFor();
  assert.equal(await selector.inputValue(), "backlog");
  await blockedTitle.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Status", { exact: true }).selectOption("done");
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await dialog.getByRole("alert").filter({ hasText: prerequisite.title }).waitFor();
  assert.equal(await dialog.getByLabel("Status", { exact: true }).inputValue(), "backlog");
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Work Tree", exact: true }).click();
  await page.getByRole("button", { name: "#" + blocked.number + " " + blocked.title, exact: true }).click();
  await dialog.getByLabel("Parent", { exact: true }).selectOption(parent.id);
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  const updated = await page.request.get(root + "/" + blocked.id, { headers: auth });
  assert.equal((await updated.json()).parentId, parent.id);
  await page.getByRole("group", { name: "Engineering", exact: true }).getByRole("button", { name: "Work", exact: true }).click();
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await page.getByRole("button", { name: "+ New item", exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill("Browser verification task");
  await page.getByRole("button", { name: "Create item", exact: true }).click();
  const ticket = page.getByRole("button", { name: "Browser verification task", exact: true });
  await ticket.waitFor();
  const card = page.locator(".wm-card").filter({ has: ticket });
  const progressLane = page.locator('.wm-lane[data-status="in_progress"]');
  await card.getByTitle("Drag to move").dragTo(progressLane.getByRole("heading"));
  await progressLane.getByRole("button", { name: "Browser verification task", exact: true }).waitFor();
  await page.reload();
  await progressLane.getByRole("button", { name: "Browser verification task", exact: true }).waitFor();

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    storageState: await page.context().storageState(),
  });
  await mobile.goto(selectedPath);
  const mobileBoard = mobile.getByLabel("Kanban board", { exact: true });
  await mobileBoard.waitFor();
  const mobileLayout = await mobileBoard.evaluate(board => ({
    board: board.clientWidth, viewport: document.documentElement.clientWidth,
    shell: document.documentElement.scrollWidth,
  }));
  assert.ok(mobileLayout.board <= mobileLayout.viewport);
  console.log("Mobile viewport, board and shell widths:", mobileLayout);
  const mobileLane = mobile.locator(".wm-mobile-lane select");
  if (await mobileLane.isVisible()) await mobileLane.selectOption("in_progress");
  await openCardActions(mobile, "Browser verification task");
  await mobile.getByLabel("Move Browser verification task", { exact: true }).selectOption("review");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.locator('.wm-lane[data-status="review"]').getByRole("button", {
    name: "Browser verification task", exact: true,
  }).waitFor();
  let originalKey;
  await page.route(root, async route => {
    if (route.request().method() !== "POST") return route.continue();
    originalKey = route.request().headers()["idempotency-key"];
    const persisted = await route.fetch();
    assert.equal(persisted.status(), 201);
    return route.abort("connectionreset");
  });
  await page.getByRole("button", { name: "+ New item", exact: true }).click();
  await dialog.getByLabel("Title", { exact: true }).fill("Recovered browser submission");
  await dialog.getByRole("button", { name: "Create item", exact: true }).click();
  await dialog.getByRole("button", { name: "Retry submission" }).waitFor();
  assert.ok(originalKey);
  await page.unroute(root);
  await page.reload();
  await page.getByRole("button", { name: "+ New item", exact: true }).click();
  const replay = page.waitForRequest(request => request.url() === root && request.method() === "POST");
  await dialog.getByRole("button", { name: "Retry submission" }).click();
  assert.equal((await replay).headers()["idempotency-key"], originalKey);
  await dialog.waitFor({ state: "hidden" });
  const graph = await (await page.request.get(root, { headers: auth })).json();
  const recovered = graph.items.filter(item => item.title === "Recovered browser submission");
  assert.equal(recovered.length, 1);
  assert.equal(graph.progress.done, 0);

  const projectPath = root.replace(/\/work$/, "");
  const linked = await page.request.patch(projectPath, {
    headers: auth, data: { repoFullName: "disposable/fixture" },
  });
  assert.equal(linked.status(), 200);
  const unlinked = await page.request.patch(projectPath, {
    headers: auth, data: { name: "Long" + "Project".repeat(10), repoFullName: "" },
  });
  assert.equal(unlinked.status(), 200);
  const refreshed = await (await page.request.get(projectPath, { headers: auth })).json();
  assert.equal(refreshed.repoFullName, undefined);
  assert.equal(refreshed.name, "Long" + "Project".repeat(10));

  await page.request.patch(projectPath, { headers: auth, data: { repoFullName: "disposable/fixture" } });
  await page.route("https://api.github.com/**", route => route.abort());
  await page.goto(overviewPath);
  await page.getByRole("link", { name: "GitHub repository", exact: true }).waitFor();
  await page.getByRole("button", { name: "Project settings", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Project details", exact: true }).click();
  await page.getByLabel("GitHub repository", { exact: true }).fill("");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal((await (await page.request.get(projectPath, { headers: auth })).json()).repoFullName, undefined);
  assert.equal((await page.request.patch(projectPath, {
    headers: memberAuth, data: { repoFullName: null },
  })).status(), 404);

  const compatibility = await browser.newPage();
  const ticketQuery = "?view=engineering-work&item=" + blocked.id + "#ticket";
  await compatibility.goto(selectedPath + ticketQuery);
  await compatibility.waitForURL("**/login");
  await compatibility.getByLabel("Email").fill(credentials.email);
  await compatibility.getByLabel("Password").fill(credentials.password);
  await compatibility.getByRole("button", { name: "Log in", exact: true }).click();
  await compatibility.waitForURL(selectedPath + ticketQuery);
  const linkedDialog = compatibility.getByRole("dialog");
  await linkedDialog.getByRole("heading", { name: "Work item #" + blocked.number, exact: true }).waitFor();
  await linkedDialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await compatibility.getByLabel("Kanban board", { exact: true }).waitFor();
  const exitLink = compatibility.getByRole("link", { name: "Back to Dashboard", exact: true });
  assert.equal(await exitLink.count(), 1);
  assert.equal(await exitLink.getAttribute("href"), "/dashboard");
  assert.equal(await compatibility.getByRole("link", { name: "Dashboard", exact: true }).count(), 0);
  assert.equal(await compatibility.getByRole("link", { name: "Work", exact: true }).count(), 0);
  await compatibility.goto(selectedPath + "?view=qa-tasks");
  await compatibility.getByRole("heading", { name: "Engineering work", exact: true }).waitFor();
  await compatibility.getByLabel("Kanban board", { exact: true }).waitFor();
  for (const obsoletePath of ["/dashboard/work", "/dashboard/projects/" + project._id, "/dashboard/bugs", "/dashboard/bugs/" + blocked.id]) {
    await compatibility.goto(origin + obsoletePath + "?item=" + blocked.id);
    await compatibility.waitForURL(origin + "/dashboard");
    assert.equal(await linkedDialog.count(), 0);
  }
  await compatibility.close();

  await page.goto(origin + "/dashboard/work/does-not-exist");
  await page.getByText("Project unavailable", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Kanban board").count(), 0);
  await page.getByRole("combobox", { name: "Project", exact: true }).selectOption(project._id);
  await page.waitForURL(selectedPath);
  await page.goBack();
  await page.getByText("Project unavailable", { exact: true }).waitFor();
  await page.goForward();
  await page.waitForURL(selectedPath);
  await page.reload();
  await page.getByLabel("Kanban board").waitFor();

  const concurrent = await createFixture({ title: "Concurrent draft check" });
  const concurrentPage = await browser.newPage({ storageState: await page.context().storageState() });
  await concurrentPage.goto(selectedPath);
  for (const client of [page, concurrentPage]) {
    await client.getByRole("button", { name: concurrent.title, exact: true }).click();
  }
  const stale = concurrentPage.getByRole("dialog");
  await stale.getByLabel("Title", { exact: true }).fill("Preserved unsaved draft");
  await dialog.getByLabel("Title", { exact: true }).fill("Saved in first context");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "hidden" });
  await stale.getByRole("button", { name: "Save changes" }).click();
  await stale.getByRole("alert").waitFor();
  assert.equal(await stale.getByLabel("Title", { exact: true }).inputValue(), "Preserved unsaved draft");
  const stored = await (await page.request.get(root + "/" + concurrent.id, { headers: auth })).json();
  assert.equal(stored.title, "Saved in first context");
  await concurrentPage.close();

  const movePath = root + "/" + concurrent.id;
  const move = page.getByLabel("Move Saved in first context", { exact: true });
  let failedMove = false;
  await page.route(movePath, route => {
    if (failedMove || route.request().method() !== "PATCH") return route.continue();
    failedMove = true;
    return route.fulfill({ status: 503, json: { message: "Fixture mutation failure" } });
  });
  await openCardActions(page, "Saved in first context");
  await move.selectOption("in_progress");
  const moveAlert = page.getByRole("alert").filter({ hasText: "Fixture mutation failure" });
  await moveAlert.waitFor();
  const nextGraph = page.waitForResponse(response => response.url() === root && response.request().method() === "GET");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  assert.equal((await nextGraph).status(), 200);
  assert.equal(await moveAlert.isVisible(), true);
  assert.equal(await move.inputValue(), "backlog");
  await openCardActions(page, "Saved in first context");
  await move.selectOption("in_progress");
  await moveAlert.waitFor({ state: "hidden" });
  await page.locator('.wm-lane[data-status="in_progress"]').getByRole("button", { name: "Saved in first context", exact: true }).waitFor();

  let failedRead = false;
  await page.route(root, route => {
    if (failedRead) return route.continue();
    failedRead = true;
    return route.fulfill({ status: 503, json: { message: "Fixture read failure" } });
  });
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "Fixture read failure" }).waitFor();
  await page.getByRole("alert").filter({ hasText: "Fixture read failure" }).waitFor({ state: "hidden", timeout: 15000 });

  const projectList = origin + "/squash/projects";
  let listFailed = false;
  await page.route(projectList, route => {
    if (listFailed) return route.continue();
    listFailed = true;
    return route.fulfill({ status: 503, json: { message: "Fixture project list failure" } });
  });
  const listAlert = page.getByRole("alert").filter({ hasText: "Fixture project list failure" });
  await listAlert.waitFor({ timeout: 20000 });
  assert.ok(await page.getByLabel("Kanban board").isVisible());
  await listAlert.getByRole("button", { name: "Retry" }).click();
  await listAlert.waitFor({ state: "hidden" });

  const removed = await Project.create({ name: "Removed fixture", owner: project.owner, members: [project.owner] });
  await Project.deleteOne({ _id: removed._id });
  await page.goto(origin + "/dashboard/work/" + removed._id);
  await page.getByText("Project unavailable", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Kanban board").count(), 0);
  await page.getByRole("link", { name: "Back to Dashboard", exact: true }).click();
  await page.waitForURL(origin + "/dashboard");

  const objective = await createFixture({ title: "Frontend consolidation", type: "objective" });
  for (const type of ["epic", "story", "sprint"]) {
    const response = await page.request.post(root, { headers: auth, data: { title: "Rejected obsolete type", type } });
    assert.equal(response.status(), 400);
  }
  for (const field of ["sprintId", "qaBugId"]) {
    const response = await page.request.post(root, { headers: auth, data: { title: "Rejected obsolete field", [field]: null } });
    assert.equal(response.status(), 400);
  }
  await page.goto(selectedPath + "?view=engineering-work");
  await page.getByRole("button", { name: "List", exact: true }).click();
  const engineeringList = page.getByRole("table");
  const typeFilter = page.getByRole("combobox", { name: "Filter by type", exact: true });
  await typeFilter.selectOption("task");
  const taskRow = engineeringList.getByRole("row").filter({
    has: page.getByRole("button", { name: blocked.title, exact: true }),
  });
  await taskRow.getByRole("cell", { name: "Task", exact: true }).waitFor();
  await taskRow.getByRole("button", { name: blocked.title, exact: true }).click();
  const ticketType = dialog.getByRole("combobox", { name: "Type", exact: true });
  assert.equal(await ticketType.inputValue(), "task");
  const offeredTypes = await ticketType.locator("option").evaluateAll(options => options.map(option => option.value).sort());
  assert.deepEqual(offeredTypes, ["bug", "milestone", "objective", "release", "subtask", "task"]);
  assert.equal(await dialog.getByRole("combobox", { name: "Sprint", exact: true }).count(), 0);
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await typeFilter.selectOption("objective");
  await engineeringList.getByRole("row").filter({
    has: page.getByRole("button", { name: objective.title, exact: true }),
  })
    .getByRole("cell", { name: "Objective", exact: true }).waitFor();
  assert.equal((await (await page.request.get(root + "/" + objective.id, { headers: auth })).json()).type, "objective");
  assert.equal((await (await page.request.get(root + "/" + blocked.id, { headers: auth })).json()).type, "task");
  assert.equal(await typeFilter.locator('option[value="epic"], option[value="story"], option[value="sprint"]').count(), 0);
  assert.equal(await page.getByRole("combobox", { name: "Filter by sprint", exact: true }).count(), 0);
  await typeFilter.selectOption("");
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await screenshot(page, "06-engineering-board");
  console.log("Authenticated canonical ticket deep links and Objective and Task types passed");

  const qaHierarchyTicket = await createFixture({ title: "Verify the release", discipline: "qa" });
  const dashboardTicket = await createFixture({
    title: "Follow up on the delivery blocker", status: "blocked", assigneeId: project.owner,
  });
  const dashboardMilestone = await createFixture({
    title: "Finish the delivery milestone", type: "milestone",
    dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
  });
  const planRelease = await createFixture({
    title: "Prepare the release", type: "release", parentId: dashboardMilestone.id,
  });
  const planTask = await createFixture({
    title: "Fix the release blocker", parentId: planRelease.id, status: "blocked", priority: "critical",
  });
  const daysAway = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const reachedMilestone = await createFixture({ title: "Prototype signed off", type: "milestone", dueDate: daysAway(-7) });
  await createFixture({ title: "Verify the prototype", parentId: reachedMilestone.id, status: "done", discipline: "qa" });
  const futureMilestone = await createFixture({ title: "Rollout to pilot teams", type: "milestone", dueDate: daysAway(35) });
  await createFixture({ title: "Launch follow-up", type: "milestone" });
  await page.goto(overviewPath);
  const projectNav = page.getByRole("navigation", { name: "Project navigation", exact: true });
  assert.equal(await projectNav.getByRole("button", { name: "Releases and Milestones", exact: true }).count(), 0);
  await page.getByRole("heading", { name: refreshed.name, exact: true }).waitFor();
  const journey = page.getByRole("region", { name: "Project journey", exact: true });
  const datedTargets = journey.getByRole("group", { name: "Dated delivery targets", exact: true });
  const achievedStop = datedTargets.getByRole("button", { name: /Prototype signed off/ });
  const blockedStop = datedTargets.getByRole("button", { name: /Finish the delivery milestone/ });
  assert.equal(await achievedStop.getAttribute("data-state"), "done");
  assert.equal(await achievedStop.getAttribute("data-latest"), "true");
  assert.equal(await blockedStop.getAttribute("data-state"), "blocked");
  assert.equal(await blockedStop.getAttribute("data-current"), "true");
  assert.equal(await datedTargets.getByRole("button", { name: /Rollout to pilot teams/ }).getAttribute("data-state"), "planned");
  assert.equal(await datedTargets.getByRole("button", { name: /Launch follow-up/ }).count(), 0);
  await journey.getByLabel("Unscheduled targets", { exact: true }).selectOption({ label: "Milestone · Launch follow-up" });
  await journey.getByRole("region", { name: "Launch follow-up", exact: true }).getByText("No due date", { exact: true }).waitFor();
  await blockedStop.click();
  const milestoneDetail = journey.getByRole("region", { name: dashboardMilestone.title, exact: true });
  await milestoneDetail.getByText(planTask.title, { exact: true }).first().waitFor();
  await screenshot(page, "02-project-journey", true);
  await milestoneDetail.getByRole("button", { name: "Open milestone ticket", exact: true }).click();
  await dialog.getByRole("heading", { name: "Work item #" + dashboardMilestone.number, exact: true }).waitFor();
  await screenshot(page, "03-milestone-ticket");
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await projectNav.getByRole("button", { name: "Backlog", exact: true }).click();
  const priorityBacklog = page.getByRole("region", { name: "Priority backlog", exact: true });
  const critical = priorityBacklog.getByRole("region", { name: "Critical priority", exact: true });
  await critical.getByRole("button", { name: "#" + planTask.number + " " + planTask.title, exact: true }).waitFor();
  assert.match(await priorityBacklog.getByRole("heading", { level: 3 }).first().textContent(), /^Critical priority/);
  await critical.getByRole("button", { name: "Open parent #" + planRelease.number + " " + planRelease.title, exact: true }).click();
  await dialog.getByRole("heading", { name: "Work item #" + planRelease.number, exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  assert.equal(await priorityBacklog.getByRole("button", { name: "#" + dashboardMilestone.number + " " + dashboardMilestone.title, exact: true }).count(), 0);
  await screenshot(page, "04-priority-backlog");
  const priorityControl = priorityBacklog.getByRole("combobox", { name: "Priority for " + planTask.title, exact: true });
  await priorityControl.selectOption("high");
  await priorityBacklog.getByRole("region", { name: "High priority", exact: true }).getByRole("button", {
    name: "#" + planTask.number + " " + planTask.title, exact: true,
  }).waitFor();
  await projectNav.getByRole("button", { name: "Work Tree", exact: true }).click();
  const workTree = page.getByRole("region", { name: "Work tree", exact: true });
  const planReleaseButton = workTree.getByRole("button", {
    name: "#" + planRelease.number + " " + planRelease.title, exact: true,
  });
  await planReleaseButton.waitFor();
  await workTree.getByText("1 blocked ticket", { exact: true }).first().waitFor();
  await page.getByRole("searchbox", { name: "Search work", exact: true }).fill(planTask.title);
  await planReleaseButton.waitFor();
  await page.getByRole("searchbox", { name: "Search work", exact: true }).fill("");
  await workTree.getByRole("button", { name: "Collapse all", exact: true }).click();
  await planReleaseButton.waitFor({ state: "hidden" });
  await workTree.getByRole("button", { name: "Expand all", exact: true }).click();
  await planReleaseButton.waitFor();
  await workTree.getByRole("button", { name: "#" + planTask.number + " " + planTask.title, exact: true }).waitFor();
  await workTree.getByRole("button", { name: "#" + qaHierarchyTicket.number + " " + qaHierarchyTicket.title, exact: true }).waitFor();
  await screenshot(page, "05-work-tree");
  await workTree.getByRole("button", { name: "Add child to " + dashboardMilestone.title, exact: true }).click();
  assert.equal(await dialog.getByLabel("Type", { exact: true }).inputValue(), "release");
  assert.equal(await dialog.getByLabel("Parent", { exact: true }).inputValue(), dashboardMilestone.id);
  await dialog.getByLabel("Title", { exact: true }).fill("Prepare the pilot handoff");
  await dialog.getByRole("button", { name: "Create item", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await workTree.getByRole("button", { name: /^#\d+ Prepare the pilot handoff$/ }).waitFor();
  await page.goto(selectedPath + "?view=releases");
  await page.getByRole("heading", { name: "Engineering work", exact: true }).waitFor();
  assert.equal(await page.getByRole("region", { name: "Release and milestone hierarchy", exact: true }).count(), 0);
  console.log("Priority Backlog, delivery milestones in Work Tree, and retired route passed");

  const dashboardGraph = await (await page.request.get(root, { headers: auth })).json();
  const dashboardPage = await browser.newPage({ storageState: await page.context().storageState() });
  const oldBugReads = [];
  dashboardPage.on("request", request => {
    if (request.url() === origin + "/squash/bugs") oldBugReads.push(request.url());
  });
  await dashboardPage.goto(origin + "/dashboard");
  await dashboardPage.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
  const projectProgress = dashboardPage.getByRole("region", { name: "Project workspaces", exact: true });
  const progressbar = projectProgress.getByRole("progressbar", { name: refreshed.name + " completion", exact: true });
  await progressbar.waitFor();
  assert.equal(await progressbar.getAttribute("value"), String(dashboardGraph.progress.done));
  assert.equal(await progressbar.getAttribute("max"), String(dashboardGraph.progress.total || 1));
  const dashboardProjectLink = projectProgress.getByRole("link").filter({ hasText: refreshed.name });
  assert.equal(await dashboardProjectLink.getAttribute("href"), "/dashboard/work/" + project._id + "?view=overview");
  const actionableLink = (section, title) => dashboardPage.getByRole("region", { name: section, exact: true })
    .getByRole("link").filter({ hasText: title });
  const assigned = actionableLink("Assigned to you", dashboardTicket.title);
  await assigned.waitFor();
  await actionableLink("Blocked or waiting", dashboardTicket.title).waitFor();
  const deadlineLink = actionableLink("Deadlines and milestones", dashboardMilestone.title);
  await deadlineLink.waitFor();
  await actionableLink("Recent activity", futureMilestone.title).waitFor();
  assert.deepEqual(oldBugReads, []);
  await deadlineLink.click();
  await dashboardPage.waitForURL(selectedPath + "?view=tree&item=" + dashboardMilestone.id);
  const milestoneDrawer = dashboardPage.getByRole("dialog");
  await milestoneDrawer.getByRole("heading", { name: "Work item #" + dashboardMilestone.number, exact: true }).waitFor();
  await milestoneDrawer.getByRole("button", { name: "Close dialog", exact: true }).click();
  await dashboardPage.getByRole("link", { name: "Back to Dashboard", exact: true }).click();
  await projectProgress.getByRole("link", { name: "QA workspace for " + refreshed.name, exact: true }).click();
  await dashboardPage.getByRole("heading", { name: "QA work", exact: true }).waitFor();
  await dashboardPage.getByRole("link", { name: "Back to Dashboard", exact: true }).click();
  await assigned.click();
  await dashboardPage.getByRole("heading", { name: "Engineering work", exact: true }).waitFor();
  await dashboardPage.getByRole("dialog").getByRole("heading", {
    name: "Work item #" + dashboardTicket.number, exact: true,
  }).waitFor();
  await dashboardPage.close();
  console.log("Dashboard progress, assignments, blockers, deadlines and activity use project graphs");

  const longTicket = await createFixture({ title: "LongTitle".repeat(14) });
  for (const width of [320, 390, 760]) {
    await mobile.setViewportSize({ width, height: 844 });
    await mobile.goto(selectedPath);
    await mobile.getByLabel("Kanban board").waitFor();
    const trigger = mobile.getByRole("button", { name: "+ New item", exact: true });
    await trigger.focus();
    await mobile.keyboard.press("Enter");
    const mobileDialog = mobile.getByRole("dialog");
    await mobileDialog.waitFor();
    assert.ok(await mobileDialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    const close = await mobileDialog.getByRole("button", { name: "Close dialog" }).boundingBox();
    assert.ok(close.width >= 44 && close.height >= 44);
    await mobile.keyboard.press("Escape");
    assert.ok(await trigger.evaluate(el => el === document.activeElement));
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    const longTitle = mobile.getByRole("button", { name: longTicket.title, exact: true });
    assert.ok((await longTitle.boundingBox()).height >= 44);
    await longTitle.tap();
    await mobileDialog.waitFor();
    assert.ok(await mobileDialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await mobileDialog.getByRole("button", { name: "Close dialog" }).tap();
    await mobile.goto(overviewPath);
    await mobile.getByRole("heading", { name: refreshed.name, exact: true }).waitFor();
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    if (width === 390) await screenshot(mobile, "10-mobile-project-journey");
    await mobile.goto(selectedPath + "?view=bugs");
    await mobile.getByRole("region", { name: "Engineering bugs", exact: true }).waitFor();
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  }

  const fixtureName = "Disposable QA project";
  const fixture = await page.request.post(projectList, { headers: auth, data: { name: fixtureName } });
  assert.equal(fixture.status(), 201);
  const fixtureId = (await fixture.json())._id;
  const fixturePath = origin + "/dashboard/work/" + fixtureId;
  const fixtureRoot = projectList + "/" + fixtureId;
  const addTicket = async data => {
    const response = await page.request.post(fixtureRoot + "/work", { headers: auth, data });
    assert.equal(response.status(), 201, await response.text());
    return response.json();
  };
  const engineeringTask = await addTicket({ title: "Implement fixture", status: "done" });
  const testingTask = await addTicket({ title: "Test fixture", discipline: "qa", status: "ready", prerequisiteIds: [engineeringTask.id] });
  const defect = await addTicket({ title: "CSV export drops a column", type: "bug", testingTaskId: testingTask.id });
  assert.equal((await page.request.get(fixtureRoot + "/work/" + defect.id, { headers: memberAuth })).status(), 404);
  for (const collection of ["bugs", "comments"]) {
    assert.equal((await page.request.get(origin + "/squash/" + collection, { headers: auth })).status(), 404);
  }
  await page.goto(fixturePath + "?view=bugs&item=" + defect.id);
  await settings.getByRole("heading", { name: "Work item #" + defect.number, exact: true }).waitFor();
  assert.equal(new URL(page.url()).pathname, "/dashboard/work/" + fixtureId);
  assert.equal(new URL(page.url()).searchParams.get("item"), defect.id);
  await settings.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByRole("region", { name: "Engineering bugs", exact: true }).getByRole("button", { name: defect.title, exact: true }).waitFor();
  await screenshot(page, "07-engineering-bugs");
  await page.goto(fixturePath);
  const engineering = page.getByRole("group", { name: "Engineering", exact: true });
  const qa = page.getByRole("group", { name: "QA", exact: true });
  await qa.getByRole("button", { name: "Work", exact: true }).click();
  await page.getByRole("button", { name: testingTask.title, exact: true }).waitFor();
  await screenshot(page, "08-qa-board");
  assert.equal(await page.getByRole("button", { name: engineeringTask.title, exact: true }).count(), 0);
  const searchWork = page.getByRole("searchbox", { name: "Search work", exact: true });
  await searchWork.fill(testingTask.title);
  await page.getByRole("button", { name: "List", exact: true }).click();
  const table = page.getByRole("table");
  const testingRow = table.getByRole("row").filter({ hasText: testingTask.title });
  await testingRow.waitFor();
  assert.equal(await table.getByRole("columnheader").count(), 8);
  assert.equal(await table.getByRole("row").count(), 2);
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await page.getByLabel("Kanban board", { exact: true }).waitFor();
  assert.equal(await searchWork.inputValue(), testingTask.title);
  await searchWork.fill("");

  const engineeringFolder = engineering.getByRole("button", { name: "Engineering", exact: true });
  const qaFolder = qa.getByRole("button", { name: "QA", exact: true });
  await engineeringFolder.click();
  assert.equal(await engineeringFolder.getAttribute("aria-expanded"), "false");
  assert.equal(await qaFolder.getAttribute("aria-expanded"), "true");
  const resizer = page.getByRole("button", { name: "Resize sidebar", exact: true });
  await resizer.focus();
  await page.keyboard.press("End");
  const sized = await page.getByRole("complementary", { name: "Workspace explorer", exact: true }).boundingBox();
  await page.getByRole("button", { name: "Collapse navigation", exact: true }).click();
  await page.getByRole("button", { name: "Expand navigation", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: "Expand navigation", exact: true }).click();
  await engineeringFolder.waitFor();
  assert.equal(await engineeringFolder.getAttribute("aria-expanded"), "false");
  const persisted = await page.getByRole("complementary", { name: "Workspace explorer", exact: true }).boundingBox();
  assert.ok(Math.abs(persisted.width - sized.width) <= 1);
  await engineeringFolder.click();
  await resizer.focus();
  await page.keyboard.press("Home");

  await engineering.getByRole("button", { name: "Bugs", exact: true }).click();
  const openBug = () => page.getByRole("button", { name: defect.title, exact: true }).click();
  const transition = async (status, revision) => {
    await settings.getByLabel("Status", { exact: true }).selectOption(status);
    if (revision) {
      await settings.getByLabel("Implementation revision", { exact: true }).fill(revision);
      await settings.getByLabel("Implementation evidence", { exact: true }).fill("Corrected the export and reran its regression test.");
    }
    await settings.getByRole("button", { name: "Save changes", exact: true }).click();
    await settings.waitFor({ state: "hidden" });
  };
  await openBug();
  await transition("ready");
  await openBug();
  await transition("in_progress");
  await openBug();
  await transition("review", "first-revision");

  await mobile.setViewportSize({ width: 320, height: 844 });
  await mobile.goto(fixturePath);
  await mobile.getByRole("button", { name: "Open navigation", exact: true }).click();
  await mobile.getByRole("group", { name: "QA", exact: true }).getByRole("button", { name: "Bug Validations", exact: true }).tap();
  await mobile.getByRole("button", { name: defect.title, exact: true }).tap();
  const mobileVerification = mobile.getByRole("dialog");
  await mobileVerification.getByLabel("Status", { exact: true }).selectOption("in_qa");
  await mobileVerification.getByRole("button", { name: "Save changes", exact: true }).tap();
  await mobileVerification.waitFor({ state: "hidden" });
  await mobile.getByRole("button", { name: defect.title, exact: true }).tap();
  await mobileVerification.getByRole("button", { name: "Verification", exact: true }).tap();
  await mobileVerification.getByLabel("QA evidence", { exact: true }).fill("The export still drops the final column.");
  await mobileVerification.getByLabel("Result", { exact: true }).selectOption("fail");
  assert.ok(await mobileVerification.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await mobileVerification.getByRole("button", { name: "Record verification", exact: true }).tap();
  await mobileVerification.getByText(/Failed.*first-revision/).waitFor();
  await mobileVerification.getByRole("button", { name: "Close dialog" }).tap();
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));

  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await openBug();
  await transition("in_progress");
  await openBug();
  await transition("review", "second-revision");
  await qa.getByRole("button", { name: "Bug Validations", exact: true }).click();
  await page.getByRole("button", { name: "Review handoff for #" + defect.number + " " + defect.title, exact: true }).waitFor();
  await screenshot(page, "09-qa-validations");
  await openBug();
  await transition("in_qa");
  await page.getByRole("button", { name: "Verification for #" + defect.number + " " + defect.title, exact: true }).click();
  await settings.getByLabel("QA evidence", { exact: true }).fill("The export includes all columns.");
  await settings.getByRole("button", { name: "Record verification", exact: true }).click();
  await settings.getByText(/Passed.*second-revision/).waitFor();
  await settings.getByText(/Failed.*first-revision/).waitFor();
  await settings.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("group", { name: "Validation stages", exact: true }).getByRole("button", { name: /^Closed/ }).click();
  await page.getByRole("button", { name: "Verification history for #" + defect.number + " " + defect.title, exact: true }).click();
  await settings.getByText(/Passed.*second-revision/).waitFor();
  await settings.getByRole("button", { name: "Close dialog" }).click();
  const results = await (await page.request.get(fixtureRoot + "/work", { headers: auth })).json();
  assert.equal(results.items.find(item => item.id === defect.id).status, "done");
  assert.equal(results.items.length, 3);

  const draftResponse = await page.request.post(fixtureRoot + "/work", {
    headers: auth, data: { title: "Disposable lifecycle ticket", description: "Clone fixture" },
  });
  assert.equal(draftResponse.status(), 201);
  const draftItem = await draftResponse.json();
  const draftLink = fixturePath + "?item=" + draftItem.id;
  await page.goto(draftLink);
  await settings.getByRole("heading", { name: "Work item #" + draftItem.number }).waitFor();
  await settings.getByRole("link", { name: "Work item link", exact: true }).waitFor();
  const cloneResponse = page.waitForResponse(response => response.url() === fixtureRoot + "/work/" + draftItem.id + "/clone" &&
    response.request().method() === "POST");
  await settings.getByRole("button", { name: "Clone ticket", exact: true }).click();
  const cloned = await cloneResponse;
  assert.equal(cloned.status(), 201, await cloned.text());
  assert.equal((await cloned.json()).title, "Copy of " + draftItem.title);
  await settings.waitFor({ state: "hidden" });
  const copiedGraph = await (await page.request.get(fixtureRoot + "/work", { headers: auth })).json();
  assert.equal(copiedGraph.items.filter(item => item.title === "Copy of " + draftItem.title).length, 1);
  await page.goto(draftLink);
  const archivedResponse = page.waitForResponse(response => response.url() === fixtureRoot + "/work/" + draftItem.id + "/archive" &&
    response.request().method() === "PATCH");
  await settings.getByRole("button", { name: "Archive ticket", exact: true }).click();
  const archivedTicket = await archivedResponse;
  assert.equal(archivedTicket.status(), 200, await archivedTicket.text());
  assert.ok((await archivedTicket.json()).archivedAt);
  await settings.getByText("Archived work item", { exact: true }).waitFor();
  await settings.getByRole("button", { name: "Restore ticket", exact: true }).click();
  await settings.getByRole("button", { name: "Archive ticket", exact: true }).click();
  await settings.getByLabel("Type ticket number to confirm permanent deletion").fill(String(draftItem.number));
  await settings.getByRole("button", { name: "Permanently delete draft ticket", exact: true }).click();
  await settings.waitFor({ state: "hidden" });
  await page.goto(draftLink);
  await page.getByText("Work item unavailable.", { exact: true }).waitFor();
  await page.goto(fixturePath);
  await page.getByRole("button", { name: "Project settings", exact: true }).click();
  await settings.getByRole("button", { name: "Lifecycle", exact: true }).click();
  await settings.getByRole("button", { name: "Archive project", exact: true }).click();
  await settings.getByRole("button", { name: "Restore project", exact: true }).click();
  await settings.getByRole("button", { name: "Archive project", exact: true }).waitFor();

  await settings.getByRole("button", { name: "Invitations", exact: true }).click();
  const joinEmail = "invited-browser@example.com";
  await settings.getByLabel("Invitee email").fill(joinEmail);
  await settings.getByLabel("Invitation role").selectOption("worker");
  await settings.getByRole("button", { name: "Create invitation", exact: true }).click();
  const inviteLink = await settings.getByLabel("Invitation link").inputValue();
  assert.match(inviteLink, /\/invite#[a-f0-9]{64}$/);
  const joining = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await joining.goto(inviteLink);
  await joining.getByRole("link", { name: "Create an account", exact: true }).click();
  await joining.getByLabel("Name", { exact: true }).fill("Invited browser member");
  await joining.getByLabel("Email").fill(joinEmail);
  await joining.getByLabel("Password").fill(credentials.password);
  await joining.locator('button[type="submit"]').click();
  await joining.getByRole("button", { name: "Accept project invitation", exact: true }).click();
  await joining.waitForURL(fixturePath + "?view=overview");
  await joining.getByRole("heading", { name: fixtureName, exact: true }).waitFor();
  assert.ok(await joining.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));

  await joining.getByRole("button", { name: "Open navigation", exact: true }).click();
  assert.match(await joining.getByRole("combobox", { name: "Project", exact: true }).locator("option:checked").textContent(), /\(shared\)$/i);

  await page.goto(fixturePath + "?item=" + defect.id);
  await settings.getByRole("button", { name: "Discussion", exact: true }).click();
  const upload = page.waitForResponse(response => response.url().endsWith(defect.id + "/attachments") && response.request().method() === "POST");
  await settings.locator('input[type="file"]').setInputFiles({
    name: "browser-evidence.txt", mimeType: "text/plain", buffer: Buffer.from("Evidence fixture content"),
  });
  assert.equal((await upload).status(), 201);
  const attachment = settings.getByRole("button", { name: "browser-evidence.txt", exact: true });
  const downloadPromise = page.waitForEvent("download");
  await attachment.click();
  assert.equal((await downloadPromise).suggestedFilename(), "browser-evidence.txt");
  await joining.close();

  {
    await page.goto(fixturePath);
    await page.getByLabel("Kanban board").waitFor();
    const beforeVolume = await page.evaluate(() => document.documentElement.scrollHeight);
    const demoItems = [];
    for (const status of ["backlog", "ready"]) {
      for (let index = 0; index < 14; index++) {
        const response = await page.request.post(fixtureRoot + "/work", {
          headers: auth, data: { title: "Board sample " + status + " " + index, status },
        });
        assert.equal(response.status(), 201);
        demoItems.push(await response.json());
      }
    }
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByRole("button", { name: "Board sample ready 13", exact: true }).waitFor();
    const afterVolume = await page.evaluate(() => document.documentElement.scrollHeight);
    assert.ok(afterVolume <= beforeVolume + 2, "Ticket volume should stay inside the board");
    const backlog = page.getByRole("region", { name: "Backlog tickets", exact: true });
    const ready = page.getByRole("region", { name: "Ready tickets", exact: true });
    assert.equal(await backlog.evaluate(el => el.clientHeight), await ready.evaluate(el => el.clientHeight));
    await backlog.evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.ok(await backlog.evaluate(el => el.scrollTop > 0));
    assert.equal(await ready.evaluate(el => el.scrollTop), 0);
    const card = ready.getByRole("button", { name: "Board sample ready 7", exact: true });
    await card.scrollIntoViewIfNeeded();
    const savedScroll = await ready.evaluate(el => el.scrollTop);
    await card.click();
    await settings.waitFor();
    await settings.getByRole("button", { name: "Close dialog", exact: true }).click();
    assert.ok(Math.abs((await ready.evaluate(el => el.scrollTop)) - savedScroll) <= 1);
    await ready.evaluate(el => { el.scrollTop = 0; });
    const transfer = await page.evaluateHandle(() => new DataTransfer());
    const dragging = backlog.locator(".wm-card").first();
    const bounds = await ready.boundingBox();
    await dragging.dispatchEvent("dragstart", { dataTransfer: transfer });
    await ready.dispatchEvent("dragover", { dataTransfer: transfer, clientY: bounds.y + bounds.height - 3 });
    await page.waitForFunction(() => document.querySelector('[aria-label="Ready tickets"]').scrollTop > 0);
    await dragging.dispatchEvent("dragend", { dataTransfer: transfer });

    const trustedOrigin = "https://squash.crossworldcreative.com";
    const shared = await fetch(origin + "/auth/signin", {
      method: "POST",
      headers: { Origin: trustedOrigin, "Content-Type": "application/json" },
      body: JSON.stringify(credentials),
    });
    assert.equal(shared.status, 200);
    const cookie = shared.headers.get("set-cookie").split(";")[0];
    const sessionUrl = origin + "/auth/session";
    const graphUrl = fixtureRoot + "/work";
    const foreground = await browser.newPage({ viewport: { width: 1440, height: 844 } });
    await foreground.route(sessionUrl, async route => {
      const result = await fetch(sessionUrl, { headers: { Origin: trustedOrigin, Cookie: cookie } });
      await route.fulfill({ status: result.status, json: await result.json() });
    });
    await foreground.goto(fixturePath);
    const foregroundBoard = foreground.getByLabel("Kanban board", { exact: true });
    const filter = foreground.getByRole("searchbox", { name: "Search work", exact: true });
    await filter.fill("Board sample");
    const selection = foreground.getByRole("button", { name: "Board sample ready 7", exact: true });
    await selection.click();
    const foregroundEditor = foreground.getByRole("dialog");
    const draft = foregroundEditor.getByLabel("Title", { exact: true });
    await draft.fill("Unsaved tab-return draft");
    const scrollArea = foreground.getByRole("region", { name: "Ready tickets", exact: true });
    const savedPosition = await scrollArea.evaluate(area => {
      area.scrollTop = area.scrollHeight / 2;
      return area.scrollTop;
    });
    assert.ok(savedPosition > 0);
    const boardNode = await foregroundBoard.elementHandle();
    const refreshes = [];
    foreground.on("request", request => {
      if (request.url().startsWith(origin + "/squash/") || request.url() === sessionUrl) refreshes.push(request.url());
    });
    await simulateTabReturn(foreground, 0);
    await draft.evaluate(input => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(input.value)))));
    assert.deepEqual(refreshes, []);
    const resumeReads = Promise.withResolvers();
    await foreground.route(graphUrl, async route => {
      await resumeReads.promise;
      await route.continue();
    }, { times: 1 });
    const sessionRenewed = foreground.waitForResponse(response => response.url() === sessionUrl);
    const graphStarted = foreground.waitForRequest(request => request.url() === graphUrl);
    const graphRefreshed = foreground.waitForResponse(response => response.url() === graphUrl && response.status() === 200);
    try {
      await simulateTabReturn(foreground, 35_000);
      assert.equal((await sessionRenewed).status(), 200);
      await graphStarted;
      assert.equal(await foreground.getByText("Loading your workspace...", { exact: true }).count(), 0);
      assert.ok(await boardNode.evaluate(node => node.isConnected));
      assert.ok(await foregroundEditor.isVisible());
      assert.equal(await draft.inputValue(), "Unsaved tab-return draft");
    } finally {
      resumeReads.resolve();
    }
    await graphRefreshed;
    assert.deepEqual(refreshes.sort(), [sessionUrl, projectList, graphUrl].sort());
    assert.equal(await foreground.getByRole("combobox", { name: "Project", exact: true }).inputValue(), fixtureId);
    assert.equal(await filter.inputValue(), "Board sample");
    assert.equal(await draft.inputValue(), "Unsaved tab-return draft");
    assert.equal(await scrollArea.evaluate(area => area.scrollTop), savedPosition);
    await foregroundEditor.getByRole("button", { name: "Close dialog", exact: true }).click();
    await foreground.getByRole("link", { name: "Back to Dashboard", exact: true }).click();
    await foreground.waitForURL(origin + "/dashboard");
    const globalNav = foreground.getByRole("navigation", { name: "Application navigation", exact: true });
    await globalNav.waitFor();
    const projectsLink = globalNav.getByRole("link", { name: "Projects", exact: true });
    assert.deepEqual(await globalNav.getByRole("link").allTextContents(), ["Dashboard", "Projects"]);
    await foreground.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
    assert.equal(refreshes.filter(url => url === origin + "/squash/bugs").length, 0);
    await projectsLink.click();
    await foreground.getByRole("link", { name: new RegExp("^" + fixtureName) }).click();
    await foreground.waitForURL(fixturePath + "?view=overview");
    await foreground.getByRole("button", { name: "Recover draft", exact: true }).click();
    assert.equal(await draft.inputValue(), "Unsaved tab-return draft");
    await foregroundEditor.getByRole("button", { name: "Close dialog", exact: true }).click();
    await foreground.getByRole("button", { name: "Discard draft", exact: true }).click();
    await foreground.getByRole("group", { name: "Engineering", exact: true })
      .getByRole("button", { name: "Work", exact: true }).click();
    await foreground.getByRole("button", { name: "Board sample ready 7", exact: true }).click();
    assert.equal(await draft.inputValue(), "Board sample ready 7");
    await foreground.close();
    console.log("Tab return kept the board, selection, filter, scroll and draft visible during authenticated background refresh");

    const unpublishedDescription = "Synthetic description excluded from the public snapshot";
    let publicBug = await addTicket({
      title: "Validate published ticket grouping",
      type: "bug",
      description: unpublishedDescription,
      parentId: demoItems[0].id,
    });
    for (const status of ["ready", "in_progress", "review", "in_qa"]) {
      const response = await page.request.patch(fixtureRoot + "/work/" + publicBug.id, {
        headers: auth,
        data: { status, version: publicBug.version, ...(status === "review" && {
          implementationRevision: "demo-fixture-revision",
          implementationEvidence: "Synthetic evidence excluded from the public snapshot",
        }) },
      });
      assert.equal(response.status(), 200, await response.text());
      publicBug = await response.json();
    }
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByRole("button", { name: "Project settings", exact: true }).click();
    await settings.getByRole("button", { name: "Visibility", exact: true }).click();
    await settings.getByLabel("Project visibility").selectOption("public");
    await settings.getByLabel("Public summary", { exact: true }).fill("Synthetic demonstration project");
    await settings.getByRole("checkbox").check();
    await settings.getByRole("button", { name: "Save visibility", exact: true }).click();
    await settings.getByRole("link", { name: "Open public project page" }).waitFor();
    await settings.getByRole("button", { name: "Public demo", exact: true }).click();
    for (const item of [demoItems[0], demoItems[14], publicBug]) {
      await settings.getByLabel("#" + item.number + " " + item.title).check();
    }
    await settings.getByLabel("I confirm the selected item information can be public.").check();
    await settings.getByRole("button", { name: "Publish demonstration", exact: true }).click();
    await settings.getByText("Demonstration published.").waitFor();
    const visitor = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    await visitor.context().addCookies([{ name: "fixture", value: "public-isolation", url: origin }]);
    const publicReads = [];
    visitor.on("request", request => {
      if (request.url().startsWith(origin + "/squash/")) publicReads.push(request);
    });
    await visitor.goto(origin + "/");
    await visitor.getByRole("heading", { name: /make work\s+click\./i }).waitFor();
    const fitsViewport = () => visitor.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    assert.ok(await fitsViewport());
    assert.ok(await visitor.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches));
    const mobileLinty = visitor.getByRole("img", { name: /Linty/ });
    await mobileLinty.locator("img").waitFor();
    assert.equal(await mobileLinty.locator("canvas").isVisible(), false);
    await visitor.getByRole("link", { name: "Explore the public demo", exact: true }).click();
    const publicPath = origin + "/public/project/" + fixtureId;
    await visitor.waitForURL(publicPath);
    await visitor.getByRole("heading", { name: fixtureName, exact: true }).waitFor();
    await visitor.getByText("Synthetic demonstration project", { exact: true }).waitFor();
    assert.ok(await fitsViewport());

    const showcase = visitor.getByRole("main", { name: "Public demonstration work" });
    const projectSection = (name) => visitor.getByRole("group", { name, exact: true });
    await visitor.getByRole("button", { name: "Open navigation", exact: true }).click();
    await projectSection("Engineering").getByRole("button", { name: "Work", exact: true }).click();
    const board = showcase.getByLabel("Kanban board", { exact: true });
    await board.waitFor();
    assert.ok(await fitsViewport());
    await visitor.setViewportSize({ width: 1440, height: 900 });
    const ticket = (item) => board.getByRole("button", { name: item.title, exact: true });
    await ticket(demoItems[0]).waitFor();
    await ticket(demoItems[14]).waitFor();
    assert.equal(await ticket(demoItems[1]).count(), 0);
    assert.equal(await board.getByTitle("Ticket actions", { exact: true }).count(), 0);
    assert.equal(await board.locator('[draggable="true"]').count(), 0);
    const publicSearch = showcase.getByRole("searchbox", { name: "Search work", exact: true });
    await publicSearch.fill("Board sample ready");
    await ticket(demoItems[0]).waitFor({ state: "hidden" });
    await ticket(demoItems[14]).waitFor();
    await publicSearch.fill("");

    await projectSection("QA").getByRole("button", { name: "Work", exact: true }).click();
    await ticket(publicBug).waitFor();
    await showcase.getByRole("button", { name: "List", exact: true }).click();
    await showcase.getByRole("table").getByRole("button", { name: publicBug.title, exact: true }).waitFor();
    await projectSection("Project").getByRole("button", { name: "Work Tree", exact: true }).click();
    const tree = showcase.getByRole("region", { name: "Work tree", exact: true });
    const child = tree.getByRole("button", { name: "#" + publicBug.number + " " + publicBug.title, exact: true });
    await tree.getByRole("button", { name: "Collapse " + demoItems[0].title, exact: true }).click();
    await child.waitFor({ state: "hidden" });
    await tree.getByRole("button", { name: "Expand " + demoItems[0].title, exact: true }).click();
    await child.click();
    const details = visitor.getByRole("dialog", { name: "Work item #" + publicBug.number, exact: true });
    await details.getByText(publicBug.title, { exact: true }).waitFor();
    assert.equal(new URL(visitor.url()).searchParams.get("item"), String(publicBug.number));
    await visitor.reload();
    await details.getByText(publicBug.title, { exact: true }).waitFor();
    assert.equal(await details.getByText(unpublishedDescription, { exact: true }).count(), 0);
    assert.equal(await details.getByRole("button", { name: /save changes|post comment/i }).count(), 0);
    assert.equal(await showcase.getByRole("button", { name: /new item|project settings/i }).count(), 0);
    await details.getByRole("button", { name: "Close dialog", exact: true }).click();
    assert.equal(new URL(visitor.url()).searchParams.get("item"), null);

    await visitor.getByRole("link", { name: "Sign in", exact: true }).click();
    await visitor.waitForURL(origin + "/login");
    await visitor.setViewportSize({ width: 390, height: 844 });
    await visitor.getByRole("heading", { name: "Sign in to Squash", exact: true }).waitFor();
    await visitor.getByLabel("Email").waitFor();
    assert.ok(await fitsViewport());
    await visitor.getByRole("link", { name: "Public demo", exact: true }).click();
    await visitor.waitForURL(publicPath);
    await visitor.getByRole("heading", { name: fixtureName, exact: true }).waitFor();
    await visitor.getByRole("link", { name: "Home", exact: true }).click();
    await visitor.waitForURL(origin + "/");
    const signedVisitor = await browser.newPage({ storageState: await page.context().storageState() });
    const signedPublicRead = signedVisitor.waitForRequest(fixtureRoot + "/public");
    await signedVisitor.goto(publicPath);
    await signedVisitor.getByRole("heading", { name: fixtureName, exact: true }).waitFor();
    assert.ok(await signedVisitor.evaluate(() => Boolean(localStorage.getItem("cw_auth"))));
    publicReads.push(await signedPublicRead);
    const allowedReads = [projectList + "/demos", fixtureRoot + "/public"];
    assert.deepEqual([...new Set(publicReads.map(request => request.url()))].sort(), allowedReads.sort());
    for (const request of publicReads) {
      const headers = await request.allHeaders();
      assert.equal(request.method(), "GET");
      assert.equal(headers.authorization, undefined);
      assert.equal(headers.cookie, undefined);
    }
    assert.equal((await visitor.request.get(fixtureRoot + "/work")).status(), 401);
    await Promise.all([visitor.close(), signedVisitor.close()]);
    await settings.getByRole("button", { name: "Close dialog", exact: true }).click();
    console.log("Public demo navigation, read-only workspace, hierarchy, ticket links and data isolation passed");
  }

  await page.getByRole("link", { name: "Back to Dashboard", exact: true }).click();
  await page.getByRole("navigation", { name: "Application navigation", exact: true })
    .getByRole("link", { name: "Projects", exact: true }).click();
  await page.getByRole("heading", { name: "Projects", exact: true }).waitFor();
  await page.getByRole("button", { name: /new project/i }).click();
  const newFromDirectory = page.getByRole("dialog", { name: "Create project", exact: true });
  await newFromDirectory.getByLabel("Name", { exact: true }).fill("Directory creation fixture");
  const [directoryProject] = await Promise.all([
    page.waitForResponse(response => response.url() === projectList && response.request().method() === "POST"),
    newFromDirectory.getByRole("button", { name: "Create project", exact: true }).click(),
  ]);
  assert.equal(directoryProject.status(), 201);
  await newFromDirectory.waitFor({ state: "hidden" });
  console.log("Project creation works from the empty and populated directory");

  console.log("Squash browser checks passed on desktop and mobile Chromium");
} finally {
  await browser?.close();
  if (server) await stopHttp(server);
  await mongoose.disconnect();
  for (const hook of hooks) await hook();
  await rm(dist, { recursive: true, force: true });
}
