import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { build } from "vite";

// Uses the disposable Workshop database after applying database/091-reset-squash-read.sql.
const apiOrigin = process.env.SQUASH_ROADMAP_API;
const webOrigin = "http://localhost:41749";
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

test("shared tables keep ticket identity, permissions and workflow across five views", {
  skip: !apiOrigin, timeout: 150_000,
}, async t => {
  const project = await request(projectApi);
  const key = randomUUID().slice(0, 8);
  const tag = "table-" + key;
  const create = (title, fields) => request(work, {
    method: "POST", status: 201, body: { title, labels: [tag], ...fields },
  });
  const patch = (item, body, actor = 1, status = 200) => request(work + "/" + item.id, {
    method: "PATCH", actor, status, body: { version: item.version, ...body },
  });
  const prerequisite = await create("Prerequisite for shared table", { discipline: "engineering" });
  const engineering = await create("Engineering task with a long title that must wrap inside the shared table", {
    discipline: "engineering", prerequisiteIds: [prerequisite.id], assigneeId: subject(2),
  });
  const qaTask = await create("QA task with a long title that must wrap inside the shared table", {
    discipline: "qa", assigneeId: subject(3),
  });
  const bug = await create("CSV export drops the final column when a workspace contains a long named field", {
    type: "bug", testingTaskId: qaTask.id, severity: "major", assigneeId: subject(2),
  });
  let validation = await create("CSV report header shifts on narrow screens and hides the exported field", {
    type: "bug", testingTaskId: qaTask.id, severity: "major", assigneeId: subject(2),
  });
  const toReview = async item => {
    item = await patch(item, { status: "ready" });
    item = await patch(item, { status: "in_progress" }, 2);
    return patch(item, { status: "review", implementationRevision: "table-fixture-" + key, implementationEvidence: "Fixture correction" }, 2);
  };
  validation = await toReview(validation);
  const dist = await mkdtemp(join(tmpdir(), "squash-work-table-"));
  t.after(() => rm(dist, { recursive: true, force: true }));
  process.env.VITE_API_BASE_URL = webOrigin;
  await build({ build: { outDir: dist }, logLevel: "error" });
  const browser = await chromium.launch({ headless: true });
  const pages = [];
  t.after(async () => {
    await Promise.all(pages.filter(page => !page.isClosed()).map(page => page.unrouteAll({ behavior: "ignoreErrors" })));
    await browser.close();
  });
  const evidence = process.env.SQUASH_TABLE_EVIDENCE;
  async function open(actor, width) {
    const page = await browser.newPage({ viewport: { width, height: width < 500 ? 844 : 1000 }, hasTouch: width < 500 });
    pages.push(page);
    page.setDefaultTimeout(10_000);
    page.on("pageerror", error => console.error(error.message));
    await page.route(webOrigin + "/**", async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/auth/session") return route.fulfill({ json: { user: { _id: subject(actor), name: "Fixture actor " + actor }, token: token(actor) } });
      if (path.startsWith("/squash/")) {
        const response = await route.fetch({ url: route.request().url().replace(webOrigin, apiOrigin) });
        return route.fulfill({ response });
      }
      const ext = extname(path);
      const types = { ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".webp": "image/webp", ".png": "image/png" };
      try {
        return await route.fulfill({ body: await readFile(ext ? join(dist, path.slice(1)) : join(dist, "index.html")),
          contentType: types[ext] || "text/html" });
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        return route.fulfill({ status: 404 });
      }
    });
    return page;
  }

  const home = webOrigin + "/projects/" + project.slug;
  const scenarios = [
    ["backlog", "backlog", engineering, "Backlog", 1],
    ["engineering-list", "engineering/list", engineering, "Backlog", 2],
    ["qa-list", "qa/list", qaTask, "Backlog", 3],
    ["bugs", "engineering/bugs", bug, "Open / Triage", 2],
    ["bug-validations", "qa/validations", validation, "Ready for QA", 3],
  ];
  const rowFor = (page, ticket) => page.locator('tr[data-ticket-id="' + ticket.id + '"]');
  for (const width of [1440, 390]) {
    for (const [name, path, ticket, stage, actor] of scenarios) {
      const page = await open(actor, width);
      await page.goto(home + "/" + path);
      const row = rowFor(page, ticket);
      await row.getByRole("cell", { name: stage, exact: true }).waitFor().catch(async error => {
        assert.fail(name + " at " + width + "px (" + ticket.status + "): " + await page.locator("body").innerText() + "\n" + error.message);
      });
      const table = row.locator("xpath=ancestor::table");
      assert.deepEqual(await table.getByRole("columnheader").allTextContents().then(labels => labels.slice(0, 4)),
        ["Selection", "Ticket", "Title", "Status"]);
      const bounds = await row.evaluate(element => {
        const title = element.querySelector(".wm-table-cell-title button");
        const head = element.closest("table").querySelector("th.wm-table-cell-title");
        const cell = title.closest("td");
        const text = document.createRange();
        text.selectNodeContents(title);
        return {
          aligned: Math.abs(head.getBoundingClientRect().width - cell.getBoundingClientRect().width) <= 1,
          wrapped: text.getClientRects().length > 1,
          contained: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        };
      });
      assert.deepEqual(bounds, { aligned: true, wrapped: true, contained: true });
      if (evidence) await page.screenshot({ path: join(evidence, name + "-" + width + ".png") });
      const baseline = row.getByRole("checkbox");
      await baseline.focus();
      await baseline.press("Space");
      assert.equal(await baseline.isChecked(), true);
      if (name === "engineering-list" && width === 1440) {
        await page.getByText("Table fields and widths", { exact: true }).focus();
        await page.keyboard.press("Enter");
        const slider = page.getByRole("slider", { name: "Title column width" });
        const before = Number(await slider.inputValue());
        await slider.press("ArrowRight");
        assert.equal(Number(await slider.inputValue()), before + 1);
        const fields = page.getByRole("checkbox", { name: "Tags", exact: true });
        await fields.press("Space");
        await table.getByRole("columnheader", { name: "Tags", exact: true }).waitFor();
        await page.reload();
        await row.waitFor();
        await page.getByText("Table fields and widths", { exact: true }).click();
        assert.equal(Number(await slider.inputValue()), before + 1);
        await table.getByRole("columnheader", { name: "Tags", exact: true }).waitFor();
        const dependency = row.getByRole("button", { name: /Waiting on prerequisites/ });
        await dependency.press("Enter");
        const dialog = page.getByRole("dialog", { name: /^Dependencies for/ });
        await dialog.getByRole("button", { name: "Open prerequisite #" + prerequisite.number + " " + prerequisite.title }).waitFor();
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        assert.equal(await dependency.evaluate(element => document.activeElement === element), true);
        await row.getByRole("checkbox").check();
        await page.getByRole("combobox", { name: "Filter by discipline" }).selectOption("engineering");
        await page.getByRole("combobox", { name: "Filter by tag" }).selectOption(tag);
        await row.waitFor();
        assert.equal(await row.getByRole("checkbox").isChecked(), false);
        await row.getByRole("button", { name: engineering.title, exact: true }).click();
        await page.getByRole("heading", { name: "Work item #" + engineering.number, exact: true }).waitFor();
        await page.getByRole("button", { name: "Save changes", exact: true }).waitFor();
      }
      await page.unrouteAll({ behavior: "wait" });
      await page.close();
    }
  }
  console.log("Five table views at 1440px and 390px, keyboard selection and resize, preferences, filters and dependency dialog passed");

  const owner = await open(1, 1440);
  await owner.goto(home + "/backlog");
  const backlogRow = rowFor(owner, engineering);
  const beforeRank = () => backlogRow.evaluate(row => row.sectionRowIndex);
  await backlogRow.waitFor();
  const previousRank = await beforeRank();
  const reorder = owner.waitForResponse(response => response.url().endsWith("/" + engineering.id + "/rank") && response.request().method() === "PATCH");
  await backlogRow.getByRole("button", { name: /Move .* up in Medium priority/ }).click();
  assert.equal((await reorder).status(), 200);
  await owner.waitForFunction(({ id, rank }) => document.querySelector("tr[data-ticket-id=" + JSON.stringify(id) + "]")?.sectionRowIndex < rank,
    { id: engineering.id, rank: previousRank });
  const reprioritized = owner.waitForResponse(response => response.url().endsWith("/" + engineering.id) && response.request().method() === "PATCH");
  await backlogRow.getByRole("combobox", { name: "Priority for " + engineering.title }).selectOption("high");
  assert.equal((await reprioritized).status(), 200);
  await owner.getByRole("region", { name: "High priority", exact: true }).getByRole("button", { name: "#" + engineering.number + " " + engineering.title, exact: true }).waitFor();

  const viewer = await open(4, 1440);
  await viewer.goto(home + "/engineering/list");
  await rowFor(viewer, engineering).getByRole("button", { name: engineering.title, exact: true }).click();
  await viewer.getByRole("heading", { name: "Work item #" + engineering.number, exact: true }).waitFor();
  assert.equal(await viewer.getByRole("button", { name: "Save changes", exact: true }).count(), 0);

  const qa = await open(3, 1440);
  await qa.goto(home + "/qa/validations");
  const handoff = rowFor(qa, validation).getByRole("button", { name: /^Review handoff/ });
  await handoff.click();
  await qa.getByRole("heading", { name: "Bug #" + validation.number, exact: true }).waitFor();
  await qa.getByRole("button", { name: "Close dialog", exact: true }).click();
  validation = await patch(validation, { status: "in_qa" }, 3);
  const worker = await open(2, 1440);
  await worker.goto(home + "/engineering/list");
  await rowFor(worker, validation).getByRole("cell", { name: "In QA", exact: true }).waitFor();
  await worker.goto(home + "/engineering/bugs");
  await worker.getByRole("button", { name: /^With QA/ }).click();
  await rowFor(worker, validation).getByRole("cell", { name: "In QA", exact: true }).waitFor();
  await patch(validation, { status: "done" }, 2, 409);
  await request(work + "/" + validation.id + "/verification", { method: "POST", actor: 2, status: 403,
    body: { version: validation.version, outcome: "pass", evidence: "Worker cannot submit QA." } });
  await qa.reload();
  await rowFor(qa, validation).getByRole("button", { name: /^Verification for/ }).click();
  const editor = qa.getByRole("dialog");
  await editor.getByLabel("QA evidence", { exact: true }).fill("Verified the shared workflow fixture.");
  await editor.getByRole("button", { name: "Record verification", exact: true }).click();
  await editor.getByText(/Passed/).waitFor();
  const verified = await request(work + "/" + validation.id);
  assert.equal(verified.status, "done");
  assert.equal(verified.activity.find(entry => entry.type === "verification_recorded").method, "independent_qa");
  console.log("Backlog rank and priority, viewer permissions, Engineering visibility during QA, and independent fixture verification passed");

  const bulkWorker = await open(2, 1440);
  await bulkWorker.goto(home + "/engineering/list");
  await rowFor(bulkWorker, engineering).getByRole("checkbox").press("Space");
  await rowFor(bulkWorker, prerequisite).getByRole("checkbox").press("Space");
  await bulkWorker.getByRole("combobox", { name: "Bulk change" }).selectOption("priority:low");
  await bulkWorker.getByRole("button", { name: "Apply to 2 selected" }).press("Enter");
  const workerResults = bulkWorker.getByRole("region", { name: "Bulk change results" });
  await workerResults.getByText(/Engineering task.*Updated/).waitFor();
  await workerResults.getByText(/Prerequisite for shared table.*Denied/).waitFor();
  assert.equal((await request(work + "/" + engineering.id)).priority, "low");
  assert.equal((await request(work + "/" + prerequisite.id)).priority, "medium");

  const mobileOwner = await open(1, 390);
  await mobileOwner.goto(home + "/engineering/bugs");
  const bugSelection = rowFor(mobileOwner, bug).getByRole("checkbox");
  await bugSelection.tap();
  const mobileChange = mobileOwner.getByRole("combobox", { name: "Bulk change" });
  assert.equal(await mobileChange.locator('option[value="assigneeId:' + subject(4) + '"]').count(), 0);
  await mobileChange.selectOption("assigneeId:");
  await mobileOwner.getByRole("button", { name: "Apply to 1 selected" }).tap();
  const mobileResults = mobileOwner.getByRole("region", { name: "Bulk change results" });
  await mobileResults.getByText(/CSV export.*Updated/).waitFor();
  const unassigned = await request(work + "/" + bug.id);
  assert.equal(unassigned.assigneeId, null);
  assert.equal(unassigned.severity, "major");

  let attempts = 0;
  await mobileOwner.route(webOrigin + work + "/" + bug.id, async route => {
    if (route.request().method() !== "PATCH") return route.fallback();
    attempts++;
    if (attempts === 1) return route.abort();
    if (attempts === 3) {
      const concurrent = await request(work + "/" + bug.id);
      await patch(concurrent, { severity: "minor" });
    }
    return route.fallback();
  });
  await mobileChange.selectOption("assigneeId:" + subject(2));
  await mobileOwner.getByRole("button", { name: "Apply to 1 selected" }).tap();
  await mobileResults.getByText(/CSV export.*Unconfirmed/).waitFor();
  await mobileResults.getByRole("button", { name: "Retry unconfirmed items" }).tap();
  await mobileResults.getByText(/CSV export.*Updated/).waitFor();
  assert.equal((await request(work + "/" + bug.id)).assigneeId, subject(2));
  await mobileOwner.reload();
  await bugSelection.tap();
  await mobileChange.selectOption("priority:high");
  await mobileOwner.getByRole("button", { name: "Apply to 1 selected" }).tap();
  await mobileResults.getByText(/CSV export.*Conflict/).waitFor();
  const concurrent = await request(work + "/" + bug.id);
  assert.equal(concurrent.priority, "medium");
  assert.equal(concurrent.severity, "minor");
  assert.equal(attempts, 3);
  assert.equal(await mobileOwner.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
  console.log("Bulk priority mixed permissions, mobile assignment and unassignment, eligibility, retry and stale-version conflict passed");

  const attachment = new FormData();
  attachment.append("file", new Blob(["Original regression evidence"]), "triage-evidence.txt");
  const uploaded = await fetch(apiOrigin + work + "/" + verified.id + "/attachments", {
    method: "POST", headers: { Authorization: "Bearer " + token(1) }, body: attachment,
  });
  assert.equal(uploaded.status, 201, await uploaded.text());
  await owner.goto(home);
  await owner.getByRole("link", { name: "Bug triage", exact: true }).click();
  await owner.waitForURL("**/engineering/bugs?queue=triage");
  await owner.getByRole("button", { name: /^Triage \d/ }).waitFor();
  assert.equal(await rowFor(owner, verified).count(), 0);
  await owner.getByRole("button", { name: /^All bugs/ }).click();
  await rowFor(owner, verified).getByRole("button", { name: /^Open triage/ }).click();
  const triage = owner.getByRole("dialog");
  await triage.getByRole("link", { name: "#" + qaTask.number + " " + qaTask.title }).waitFor();
  await triage.getByRole("button", { name: "triage-evidence.txt" }).waitFor();
  assert.equal(await triage.getByRole("combobox", { name: "Assignee" })
    .locator('option[value="' + subject(4) + '"]').count(), 0);
  assert.equal(await triage.getByRole("combobox", { name: "Disposition" }).locator('option[value="in_qa"]').count(), 0);
  await triage.getByRole("combobox", { name: "Disposition" }).selectOption("ready");
  await triage.getByRole("combobox", { name: "Route to parent" }).selectOption(engineering.id);
  await triage.getByRole("button", { name: "Save triage" }).click();
  await triage.waitFor({ state: "hidden" });
  const reopened = await request(work + "/" + verified.id);
  assert.equal(reopened.status, "ready");
  assert.equal(reopened.assigneeId, subject(2));
  assert.equal(reopened.parentId, engineering.id);
  assert.equal(reopened.testingTaskId, qaTask.id);
  assert.equal(reopened.attachments[0].name, "triage-evidence.txt");
  assert.ok(reopened.activity.some(entry => entry.type === "verification_recorded"));
  assert.ok(reopened.activity.some(entry => entry.changes?.status?.from === "done" && entry.changes.status.to === "ready"));
  await patch(reopened, { assigneeId: subject(4) }, 1, 400);
  await patch(reopened, { priority: "high" }, 4, 403);
  await patch(reopened, { assigneeId: null }, 3, 403);
  await patch(await request(work + "/" + unassigned.id), { assigneeId: subject(1) }, 2, 403);
  await owner.getByRole("button", { name: /^Triage \d/ }).click();
  await owner.getByRole("searchbox", { name: "Search work" }).fill(qaTask.title);
  await rowFor(owner, reopened).getByRole("cell", { name: "Ready for Dev", exact: true }).waitFor();
  await rowFor(owner, reopened).getByRole("cell", { name: "Engineering", exact: true }).waitFor();
  await qa.goto(home + "/engineering/bugs?queue=triage");
  await rowFor(qa, reopened).getByRole("button", { name: /^Open triage/ }).click();
  await editor.getByRole("combobox", { name: "Disposition" }).selectOption("deferred");
  assert.equal(await editor.getByRole("combobox", { name: "Assignee" }).count(), 0);
  await editor.getByRole("textbox", { name: "Reason" }).fill("Waiting for a new reproduction.");
  await editor.getByRole("button", { name: "Save triage" }).click();
  await editor.waitFor({ state: "hidden" });
  const deferred = await request(work + "/" + reopened.id);
  assert.equal(deferred.status, "deferred");
  assert.ok(deferred.activity.some(entry => entry.reason === "Waiting for a new reproduction."));

  const incoming = await create("New bug awaiting triage", { type: "bug", testingTaskId: qaTask.id });
  await viewer.goto(home + "/engineering/bugs?queue=triage");
  await rowFor(viewer, incoming).getByRole("button", { name: /^Open triage/ }).click();
  await viewer.getByRole("dialog").getByRole("link", { name: "#" + qaTask.number + " " + qaTask.title }).waitFor();
  assert.equal(await viewer.getByRole("button", { name: "Save triage" }).count(), 0);
  await patch(incoming, { priority: "high" }, 2, 403);
  await mobileOwner.goto(home + "/engineering/bugs?queue=triage");
  await rowFor(mobileOwner, incoming).getByRole("button", { name: /^Open triage/ }).tap();
  const mobileTriage = mobileOwner.getByRole("dialog");
  await mobileTriage.getByRole("combobox", { name: "Severity" }).selectOption("major");
  await mobileTriage.getByRole("combobox", { name: "Assignee" }).selectOption(subject(2));
  await mobileTriage.getByRole("combobox", { name: "Disposition" }).selectOption("ready");
  await mobileTriage.getByRole("button", { name: "Save triage" }).tap();
  await mobileTriage.waitFor({ state: "hidden" });
  const routed = await request(work + "/" + incoming.id);
  assert.equal(routed.assigneeId, subject(2));
  assert.equal(routed.severity, "major");
  assert.equal(routed.status, "ready");
  await patch(routed, { priority: "high" }, 2);
  console.log("Bugs triage Overview link, owner routing, QA disposition, authorization, historical evidence and filtered reopen passed");
  await owner.goto(home + "/engineering/bugs");
  await owner.getByRole("button", { name: "+ New item", exact: true }).click();
  const report = owner.getByRole("dialog", { name: "Report bug", exact: true });
  await report.getByRole("textbox", { name: "Title", exact: true }).fill("Report using the default bug template");
  const steps = report.getByRole("textbox", { name: "Steps to Reproduce", exact: true });
  await steps.fill("Open the workspace.\nSelect Bugs.");
  assert.equal(await steps.evaluate(element => element.tagName), "TEXTAREA");
  assert.equal(await report.getByRole("textbox", { name: "Expected Result", exact: true }).evaluate(element => element.tagName), "TEXTAREA");
  assert.equal(await report.getByRole("textbox", { name: "Observed Result", exact: true }).evaluate(element => element.tagName), "TEXTAREA");
  await report.getByRole("button", { name: "Create item", exact: true }).click();
  await report.waitFor({ state: "hidden" });
  const draftBug = (await request(work)).items.find(item => item.title === "Report using the default bug template");
  assert.equal(draftBug.status, "backlog");
  assert.deepEqual(draftBug.bugValues, { reproduction: "Open the workspace.\nSelect Bugs." });

  await owner.goto(home + "/settings");
  await owner.getByRole("button", { name: "Bug template", exact: true }).click();
  const stepsField = owner.getByRole("group", { name: "Steps to Reproduce", exact: true });
  await stepsField.getByRole("textbox", { name: "Field name" }).fill("Reproduction guide");
  await owner.getByRole("group", { name: "Expected Result", exact: true }).getByLabel("Visible").uncheck();
  await owner.getByRole("group", { name: "Observed Result", exact: true }).getByRole("button", { name: "Remove" }).click();
  await owner.getByRole("button", { name: "Add field" }).click();
  const newField = owner.getByRole("group", { name: "New field", exact: true });
  await newField.getByRole("combobox", { name: "Field type" }).selectOption("number");
  await newField.getByLabel("Required").check();
  await newField.getByRole("button", { name: "Move up" }).click();
  await newField.getByRole("button", { name: "Move up" }).click();
  await newField.getByRole("textbox", { name: "Field name" }).fill("Occurrence count");
  await owner.getByRole("button", { name: "Save template" }).click();
  await owner.getByText("Bug template saved.", { exact: true }).waitFor();
  await owner.reload();
  await owner.getByRole("button", { name: "Bug template", exact: true }).click();
  const savedCount = owner.getByRole("group", { name: "Occurrence count", exact: true });
  await savedCount.waitFor();
  assert.equal(await savedCount.getByRole("combobox").inputValue(), "number");
  const configured = await request(projectApi + "/bug-template");
  assert.equal(configured.fields[0].label, "Occurrence count");
  await owner.goto(home + "/tickets/" + incoming.number);
  const bugDialog = owner.getByRole("dialog");
  await bugDialog.getByRole("heading", { name: "Bug #" + incoming.number, exact: true }).waitFor();
  await bugDialog.getByRole("textbox", { name: "Reproduction guide", exact: true }).fill("Open the report.\nChoose export.");
  await bugDialog.getByRole("spinbutton", { name: /Occurrence count/ }).fill("0");
  assert.equal(await bugDialog.getByRole("textbox", { name: "Expected Result", exact: true }).count(), 0);
  await bugDialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await bugDialog.waitFor({ state: "hidden" });
  const editedBug = await request(work + "/" + incoming.id);
  assert.deepEqual(editedBug.bugValues, { reproduction: "Open the report.\nChoose export.", [configured.fields[0].id]: 0 });
  console.log("Owner template controls, reload, and typed bug editor persistence passed");

});
