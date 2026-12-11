import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { build } from "vite";

const apiOrigin = process.env.SQUASH_ROADMAP_API;
const webOrigin = "http://localhost:41739";
const projectId = "100000000000000000000001";
const projectApi = "/squash/projects/" + projectId;
const work = projectApi + "/work";
const subject = actor => String(actor).padStart(24, "0");
const encode = data => Buffer.from(JSON.stringify(data)).toString("base64url");

function token(actor) {
  const payload = encode({ alg: "HS256", typ: "JWT" }) + "." + encode({
    _id: subject(actor), sid: String(actor).padStart(64, "0"),
    iss: "crossworld-session", aud: "api", exp: Math.floor(Date.now() / 1000) + 300,
  });
  return payload + "." + createHmac("sha256", "workshop-only-synthetic-squash-signing-key").update(payload).digest("base64url");
}

async function request(path, { actor = 1, method = "GET", body, status = 200 } = {}) {
  const response = await fetch(apiOrigin + path, {
    method, headers: { Authorization: "Bearer " + token(actor), "Content-Type": "application/json" },
    signal: AbortSignal.timeout(15_000),
    body: body ? JSON.stringify(body) : undefined,
  });
  const content = await response.text();
  assert.equal(response.status, status, method + " " + path + " " + content);
  return content ? JSON.parse(content) : null;
}

test("Work Tree planning on the disposable ASP.NET and PostgreSQL fixture", {
  skip: !apiOrigin, timeout: 150_000,
}, async t => {
  const project = await request(projectApi);
  const prefix = randomUUID().slice(0, 8) + " ";
  const create = (title, fields = {}) => request(work, {
    method: "POST", status: 201, body: { title: prefix + title, ...fields },
  });
  const patch = (item, body, actor = 1, status = 200) => request(work + "/" + item.id, {
    method: "PATCH", actor, status, body: { version: item.version, ...body },
  });
  const historical = await create("BEDROCK", { type: "release", roadmapOrder: 840, releaseVersion: "0.3.0+" + prefix.trim(),
    releaseMode: "scheduled", dueDate: "2026-12-01" });
  await create("Verified scope", { parentId: historical.id, status: "done" });
  await request(work + "/" + historical.id + "/release-delivery", { method: "POST",
    body: { revision: (await request(work)).revision, evidence: "Verified fixture scope" } });
  await request(work + "/" + historical.id + "/release-review", { method: "POST",
    body: { revision: (await request(work)).revision, outcome: "accepted" } });
  const priorDetail = await request(work + "/" + historical.id);
  const polish = await create("POLISH", { type: "release", roadmapOrder: 830 });
  const assurance = await create("ASSURANCE", { type: "release", roadmapOrder: 820, dueDate: "2027-01-20" });
  const milestoneA = await create("First milestone", { type: "milestone", parentId: polish.id, roadmapOrder: 20 });
  const milestoneB = await create("Second milestone", { type: "milestone", parentId: polish.id, roadmapOrder: 10 });
  const task = await create("Ranked work");
  await create("Other ranked work");
  await request(work + "/" + task.id + "/rank", { method: "PATCH",
    body: { direction: "down", revision: (await request(work)).revision } });
  const priorRank = (await request(work + "/" + task.id)).backlogRank;
  assert.ok(priorRank > 0);
  const empty = await request("/squash/projects", { method: "POST", status: 201, body: { name: prefix + "Empty roadmap" } });
  await patch(polish, { roadmapOrder: 810 }, 4, 403);
  await patch(milestoneA, { parentId: task.id }, 2, 400);
  assert.equal((await request(work + "/" + milestoneA.id)).parentId, polish.id);

  const dist = await mkdtemp(join(tmpdir(), "squash-roadmap-"));
  t.after(() => rm(dist, { recursive: true, force: true }));
  process.env.VITE_API_BASE_URL = webOrigin;
  await build({ build: { outDir: dist }, logLevel: "error" });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  async function open(actor, width) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width < 500 });
    page.setDefaultTimeout(12_000);
    await page.route(webOrigin + "/**", async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/auth/session") {
        return route.fulfill({ json: { user: { _id: subject(actor), name: "Fixture actor " + actor }, token: token(actor) } });
      }
      if (path.startsWith("/squash/")) {
        const response = await route.fetch({ url: route.request().url().replace(webOrigin, apiOrigin) });
        return route.fulfill({ response });
      }
      const ext = extname(path);
      const types = { ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2",
        ".webp": "image/webp", ".png": "image/png" };
      const file = ext ? join(dist, path.slice(1)) : join(dist, "index.html");
      try {
        return await route.fulfill({ body: await readFile(file), contentType: types[ext] || "text/html" });
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        return route.fulfill({ status: 404 });
      }
    });
    return page;
  }

  const planner = await open(2, 1440);
  const home = webOrigin + "/projects/" + project.slug;
  await planner.goto(home);
  await planner.getByRole("region", { name: "Project journey" })
    .getByRole("button", { name: "Open work tree", exact: true }).click();
  await planner.waitForURL(home + "/tree");
  async function editPlan(item) {
    await planner.getByRole("button", { name: "Edit plan for #" + item.number + " " + item.title }).click();
    return planner.getByRole("dialog");
  }
  async function save(dialog, method = "PATCH") {
    const saved = planner.waitForResponse(response =>
      response.url().includes(work) && response.request().method() === method);
    await dialog.getByRole("button", { name: method === "POST" ? "Create item" : "Save changes", exact: true }).click();
    return saved;
  }
  let dialog = await editPlan(polish);
  assert.equal(await dialog.getByLabel("Due date").inputValue(), "");
  assert.equal(await dialog.getByLabel("Assignee").count(), 0);
  await dialog.getByLabel("Roadmap order").fill("810");
  await dialog.getByLabel("Release version").fill("0.4.0+" + prefix.trim());
  assert.equal((await save(dialog)).status(), 200);
  await planner.waitForURL(home + "/tree");

  dialog = await editPlan(historical);
  assert.equal(await dialog.getByLabel("Release version").getAttribute("readonly"), "");
  await dialog.getByLabel("Roadmap order").fill("800");
  assert.equal((await save(dialog)).status(), 200);
  await planner.waitForURL(home + "/tree");

  dialog = await editPlan(milestoneA);
  await dialog.getByLabel("Roadmap order").fill("5");
  assert.equal((await save(dialog)).status(), 200);
  await planner.waitForURL(home + "/tree");

  dialog = await editPlan(assurance);
  await patch(assurance, { description: "Newer plan" });
  await dialog.getByLabel("Roadmap order").fill("805");
  assert.equal((await save(dialog)).status(), 409);
  await dialog.getByRole("alert").filter({ hasText: /item changed/i }).waitFor();
  await dialog.getByRole("button", { name: "Discard draft and load latest", exact: true }).click();
  assert.equal(await dialog.getByLabel("Roadmap order").inputValue(), "820");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

  await planner.reload();
  await planner.getByRole("button", { name: "Add objective", exact: true }).click();
  dialog = planner.getByRole("dialog");
  await dialog.getByLabel("Title", { exact: true }).fill(prefix + "Objective");
  await dialog.getByLabel("Parent", { exact: true }).selectOption(milestoneA.id);
  const objectiveResponse = await save(dialog, "POST");
  assert.equal(objectiveResponse.status(), 201, await objectiveResponse.text());
  const objective = await objectiveResponse.json();
  await dialog.waitFor({ state: "hidden" });
  await planner.getByRole("button", { name: "Edit scope for #" + task.number + " " + task.title }).click();
  dialog = planner.getByRole("dialog");
  await dialog.getByLabel("Planning parent").selectOption(objective.id);
  assert.equal((await save(dialog)).status(), 200);
  await planner.waitForURL(home + "/tree");
  await planner.reload();
  await planner.getByRole("button", { name: "Release details for #" + polish.number + " " + polish.title }).click();
  dialog = planner.getByRole("dialog");
  await dialog.getByRole("heading", { name: "Release delivery" }).waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Record delivery" }).count(), 0);
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();

  const expected = [historical, polish, milestoneA, milestoneB, assurance].map(item => item.title);
  const expectedSet = new Set(expected);
  await planner.reload();
  const rows = planner.locator(".wm-tree-row[data-planning=true] .wm-structure-title > span:last-child");
  await rows.filter({ hasText: polish.title }).first().waitFor();
  assert.deepEqual((await rows.allTextContents()).filter(title => expectedSet.has(title)), expected);
  await planner.goto(home);
  const stops = planner.locator(".sq-journey-stop strong");
  await stops.filter({ hasText: polish.title }).first().waitFor();
  assert.deepEqual((await stops.allTextContents()).filter(title => expectedSet.has(title)),
    [historical, polish, assurance].map(item => item.title));
  await planner.getByRole("group", { name: "Delivery targets" })
    .getByRole("button", { name: new RegExp(polish.title) }).click();
  const release = planner.getByRole("region", { name: polish.title, exact: true });
  const milestones = release.getByRole("region", { name: "Milestones", exact: true });
  assert.deepEqual((await milestones.getByRole("button").allTextContents()).map(title => title.trim()),
    [milestoneA.title, milestoneB.title]);
  const delivered = await request(work + "/" + historical.id);
  assert.equal(delivered.dueDate, priorDetail.dueDate);
  assert.deepEqual(delivered.releaseDelivery, priorDetail.releaseDelivery);
  assert.deepEqual(delivered.activity.filter(event => event.type === "release_delivered"),
    priorDetail.activity.filter(event => event.type === "release_delivered"));
  const scoped = await request(work + "/" + task.id);
  assert.equal(scoped.parentId, objective.id);
  assert.equal(scoped.backlogRank, priorRank);

  const viewer = await open(4, 390);
  await viewer.goto(home + "/tree");
  await viewer.getByRole("heading", { name: "Project hierarchy" }).waitFor();
  assert.equal(await viewer.getByRole("button", { name: /Edit plan for|Edit scope for|Add release/ }).count(), 0);
  const mobileOwner = await open(1, 390);
  await mobileOwner.goto(webOrigin + "/projects/" + empty.slug + "/tree");
  await mobileOwner.getByText("Your project hierarchy is empty.").waitFor();
  await mobileOwner.getByRole("button", { name: "Add release", exact: true }).click();
  await mobileOwner.getByRole("dialog").getByLabel("Title", { exact: true }).waitFor();
  assert.ok(await mobileOwner.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await mobileOwner.goto(home + "/tree");
  await mobileOwner.getByRole("button", { name: "Edit plan for #" + polish.number + " " + polish.title }).click();
  await mobileOwner.getByRole("dialog").getByLabel("Roadmap order").waitFor();
  assert.ok(await mobileOwner.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await mobileOwner.goto(home + "/settings");
  await mobileOwner.getByRole("navigation", { name: "Project settings" }).waitFor();

  const qualification = await create("Release qualification", {
    type: "release", releaseVersion: "1.0.0+" + prefix.trim(), releaseMode: "completion",
  });
  const legacy = await create("Historical release without native delivery", { type: "release" });
  await create("Historically accepted scope", { parentId: legacy.id, status: "done" });
  await patch(legacy, { status: "done" });
  const blocked = await create("Blocked work", { parentId: qualification.id, status: "blocked" });
  let engineering = await create("Engineering handoff", { parentId: qualification.id, assigneeId: subject(2), status: "ready" });
  const waiting = await create("Dependent work", { parentId: qualification.id, status: "ready", prerequisiteIds: [blocked.id] });
  let testing = await create("Independent QA companion", { parentId: qualification.id, discipline: "qa", assigneeId: subject(3) });
  engineering = await patch(engineering, { status: "in_progress" }, 2);
  engineering = await patch(engineering, { status: "review" }, 2);
  await patch(engineering, { status: "done" }, 3, 403);
  assert.equal(engineering.status, "review");

  async function openRelease(page, item) {
    await page.goto(home + "/tree");
    await page.getByRole("button", { name: "Release details for #" + item.number + " " + item.title }).click();
    const releaseDialog = page.getByRole("dialog");
    await releaseDialog.getByRole("heading", { name: item.releaseVersion ? item.title : "Verified readiness", exact: true }).waitFor();
    return releaseDialog;
  }

  await planner.goto(home);
  await planner.getByRole("link", { name: "Engineering work list", exact: true }).click();
  await planner.getByText(engineering.title, { exact: true }).first().waitFor();
  dialog = await openRelease(planner, qualification);
  for (const name of ["Blocked tickets (1)", "Waiting on prerequisites (1)", "Awaiting independent QA (1)"]) {
    await dialog.getByRole("heading", { name, exact: true }).waitFor();
  }

  testing = await patch(testing, { status: "ready" }, 3);
  testing = await patch(testing, { status: "in_progress" }, 3);
  const verificationPath = work + "/" + testing.id + "/verification";
  const verification = { version: testing.version, operationId: randomUUID(),
    testedRevision: "candidate-138", evidence: "Independent fixture checks passed", outcome: "pass" };
  await request(verificationPath, { actor: 2, method: "POST", body: verification, status: 403 });
  const verified = await request(verificationPath, { actor: 3, method: "POST", body: verification });
  const receipt = await request(verificationPath, { actor: 3, method: "POST", body: verification });
  assert.equal(receipt.version, verified.version);
  await request(verificationPath, { actor: 3, method: "POST",
    body: { ...verification, operationId: randomUUID() }, status: 409 });
  await patch(verified, { status: "done" }, 3);
  await patch(engineering, { status: "done" }, 2);
  await patch(blocked, { status: "done" });
  await patch(waiting, { status: "done" });

  const deliveryPath = work + "/" + qualification.id + "/release-delivery";
  const delivery = { revision: (await request(work)).revision, evidence: "Fixture rollout record" };
  for (const actor of [2, 3, 4]) {
    await request(deliveryPath, { actor, method: "POST", body: delivery, status: 403 });
  }
  dialog = await openRelease(viewer, qualification);
  await dialog.getByText("Delivery pending", { exact: true }).waitFor();
  await dialog.getByText("Delivery not recorded", { exact: true }).waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Record delivery" }).count(), 0);
  await dialog.getByText("Verification history", { exact: true }).click();
  await dialog.getByText(verification.evidence, { exact: true }).waitFor();
  await dialog.getByText("Passed · " + verification.testedRevision, { exact: true }).waitFor();
  assert.ok(await viewer.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await mobileOwner.goto(home);
  await mobileOwner.getByRole("group", { name: "Delivery targets" }).getByRole("button", { name: new RegExp(qualification.title) }).click();
  await mobileOwner.getByRole("region", { name: qualification.title, exact: true }).getByRole("button", { name: "Release details" }).click();
  dialog = mobileOwner.getByRole("dialog");
  await dialog.getByLabel("Delivery evidence").fill("Fixture rollout record");
  await dialog.getByRole("button", { name: "Record delivery" }).click();
  await dialog.getByRole("button", { name: "Record delivery" }).waitFor({ state: "hidden" });
  await dialog.getByText("Fixture rollout record", { exact: true }).waitFor();
  await dialog.getByText("Scope recorded at delivery", { exact: true }).click();
  await dialog.getByText("#" + engineering.number + " " + engineering.title, { exact: true }).waitFor();
  await dialog.getByText("Awaiting owner acceptance", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Accept Release" }).click();
  await dialog.getByText("Accepted", { exact: true }).waitFor();

  dialog = await openRelease(mobileOwner, historical);
  await dialog.getByText("Verified fixture scope", { exact: true }).waitFor();
  assert.equal(await dialog.locator("time[datetime]").getAttribute("datetime"), priorDetail.releaseDelivery.at);
  dialog = await openRelease(mobileOwner, legacy);
  await dialog.getByText("Scope verified", { exact: true }).waitFor();
  await dialog.getByText("Delivery not recorded", { exact: true }).waitFor();
  assert.equal(await dialog.locator("time[datetime]").count(), 0);
});
