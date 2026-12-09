import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { build } from "vite";

const origin = "http://squash-board.test";
const actorId = "000000000000000000000001";
const project = { _id: "100000000000000000000001", slug: "board-fixture", name: "Board fixture", owner: actorId, role: "owner", members: [] };
const projectPath = "/projects/" + project.slug;
const workPath = "/squash/projects/" + project._id + "/work";
const contentTypes = { ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp" };

function fixture(discipline, title, status, number, extra = {}) {
  return {
    id: "fixture-" + number, number, title, status, discipline, type: "task", priority: "medium", version: 1,
    description: "", labels: [], prerequisiteIds: [], waitingOn: [], criteria: [], ...extra,
  };
}

test("Engineering and QA boards keep column preferences and scrolling independent of ticket state", { timeout: 120_000 }, async t => {
  const dist = await mkdtemp(join(tmpdir(), "squash-board-"));
  t.after(() => rm(dist, { recursive: true, force: true }));
  process.env.VITE_API_BASE_URL = origin;
  process.env.VITE_CROSSWORLD_IDENTITY_AUTHORITY = "legacy";
  await build({ mode: "test", build: { outDir: dist, emptyOutDir: false }, logLevel: "error" });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  const tickets = [
    fixture("engineering", "Engineering waiting for QA", "review", 1),
    fixture("engineering", "Engineering in independent QA", "in_qa", 2),
    ...["engineering", "qa"].flatMap((discipline, boardIndex) => {
      const base = 100 * (boardIndex + 1);
      return [
        fixture(discipline, "Drag to empty ready", "backlog", base),
        fixture(discipline, "Drag to collapsed ready", "backlog", base + 1),
        fixture(discipline, "Waiting on another ticket", "backlog", base + 2, { waitingOn: ["fixture-" + base] }),
        fixture(discipline, "Manually blocked", "blocked", base + 3),
        ...Array.from({ length: 24 }, (_, index) =>
          fixture(discipline, "Lane ticket " + index, "in_progress", base + 10 + index)),
      ];
    }),
  ];
  const writes = [];

  async function open(touch = false) {
    const context = await browser.newContext({ viewport: touch ? { width: 390, height: 844 } : { width: 1050, height: 800 },
      hasTouch: touch, isMobile: touch });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    await page.route(origin + "/**", async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/auth/session") return route.fulfill({ json: { user: { _id: actorId, name: "Fixture reviewer" }, token: "local-fixture" } });
      if (path === "/squash/projects") return route.fulfill({ json: [project] });
      if (path === workPath) return route.fulfill({ json: { items: tickets, people: [], actorId, role: "owner" } });
      if (path.startsWith(workPath + "/")) {
        const ticket = tickets.find(item => item.id === path.split("/").at(-1));
        if (ticket && route.request().method() === "PATCH") {
          const { status } = route.request().postDataJSON();
          writes.push({ id: ticket.id, status });
          if (ticket.status !== "backlog" || status !== "ready") return route.fulfill({ status: 409, json: { message: "Fixture rejects this transition" } });
          Object.assign(ticket, { status, version: ticket.version + 1 });
          return route.fulfill({ json: ticket });
        }
        if (ticket) return route.fulfill({ json: { ...ticket, comments: [], activity: [] } });
      }
      if (path.startsWith("/squash/")) return route.fulfill({ json: [] });
      const extension = extname(path);
      return route.fulfill({ body: await readFile(join(dist, extension ? path.slice(1) : "index.html")),
        contentType: contentTypes[extension] || "text/html" });
    });
    return page;
  }

  const page = await open();
  const touchPage = await open(true);
  for (const discipline of ["engineering", "qa"]) {
    const path = origin + projectPath + "/" + discipline + "/board";
    await page.goto(path);
    const board = page.getByRole("region", { name: "Kanban board" });
    await board.waitFor();
    const lane = status => board.locator('.wm-lane[data-status="' + status + '"]');
    const working = lane("in_progress").locator(".wm-lane-body");
    const scroll = locator => locator.evaluate(element => element.scrollTop);
    const left = locator => locator.evaluate(element => element.scrollLeft);
    const source = title => lane("backlog").locator("article").filter({ hasText: title });

    await working.hover();
    await page.mouse.wheel(0, 155);
    await page.waitForFunction(() => document.querySelector('[data-status=in_progress] .wm-lane-body').scrollTop > 0);
    assert.equal(await scroll(lane("backlog").locator(".wm-lane-body")), 0);
    await working.focus();
    const afterWheel = await scroll(working);
    await page.keyboard.press("PageDown");
    await page.waitForFunction(value => document.querySelector('[data-status=in_progress] .wm-lane-body').scrollTop > value, afterWheel);
    const ticketButton = working.getByRole("button", { name: "Lane ticket 9", exact: true });
    await ticketButton.scrollIntoViewIfNeeded();
    await ticketButton.focus();
    const beforeDrawer = await scroll(working);
    await ticketButton.press("Enter");
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(await scroll(working), beforeDrawer);

    await board.focus();
    await page.keyboard.press("ArrowRight");
    assert.ok(await left(board) > 0);
    await page.getByRole("button", { name: "Scroll board left" }).click();
    assert.equal(await left(board), 0);

    const transfer = await page.evaluateHandle(() => new DataTransfer());
    const dragCard = source("Drag to empty ready");
    await dragCard.dispatchEvent("dragstart", { dataTransfer: transfer });
    const workBox = await working.boundingBox();
    await working.evaluate(element => { element.scrollTop = 0; });
    await working.dispatchEvent("dragover", {
      dataTransfer: transfer, clientX: workBox.x + 20, clientY: workBox.y + workBox.height - 8,
    });
    await page.waitForFunction(() => document.querySelector('[data-status=in_progress] .wm-lane-body').scrollTop > 0);
    const boardBox = await board.boundingBox();
    const edgeLane = await page.evaluateHandle(({ x, y }) => document.elementFromPoint(x, y).closest(".wm-lane"),
      { x: boardBox.x + boardBox.width - 10, y: boardBox.y + 50 });
    await edgeLane.evaluate((element, { transfer, x, y }) => element.dispatchEvent(new DragEvent("dragover", {
      bubbles: true, cancelable: true, dataTransfer: transfer, clientX: x, clientY: y,
    })), { transfer, x: boardBox.x + boardBox.width - 10, y: boardBox.y + 50 });
    await page.waitForFunction(() => document.querySelector(".wm-board").scrollLeft > 0);
    await dragCard.dispatchEvent("dragend", { dataTransfer: transfer });
    await page.getByRole("button", { name: "Scroll board left" }).click();

    const updates = writes.length;
    await source("Drag to empty ready").dragTo(lane("ready"));
    await lane("ready").getByRole("button", { name: "Drag to empty ready" }).waitFor();
    await lane("ready").getByRole("button", { name: "Collapse Ready" }).click();
    await source("Drag to collapsed ready").dragTo(lane("ready"));
    await lane("ready").getByRole("button", { name: "Expand Ready" }).click();
    await lane("ready").getByRole("button", { name: "Drag to collapsed ready" }).waitFor();
    assert.equal(writes.length, updates + 2);

    const controls = page.locator(".wm-column-controls");
    await controls.locator("summary").click();
    const readySettings = controls.getByRole("group", { name: "Ready", exact: true });
    await readySettings.getByRole("checkbox", { name: "Show" }).uncheck();
    assert.equal(await lane("ready").isVisible(), false);
    await controls.getByRole("button", { name: "Move Ready left", exact: true }).click();
    const width = readySettings.getByRole("slider");
    await width.focus();
    await page.keyboard.press("End");
    await readySettings.getByRole("checkbox", { name: "Collapse" }).check();
    await page.reload();
    await board.waitFor();
    assert.equal(await lane("ready").isVisible(), false);
    assert.equal(await board.locator(".wm-lane").first().getAttribute("data-status"), "ready");
    await controls.locator("summary").click();
    await readySettings.getByRole("checkbox", { name: "Show" }).check();
    await controls.locator("summary").click();
    assert.equal(await lane("ready").getAttribute("data-collapsed"), "true");
    await lane("ready").getByRole("button", { name: "Expand Ready" }).click();
    assert.equal(Math.round((await lane("ready").boundingBox()).width), 520);
    await lane("ready").getByRole("button", { name: "Drag to empty ready" }).waitFor();
    assert.equal(writes.length, updates + 2);

    if (discipline === "engineering") {
      await lane("in_qa").getByRole("button", { name: "Engineering in independent QA" }).waitFor();
      await lane("review").getByRole("button", { name: "Engineering waiting for QA" }).waitFor();
    }
    await lane("blocked").locator("article .wm-waiting").filter({ hasText: /^Blocked$/ }).waitFor();
    await lane("backlog").getByText("Waiting on prerequisites", { exact: true }).waitFor();

    await controls.locator("summary").click();
    await controls.getByRole("button", { name: "Reset columns" }).click();
    await controls.locator("summary").click();
    assert.equal(await board.locator(".wm-lane").first().getAttribute("data-status"), "backlog");
    assert.equal(await lane("ready").getAttribute("data-resized"), "false");

    await touchPage.goto(path);
    const mobileBoard = touchPage.getByRole("region", { name: "Kanban board" });
    await mobileBoard.waitFor();
    const session = await touchPage.context().newCDPSession(touchPage);
    const mobileBox = await mobileBoard.boundingBox();
    const swipeX = Math.round(mobileBox.x + mobileBox.width - 70);
    const swipeY = Math.round(mobileBox.y + 90);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: swipeX, y: swipeY }] });
    for (let offset = 30; offset <= 150; offset += 30) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: swipeX - offset, y: swipeY }] });
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await touchPage.waitForFunction(() => document.querySelector(".wm-board").scrollLeft > 0);
    await touchPage.getByLabel("Board column").selectOption("in_progress");
    const mobileWorking = mobileBoard.getByRole("region", { name: "In Progress tickets", exact: true });
    const box = await mobileWorking.boundingBox();
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height - 30);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let offset = 30; offset <= 150; offset += 30) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - offset }] });
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await touchPage.waitForFunction(() => document.querySelector('[data-status=in_progress] .wm-lane-body').scrollTop > 0);
    await session.detach();
  }
});
