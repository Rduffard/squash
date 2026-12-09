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
  await qa.getByRole("heading", { name: "Work item #" + validation.number, exact: true }).waitFor();
  await qa.getByRole("button", { name: "Close dialog", exact: true }).click();
  validation = await patch(validation, { status: "in_qa" }, 3);
  const worker = await open(2, 1440);
  await worker.goto(home + "/engineering/list");
  await rowFor(worker, validation).getByRole("cell", { name: "In QA", exact: true }).waitFor();
  await worker.goto(home + "/engineering/bugs");
  await worker.getByRole("button", { name: /^With QA/ }).click();
  await rowFor(worker, validation).getByRole("cell", { name: "In QA", exact: true }).waitFor();
  const denied = await patch(validation, { status: "done" }, 2, 403);
  assert.ok(denied);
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
});
