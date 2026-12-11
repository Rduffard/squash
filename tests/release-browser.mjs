import assert from "node:assert/strict";
import { resolve } from "node:path";
import { seedWork, startBrowserFixture } from "./postgres-browser-fixture.mjs";
import { chromium } from "playwright";
import { verifyRoadmapCounts } from "./roadmap-render-checks.mjs";
import { build } from "vite";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

const dist = await mkdtemp(resolve(tmpdir(), "squash-browser-"));
const evidence = process.env.SQUASH_BROWSER_EVIDENCE;
async function screenshot(page, name, fullPage = false) {
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: resolve(evidence, name + ".png"), fullPage });
}

const activeProject = page => page.locator('.sq-project-folder:has(> .sq-folder-toggle[data-current="true"])');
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
let server;
let browser;
try {
  server = await startBrowserFixture(dist);
  const origin = "http://127.0.0.1:" + server.address().port;
  process.env.VITE_API_BASE_URL = origin;
  await build({ build: { outDir: dist, emptyOutDir: false } });
  process.env.NODE_ENV = "test";
  const credentials = { email: "browser@example.com", password: "Fixture-test-123!" };
  const signup = await fetch(origin + "/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...credentials, name: "Browser Owner" }),
  });
  assert.equal(signup.status, 201);
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(30000);
  const enterCredentials = async () => {
    await page.getByLabel("Email").fill(credentials.email);
    await page.getByLabel("Password").fill(credentials.password);
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await page.waitForURL(origin + "/dashboard");
    await page.getByRole("heading", { name: "My Work", exact: true }).waitFor();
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
  await page.waitForURL("**/projects");
  await page.locator(".projects-page").getByRole("button", { name: "New project", exact: true }).click();
  const createProjectDialog = page.getByRole("dialog", { name: "Create project", exact: true });
  await createProjectDialog.getByLabel("Name", { exact: true }).fill("Disposable release check");
  const firstSlug = createProjectDialog.getByLabel("Project slug", { exact: true });
  assert.equal(await firstSlug.inputValue(), "disposable-release-check");
  await firstSlug.fill("custom-release-check");
  await createProjectDialog.getByText("Slug is available.", { exact: true }).waitFor();
  await createProjectDialog.getByText(origin + "/projects/custom-release-check", { exact: true }).waitFor();
  const [createdProject] = await Promise.all([
    page.waitForResponse(response =>
      response.url() === origin + "/squash/projects" && response.request().method() === "POST"),
    createProjectDialog.getByRole("button", { name: "Create project", exact: true }).click(),
  ]);
  assert.equal(createdProject.status(), 201);
  const project = await createdProject.json();
  assert.equal(project.slug, "custom-release-check");
  console.log("Directory created project with a custom slug");
  const overviewPath = origin + "/projects/" + project.slug;
  const selectedPath = overviewPath + "/engineering/board";
  const row = page.getByRole("link", { name: new RegExp("^" + project.name) });
  await row.click();
  await page.waitForURL(overviewPath);
  await page.getByRole("heading", { name: project.name, exact: true }).waitFor();
  const emptyJourney = page.getByRole("region", { name: "Project journey", exact: true });
  await emptyJourney.getByRole("heading", { name: "No work items yet", exact: true }).waitFor();
  await emptyJourney.getByRole("button", { name: "Open work tree", exact: true }).waitFor();
  assert.equal(await page.locator(".sq-project-description").count(), 0);
  const hub = page.getByRole("navigation", { name: "Project workspaces" });
  await hub.getByRole("link", { name: "Project Settings", exact: true }).waitFor();
  assert.equal(await activeProject(page).getByRole("link", { name: "Management", exact: true }).count(), 0);
  await page.goto(overviewPath + "/management");
  await page.waitForURL(overviewPath);
  await hub.getByRole("link", { name: "Work Tree", exact: true }).press("Enter");
  await page.waitForURL(overviewPath + "/tree");
  await page.goto(overviewPath);
  await screenshot(page, "01-empty-overview");
  await activeProject(page).getByRole("group", { name: "Engineering", exact: true })
    .getByRole("link", { name: "Work", exact: true }).click();
  await page.getByLabel("Kanban board", { exact: true }).waitFor();
  const root = origin + "/squash/projects/" + project._id + "/work";
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem("cw_auth")).token);
  const auth = { Authorization: "Bearer " + token };
  const publicPage = await browser.newPage();
  const share = origin + "/public/project/" + project._id;
  await publicPage.goto(share);
  await publicPage.getByRole("heading", { name: "Project unavailable" }).waitFor();
  await activeProject(page).getByRole("link", { name: "Project Settings", exact: true }).click();
  const projectSettings = page.locator(".sq-project-settings");
  const settings = page.getByRole("dialog");
  const returnToBoard = () => activeProject(page).getByRole("group", { name: "Engineering", exact: true }).getByRole("link", { name: "Work", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Visibility", exact: true }).click();
  await projectSettings.getByRole("combobox").selectOption("public");
  const saveVisibility = projectSettings.getByRole("button", { name: "Save visibility" });
  assert.equal(await saveVisibility.isEnabled(), false);
  await projectSettings.getByLabel("Public summary", { exact: true }).fill("This summary is deliberately published");
  await projectSettings.getByRole("checkbox").check();
  await saveVisibility.click();
  await projectSettings.getByRole("link", { name: "Open public project page" }).waitFor();
  await publicPage.reload();
  await publicPage.getByRole("heading", { name: project.name, exact: true }).waitFor();
  await publicPage.getByText("This summary is deliberately published", { exact: true }).waitFor();
  await projectSettings.getByRole("combobox").selectOption("private");
  const privatized = page.waitForResponse(response =>
    response.url() === root.replace(/\/work$/, "/visibility") && response.request().method() === "PATCH");
  await saveVisibility.click();
  assert.equal((await privatized).status(), 200);
  await publicPage.reload();
  await publicPage.getByRole("heading", { name: "Project unavailable" }).waitFor();
  await publicPage.close();
  await returnToBoard();

  console.log("Visibility and public isolation verified");
  const createFixture = async data => {
    const response = await page.request.post(root, { data, headers: auth });
    assert.equal(response.status(), 201);
    return response.json();
  };
  assert.equal((await fetch(root)).status, 401);
  const member = { email: "member@example.com", password: credentials.password };
  const registration = await page.request.post(origin + "/auth/signup", { data: { ...member, name: "Fixture Member" } });
  assert.equal(registration.status(), 201);
  const registered = await registration.json();
  const signIn = await page.request.post(origin + "/auth/signin", { data: member });
  const memberAuth = { Authorization: "Bearer " + (await signIn.json()).token };
  assert.equal((await page.request.get(root, { headers: memberAuth })).status(), 404);
  const memberPage = await browser.newPage();
  memberPage.setDefaultTimeout(30000);
  await memberPage.goto(selectedPath);
  await memberPage.waitForURL("**/login");
  await memberPage.getByLabel("Email").fill(member.email);
  await memberPage.getByLabel("Password").fill(member.password);
  await memberPage.getByRole("button", { name: "Log in", exact: true }).click();
  await memberPage.waitForURL(selectedPath);
  await memberPage.getByText("Project unavailable", { exact: true }).waitFor();
  assert.equal((await page.request.post(root.replace(/\/work$/, "/members"), { headers: auth, data: {email: member.email, role: "worker"} })).status(), 200);
  await memberPage.reload();
  await memberPage.getByLabel("Kanban board").waitFor();
  const ownerGraph = await page.request.get(root, { headers: auth });
  const memberGraph = await page.request.get(root, {
    headers: { ...memberAuth, "If-None-Match": ownerGraph.headers().etag },
  });
  assert.equal(memberGraph.status(), 200);
  const memberAccess = await memberGraph.json();
  assert.equal(memberAccess.role, "worker");
  assert.equal(memberAccess.canAddMembers, false);
  await activeProject(page).getByRole("link", { name: "Project Settings", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Members", exact: true }).click();
  const roleSelector = projectSettings.getByRole("combobox", { name: "Role for Fixture Member" });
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
    await projectSettings.getByRole("button", { name: "Revoke access for Fixture Member" }).click();
    assert.equal((await revoked).status(), 200);
    assert.equal((await page.request.get(root, { headers: memberAuth })).status(), 404);
    assert.equal((await page.request.post(root, { headers: memberAuth, data: { title: "Unauthorized" } })).status(), 404);
    await returnToBoard();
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
  assert.equal(await memberPage.getByRole("button", { name: project.name, exact: true }).count(), 0);
  assert.equal(await memberPage.evaluate(() =>
    JSON.stringify({ ...localStorage, ...sessionStorage }).includes("Independent QA unsaved draft")), false);
  const restoreMember = async (role = "worker") => {
    await activeProject(page).getByRole("link", { name: "Project Settings", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Members", exact: true }).click();
    await projectSettings.getByLabel("Crossworld account email").fill(member.email);
    await projectSettings.locator("select[name=role]").selectOption(role);
    await projectSettings.getByRole("button", { name: "Add member", exact: true }).click();
    await roleSelector.waitFor();
    await returnToBoard();
  };
  await restoreMember("viewer");
  await memberPage.getByLabel("Kanban board").waitFor({ timeout: 25000 });
  assert.equal(await recoverDraft.count(), 0);
  await activeProject(page).getByRole("link", { name: "Project Settings", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Members", exact: true }).click();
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
  await activeProject(page).getByRole("link", { name: "Project Settings", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Members", exact: true }).click();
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
    await memberPage.goto(selectedPath);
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
  await activeProject(page).getByRole("link", { name: "Project Settings", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Members", exact: true }).click();
  await revokeMember();
  await retainedNotice.waitFor({ timeout: 20000 });
  await memberPage.reload();
  await memberPage.getByText("Project unavailable", { exact: true }).waitFor();
  assert.equal(await retainedNotice.count(), 0);
  await restoreMember();
  await newItem.click({ timeout: 25000 });
  assert.equal(await memberTitle.inputValue(), "");
  await activeProject(page).getByRole("link", { name: "Project Settings", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Members", exact: true }).click();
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
  await page.getByRole("link", { name: "Work Tree", exact: true }).click();
  await page.getByRole("button", { name: "#" + blocked.number + " " + blocked.title, exact: true }).click();
  await dialog.getByLabel("Parent", { exact: true }).selectOption(parent.id);
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  const updated = await page.request.get(root + "/" + blocked.id, { headers: auth });
  assert.equal((await updated.json()).parentId, parent.id);
  await activeProject(page).getByRole("group", { name: "Engineering", exact: true }).getByRole("link", { name: "Work", exact: true }).click();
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
  mobile.setDefaultTimeout(30000);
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
  await activeProject(page).getByRole("link", { name: "Project Settings", exact: true }).click();
  // GitHub is deliberately disconnected in this fixture. Exercise the settings UI
  // with a deterministic repository record while preserving real project writes.
  await page.route("**/github/repositories", async route => {
    if (route.request().method() === "PATCH") {
      assert.deepEqual(route.request().postDataJSON(), { version: 0, id: 0, remove: true });
      const cleared = await page.request.patch(projectPath, { headers: auth, data: { repoFullName: "" } });
      assert.equal(cleared.status(), 200);
      return route.fulfill({ status: 204 });
    }
    const current = await (await page.request.get(projectPath, { headers: auth })).json();
    return route.fulfill({ json: { version: 0, items: current.repoFullName ? [{ id: 0, name: current.repoFullName }] : [] } });
  });
  await page.route("**/squash/github/repositories?page=1", route => route.fulfill({ json: { items: [], nextPage: null } }));
  await projectSettings.getByRole("button", { name: "GitHub repositories", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Load repositories", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Remove disposable/fixture", exact: true }).click();
  await projectSettings.getByText("Repository removed.", { exact: true }).waitFor();
  assert.equal((await (await page.request.get(projectPath, { headers: auth })).json()).repoFullName, undefined);
  assert.equal((await page.request.patch(projectPath, {
    headers: memberAuth, data: { repoFullName: null },
  })).status(), 404);

  const compatibility = await browser.newPage();
  compatibility.setDefaultTimeout(30000);
  const ticketUrl = overviewPath + "/tickets/" + blocked.number;
  await compatibility.goto(ticketUrl);
  await compatibility.waitForURL("**/login");
  await compatibility.getByLabel("Email").fill(credentials.email);
  await compatibility.getByLabel("Password").fill(credentials.password);
  await compatibility.getByRole("button", { name: "Log in", exact: true }).click();
  await compatibility.waitForURL(ticketUrl);
  const linkedDialog = compatibility.getByRole("dialog");
  await linkedDialog.getByRole("heading", { name: "Work item #" + blocked.number, exact: true }).waitFor();
  const shared = linkedDialog.getByRole("link", { name: "Work item link", exact: true });
  assert.equal(await shared.getAttribute("href"), new URL(ticketUrl).pathname);
  await compatibility.reload();
  await linkedDialog.waitFor();
  await linkedDialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await compatibility.getByLabel("Kanban board", { exact: true }).waitFor();
  await compatibility.getByRole("button", { name: blocked.title, exact: true }).click();
  await compatibility.waitForURL(ticketUrl);
  await compatibility.goBack();
  await compatibility.waitForURL(selectedPath);
  await linkedDialog.waitFor({ state: "hidden" });
  await compatibility.goForward();
  await compatibility.waitForURL(ticketUrl);
  await linkedDialog.waitFor();
  await linkedDialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  const nav = compatibility.getByRole("navigation", { name: "Application navigation", exact: true });
  assert.equal(await nav.getByRole("link", { name: "My Work", exact: true }).getAttribute("href"), "/dashboard");
  for (const obsoletePath of ["/dashboard/work", "/dashboard/projects/" + project._id, "/dashboard/bugs", "/dashboard/bugs/" + blocked.id]) {
    await compatibility.goto(origin + obsoletePath + "?item=" + blocked.id);
    assert.equal(await linkedDialog.count(), 0);
  }
  await compatibility.close();

  await page.goto(origin + "/projects/does-not-exist");
  await page.getByText("Project unavailable", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Kanban board").count(), 0);
  await page.getByRole("group", { name: refreshed.name, exact: true }).getByRole("group", { name: "Engineering", exact: true }).getByRole("link", { name: "Work", exact: true }).click();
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

  await page.goto(origin + "/projects/removed-fixture");
  await page.getByText("Project unavailable", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Kanban board").count(), 0);
  await page.getByRole("link", { name: "My Work", exact: true }).click();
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
  await page.goto(selectedPath);
  await page.getByRole("button", { name: "List", exact: true }).click();
  const engineeringList = page.getByRole("table");
  await engineeringList.waitFor();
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
    title: "Follow up on the delivery blocker", status: "blocked", assigneeId: project.owner, dueDate: "2026-01-01",
  });
  const readyAssignment = await createFixture({ title: "Start the next assignment", status: "ready", assigneeId: project.owner });
  const bugCorrection = await createFixture({ title: "Correct assigned defect", type: "bug", assigneeId: project.owner });
  const bugValidation = await createFixture({ title: "Validate a completed fix", type: "bug" });
  for (const [bug, stages] of [[bugCorrection, ["ready"]], [bugValidation, ["ready", "in_progress", "review"]]]) {
    let version = bug.version;
    for (const status of stages) {
      const result = await page.request.patch(root + "/" + bug.id, {
        headers: auth, data: { version, status, ...(status === "review" && {
          implementationRevision: "my-work-fixture", implementationEvidence: "Reviewed in a disposable project",
        }) },
      });
      assert.equal(result.status(), 200, await result.text());
      version = (await result.json()).version;
    }
  }
  const daysAway = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const planRelease = await createFixture({
    title: "Prepare the release", type: "release", status: "in_progress", dueDate: daysAway(21),
  });
  const dashboardMilestone = await createFixture({
    title: "Finish the delivery milestone", type: "milestone", parentId: planRelease.id, dueDate: daysAway(7),
  });
  const planTask = await createFixture({
    title: "Fix the release blocker", parentId: dashboardMilestone.id, status: "blocked", priority: "critical",
  });
  await createFixture({ title: "Verified roadmap work", parentId: dashboardMilestone.id, status: "done" });
  await createFixture({ title: "QA sign-off pending", parentId: dashboardMilestone.id, status: "review", discipline: "qa" });
  const gate = await createFixture({ title: "Required external sign-off", status: "ready" });
  await createFixture({ title: "Work waiting for sign-off", parentId: dashboardMilestone.id, prerequisiteIds: [gate.id] });
  const reachedMilestone = await createFixture({ title: "Prototype signed off", type: "milestone", dueDate: daysAway(-7) });
  await createFixture({ title: "Verify the prototype", parentId: reachedMilestone.id, status: "done", discipline: "qa" });
  await createFixture({ title: "Rollout to pilot teams", type: "milestone", dueDate: daysAway(35) });
  const followUp = await createFixture({ title: "Launch follow-up", type: "milestone",
    criteria: [{ text: "Pilot approval", done: false }] });
  await createFixture({ title: "Verified pilot work", parentId: followUp.id, status: "done" });
  await page.goto(overviewPath);
  const projectNav = activeProject(page);
  assert.equal(await projectNav.getByRole("button", { name: "Releases and Milestones", exact: true }).count(), 0);
  await page.getByRole("heading", { name: refreshed.name, exact: true }).waitFor();
  const journey = page.getByRole("region", { name: "Project journey", exact: true });
  const deliveryTargets = journey.getByRole("group", { name: "Delivery targets", exact: true });
  await deliveryTargets.getByRole("button", { name: /Prepare the release/ }).waitFor();
  assert.deepEqual(await deliveryTargets.getByRole("button").locator("strong").allTextContents(), [planRelease.title]);
  assert.equal(await deliveryTargets.locator("[data-trail-state]").count(), 1);
  assert.equal(await deliveryTargets.locator(".sq-journey-path-glint").count(), 0);
  const releaseStop = deliveryTargets.getByRole("button", { name: /Prepare the release/ });
  await releaseStop.click();
  assert.match(await releaseStop.getAttribute("aria-label"), /current, has blockers, 1 of 4 work units verified/i);
  assert.equal(await releaseStop.getAttribute("data-state"), "blocked");
  assert.equal(await releaseStop.getAttribute("data-current"), "true");
  const releaseDetail = journey.getByRole("region", { name: planRelease.title, exact: true });
  await releaseDetail.getByText(planTask.title, { exact: true }).first().waitFor();
  assert.equal(await releaseDetail.locator("time").first().getAttribute("datetime"), daysAway(21));

  const standalone = page.getByRole("region", { name: "Milestones outside releases", exact: true });
  await standalone.getByRole("button", { name: reachedMilestone.title, exact: true }).click();
  await standalone.getByRole("region", { name: reachedMilestone.title, exact: true })
    .getByText("1 of 1 work units verified", { exact: true }).waitFor();
  await standalone.getByRole("button", { name: "Rollout to pilot teams", exact: true }).click();
  await standalone.getByRole("region", { name: "Rollout to pilot teams", exact: true })
    .getByText("No tracked work in this scope", { exact: true }).waitFor();
  await standalone.getByRole("button", { name: followUp.title, exact: true }).click();
  const undatedDetail = standalone.getByRole("region", { name: followUp.title, exact: true });
  await undatedDetail.getByText("Required criteria pending", { exact: true }).waitFor();
  await undatedDetail.getByText("No due date", { exact: true }).waitFor();
  await undatedDetail.getByText("1 of 1 work units verified", { exact: true }).waitFor();
  assert.equal(await undatedDetail.locator("time").count(), 0);

  await releaseDetail.getByRole("button", { name: dashboardMilestone.title, exact: true }).click();
  const milestoneDetail = releaseDetail.getByRole("region", { name: dashboardMilestone.title, exact: true });
  await milestoneDetail.getByText(planTask.title, { exact: true }).first().waitFor();
  await milestoneDetail.getByRole("button", { name: /Prepare the release/ }).waitFor();
  await milestoneDetail.getByText("1 of 4 work units verified", { exact: true }).waitFor();
  await milestoneDetail.getByText("25% verified", { exact: true }).waitFor();
  assert.equal(await journey.getByText("Project progress", { exact: true }).count(), 0);
  const blockerQueue = page.getByRole("region", { name: "Blockers requiring attention" });
  await blockerQueue.getByRole("button", { name: /Fix the release blocker/ }).waitFor();
  assert.equal(await blockerQueue.getByRole("button", { name: /Work waiting for sign-off/ }).count(), 0);
  await page.getByRole("region", { name: "Waiting on prerequisites", exact: true })
    .getByRole("button", { name: /Work waiting for sign-off/ }).waitFor();
  await page.getByRole("region", { name: "Awaiting QA", exact: true })
    .getByRole("button", { name: /Validate a completed fix/ }).waitFor();
  await screenshot(page, "02-project-journey", true);
  await milestoneDetail.getByRole("button", { name: "Open milestone ticket", exact: true }).click();
  await dialog.getByRole("heading", { name: "Work item #" + dashboardMilestone.number, exact: true }).waitFor();
  assert.equal(await dialog.getByLabel("Parent", { exact: true }).inputValue(), planRelease.id);
  await screenshot(page, "03-milestone-ticket");
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await projectNav.getByRole("link", { name: "Backlog", exact: true }).click();
  const priorityBacklog = page.getByRole("region", { name: "Priority backlog", exact: true });
  const critical = priorityBacklog.getByRole("region", { name: "Critical priority", exact: true });
  await critical.getByRole("button", { name: "#" + planTask.number + " " + planTask.title, exact: true }).waitFor();
  assert.match(await priorityBacklog.getByRole("heading", { level: 3 }).first().textContent(), /^Critical priority/);
  await critical.getByRole("button", { name: "Open parent #" + dashboardMilestone.number + " " + dashboardMilestone.title, exact: true }).click();
  await dialog.getByRole("heading", { name: "Work item #" + dashboardMilestone.number, exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  assert.equal(await priorityBacklog.getByRole("button", { name: "#" + dashboardMilestone.number + " " + dashboardMilestone.title, exact: true }).count(), 0);
  await screenshot(page, "04-priority-backlog");
  const priorityControl = priorityBacklog.getByRole("combobox", { name: "Priority for " + planTask.title, exact: true });
  await priorityControl.selectOption("high");
  await priorityBacklog.getByRole("region", { name: "High priority", exact: true }).getByRole("button", {
    name: "#" + planTask.number + " " + planTask.title, exact: true,
  }).waitFor();
  await projectNav.getByRole("link", { name: "Work Tree", exact: true }).click();
  const workTree = page.getByRole("region", { name: "Work tree", exact: true });
  const planReleaseButton = workTree.getByRole("button", {
    name: "#" + planRelease.number + " " + planRelease.title, exact: true,
  });
  const milestoneButton = workTree.getByRole("button", {
    name: "#" + dashboardMilestone.number + " " + dashboardMilestone.title, exact: true,
  });
  await planReleaseButton.waitFor();
  await workTree.getByText("1 blocked ticket", { exact: true }).first().waitFor();
  await page.getByRole("searchbox", { name: "Search work", exact: true }).fill(planTask.title);
  await planReleaseButton.waitFor();
  await page.getByRole("searchbox", { name: "Search work", exact: true }).fill("");
  await workTree.getByRole("button", { name: "Collapse all", exact: true }).click();
  await planReleaseButton.waitFor();
  await milestoneButton.waitFor({ state: "hidden" });
  await workTree.getByRole("button", { name: "Expand all", exact: true }).click();
  await milestoneButton.waitFor();
  await workTree.getByRole("button", { name: "#" + planTask.number + " " + planTask.title, exact: true }).waitFor();
  await workTree.getByRole("button", { name: "#" + qaHierarchyTicket.number + " " + qaHierarchyTicket.title, exact: true }).waitFor();
  await screenshot(page, "05-work-tree");
  await workTree.getByRole("button", { name: "Add release", exact: true }).click();
  assert.equal(await dialog.getByLabel("Type", { exact: true }).inputValue(), "release");
  assert.equal(await dialog.getByLabel("Parent", { exact: true }).count(), 0);
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await workTree.getByRole("button", { name: "Add milestone", exact: true }).click();
  assert.equal(await dialog.getByLabel("Type", { exact: true }).inputValue(), "milestone");
  assert.equal(await dialog.getByLabel("Parent", { exact: true }).inputValue(), "");
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await workTree.getByRole("button", { name: "Add child to " + planRelease.title, exact: true }).click();
  assert.equal(await dialog.getByLabel("Type", { exact: true }).inputValue(), "milestone");
  assert.deepEqual(await dialog.getByLabel("Parent", { exact: true }).locator("option").evaluateAll(options => options.map(option => option.value)), ["", planRelease.id]);
  assert.equal(await dialog.getByLabel("Parent", { exact: true }).inputValue(), planRelease.id);
  await dialog.getByLabel("Title", { exact: true }).fill("Prepare the pilot handoff");
  await dialog.getByRole("button", { name: "Create item", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await workTree.getByRole("button", { name: /^#\d+ Prepare the pilot handoff$/ }).waitFor();
  await workTree.getByRole("button", { name: "Add child to " + dashboardMilestone.title, exact: true }).click();
  assert.equal(await dialog.getByLabel("Type", { exact: true }).inputValue(), "objective");
  assert.equal(await dialog.getByLabel("Parent", { exact: true }).inputValue(), dashboardMilestone.id);
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  const historicalMilestone = await createFixture({ title: "Historical milestone", type: "milestone" });
  const historicalRelease = await createFixture({ title: "Historical release", type: "release" });
  seedWork(project._id, historicalRelease.id, { parentId: historicalMilestone.id });
  await page.goto(overviewPath + "/tickets/" + historicalRelease.number);
  const historicalParent = dialog.getByLabel("Parent", { exact: true });
  await historicalParent.waitFor();
  assert.deepEqual(await historicalParent.locator("option").evaluateAll(options => options.map(option => option.value)), ["", historicalMilestone.id]);
  assert.equal(await historicalParent.inputValue(), historicalMilestone.id);
  const saveHistoricalRelease = async () => {
    const [saved] = await Promise.all([
      page.waitForResponse(response => response.url() === root + "/" + historicalRelease.id && response.request().method() === "PATCH"),
      dialog.getByRole("button", { name: "Save changes", exact: true }).click(),
    ]);
    assert.equal(saved.status(), 200, await saved.text());
    await dialog.waitFor({ state: "hidden" });
    return saved.json();
  };
  const historicalTitle = "Historical release with updated title";
  await dialog.getByLabel("Title", { exact: true }).fill(historicalTitle);
  assert.equal((await saveHistoricalRelease()).parentId, historicalMilestone.id);
  await page.goto(overviewPath + "/tickets/" + historicalRelease.number);
  await historicalParent.selectOption("");
  assert.equal((await saveHistoricalRelease()).parentId, null);
  await page.goto(overviewPath + "/tickets/" + historicalRelease.number);
  await dialog.getByLabel("Type", { exact: true }).waitFor();
  assert.equal(await historicalParent.count(), 0);
  await page.goto(selectedPath);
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
  await dashboardPage.getByRole("heading", { name: "My Work", exact: true }).waitFor();
  const actionableLink = (section, title) => dashboardPage.getByRole("region", { name: section, exact: true })
    .getByRole("link").filter({ hasText: title });
  await actionableLink("Ready to start", readyAssignment.title).waitFor();
  await actionableLink("Bug corrections", bugCorrection.title).waitFor();
  assert.equal(await actionableLink("Ready to start", dashboardTicket.title).count(), 0);
  await actionableLink("Blocked tickets", dashboardTicket.title).waitFor();
  await actionableLink("Deadlines", dashboardTicket.title).getByText("Overdue", { exact: true }).waitFor();
  const validate = actionableLink("Bug validations", bugValidation.title);
  await validate.waitFor();
  assert.equal(await validate.getAttribute("href"), new URL(overviewPath).pathname + "/tickets/" + bugValidation.number);
  assert.equal(await actionableLink("Bug validations", bugCorrection.title).count(), 0);
  const openOverview = () => dashboardPage.getByRole("link", { name: "Portfolio overview", exact: true }).click();
  await openOverview();
  await dashboardPage.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
  const projectProgress = dashboardPage.getByRole("region", { name: "Project workspaces", exact: true });
  const progressbar = projectProgress.getByRole("progressbar", { name: refreshed.name + " completion", exact: true });
  await progressbar.waitFor();
  assert.equal(await progressbar.getAttribute("value"), String(dashboardGraph.progress.done));
  assert.equal(await progressbar.getAttribute("max"), String(dashboardGraph.progress.total || 1));
  const dashboardProjectLink = projectProgress.getByRole("link").filter({ hasText: refreshed.name });
  assert.equal(await dashboardProjectLink.getAttribute("href"), new URL(overviewPath).pathname);
  const assigned = actionableLink("Assigned to you", dashboardTicket.title);
  await assigned.waitFor();
  await actionableLink("Blocked tickets", dashboardTicket.title).waitFor();
  const deadlineLink = actionableLink("Deadlines and milestones", dashboardMilestone.title);
  await deadlineLink.waitFor();
  await actionableLink("Recent activity", historicalTitle).waitFor();
  assert.deepEqual(oldBugReads, []);
  await deadlineLink.click();
  await dashboardPage.waitForURL(overviewPath + "/tickets/" + dashboardMilestone.number);
  const milestoneDrawer = dashboardPage.getByRole("dialog");
  await milestoneDrawer.getByRole("heading", { name: "Work item #" + dashboardMilestone.number, exact: true }).waitFor();
  await milestoneDrawer.getByRole("button", { name: "Close dialog", exact: true }).click();
  await openOverview();
  await projectProgress.getByRole("link", { name: "QA workspace for " + refreshed.name, exact: true }).click();
  await dashboardPage.getByRole("heading", { name: "QA work", exact: true }).waitFor();
  await dashboardPage.getByRole("link", { name: "My Work", exact: true }).click();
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
    await mobile.goto(overviewPath + "/engineering/bugs");
    await mobile.getByRole("region", { name: "Engineering bugs", exact: true }).waitFor();
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  }

  const fixtureName = "Disposable QA project";
  const fixture = await page.request.post(projectList, { headers: auth, data: { name: fixtureName } });
  assert.equal(fixture.status(), 201);
  const { _id: fixtureId, slug: fixtureSlug } = await fixture.json();
  const fixtureOverview = origin + "/projects/" + fixtureSlug;
  const fixturePath = fixtureOverview + "/engineering/board";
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
  await page.goto(fixtureOverview + "/tickets/" + defect.number);
  await settings.getByRole("heading", { name: "Bug #" + defect.number, exact: true }).waitFor();
  assert.equal(page.url(), fixtureOverview + "/tickets/" + defect.number);
  await settings.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByRole("region", { name: "Engineering bugs", exact: true }).getByRole("button", { name: defect.title, exact: true }).waitFor();
  await screenshot(page, "07-engineering-bugs");
  await page.goto(fixturePath);
  const engineering = activeProject(page).getByRole("group", { name: "Engineering", exact: true });
  const qa = activeProject(page).getByRole("group", { name: "QA", exact: true });
  await qa.getByRole("link", { name: "Work", exact: true }).click();
  await page.getByRole("button", { name: testingTask.title, exact: true }).waitFor();
  await screenshot(page, "08-qa-board");
  assert.equal(await page.getByRole("button", { name: engineeringTask.title, exact: true }).count(), 0);
  const searchWork = page.getByRole("searchbox", { name: "Search work", exact: true });
  await searchWork.fill(testingTask.title);
  await page.getByRole("button", { name: "List", exact: true }).click();
  const table = page.getByRole("table");
  const testingRow = table.getByRole("row").filter({ hasText: testingTask.title });
  await testingRow.waitFor();
  assert.deepEqual(await table.getByRole("columnheader").allTextContents(), [
    "Selection", "Ticket", "Title", "Status", "Type", "Priority", "Assignee", "Readiness", "Parent",
  ]);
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

  await engineering.getByRole("link", { name: "Bugs", exact: true }).click();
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
  await activeProject(mobile).getByRole("group", { name: "QA", exact: true }).getByRole("link", { name: "Bug Validations", exact: true }).tap();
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
  await qa.getByRole("link", { name: "Bug Validations", exact: true }).click();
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
  const draftLink = fixtureOverview + "/tickets/" + draftItem.number;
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
  await page.getByRole("status").filter({ hasText: "Work item unavailable." }).waitFor();
  await page.goto(fixturePath);
  await activeProject(page).getByRole("link", { name: "Project Settings", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Lifecycle", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Archive project", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Restore project", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Archive project", exact: true }).waitFor();

  await projectSettings.getByRole("button", { name: "Invitations", exact: true }).click();
  const joinEmail = "invited-browser@example.com";
  await projectSettings.getByLabel("Invitee email").fill(joinEmail);
  await projectSettings.getByLabel("Invitation role").selectOption("worker");
  await projectSettings.getByRole("button", { name: "Create invitation", exact: true }).click();
  const inviteLink = await projectSettings.getByLabel("Invitation link").inputValue();
  assert.match(inviteLink, /\/invite#[a-f0-9]{64}$/);
  const joining = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await joining.goto(inviteLink);
  await joining.getByRole("link", { name: "Create an account", exact: true }).click();
  await joining.getByLabel("Name", { exact: true }).fill("Invited browser member");
  await joining.getByLabel("Email").fill(joinEmail);
  await joining.getByLabel("Password").fill(credentials.password);
  await joining.locator('button[type="submit"]').click();
  await joining.getByRole("button", { name: "Accept project invitation", exact: true }).click();
  await joining.waitForURL(fixtureOverview);
  await joining.getByRole("heading", { name: fixtureName, exact: true }).waitFor();
  assert.ok(await joining.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));

  const memberHub = joining.getByRole("navigation", { name: "Project workspaces" });
  await memberHub.getByRole("link", { name: "Engineering work list" }).waitFor();
  assert.equal(await memberHub.getByRole("link", { name: "Project Settings" }).count(), 0);
  await joining.goto(fixtureOverview + "/settings");
  await joining.getByText("Project settings are unavailable for your role.").waitFor();
  await joining.goto(fixtureOverview + "/management");
  await joining.waitForURL(fixtureOverview);
  await joining.getByRole("button", { name: "Open navigation", exact: true }).click();
  const joinedProject = activeProject(joining);
  await joinedProject.getByRole("link", { name: "Overview", exact: true }).waitFor();
  assert.equal(await joinedProject.getByRole("link", { name: "Project Settings", exact: true }).count(), 0);

  await page.goto(fixtureOverview + "/tickets/" + defect.number);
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
    assert.equal(new URL(foreground.url()).pathname.startsWith(new URL(fixtureOverview).pathname + "/"), true);
    assert.equal(await filter.inputValue(), "Board sample");
    assert.equal(await draft.inputValue(), "Unsaved tab-return draft");
    assert.equal(await scrollArea.evaluate(area => area.scrollTop), savedPosition);
    await foregroundEditor.getByRole("button", { name: "Close dialog", exact: true }).click();
    await foreground.getByRole("link", { name: "My Work", exact: true }).click();
    await foreground.waitForURL(origin + "/dashboard");
    const globalNav = foreground.getByRole("navigation", { name: "Application navigation", exact: true });
    await globalNav.waitFor();
    const projectsLink = globalNav.getByRole("link", { name: "Projects", exact: true });
    assert.equal(await globalNav.getByRole("link", { name: "My Work", exact: true }).count(), 1);
    await foreground.getByRole("heading", { name: "My Work", exact: true }).waitFor();
    assert.equal(refreshes.filter(url => url === origin + "/squash/bugs").length, 0);
    await projectsLink.click();
    await foreground.getByRole("link", { name: new RegExp("^" + fixtureName) }).click();
    await foreground.waitForURL(fixtureOverview);
    await foreground.getByRole("button", { name: "Recover draft", exact: true }).click();
    assert.equal(await draft.inputValue(), "Unsaved tab-return draft");
    await foregroundEditor.getByRole("button", { name: "Close dialog", exact: true }).click();
    await foreground.getByRole("button", { name: "Discard draft", exact: true }).click();
    await activeProject(foreground).getByRole("group", { name: "Engineering", exact: true })
      .getByRole("link", { name: "Work", exact: true }).click();
    await foreground.getByRole("button", { name: "Board sample ready 7", exact: true }).click();
    assert.equal(await draft.inputValue(), "Board sample ready 7");
    await foreground.close();
    console.log("Tab return kept the board, selection, filter, scroll and draft visible during authenticated background refresh");

    const unpublishedDescription = "Synthetic description excluded from the public snapshot";
    const publicRelease = await addTicket({ title: "Sample delivery release", type: "release" });
    const publicMilestone = await addTicket({ title: "Sample delivery milestone", type: "milestone", parentId: publicRelease.id });
    const publicTesting = await addTicket({
      title: "Verify the new-account walkthrough", discipline: "qa", status: "ready", parentId: publicMilestone.id,
    });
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
    await activeProject(page).getByRole("link", { name: "Project Settings", exact: true }).click();
    await projectSettings.getByRole("button", { name: "Visibility", exact: true }).click();
    await projectSettings.getByLabel("Project visibility").selectOption("public");
    await projectSettings.getByLabel("Public summary", { exact: true }).fill("Synthetic demonstration project");
    await projectSettings.getByRole("checkbox").check();
    await projectSettings.getByRole("button", { name: "Save visibility", exact: true }).click();
    await projectSettings.getByRole("link", { name: "Open public project page" }).waitFor();
    await projectSettings.getByRole("button", { name: "Public demo", exact: true }).click();
    for (const item of [demoItems[0], demoItems[14], publicRelease, publicMilestone, publicTesting, publicBug]) {
      await projectSettings.getByLabel("#" + item.number + " " + item.title).check();
    }
    await projectSettings.getByLabel("I confirm the selected item information can be public.").check();
    await projectSettings.getByRole("button", { name: "Publish demonstration", exact: true }).click();
    await projectSettings.getByText("Demonstration published.").waitFor();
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
    const openPublishedFixture = () => visitor.locator("a[href=\"/public/project/" + fixtureId + "\"]").click();
    await openPublishedFixture();
    await visitor.waitForURL(publicPath);
    await visitor.getByRole("heading", { name: fixtureName, exact: true }).waitFor();
    assert.equal(await visitor.getByRole("link", { name: "Crossworld Creative", exact: true }).getAttribute("href"),
      "https://crossworldcreative.com/");
    await visitor.getByText("Synthetic demonstration project", { exact: true }).waitFor();
    await visitor.getByText("Milestone · " + publicRelease.title, { exact: true }).waitFor();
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
    assert.equal(await ticket(publicTesting).count(), 0);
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
    await ticket(publicTesting).waitFor();
    await showcase.getByRole("button", { name: "List", exact: true }).click();
    await showcase.getByRole("table").getByRole("button", { name: publicBug.title, exact: true }).waitFor();
    await projectSection("Project").getByRole("button", { name: "Work Tree", exact: true }).click();
    const tree = showcase.getByRole("region", { name: "Work tree", exact: true });
    const publishedMilestone = tree.getByRole("button", { name: "#" + publicMilestone.number + " " + publicMilestone.title, exact: true });
    await publishedMilestone.waitFor();
    await tree.getByRole("button", { name: "Collapse " + publicRelease.title, exact: true }).click();
    await publishedMilestone.waitFor({ state: "hidden" });
    await tree.getByRole("button", { name: "Expand " + publicRelease.title, exact: true }).click();
    await publishedMilestone.waitFor();
    const child = tree.getByRole("button", { name: "#" + publicBug.number + " " + publicBug.title, exact: true });
    await tree.getByRole("button", { name: "Collapse " + demoItems[0].title, exact: true }).click();
    await child.waitFor({ state: "hidden" });
    await tree.getByRole("button", { name: "Expand " + demoItems[0].title, exact: true }).click();
    await child.click();
    const details = visitor.getByRole("dialog", { name: "Bug #" + publicBug.number, exact: true });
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
    await openPublishedFixture();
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
    {
      const unadmitted = { email: "unadmitted@example.com", password: "Fixture-test-123!" };
      assert.equal((await visitor.request.post(origin + "/auth/signup", {
        data: { ...unadmitted, name: "Unadmitted Browser" },
      })).status(), 201);
      await visitor.goto(origin + "/login");
      await visitor.getByLabel("Email").fill(unadmitted.email);
      await visitor.getByLabel("Password").fill(unadmitted.password);
      await visitor.getByRole("button", { name: "Log in", exact: true }).click();
      await visitor.getByRole("heading", { name: "Squash workspace access" }).waitFor();
      assert.equal(await visitor.getByRole("button", { name: "New project", exact: true }).count(), 0);
      await visitor.getByRole("link", { name: "Explore the public demo", exact: true }).click();
      await openPublishedFixture();
      await visitor.getByRole("heading", { name: fixtureName, exact: true }).waitFor();
      assert.ok(await fitsViewport());
      await visitor.goto(origin + "/dashboard");
      await visitor.getByRole("button", { name: "Sign out to switch accounts" }).click();
      await visitor.waitForURL(origin + "/login");
      await visitor.getByLabel("Email").waitFor();
    }
    const unpublished = await page.request.patch(fixtureRoot + "/demo", {headers: auth, data: {itemIds: [], confirmed: true}});
    assert.equal(unpublished.status(), 200, await unpublished.text());
    await visitor.goto(origin + "/public/demo");
    await visitor.waitForURL(origin + "/public/project/100000000000000000000001");
    await Promise.all([visitor.close(), signedVisitor.close()]);
    console.log("Public demo catalog and single-project redirect, read-only workspace, hierarchy, ticket links and data isolation passed");
  }

  await page.getByRole("link", { name: "My Work", exact: true }).click();
  await page.getByRole("navigation", { name: "Application navigation", exact: true })
    .getByRole("link", { name: "Projects", exact: true }).click();
  await page.getByRole("heading", { name: "Projects", exact: true }).waitFor();
  await page.locator(".projects-page").getByRole("button", { name: "New project", exact: true }).click();
  const newFromDirectory = page.getByRole("dialog", { name: "Create project", exact: true });
  await newFromDirectory.getByLabel("Name", { exact: true }).fill("Directory creation fixture");
  const [directoryProject] = await Promise.all([
    page.waitForResponse(response => response.url() === projectList && response.request().method() === "POST"),
    newFromDirectory.getByRole("button", { name: "Create project", exact: true }).click(),
  ]);
  assert.equal(directoryProject.status(), 201);
  await newFromDirectory.waitFor({ state: "hidden" });
  const directoryFixture = await directoryProject.json();
  const directory = page.locator(".projects-page");
  const appNav = page.getByRole("navigation", { name: "Application navigation" });
  await appNav.getByRole("button", { name: "New project", exact: true }).click();
  await newFromDirectory.getByLabel("Name", { exact: true }).fill("Duplicate slug check");
  await newFromDirectory.getByLabel("Project slug", { exact: true }).fill(directoryFixture.slug);
  await newFromDirectory.getByText("This slug is unavailable.", { exact: true }).waitFor();
  assert.equal(await newFromDirectory.getByRole("button", { name: "Create project", exact: true }).isEnabled(), false);
  await newFromDirectory.getByRole("button", { name: "Cancel", exact: true }).click();

  const compareProject = appNav.getByRole("group", { name: fixtureName, exact: true });
  const addedProject = appNav.getByRole("group", { name: directoryFixture.name, exact: true });
  const addedFolder = addedProject.getByRole("button", { name: directoryFixture.name, exact: true });
  const compareFolder = compareProject.getByRole("button", { name: fixtureName, exact: true });
  if (await compareFolder.getAttribute("aria-expanded") === "false") await compareFolder.click();
  await addedFolder.click();
  await compareProject.getByRole("link", { name: "Backlog", exact: true }).click();
  await page.waitForURL(fixtureOverview + "/backlog");
  await addedProject.getByRole("link", { name: "Work Tree", exact: true }).click();
  await page.waitForURL(origin + "/projects/" + directoryFixture.slug + "/tree");
  await page.goBack();
  await page.waitForURL(fixtureOverview + "/backlog");
  await page.goForward();
  await page.waitForURL(origin + "/projects/" + directoryFixture.slug + "/tree");
  await page.reload();
  assert.equal(await addedFolder.getAttribute("aria-expanded"), "true");
  assert.equal(await compareFolder.getAttribute("aria-expanded"), "true");
  await screenshot(page, "13-persistent-project-explorer");
  const sidebarScroll = page.locator(".sq-explorer-body");
  const sidebarHeight = await page.evaluate(() => window.innerHeight);
  await page.setViewportSize({ width: 1440, height: 445 });
  await sidebarScroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
  assert.ok(await sidebarScroll.evaluate(el => el.scrollTop > 0));
  assert.equal(await page.locator(".sq-main").evaluate(el => el.scrollTop), 0);
  const logoutBounds = await page.getByRole("button", { name: "Logout", exact: true }).boundingBox();
  assert.ok(logoutBounds.y + logoutBounds.height <= 445);
  await page.setViewportSize({ width: 1440, height: sidebarHeight });

  await addedProject.getByRole("link", { name: "Project Settings", exact: true }).click();
  await projectSettings.getByLabel("Name", { exact: true }).fill("Renamed directory fixture");
  await projectSettings.getByLabel("Description", { exact: true }).fill("Edited through project settings");
  await projectSettings.getByLabel("Project slug", { exact: true }).fill("renamed-directory-fixture");
  await projectSettings.getByLabel("Project icon", { exact: true }).selectOption("rocket");
  await projectSettings.getByLabel("Project color", { exact: true }).fill("#3460aa");
  await projectSettings.getByRole("button", { name: "Save project", exact: true }).click();
  await page.waitForURL(origin + "/projects/renamed-directory-fixture/settings");
  const storedProject = await (await page.request.get(projectList + "/" + directoryFixture._id, { headers: auth })).json();
  assert.equal(storedProject.name, "Renamed directory fixture");
  assert.equal(storedProject.description, "Edited through project settings");
  assert.equal(storedProject.icon, "rocket");
  assert.equal(storedProject.color.toLowerCase(), "#3460aa");
  await projectSettings.getByRole("button", { name: "Lifecycle", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Archive project", exact: true }).click();
  await projectSettings.getByRole("button", { name: "Restore project", exact: true }).waitFor();
  assert.equal(await appNav.getByRole("group", { name: storedProject.name, exact: true }).count(), 0);
  await appNav.getByRole("link", { name: "Projects", exact: true }).click();
  await directory.getByRole("button", { name: "Archived", exact: true }).click();
  await directory.getByRole("searchbox").fill(storedProject.slug);
  await directory.getByRole("link", { name: "Manage " + storedProject.name, exact: true }).click();
  await projectSettings.getByRole("button", { name: "Restore project", exact: true }).click();
  await appNav.getByRole("group", { name: storedProject.name, exact: true }).waitFor();
  await projectSettings.getByRole("button", { name: "Archive project", exact: true }).click();
  await projectSettings.getByLabel("Type project name to confirm").fill(storedProject.name);
  await projectSettings.getByRole("button", { name: "Permanently delete project", exact: true }).click();
  await page.waitForURL(origin + "/projects");
  assert.equal((await page.request.get(projectList + "/" + directoryFixture._id, { headers: auth })).status(), 404);
  console.log("Project creation, slug availability, edits, multi-project explorer and lifecycle passed");

  const baselineAudit = await addTicket({
    title: "Phase 1 Baseline Audit", type: "milestone", labels: ["phase-1-baseline-audit"],
    description: "Baseline audit completed on 2026-12-03. Evidence retained with the audit.",
  });
  const historicalDelivery = await addTicket({ title: "Release awaiting acceptance", type: "release", status: "in_progress" });
  const verifiedMilestone = await addTicket({ title: "Verified milestone fixture", type: "milestone", parentId: historicalDelivery.id });
  await addTicket({ title: "Verified delivery fixture", status: "done", parentId: verifiedMilestone.id });
  seedWork(fixtureId, baselineAudit.id, {status: "done"});
  await page.goto(fixtureOverview);
  const acceptanceStop = page.locator(".sq-journey-stop").filter({ hasText: historicalDelivery.title });
  await acceptanceStop.and(page.locator('[data-state="current"][data-current="true"]')).waitFor();
  await acceptanceStop.click();
  const acceptanceDetail = page.getByRole("region", { name: historicalDelivery.title, exact: true });
  await acceptanceDetail.getByText("In Progress", { exact: true }).waitFor();
  await acceptanceDetail.getByText("100% verified", { exact: true }).waitFor();
  const achievements = page.getByRole("region", { name: "Completed achievements" });
  assert.equal(await achievements.getByRole("button", { name: new RegExp(historicalDelivery.title) }).count(), 0);
  const roadmapView = page.getByRole("group", { name: "Roadmap view" });
  await roadmapView.getByRole("button", { name: "Milestones" }).click();
  await page.locator('.sq-journey-stop[data-state="done"]').filter({ hasText: verifiedMilestone.title }).waitFor();

  const releasePath = fixtureRoot + "/work/" + historicalDelivery.id;
  const awaitingAcceptance = await (await page.request.get(releasePath, { headers: auth })).json();
  assert.equal(awaitingAcceptance.status, "in_progress");
  assert.equal(awaitingAcceptance.complete, true);
  const acceptance = await page.request.patch(releasePath, {
    headers: auth, data: { version: awaitingAcceptance.version, status: "done" },
  });
  assert.equal(acceptance.status(), 200, await acceptance.text());
  await page.reload();
  await acceptanceStop.and(page.locator('[data-state="done"][data-current="false"]')).waitFor();
  await achievements.getByText("Recorded audit · No delivery scope", { exact: true }).waitFor();
  await achievements.getByRole("button", { name: new RegExp(historicalDelivery.title) }).waitFor();
  await achievements.getByRole("button", { name: /Phase 1 Baseline Audit/ }).click();
  await page.waitForURL(fixtureOverview + "/tickets/" + baselineAudit.number);
  await page.getByRole("dialog").getByText("Recorded audit · No delivery scope", { exact: true }).waitFor();

  await mobile.setViewportSize({ width: 390, height: 844 });
  for (const [scenario, projectName, releaseDue] of [
    ["mixed", "Mixed roadmap fixture", daysAway(14)],
    ["undated", "Fully undated roadmap fixture", null],
  ]) {
    const response = await page.request.post(projectList, { headers: auth, data: { name: projectName } });
    assert.equal(response.status(), 201, await response.text());
    const { _id, slug } = await response.json();
    const release = await page.request.post(`${projectList}/${_id}/work`, {
      headers: auth, data: { title: "Product release", type: "release", ...(releaseDue && { dueDate: releaseDue }) },
    });
    assert.equal(release.status(), 201, await release.text());
    const releaseItem = await release.json();
    const milestone = await page.request.post(`${projectList}/${_id}/work`, {
      headers: auth, data: { title: "Pilot milestone", type: "milestone", parentId: releaseItem.id },
    });
    assert.equal(milestone.status(), 201, await milestone.text());
    const milestoneItem = await milestone.json();

    for (const [device, browserPage] of [["desktop", page], ["mobile", mobile]]) {
      const activate = control => device === "mobile" ? control.tap() : control.click();
      await browserPage.goto(`${origin}/projects/${slug}`);
      await browserPage.getByRole("heading", { name: projectName, exact: true }).waitFor();
      const fixtureJourney = browserPage.getByRole("region", { name: "Project journey", exact: true });
      const chart = fixtureJourney.getByRole("group", { name: "Delivery targets", exact: true });
      const releaseStop = chart.getByRole("button", {
        name: new RegExp(releaseItem.title + (releaseDue ? "," : ", no due date"), "i"),
      });
      await releaseStop.waitFor();
      assert.equal(await chart.getByRole("button").count(), 1);
      assert.equal(await fixtureJourney.getByRole("progressbar", { name: "Verified project progress" }).count(), 0);
      assert.equal(await fixtureJourney.getByText("No delivery dates set", { exact: true }).count(), 0);
      assert.ok(await browserPage.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
      await screenshot(browserPage, "130-" + scenario + "-" + device);

      await activate(releaseStop);
      const releaseDetail = fixtureJourney.getByRole("region", { name: releaseItem.title, exact: true });
      await releaseDetail.waitFor();
      if (releaseDue) assert.equal(await releaseDetail.locator("time").first().getAttribute("datetime"), releaseDue);
      else await releaseDetail.getByText("No due date", { exact: true }).waitFor();
      const drawer = browserPage.getByRole("dialog");
      await activate(releaseDetail.getByRole("button", { name: "Release details", exact: true }));
      await drawer.getByRole("heading", { name: "Work item #" + releaseItem.number, exact: true }).waitFor();
      await activate(drawer.getByRole("button", { name: "Close dialog", exact: true }));
      await drawer.waitFor({ state: "hidden" });

      await activate(releaseDetail.getByRole("button", { name: milestoneItem.title, exact: true }));
      const milestoneDetail = releaseDetail.getByRole("region", { name: milestoneItem.title, exact: true });
      await milestoneDetail.getByText("No due date", { exact: true }).waitFor();
      await activate(milestoneDetail.getByRole("button", { name: "Open milestone ticket", exact: true }));
      await drawer.getByRole("heading", { name: "Work item #" + milestoneItem.number, exact: true }).waitFor();
      await activate(drawer.getByRole("button", { name: "Close dialog", exact: true }));
      await drawer.waitFor({ state: "hidden" });
      console.log(`Squash #130: ${scenario} roadmap dates and ticket drill-down passed on ${device}`);
    }
  }

  const referenceUrl = "https://example.com/wiki/Plan_(draft)";
  const shortDescription = `Open [fixture reference](${referenceUrl}) for details.`;
  const guideUrl = "https://example.com/guide_(draft(v2))";
  const overviewDescription = `Read [fixture guide](${guideUrl}).\n\n` +
    "Background for this isolated project. ".repeat(10) + "End of project description.";
  for (const [name, description] of [["Long hub fixture", overviewDescription], ["Short hub fixture", shortDescription]]) {
    const response = await page.request.post(projectList, { headers: auth, data: { name, description } });
    assert.equal(response.status(), 201, await response.text());
    const { _id, slug } = await response.json();
    const root = `${projectList}/${_id}/work`;
    const objective = await page.request.post(root, { headers: auth, data: { title: "Verified objective", type: "objective" } });
    assert.equal(objective.status(), 201, await objective.text());
    const task = await page.request.post(root, { headers: auth, data: { title: "Verified task", parentId: (await objective.json()).id, status: "done" } });
    assert.equal(task.status(), 201, await task.text());
    for (const browserPage of [page, mobile]) {
      await browserPage.goto(`${origin}/projects/${slug}`);
      await browserPage.getByRole("heading", { name, exact: true }).waitFor();
      await browserPage.getByText("All tracked work is verified. Work Tree is open for future planning.").waitFor();
      await browserPage.getByRole("region", { name: "Completed achievements" }).getByText(/100% verified/).waitFor();
      assert.equal(await browserPage.getByRole("progressbar", { name: "Verified project progress" }).count(), 0);
      const descriptionRegion = browserPage.locator(".sq-project-description");
      if (description === overviewDescription) {
        const read = descriptionRegion.locator("summary");
        assert.equal(await descriptionRegion.getByRole("link", { name: "fixture guide" }).count(), 0);
        assert.equal(await descriptionRegion.locator(".sq-description-preview").textContent(), "Read fixture guide.\u2026");
        await read.press("Enter");
        const guide = descriptionRegion.getByRole("link", { name: "fixture guide" });
        assert.equal(await guide.getAttribute("href"), guideUrl);
        await descriptionRegion.getByText(/End of project description/).waitFor();
        await browserPage.keyboard.press("Tab");
        assert.equal(await guide.evaluate(link => link === document.activeElement), true);
        await browserPage.keyboard.press("Shift+Tab");
        await read.press("Space");
        assert.equal(await read.evaluate(summary => summary === document.activeElement), true);
        assert.equal(await guide.count(), 0);
        await read.click();
      } else {
        const reference = descriptionRegion.getByRole("link", { name: "fixture reference" });
        assert.equal(await reference.getAttribute("href"), referenceUrl);
        assert.equal(await descriptionRegion.textContent(), "Open fixture reference for details.");
        assert.equal(await descriptionRegion.locator("summary").count(), 0);
      }
      assert.ok(await browserPage.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
      await browserPage.getByRole("navigation", { name: "Project workspaces" }).getByRole("link", { name: "Work Tree" }).press("Enter");
      await browserPage.waitForURL(`${origin}/projects/${slug}/tree`);
    }
  }
  console.log("Squash #132: descriptions, scoped rollups, legacy routing, permissions and work queues passed");

  const versionedProject = await page.request.post(projectList, { headers: auth, data: { name: "Versioned roadmap fixture" } });
  assert.equal(versionedProject.status(), 201);
  const { _id: versionedId, slug: versionedSlug } = await versionedProject.json();
  const versionedRoot = `${projectList}/${versionedId}/work`;
  for (const [title, version, days, readiness, delivery] of [
    ["Recorded version", "1.0.0", 30, true, true],
    ["Ready version", "1.1.0", 20, true, null],
    ["Gated version", "1.2.0", 10, false, null],
  ]) {
    const release = await page.request.post(versionedRoot, {
      headers: auth, data: { title, type: "release", dueDate: daysAway(days), releaseVersion: version,
        releaseMode: "scheduled", criteria: readiness ? [] : [{text: "Review release evidence", done: false}] },
    });
    assert.equal(release.status(), 201, await release.text());
    const { id } = await release.json();
    const work = await page.request.post(versionedRoot, {
      headers: auth, data: { title: `Verified work for ${version}`, parentId: id, status: "done" },
    });
    assert.equal(work.status(), 201, await work.text());
    const graph = await (await page.request.get(versionedRoot, {headers: auth})).json();
    assert.equal(graph.items.find(item => item.id === id).releaseReady, readiness);
    if (delivery) {
      const recorded = await page.request.post(versionedRoot + "/" + id + "/release-delivery", {
        headers: auth, data: {revision: graph.revision, evidence: "Isolated browser release verification"},
      });
      assert.equal(recorded.status(), 200, await recorded.text());
    }
  }
  for (const [device, browserPage] of [["desktop", page], ["mobile", mobile]]) {
    await browserPage.goto(`${origin}/projects/${versionedSlug}`);
    const versionedJourney = browserPage.getByRole("region", { name: "Project journey", exact: true });
    const chart = versionedJourney.getByRole("group", { name: "Delivery targets", exact: true });
    const recorded = chart.getByRole("button", { name: /Recorded version, .*awaiting owner acceptance, 1 of 1 work units verified/i });
    const ready = chart.getByRole("button", { name: /Ready version, .*delivery pending, 1 of 1 work units verified/i });
    const gated = chart.getByRole("button", { name: /Gated version, .*verification outstanding, 1 of 1 work units verified/i });
    await recorded.waitFor();
    assert.deepEqual(await chart.getByRole("button").locator("strong").allTextContents(), [
      "Recorded version", "Ready version", "Gated version",
    ]);
    const activate = control => device === "mobile" ? control.tap() : control.click();
    await activate(ready);
    const readyDetail = versionedJourney.getByRole("region", { name: "Ready version", exact: true });
    await readyDetail.getByText("Delivery pending", { exact: true }).waitFor();
    await readyDetail.getByText("Delivery not recorded", { exact: true }).waitFor();
    await activate(gated);
    await versionedJourney.getByRole("region", { name: "Gated version", exact: true }).getByText("Verification outstanding", { exact: true }).waitFor();
    await activate(recorded);
    const recordedDetail = versionedJourney.getByRole("region", { name: "Recorded version", exact: true });
    await recordedDetail.getByText("Awaiting owner acceptance", { exact: true }).waitFor();
    assert.equal(await recorded.getAttribute("data-state"), "current");
    await screenshot(browserPage, `131-versioned-${device}`);
    console.log(`Squash #131: planning order, recorded delivery and readiness passed on ${device}`);
  }
  await page.getByRole("region", { name: "Awaiting owner acceptance" }).getByRole("button", { name: /Recorded version/ }).click();
  const reviewDialog = page.getByRole("dialog");
  await reviewDialog.getByRole("button", { name: "Accept Release" }).click();
  await reviewDialog.getByText("Accepted", { exact: true }).waitFor();
  assert.equal(await page.getByRole("group", { name: "Delivery targets", exact: true }).getByRole("button",
    { name: /Recorded version, .*accepted/i }).getAttribute("data-state"), "done");

  const landscapeProject = await page.request.post(projectList, {
    headers: auth, data: { name: "Mountain expedition fixture" },
  });
  assert.equal(landscapeProject.status(), 201, await landscapeProject.text());
  const { _id: landscapeId, slug: landscapeSlug } = await landscapeProject.json();
  const landscapePath = `${origin}/projects/${landscapeSlug}`;
  const addStop = async data => {
    const response = await page.request.post(`${projectList}/${landscapeId}/work`, { headers: auth, data });
    assert.equal(response.status(), 201, await response.text());
    return response.json();
  };
  const lowlands = await addStop({ title: "Lowland crossing", type: "release" });
  const river = await addStop({ title: "River camp", type: "milestone", parentId: lowlands.id });
  await addStop({ title: "Survey the river ford", parentId: river.id, status: "done" });
  const lowlandsAccepted = await page.request.patch(`${projectList}/${landscapeId}/work/${lowlands.id}`, {
    headers: auth, data: { version: lowlands.version, status: "done" },
  });
  assert.equal(lowlandsAccepted.status(), 200, await lowlandsAccepted.text());
  const highlands = await addStop({ title: "Highland expedition", type: "release", status: "in_progress", dueDate: daysAway(21) });
  const saddle = await addStop({ title: "Windward saddle", type: "milestone", parentId: highlands.id, status: "in_progress" });
  await addStop({ title: "Survey the first ridgeline", parentId: saddle.id, status: "done" });
  await addStop({ title: "Chart the second ridgeline", parentId: saddle.id, status: "ready" });
  await addStop({ title: "Independent QA sign-off", parentId: saddle.id, status: "review", discipline: "qa" });
  const late = await addStop({ title: "Old watchpoint", type: "milestone", parentId: highlands.id, dueDate: daysAway(-3) });
  const summit = await addStop({ title: "Summit route", type: "release" });
  const pass = await addStop({ title: "Glacier pass", type: "milestone", parentId: summit.id });
  await addStop({ title: "Repair the crossing", parentId: pass.id, status: "blocked" });
  const observatory = await addStop({ title: "Observatory route", type: "release" });
  const refuge = await addStop({ title: "Astronomer's refuge", type: "milestone", parentId: observatory.id, dueDate: daysAway(7) });
  await addStop({ title: "Standalone overlook", type: "milestone" });
  const expectedStops = [lowlands, highlands, summit, observatory].map(item => item.title);

  for (const [device, browserPage] of [["desktop", page], ["mobile", mobile]]) {
    await browserPage.goto(landscapePath);
    const landscape = browserPage.getByRole("region", { name: "Project journey", exact: true });
    const chart = landscape.getByRole("group", { name: "Delivery targets", exact: true });
    const scroller = landscape.locator(".sq-journey-scroll");
    const stops = chart.getByRole("button");
    await chart.getByRole("button", { name: /^Lowland crossing,/ }).waitFor();
    assert.deepEqual(await stops.locator("strong").allTextContents(), expectedStops);
    assert.deepEqual(await stops.evaluateAll(markers => markers.map(marker => marker.dataset.kind)),
      Array(expectedStops.length).fill("release"));
    assert.deepEqual(await stops.evaluateAll(markers => markers.map(marker => marker.dataset.state)),
      ["done", "current", "blocked", "planned"]);
    assert.ok(await browserPage.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    assert.ok(await scroller.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
    assert.match(await stops.nth(2).getAttribute("aria-label"), /has blockers/i);
    assert.match(await stops.nth(1).getAttribute("aria-label"), /current, 1 of 3 work units verified/i);
    const hitArea = await stops.nth(1).boundingBox();
    assert.ok(hitArea.width >= 44 && hitArea.height >= 44);

    await browserPage.waitForFunction(() => {
      const scene = document.querySelector(".sq-journey-scene");
      return scene?.viewBox.baseVal.width === scene?.closest(".sq-journey-scroll").clientWidth;
    });
    const trail = chart.locator("[data-trail-state]");
    assert.deepEqual(await trail.evaluateAll(sections => sections.map(section => section.dataset.trailState)),
      ["done", "done", "current", "planned"]);
    const geometry = await chart.evaluate(element => {
      const scene = element.querySelector(".sq-journey-scene");
      const faces = [...scene.querySelectorAll(".sq-journey-face")].map(face => face.getAttribute("d"));
      const markers = [...element.querySelectorAll(".sq-journey-point")];
      const sections = [...scene.querySelectorAll("[data-trail-state]")];
      const rises = [];
      const lengths = [];
      let greatestLandmarkError = 0;
      let lowestY;
      let highestY;
      let sharedGeometry = sections.length === markers.length;
      sections.forEach((section, index) => {
        const route = section.querySelector(".sq-journey-route");
        const href = route.getAttribute("href");
        const path = document.getElementById(href.slice(1));
        const curve = path.getAttribute("d");
        const contour = section.querySelector(".sq-journey-contour");
        sharedGeometry &&= contour.getAttribute("href") === href && faces.filter(face => face.startsWith(curve)).length >= 2;
        sharedGeometry &&= [...section.querySelectorAll("use")].every(use => use.getAttribute("href") === href);
        const matrix = route.getScreenCTM();
        const length = path.getTotalLength();
        const start = path.getPointAtLength(0).matrixTransform(matrix);
        const end = path.getPointAtLength(length).matrixTransform(matrix);
        rises.push(start.y - end.y);
        lengths.push(length);
        function markerError(point, marker) {
          const bounds = marker.getBoundingClientRect();
          return Math.hypot(point.x - bounds.x - bounds.width / 2, point.y - bounds.y - bounds.height / 2);
        }
        greatestLandmarkError = Math.max(greatestLandmarkError, markerError(end, markers[index]),
          index > 0 ? markerError(start, markers[index - 1]) : 0);
        lowestY ??= end.y;
        highestY = end.y;
      });
      return { sharedGeometry, greatestLandmarkError, ascent: lowestY - highestY, rises, lengths };
    });
    assert.ok(geometry.sharedGeometry, "Terrain faces, contours, progression and motion share the release approach curves");
    assert.ok(geometry.ascent >= 80, "The release journey gains elevation across the landscape");
    assert.ok(Math.max(...geometry.rises) - Math.min(...geometry.rises) > 10, "Terrain determines different elevation gains between landmarks");
    assert.ok(Math.max(...geometry.lengths) - Math.min(...geometry.lengths) > 20, "Terrain determines different lengths between landmarks");
    assert.ok(geometry.greatestLandmarkError < 1, "Every landmark is centered on its route junction");
    assert.equal(await chart.locator(".sq-journey-terrain image").count(), 1, "The panorama sits behind the geometric hiking shelf");
    if (device === "desktop") {
      const viewportHeight = await scroller.evaluate(element => element.clientHeight);
      assert.ok(viewportHeight >= 350 && viewportHeight <= 400, "The desktop map fits its compact viewport");
    }

    const movingTrail = chart.locator(".sq-journey-path-glint");
    assert.equal(await movingTrail.count(), 1);
    assert.equal(await trail.nth(2).locator(".sq-journey-path-glint").count(), 1,
      "Gold is on the ridge from the current release to the next release");
    await scroller.scrollIntoViewIfNeeded();
    await browserPage.waitForFunction(() => document.querySelector(".sq-journey-path-glint")
      ?.getAnimations().some(animation => animation.playState === "running"));
    assert.equal(await chart.evaluate(element => element.getAnimations({ subtree: true })
      .filter(animation => animation.playState === "running").length), 1);
    const motion = await movingTrail.evaluate(glint => {
      const [animation] = glint.getAnimations();
      const duration = animation.effect.getComputedTiming().duration;
      const originalTime = animation.currentTime;
      animation.pause();
      function sample(fraction) {
        animation.currentTime = duration * fraction;
        return -parseFloat(getComputedStyle(glint).strokeDashoffset);
      }
      const start = sample(0);
      const middle = sample(.5);
      const end = sample(.99);
      animation.currentTime = originalTime;
      animation.play();
      return { start, middle, end };
    });
    assert.ok(Math.abs(motion.start) < .12 && motion.middle > motion.start && motion.end > motion.middle && motion.end > .85,
      "The highlight starts at the current release and moves forward to the next landmark");
    assert.ok(await chart.locator('[data-trail-state="done"], [data-trail-state="planned"]').evaluateAll(sections =>
      sections.every(section => section.getAnimations({ subtree: true }).length === 0)),
    "Completed and future edges have no animation");
    if (evidence && device === "desktop") {
      await mkdir(evidence, { recursive: true });
      const previousTime = await movingTrail.evaluate(glint => {
        const [animation] = glint.getAnimations();
        animation.pause();
        return animation.currentTime;
      });
      try {
        for (let frame = 0; frame < 12; frame++) {
          await movingTrail.evaluate((glint, position) => {
            const [animation] = glint.getAnimations();
            animation.currentTime = animation.effect.getComputedTiming().duration * position;
          }, (frame + 1) / 14);
          const name = "185-motion-" + String(frame).padStart(2, "0") + ".png";
          await scroller.screenshot({ path: resolve(evidence, name) });
        }
      } finally {
        await movingTrail.evaluate((glint, time) => {
          const [animation] = glint.getAnimations();
          animation.currentTime = time;
          animation.play();
        }, previousTime);
      }
    }

    const activate = control => device === "mobile" ? control.tap() : control.click();
    await activate(stops.nth(1));
    await scroller.scrollIntoViewIfNeeded();
    await screenshot(browserPage, "185-unified-mountain-" + device);
    const activeDetail = landscape.getByRole("region", { name: highlands.title, exact: true });
    await activeDetail.getByText("1 of 3 work units verified", { exact: true }).waitFor();
    await activeDetail.getByRole("button", { name: /Independent QA sign-off/ }).waitFor();
    await activate(activeDetail.getByRole("button", { name: late.title, exact: true }));
    const overdueDetail = activeDetail.getByRole("region", { name: late.title, exact: true });
    await overdueDetail.getByText("Overdue", { exact: true }).waitFor();
    assert.equal(await overdueDetail.locator('[data-tone="alert"]').count(), 0);
    assert.equal(await stops.nth(1).getAttribute("aria-pressed"), "true");

    const previous = landscape.getByRole("button", { name: "Previous journey stop", exact: true });
    const next = landscape.getByRole("button", { name: "Next journey stop", exact: true });
    await activate(stops.first());
    assert.ok(await previous.isDisabled());
    if (device === "desktop") {
      await stops.first().focus();
      await browserPage.keyboard.press("ArrowUp");
      await browserPage.waitForFunction(() => document.activeElement?.matches('.sq-journey-stop[aria-pressed="true"]:focus-visible'));
      assert.equal(await stops.nth(1).getAttribute("aria-pressed"), "true");
      await browserPage.keyboard.press("End");
      assert.equal(await stops.last().getAttribute("aria-pressed"), "true");
      assert.ok(await stops.last().evaluate(element => element === document.activeElement && element.matches(":focus-visible")));
      await screenshot(browserPage, "185-keyboard-summit-desktop");
      await browserPage.keyboard.press("Home");
      assert.equal(await stops.first().getAttribute("aria-pressed"), "true");
    } else {
      for (let index = 1; index < expectedStops.length; index++) {
        await activate(next);
        assert.equal(await stops.nth(index).getAttribute("aria-pressed"), "true");
      }
      assert.ok(await next.isDisabled());
      await scroller.scrollIntoViewIfNeeded();
      await screenshot(browserPage, "185-touch-summit-mobile");
    }

    await browserPage.emulateMedia({ reducedMotion: "reduce" });
    await browserPage.waitForFunction(() => {
      const glint = document.querySelector(".sq-journey-path-glint");
      const chart = glint.closest(".sq-journey-chart");
      return getComputedStyle(glint).display === "none" && chart.getAnimations({ subtree: true })
        .every(animation => !animation.pending && animation.playState !== "running");
    });
    await activate(stops.last());
    const destination = landscape.getByRole("region", { name: observatory.title, exact: true });
    await activate(destination.getByRole("button", { name: refuge.title, exact: true }));
    const refugeDetail = destination.getByRole("region", { name: refuge.title, exact: true });
    await activate(refugeDetail.getByRole("button", { name: "Open milestone ticket", exact: true }));
    const refugeDialog = browserPage.getByRole("dialog");
    await refugeDialog.getByRole("heading", { name: "Work item #" + refuge.number, exact: true }).waitFor();
    await activate(refugeDialog.getByRole("button", { name: "Close dialog", exact: true }));
    await browserPage.emulateMedia({ reducedMotion: "no-preference" });
    if (device === "mobile") {
      await browserPage.goto(landscapePath);
      await stops.first().waitFor();
      await scroller.scrollIntoViewIfNeeded();
      const maxOffset = await scroller.evaluate(element => {
        element.scrollTop = 0;
        return element.scrollHeight - element.clientHeight;
      });
      assert.ok(maxOffset > 20, "Touch users can pan the mountain vertically");
      const bounds = await scroller.boundingBox();
      const touch = await browserPage.context().newCDPSession(browserPage);
      const point = fraction => ({ x: Math.round(bounds.x + bounds.width * .2), y: Math.round(bounds.y + bounds.height * fraction) });
      try {
        await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(.83)] });
        for (const fraction of [.72, .61, .50, .39, .28, .17]) {
          await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(fraction)] });
        }
        await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } finally {
        await touch.detach();
      }
      await browserPage.waitForFunction(() => document.querySelector(".sq-journey-scroll").scrollTop > 20);
    }
    const modes = landscape.getByRole("group", { name: "Roadmap view", exact: true });
    const releasesView = modes.getByRole("button", { name: "Releases", exact: true });
    const milestonesView = modes.getByRole("button", { name: "Milestones", exact: true });
    await activate(stops.nth(1));
    assert.equal(await releasesView.getAttribute("aria-pressed"), "true");
    if (device === "desktop") await milestonesView.press("Space");
    else await milestonesView.tap();
    await stops.filter({ hasText: saddle.title }).waitFor();
    assert.equal(await milestonesView.getAttribute("aria-pressed"), "true");
    assert.deepEqual(await stops.locator("strong").allTextContents(), [saddle.title, late.title]);
    assert.deepEqual(await stops.evaluateAll(markers => markers.map(marker => marker.dataset.kind)), ["milestone", "milestone"]);
    assert.match(await stops.first().getAttribute("aria-label"), /current, 1 of 3 work units verified/i);
    assert.deepEqual(await trail.evaluateAll(sections => sections.map(section => section.dataset.trailState)), ["planned", "current"]);
    assert.equal(await trail.last().locator(".sq-journey-path-glint").count(), 1);
    const milestoneDetail = landscape.getByRole("region", { name: saddle.title, exact: true });
    await milestoneDetail.getByText("1 of 3 work units verified", { exact: true }).waitFor();
    await milestoneDetail.getByRole("button", { name: /Independent QA sign-off/ }).waitFor();
    if (device === "desktop") await stops.first().press("ArrowUp");
    else await stops.last().tap();
    await landscape.getByRole("region", { name: late.title, exact: true }).getByText("Overdue", { exact: true }).waitFor();
    await screenshot(browserPage, "roadmap-milestones-" + device);
    if (device === "desktop") await releasesView.press("Enter");
    else await releasesView.tap();
    await stops.filter({ hasText: highlands.title }).waitFor();
    assert.equal(await stops.nth(1).getAttribute("aria-pressed"), "true");
    await activate(milestonesView);
    await landscape.getByLabel("Selected release", { exact: true }).selectOption(lowlands.id);
    await stops.filter({ hasText: river.title }).waitFor();
    assert.deepEqual(await stops.locator("strong").allTextContents(), [river.title]);
    assert.match(await stops.first().getAttribute("aria-label"), /complete, 1 of 1 work units verified/i);
    assert.equal(await chart.locator(".sq-journey-path-glint").count(), 0, "A one-milestone route has no outgoing gold");
    await activate(releasesView);
    await stops.filter({ hasText: lowlands.title }).waitFor();
    assert.equal(await stops.first().getAttribute("aria-pressed"), "true");
    console.log("Squash #185: shared mountain geometry, outgoing gold, verified progress, reduced motion and release drill-down passed on " + device);
  }

  const terrain = page.getByRole("group", { name: "Delivery targets", exact: true });
  const route = terrain.locator(".sq-journey-route");
  const readGeometry = () => route.evaluateAll(segments => {
    const paths = segments.map(segment => document.getElementById(segment.getAttribute("href").slice(1)));
    const base = paths[0].getPointAtLength(0);
    return paths.map(path => [0, .25, .5, .75, 1].flatMap(fraction => {
      const point = path.getPointAtLength(fraction * path.getTotalLength());
      return [point.x - base.x, point.y - base.y];
    }));
  });
  const beforeExtension = await readGeometry();
  const newRelease = await addStop({ title: "Beyond the observatory", type: "release" });
  await page.goto(landscapePath);
  const addedStop = terrain.getByRole("button", { name: new RegExp(`^${newRelease.title},`) });
  await addedStop.waitFor();
  await page.waitForFunction(() => {
    const scene = document.querySelector(".sq-journey-scene");
    return scene?.viewBox.baseVal.width === scene?.closest(".sq-journey-scroll").clientWidth;
  });
  const afterExtension = await readGeometry();
  assert.equal(afterExtension.length, beforeExtension.length + 1);
  assert.ok(beforeExtension.every((path, index) => path.every((coordinate, sample) =>
    Math.abs(coordinate - afterExtension[index][sample]) < .1)), "Adding a release preserves the shape of earlier terrain edges");
  await verifyRoadmapCounts({
    browser, page, mobile, landscapePath, auth, evidence,
    workUrl: `${projectList}/${landscapeId}/work`,
  });
  console.log("Squash browser checks passed on desktop and mobile Chromium");
} finally {
  await browser?.close();
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await rm(dist, { recursive: true, force: true });
}
