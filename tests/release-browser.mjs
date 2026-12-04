import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { build } from "vite";
import { mkdtemp, rm } from "node:fs/promises";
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
  await page.goto(origin + "/dashboard/work");
  await page.waitForURL("**/login");
  await page.getByLabel("Email").fill(credentials.email);
  await page.getByLabel("Password").fill(credentials.password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.getByRole("button", { name: "+ Project", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Disposable release check");
  const createdProject = page.waitForResponse(response =>
    response.url() === origin + "/squash/projects" && response.request().method() === "POST");
  await page.getByRole("button", { name: "Create project", exact: true }).click();
  const project = await (await createdProject).json();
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
    await memberPage.waitForURL("**/dashboard/**");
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
  const parent = await createFixture({ title: "Parent story", type: "story" });
  const blocked = await createFixture({ title: "Blocked browser ticket", prerequisiteIds: [prerequisite.id] });
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  const blockedTitle = page.getByRole("button", { name: blocked.title, exact: true });
  const doneLane = page.locator('.wm-lane[data-status="done"]');
  await blockedTitle.locator("..").getByTitle("Drag to move").dragTo(doneLane.getByRole("heading"));
  await page.getByRole("alert").filter({ hasText: "Outstanding prerequisites" }).waitFor();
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
  await page.getByRole("button", { name: "Kanban", exact: true }).click();
  await page.getByRole("button", { name: "+ New item", exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill("Browser verification task");
  await page.getByRole("button", { name: "Create item", exact: true }).click();
  const ticket = page.getByRole("button", { name: "Browser verification task", exact: true });
  await ticket.waitFor();
  const card = ticket.locator("..");
  const progressLane = page.locator('.wm-lane[data-status="in_progress"]');
  await card.getByTitle("Drag to move").dragTo(progressLane.getByRole("heading"));
  await progressLane.getByRole("button", { name: "Browser verification task", exact: true }).waitFor();
  await page.reload();
  await progressLane.getByRole("button", { name: "Browser verification task", exact: true }).waitFor();

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    storageState: await page.context().storageState(),
  });
  await mobile.goto(origin + "/dashboard/work");
  const mobileBoard = mobile.getByLabel("Kanban board", { exact: true });
  await mobileBoard.waitFor();
  const mobileLayout = await mobileBoard.evaluate(board => ({
    board: board.clientWidth, viewport: document.documentElement.clientWidth,
    shell: document.documentElement.scrollWidth,
  }));
  assert.ok(mobileLayout.board <= mobileLayout.viewport);
  console.log("Mobile viewport, board and shell widths:", mobileLayout);
  await mobile.locator(".wm-mobile-lane select").selectOption("in_progress");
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
  const overviewPath = origin + "/dashboard/projects/" + project._id;
  await page.goto(overviewPath);
  await page.getByRole("button", { name: "Edit GitHub Repo" }).click();
  await page.getByLabel("Repo (owner/repo)", { exact: true }).fill("");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Link GitHub Repo", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: "Link GitHub Repo", exact: true }).waitFor();
  await page.getByText("No repo linked yet.", { exact: false }).waitFor();
  assert.equal((await page.request.patch(projectPath, {
    headers: memberAuth, data: { repoFullName: null },
  })).status(), 404);

  const bugPath = origin + "/squash/bugs";
  const defect = { projectId: project._id, title: "Assignment fixture", priority: "medium" };
  assert.equal((await page.request.post(bugPath, {
    headers: auth, data: { ...defect, assignee: "000000000000000000000001" },
  })).status(), 400);
  const assigned = await page.request.post(bugPath, { headers: auth, data: { ...defect, assignee: project.owner } });
  assert.equal(assigned.status(), 201);
  assert.equal((await assigned.json()).assigneeName, "Browser Owner");
  assert.equal((await page.request.post(bugPath, { headers: auth, data: { ...defect, assignee: null } })).status(), 201);

  const selectedPath = origin + "/dashboard/work/" + project._id;
  await page.goto(origin + "/dashboard/work/does-not-exist");
  await page.getByText("Project unavailable", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Kanban board").count(), 0);
  await page.getByLabel("Project", { exact: true }).selectOption(project._id);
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
  await move.selectOption("in_progress");
  const moveAlert = page.getByRole("alert").filter({ hasText: "Fixture mutation failure" });
  await moveAlert.waitFor();
  const nextGraph = page.waitForResponse(response => response.url() === root && response.request().method() === "GET");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  assert.equal((await nextGraph).status(), 200);
  assert.equal(await moveAlert.isVisible(), true);
  assert.equal(await move.inputValue(), "backlog");
  await move.selectOption("in_progress");
  await moveAlert.waitFor({ state: "hidden" });
  await page.locator('.wm-lane[data-status="in_progress"]').getByLabel("Move Saved in first context", { exact: true }).waitFor();

  let failedRead = false;
  await page.route(root, route => {
    if (failedRead) return route.continue();
    failedRead = true;
    return route.fulfill({ status: 503, json: { message: "Fixture read failure" } });
  });
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "Fixture read failure" }).waitFor();
  await page.getByRole("alert").filter({ hasText: "Fixture read failure" }).waitFor({ state: "hidden", timeout: 15000 });

  const projectBugs = bugPath + "?projectId=" + project._id;
  let failedQA = false;
  await page.route(projectBugs, route => {
    if (failedQA) return route.continue();
    failedQA = true;
    return route.fulfill({ status: 503, json: { message: "Fixture QA read failure" } });
  });
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  const qaAlert = page.getByRole("alert").filter({ hasText: "Fixture QA read failure" });
  await qaAlert.waitFor();
  assert.ok(await page.getByLabel("Kanban board").isVisible());
  await qaAlert.waitFor({ state: "hidden", timeout: 15000 });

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
  await page.getByRole("link", { name: "Back to Projects" }).click();
  await page.waitForURL("**/dashboard/projects");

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
    await mobile.goto(origin + "/dashboard/bugs");
    const defectsTable = mobile.getByRole("region", { name: "Defects table" });
    await defectsTable.waitFor();
    await defectsTable.focus();
    await mobile.keyboard.press("ArrowRight");
    await defectsTable.evaluate(el => {
      if (el.scrollWidth > el.clientWidth) el.scrollLeft = el.scrollWidth;
    });
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  }

  const policyProject = await page.request.post(projectList, { headers: auth, data: { name: "Disposable policy project" } });
  assert.equal(policyProject.status(), 201);
  const policyProjectId = (await policyProject.json())._id;
  const policyPath = origin + "/dashboard/work/" + policyProjectId;
  const policyRoot = projectList + "/" + policyProjectId;
  await page.goto(policyPath);
  await page.getByRole("button", { name: "Project settings", exact: true }).click();
  await settings.getByRole("button", { name: "Verification", exact: true }).click();
  await settings.getByLabel("Preset").selectOption("autonomous");
  assert.equal(await settings.getByLabel("Verification requirement").inputValue(), "self_permitted");
  assert.equal(await settings.getByLabel("Acceptance requirement").inputValue(), "automatic");
  await settings.getByRole("button", { name: "Save verification policy" }).click();
  await settings.getByText("Verification policy saved.").waitFor();
  await settings.getByRole("button", { name: "Close dialog" }).click();
  const itemResponse = await page.request.post(policyRoot + "/work", { headers: auth, data: {
    title: "Verify on a narrow screen", status: "review", criteria: [{ text: "The verification dialog fits", done: false }],
  } });
  assert.equal(itemResponse.status(), 201);
  const policyItem = await itemResponse.json();
  await mobile.setViewportSize({ width: 320, height: 844 });
  await mobile.goto(policyPath);
  await mobile.getByRole("button", { name: policyItem.title, exact: true }).tap();
  const verificationDialog = mobile.getByRole("dialog");
  await verificationDialog.getByRole("button", { name: "Verification", exact: true }).tap();
  await verificationDialog.getByLabel("Tested revision").fill("disposable-browser-pair");
  await verificationDialog.getByLabel("Functional result").selectOption("pass");
  await verificationDialog.getByLabel("Functional evidence").fill("Checked the verification form at 320 CSS pixels");
  const criterion = verificationDialog.locator("fieldset").filter({ hasText: "The verification dialog fits" });
  await criterion.getByRole("combobox").selectOption("pass");
  await criterion.getByRole("textbox").fill("Dialog width matches the viewport");
  assert.ok(await verificationDialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await verificationDialog.getByRole("button", { name: "Record verification" }).tap();
  await verificationDialog.getByText(/Self-verification.*disposable-browser-pair/).waitFor();
  const completed = await (await mobile.request.get(policyRoot + "/work/" + policyItem.id, { headers: auth })).json();
  assert.equal(completed.status, "done");
  assert.equal(completed.verification.method, "self_verification");

  await page.goto(policyPath);
  await page.getByRole("button", { name: "Project settings", exact: true }).click();
  await settings.getByRole("button", { name: "Workflow templates", exact: true }).click();
  await settings.getByLabel("Workflow name").fill("feature");
  const fields = settings.locator("fieldset");
  for (const [index, title] of ["Build the browser feature", "Check the browser feature"].entries()) {
    await fields.nth(index).getByLabel("Assignment title").fill(title);
    await fields.nth(index).getByRole("combobox").first().selectOption(project.owner);
  }
  await settings.getByRole("button", { name: "Save workflow template" }).click();
  await settings.getByText("Workflow template saved.").waitFor();
  await settings.getByRole("button", { name: "Close dialog" }).click();
  const featureResponse = await page.request.post(policyRoot + "/work", {
    headers: auth, data: { title: "Feature with separate assignments", type: "story" },
  });
  assert.equal(featureResponse.status(), 201);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.getByRole("button", { name: "Feature with separate assignments", exact: true }).click();
  await settings.getByRole("button", { name: "Verification", exact: true }).click();
  await settings.getByLabel("Workflow template").selectOption("feature");
  await settings.getByRole("button", { name: "Create Engineering and QA assignments" }).click();
  await settings.getByText(/Build the browser feature/).waitFor();
  await settings.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Build the browser feature", exact: true }).click();
  await settings.getByRole("button", { name: "Verification", exact: true }).click();
  await settings.getByRole("button", { name: "Claim assignment", exact: true }).click();
  await settings.getByLabel("Delivered revision").fill("browser-workflow-revision");
  await settings.getByLabel("Implementation and developer test evidence").fill("Browser workflow fixture delivered");
  await settings.getByRole("button", { name: "Deliver Engineering work", exact: true }).click();
  await settings.getByRole("button", { name: "History", exact: true }).click();
  await settings.getByText(/browser-workflow-revision/).waitFor();
  const eligible = await (await page.request.get(policyRoot + "/work/eligible", { headers: auth })).json();
  assert.deepEqual(eligible.map(item => item.workflow.kind), ["qa"]);

  const standalone = await page.request.post(origin + "/squash/bugs", { headers: auth, data: {
    projectId: policyProjectId, title: "Standalone QA browser fixture",
  } });
  assert.equal(standalone.status(), 201);
  const standaloneBug = await standalone.json();
  const qualityPath = origin + "/squash/bugs/" + standaloneBug._id + "/quality";
  await page.goto(origin + "/dashboard/bugs/" + standaloneBug._id);
  await page.getByRole("button", { name: "Activity", exact: true }).click();
  await page.getByRole("heading", { name: "QA activity" }).waitFor();
  const decision = page.getByLabel("QA transition");
  await decision.selectOption("accepted");
  const raceWinner = await page.request.patch(qualityPath, { headers: auth, data: {
    state: "accepted", severity: "major", priority: "medium", revision: 0,
  } });
  assert.equal(raceWinner.status(), 200);
  await page.getByRole("button", { name: "Save QA decision", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "latest QA state is loading" }).waitFor();
  await decision.selectOption("assigned");
  for (const state of ["assigned", "correction", "retest", "verified", "closed"]) {
    await decision.selectOption(state);
    if (state === "verified") {
      await page.getByLabel("Tested revision").fill("standalone-retest-revision");
      await page.getByLabel("QA evidence or reason").fill("Observed the expected behavior after correction");
    }
    const mutation = page.waitForResponse(response => response.url() === qualityPath && response.request().method() === "PATCH");
    await page.getByRole("button", { name: "Save QA decision", exact: true }).click();
    assert.equal((await mutation).status(), 200);
    await page.getByText("QA workflow updated.", { exact: true }).waitFor();
  }
  const history = page.getByRole("list", { name: "Quality history" });
  await history.getByText("Self-verification", { exact: true }).waitFor();
  await history.getByText("Tested revision standalone-retest-revision", { exact: true }).waitFor();
  const assignmentLink = policyPath + "?item=" + eligible[0].id;
  await mobile.goto(assignmentLink);
  await mobile.getByRole("dialog").getByRole("heading", { name: "Work item #" + eligible[0].number }).waitFor();

  const draftResponse = await page.request.post(policyRoot + "/work", {
    headers: auth, data: { title: "Disposable lifecycle ticket", description: "Clone fixture" },
  });
  assert.equal(draftResponse.status(), 201);
  const draftItem = await draftResponse.json();
  const draftLink = policyPath + "?item=" + draftItem.id;
  await page.goto(draftLink);
  await settings.getByRole("heading", { name: "Work item #" + draftItem.number }).waitFor();
  await settings.getByRole("link", { name: "Work item link", exact: true }).waitFor();
  const cloneResponse = page.waitForResponse(response => response.url() === policyRoot + "/work/" + draftItem.id + "/clone" &&
    response.request().method() === "POST");
  await settings.getByRole("button", { name: "Clone ticket", exact: true }).click();
  const cloned = await cloneResponse;
  assert.equal(cloned.status(), 201, await cloned.text());
  assert.equal((await cloned.json()).title, "Copy of " + draftItem.title);
  await settings.waitFor({ state: "hidden" });
  const copiedGraph = await (await page.request.get(policyRoot + "/work", { headers: auth })).json();
  assert.equal(copiedGraph.items.filter(item => item.title === "Copy of " + draftItem.title).length, 1);
  await page.goto(draftLink);
  const archivedResponse = page.waitForResponse(response => response.url() === policyRoot + "/work/" + draftItem.id + "/archive" &&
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
  await page.goto(policyPath);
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
  await joining.waitForURL(policyPath);
  await joining.getByLabel("Kanban board").waitFor();
  assert.ok(await joining.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));

  await joining.goto(origin + "/dashboard/projects");
  await joining.getByText("Shared", { exact: true }).waitFor();

  const note = await page.request.post(origin + "/squash/comments", { headers: auth, data: {
    bugId: standaloneBug._id, text: "Evidence migration fixture", attachments: ["https://example.com/evidence.txt"],
  } });
  assert.equal(note.status(), 201);
  await page.goto(origin + "/dashboard/bugs/" + standaloneBug._id);
  await page.getByRole("button", { name: "Evidence", exact: true }).click();
  await page.getByRole("link", { name: "Open legacy external evidence" }).waitFor();
  await page.getByLabel("Upload a protected copy").setInputFiles({
    name: "migration-fixture.txt", mimeType: "text/plain", buffer: Buffer.from("Evidence fixture content"),
  });
  await page.getByRole("button", { name: "Save protected evidence", exact: true }).click();
  const protectedButton = page.getByRole("button", { name: "Download migration-fixture.txt", exact: true });
  await protectedButton.waitFor();
  assert.equal(await page.getByRole("link", { name: "Open legacy external evidence" }).count(), 0);
  const downloadPromise = page.waitForEvent("download");
  await protectedButton.click();
  assert.equal((await downloadPromise).suggestedFilename(), "migration-fixture.txt");
  await joining.close();

  {
    await page.goto(policyPath);
    await page.getByLabel("Kanban board").waitFor();
    const beforeVolume = await page.evaluate(() => document.documentElement.scrollHeight);
    const demoItems = [];
    for (const status of ["backlog", "ready"]) {
      for (let index = 0; index < 14; index++) {
        const response = await page.request.post(policyRoot + "/work", {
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

    await page.getByRole("button", { name: "Project settings", exact: true }).click();
    await settings.getByRole("button", { name: "Visibility", exact: true }).click();
    await settings.getByLabel("Project visibility").selectOption("public");
    await settings.getByLabel("Public summary", { exact: true }).fill("Synthetic demonstration project");
    await settings.getByRole("checkbox").check();
    await settings.getByRole("button", { name: "Save visibility", exact: true }).click();
    await settings.getByRole("link", { name: "Open public project page" }).waitFor();
    await settings.getByRole("button", { name: "Public demo", exact: true }).click();
    await settings.getByLabel("#" + demoItems[0].number + " " + demoItems[0].title).check();
    await settings.getByLabel("#" + demoItems[14].number + " " + demoItems[14].title).check();
    await settings.getByLabel("I confirm the selected item information can be public.").check();
    await settings.getByRole("button", { name: "Publish demonstration", exact: true }).click();
    await settings.getByText("Demonstration published.").waitFor();
    const visitor = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await visitor.goto(origin + "/");
    await visitor.getByRole("link", { name: "Explore Disposable policy project", exact: true }).click();
    const showcase = visitor.getByRole("region", { name: "Public demonstration work" });
    await showcase.getByRole("heading", { name: "#" + demoItems[0].number + " " + demoItems[0].title, exact: true }).waitFor();
    assert.equal(await showcase.getByRole("heading", { name: "#" + demoItems[1].number + " " + demoItems[1].title, exact: true }).count(), 0);
    await showcase.getByLabel("Find work").fill("ready");
    assert.equal(await showcase.getByRole("heading", { level: 3 }).count(), 1);
    assert.equal((await visitor.request.get(policyRoot + "/work")).status(), 401);
    await visitor.close();
  }

  console.log("Squash browser checks passed on desktop and mobile Chromium");
} finally {
  await browser?.close();
  if (server) await stopHttp(server);
  await mongoose.disconnect();
  for (const hook of hooks) await hook();
  await rm(dist, { recursive: true, force: true });
}
