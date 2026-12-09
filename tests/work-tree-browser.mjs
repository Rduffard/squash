import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { build } from "vite";

const origin = "http://squash-tree.test";
const actorId = "000000000000000000000001";
const project = { _id: "100000000000000000000001", slug: "tree-fixture", name: "Tree fixture", owner: actorId, role: "owner", members: [] };
const otherProject = { ...project, _id: "100000000000000000000002", slug: "other-tree" };
const contentTypes = { ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };

function ticket(number, type, title, extra = {}) {
  return {
    id: "item-" + number, number, title, type, status: "backlog", priority: "medium", discipline: "engineering",
    version: 1, description: "", labels: [], criteria: [], waitingOn: [], prerequisiteIds: [],
    progress: { done: 0, total: 0 }, complete: false, ...extra,
  };
}

test("Work Tree persists preferences and keeps verified progress and navigation usable", { timeout: 90_000 }, async t => {
  const dist = await mkdtemp(join(process.env.SQUASH_TEST_SCRATCH || tmpdir(), "tree-fixture-"));
  t.after(() => rm(dist, { recursive: true, force: true }));
  process.env.VITE_API_BASE_URL = origin;
  process.env.VITE_CROSSWORLD_IDENTITY_AUTHORITY = "legacy";
  await build({ mode: "test", build: { outDir: dist }, logLevel: "error" });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  const items = [
    ticket(1, "release", "Active release", { roadmapOrder: 20, progress: { done: 1, total: 2 } }),
    ticket(2, "release", "Verified release", { roadmapOrder: 10, complete: true, progress: { done: 1, total: 1 } }),
    ticket(3, "milestone", "Active milestone", { parentId: "item-1", progress: { done: 1, total: 2 } }),
    ticket(4, "objective", "Nested objective", { parentId: "item-3", progress: { done: 1, total: 2 } }),
    ticket(5, "task", "Active task", { parentId: "item-4", status: "in_progress", progress: { done: 1, total: 2 } }),
    ticket(6, "subtask", "Verified subtask", { parentId: "item-5", status: "done", complete: true }),
    ticket(7, "subtask", "Legacy Done subtask", { parentId: "item-5", status: "done" }),
    ticket(8, "milestone", "Verified milestone", { parentId: "item-2", complete: true, progress: { done: 1, total: 1 } }),
    ticket(9, "task", "Verified task", { parentId: "item-8", status: "done", complete: true }),
    ticket(10, "milestone", "Legacy root milestone", { status: "done" }),
    ticket(11, "task", "Legacy root work", { parentId: "item-10", status: "in_progress" }),
  ];
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(6000);
  let actor = actorId;
  await page.route(origin + "/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/auth/session") return route.fulfill({ json: { user: { _id: actor, name: "Fixture user" }, token: "fixture" } });
    if (path === "/squash/projects") return route.fulfill({ json: [project, otherProject] });
    if (path.endsWith("/work")) return route.fulfill({ json: { items, actorId: actor, role: "owner", progress: { done: 2, total: 4 }, people: [] } });
    if (path.includes("/work/")) {
      const item = items.find(entry => entry.id === path.split("/").at(-1));
      return route.fulfill({ json: item ? { ...item, comments: [], activity: [] } : [] });
    }
    if (path.startsWith("/squash/")) return route.fulfill({ json: [] });
    const extension = extname(path);
    return route.fulfill({ body: await readFile(join(dist, extension ? path.slice(1) : "index.html")),
      contentType: contentTypes[extension] || "text/html" });
  });
  const home = origin + "/projects/" + project.slug;
  const tree = page.getByRole("region", { name: "Work tree" });
  const button = name => tree.getByRole("button", { name, exact: true });
  const density = tree.getByLabel("Row density");
  const collapseCompleted = tree.getByLabel("Collapse completed branches");
  const row = title => tree.locator(".wm-tree-row").filter({ has: page.getByRole("button", { name: title, exact: true }) });

  await page.goto(home);
  const targets = page.getByRole("group", { name: "Delivery targets" }).getByRole("button");
  await targets.first().waitFor();
  const overviewReleases = (await targets.evaluateAll(nodes => nodes.map(node => node.getAttribute("aria-label"))))
    .filter(label => /Verified release|Active release/.test(label)).map(label => label.match(/(?:Verified|Active) release/)[0]);
  await page.getByRole("region", { name: "Project journey" }).getByRole("button", { name: "Open work tree", exact: true }).click();
  await tree.waitFor();
  assert.deepEqual(overviewReleases, ["Verified release", "Active release"]);
  assert.deepEqual(await tree.locator('[data-type="release"] .wm-structure-title span:last-child').allTextContents(), overviewReleases);
  assert.equal(await row("#1 Active release").getByRole("progressbar").getAttribute("value"), "1");
  assert.equal(await row("#1 Active release").getByRole("progressbar").getAttribute("max"), "2");
  await row("#7 Legacy Done subtask").getByText("Historical Done").waitFor();
  await row("#8 Verified milestone").getByText("Verified complete").waitFor();
  await button("#11 Legacy root work").waitFor();

  const comfortableHeight = (await row("#1 Active release").boundingBox()).height;
  await density.selectOption("compact");
  assert.ok((await row("#1 Active release").boundingBox()).height < comfortableHeight);
  await collapseCompleted.focus();
  await page.keyboard.press("Space");
  await button("Expand Verified release").waitFor();
  assert.equal(await button("#8 Verified milestone").count(), 0);
  await button("#5 Active task").waitFor();

  await button("Collapse Active milestone").focus();
  await page.keyboard.press("Enter");
  await button("Expand Active milestone").waitFor();
  await page.reload();
  await button("Expand Active milestone").waitFor();
  await button("Expand Verified release").waitFor();
  assert.equal(await density.inputValue(), "compact");
  assert.equal(await collapseCompleted.isChecked(), true);

  await button("Expand Verified release").click();
  await button("Expand Verified milestone").waitFor();
  await button("#8 Verified milestone").click();
  await page.waitForURL(home + "/tickets/8");
  await page.goBack();
  await button("Collapse Verified release").click();
  assert.equal(await button("#8 Verified milestone").count(), 0);
  await page.goto(home + "/tickets/8");
  await page.getByRole("dialog").waitFor();
  await button("#8 Verified milestone").waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(home + "/tree");
  await button("Expand Active milestone").click();
  await button("#7 Legacy Done subtask").waitFor();
  assert.ok(await tree.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
  await button("Edit plan for #1 Active release").click();
  await page.getByRole("dialog").waitFor();
  await page.goto(home + "/tree");
  await button("Release details for #1 Active release").click();
  await page.getByRole("dialog").waitFor();

  await page.goto(origin + "/projects/" + otherProject.slug + "/tree");
  assert.equal(await density.inputValue(), "comfortable");
  assert.equal(await collapseCompleted.isChecked(), false);
  actor = "000000000000000000000002";
  await page.goto(home + "/tree");
  assert.equal(await density.inputValue(), "comfortable");
  assert.equal(await collapseCompleted.isChecked(), false);
});
