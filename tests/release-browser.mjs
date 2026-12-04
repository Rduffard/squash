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
  await Project.updateOne({ _id: project._id }, { $addToSet: { members: registered._id } });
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
  page.once("dialog", dialog => dialog.accept());
  const revoked = page.waitForResponse(response => response.url().includes("/members/") &&
    response.request().method() === "DELETE");
  await settings.getByRole("button", { name: "Revoke access for Fixture Member" }).click();
  assert.equal((await revoked).status(), 200);
  assert.equal((await page.request.get(root, { headers: memberAuth })).status(), 404);
  await settings.getByRole("button", { name: "Close dialog" }).click();
  const prerequisite = await createFixture({ title: "Required ticket" });
  const parent = await createFixture({ title: "Parent story", type: "story" });
  const blocked = await createFixture({ title: "Blocked browser ticket", prerequisiteIds: [prerequisite.id] });
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  const blockedTitle = page.getByRole("button", { name: blocked.title, exact: true });
  const doneLane = page.locator('.wm-lane[data-status="done"]');
  await blockedTitle.locator("..").dragTo(doneLane.locator(".wm-lane-head"));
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
  await card.dragTo(progressLane.locator(".wm-lane-head"));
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

  console.log("Squash browser checks passed on desktop and mobile Chromium");
} finally {
  await browser?.close();
  if (server) await stopHttp(server);
  await mongoose.disconnect();
  for (const hook of hooks) await hook();
  await rm(dist, { recursive: true, force: true });
}
