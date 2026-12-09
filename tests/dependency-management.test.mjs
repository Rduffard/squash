import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { build } from "vite";

const target = process.env.SQUASH_DEPENDENCY_FIXTURE;
const origin = "http://squash-dependencies.test";

function bearer(actor) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const jwt = encode({ alg: "HS256", typ: "JWT" }) + "." + encode({
    _id: String(actor).padStart(24, "0"), sid: String(actor).padStart(64, "0"),
    iss: "crossworld-session", aud: "api", exp: Math.floor(Date.now() / 1000) + 300,
  });
  return jwt + "." + createHmac("sha256", "workshop-only-synthetic-squash-signing-key").update(jwt).digest("base64url");
}

test("Overview separates blockers, waiting, and QA handoffs and preserves versioned dependency rules",
  { skip: !target, timeout: 90_000 }, async t => {
    assert.match(target, /^http:\/\/127\.0\.0\.1:\d+$/);
    async function api(method, path, data, status = 200, actor = 1) {
      const response = await fetch(target + path, {
        method, signal: AbortSignal.timeout(10_000),
        headers: { Authorization: "Bearer " + bearer(actor), "Content-Type": "application/json" },
        body: data && JSON.stringify(data),
      });
      assert.equal(response.status, status, await response.clone().text());
      return response.json();
    }

    const project = await api("POST", "/squash/projects", { name: "Dependency fixture " + randomUUID() }, 201);
    const root = "/squash/projects/" + project._id;
    const work = root + "/work";
    await api("POST", root + "/members", { email: "fixture-2@example.com", role: "worker" });
    const create = data => api("POST", work, data, 201);
    const patch = (item, changes, status, actor) =>
      api("PATCH", work + "/" + item.id, { version: item.version, ...changes }, status, actor);
    const find = async item => (await api("GET", work)).items.find(entry => entry.id === item.id);
    const gate = await create({ title: "External approval" });
    const intermediate = await create({ title: "Prepare evidence", status: "ready", prerequisiteIds: [gate.id] });
    const milestone = await create({ title: "Delivery milestone", type: "milestone", status: "in_progress" });
    const waiting = await create({ title: "Await evidence", parentId: milestone.id, status: "ready", prerequisiteIds: [intermediate.id] });
    const blocker = await create({ title: "Resolve deployment failure", status: "blocked" });
    const handoff = await create({ title: "Engineering candidate", status: "review", discipline: "engineering" });
    await patch(gate, { prerequisiteIds: [waiting.id] }, 400);
    await patch(gate, { prerequisiteIds: [randomUUID()] }, 400);
    await patch(gate, { prerequisiteIds: [blocker.id] }, 403, 2);
    await patch(intermediate, { status: "in_progress" }, 409);
    assert.deepEqual((await find(intermediate)).waitingOn, [gate.id]);
    assert.equal((await find(waiting)).readyToStart, false);

    const source = `
      import { createElement } from "react";
      import { createRoot } from "react-dom/client";
      import WorkManagement from "./src/work/WorkManagement.jsx";
      import { workApi } from "./src/work/api.js";
      createRoot(document.getElementById("root")).render(createElement(WorkManagement, {
        api: workApi(location.origin, ${JSON.stringify(bearer(1))}),
        initialProjectId: ${JSON.stringify(project._id)},
        initialView: new URLSearchParams(location.search).get("view") || "overview",
      }));
    `;
    const fixtureEntry = resolve("dependency-fixture.jsx");
    const dist = join(tmpdir(), "squash-dependency-" + randomUUID());
    await build({
      configFile: false, logLevel: "error", esbuild: { jsx: "automatic" },
      plugins: [{
        name: "dependency-fixture",
        resolveId: id => id === fixtureEntry ? id : null,
        load: id => id === fixtureEntry ? source : null,
      }],
      build: { outDir: dist, rollupOptions: { input: fixtureEntry, output: { entryFileNames: "fixture.js" } } },
    });
    const { readdir, rm } = await import("node:fs/promises");
    t.after(() => rm(dist, { recursive: true, force: true }));
    const css = (await readdir(join(dist, "assets"))).filter(file => file.endsWith(".css"));
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    t.after(async () => {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await browser.close();
    });
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith("/squash/")) return route.fulfill({
        response: await route.fetch({ url: target + url.pathname + url.search }),
      });
      if (url.pathname === "/") return route.fulfill({
        contentType: "text/html", body: '<meta name="viewport" content="width=device-width"><div id="root"></div>' +
          css.map(file => '<link rel="stylesheet" href="/assets/' + file + '">').join("") +
          '<script type="module" src="/fixture.js"></script>',
      });
      const contentType = url.pathname.endsWith(".js") ? "text/javascript" : url.pathname.endsWith(".css") ? "text/css" : undefined;
      return route.fulfill({ contentType, body: await readFile(join(dist, url.pathname)) });
    });
    await page.goto(origin);
    const blockers = page.getByRole("region", { name: "Blockers requiring attention", exact: true });
    const waitingQueue = page.getByRole("region", { name: "Waiting on prerequisites", exact: true });
    const openBlocked = blockers.getByRole("button", { name: new RegExp(blocker.title) });
    await openBlocked.waitFor();
    assert.equal(await blockers.getByRole("listitem").count(), 1);
    await waitingQueue.getByRole("button", { name: new RegExp(waiting.title) }).waitFor();
    await page.goto(origin + "/?view=overview");
    const chart = page.getByRole("group", { name: "Delivery targets", exact: true });
    const standalone = page.getByRole("region", { name: "Milestones outside releases", exact: true });
    await standalone.getByRole("button", { name: milestone.title, exact: true }).click();
    const milestoneDetail = standalone.getByRole("region", { name: milestone.title, exact: true });
    await milestoneDetail.getByText("No blocked tickets in this scope.", { exact: true }).waitFor();
    assert.equal(await chart.getByRole("button").count(), 0);
    await page.goto(origin);
    await openBlocked.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(new RegExp(gate.title)).check();
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await dialog.waitFor({ state: "hidden" });
    await openBlocked.click();
    await dialog.getByRole("list", { name: "Outstanding prerequisites" }).getByRole("link", { name: new RegExp(gate.title) }).waitFor();
    const linked = await find(blocker);
    assert.equal(linked.status, "blocked");
    await patch(blocker, { prerequisiteIds: [] }, 409);
    const detail = await api("GET", work + "/" + blocker.id);
    assert.deepEqual(detail.activity.find(entry => entry.changes?.prerequisiteIds)?.changes.prerequisiteIds.to, [gate.id]);
    await dialog.getByLabel(new RegExp(gate.title)).uncheck();
    await dialog.getByRole("combobox", { name: "Status" }).selectOption("ready");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await blockers.getByText("No tickets are blocked.").waitFor();
    assert.deepEqual((await find(blocker)).prerequisiteIds, []);

    await patch(gate, { status: "done" });
    assert.equal((await find(intermediate)).readyToStart, true);
    assert.equal((await find(waiting)).readyToStart, false);
    await patch(intermediate, { status: "done" });
    assert.equal((await find(waiting)).readyToStart, true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origin + "/?view=engineering-work");
    await page.getByLabel("Board column").selectOption("review");
    await page.getByRole("region", { name: "Ready for QA tickets" })
      .getByRole("button", { name: handoff.title, exact: true }).waitFor();
  });
