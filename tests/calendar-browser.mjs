import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { build, preview } from "vite";

const port = Number(process.env.SQUASH_BROWSER_PORT || "5142");
const origin = "http://127.0.0.1:" + port;
const api = "http://127.0.0.1:" + (process.env.WORKSHOP_TEST_PORT || "5087");
const subject = account => String(account).padStart(24, "0");
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
function token(account) {
  const unsigned = encode({ alg: "HS256", typ: "JWT" }) + "." + encode({
    _id: subject(account), sid: String(account).padStart(64, "0"), iss: "crossworld-session",
    aud: "api", exp: Math.floor(Date.now() / 1000) + 900,
  });
  return unsigned + "." + createHmac("sha256", "workshop-only-synthetic-squash-signing-key").update(unsigned).digest("base64url");
}

let projectEndpoint = "/squash/projects";
async function call(path, expected, { account = 1, method = "GET", body } = {}) {
  const response = await fetch(api + projectEndpoint + path, {
    method, headers: { Authorization: "Bearer " + token(account), "Content-Type": "application/json" },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, expected, await response.clone().text());
  return response.json();
}

process.env.VITE_API_BASE_URL = origin;
process.env.VITE_CROSSWORLD_IDENTITY_AUTHORITY = "legacy";
const outDir = await mkdtemp(join(process.cwd(), ".calendar-browser-"));
let server;
let browser;
try {
  await build({ mode: "test", build: { outDir, emptyOutDir: false } });
  server = await preview({ build: { outDir }, preview: {
    host: "127.0.0.1", port, strictPort: true, proxy: { "/squash": api },
  } });
  browser = await chromium.launch({ headless: true });
  const project = await call("", 201, { method: "POST", body: { name: "SQ142 Calendar " + Date.now() } });
  projectEndpoint += "/" + project._id;
  await call("/members", 200, { method: "POST", body: { email: "fixture-2@example.com", role: "viewer" } });
  const work = (title, fields) => call("/work", 201, { method: "POST", body: { title, ...fields } });
  const startDate = "2028-02-25";
  const endDate = "2028-03-04";
  const release = await work("March release", { type: "release", dueDate: "2028-03-01" });
  const task = await work("Cross-month ticket", { parentId: release.id, startDate, dueDate: endDate });
  await work("Leap day milestone", { type: "milestone", dueDate: "2028-02-29" });
  const unscheduled = await work("Needs a date");
  const overlaps = [];
  for (let index = 1; index <= 4; index++) overlaps.push(await work("Overlap " + index, { dueDate: "2028-02-29" }));
  const plan = () => call("/sprints", 200);
  const sprintBody = { name: "Cross-month sprint", startDate, endDate, goal: "Check real calendar dates", revision: (await plan()).revision };
  const sprint = await call("/sprints", 201, { method: "POST", body: sprintBody });

  async function openCalendar(account, timezoneId, mobile = false) {
    const context = await browser.newContext({
      timezoneId, locale: "en-US", viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      hasTouch: mobile, isMobile: mobile,
    });
    await context.route(origin + "/auth/session", route => route.fulfill({
      json: { token: token(account), user: { _id: subject(account), name: "Fixture account " + account } },
    }));
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.clock.setFixedTime(new Date("2028-03-01T00:30:00Z"));
    await page.goto(origin + "/projects/" + project.slug + "/calendar");
    return page;
  }

  const desktop = await openCalendar(1, "America/Chicago");
  const grid = desktop.getByRole("group", { name: "Calendar days" });
  await desktop.getByRole("heading", { name: "February 2028" }).waitFor();
  await grid.getByRole("button", { name: "Tuesday, February 29, 2028" }).waitFor();
  const bars = name => grid.getByRole("button", { name });
  const sprintBars = bars(/Cross-month sprint/);
  await sprintBars.nth(1).waitFor();
  assert.equal(await sprintBars.count(), 2);
  assert.equal(await sprintBars.first().getAttribute("data-continues-after"), "true");
  assert.equal(await sprintBars.last().getAttribute("data-continues-before"), "true");
  assert.equal(await bars(/Cross-month ticket/).count(), 2);
  assert.equal(await bars(/March release/).count(), 0);
  const overflow = bars(/more events/);
  await overflow.press("Enter");
  assert.equal(await overflow.count(), 0);
  assert.equal(await bars(/Overlap/).count(), 4);
  await bars(/Leap day milestone/).waitFor();
  await bars(/Show fewer events/).press("Enter");
  assert.equal(await overflow.count(), 1);
  await sprintBars.last().press("Enter");
  const details = desktop.getByRole("dialog", { name: "Cross-month sprint" });
  await details.getByText(sprintBody.goal).waitFor();
  await details.getByRole("button", { name: "Edit sprint" }).click();
  await details.getByLabel("Sprint goal").fill("Updated on the calendar");
  await details.getByRole("button", { name: "Save sprint" }).click();
  await details.getByText("Updated on the calendar").waitFor();
  assert.equal((await plan()).sprints.find(x => x.id === sprint.id).goal, "Updated on the calendar");
  await desktop.keyboard.press("Escape");
  await details.waitFor({ state: "hidden" });
  assert.equal(await sprintBars.last().evaluate(node => node === document.activeElement), true);

  await bars(/Cross-month ticket/).first().press("Enter");
  await desktop.getByRole("dialog", { name: "Work item #" + task.number }).getByText("Cross-month ticket", { exact: true }).first().waitFor();
  await desktop.getByRole("button", { name: "Close dialog" }).click();
  await desktop.getByRole("button", { name: /Unscheduled work/ }).click();
  const undated = desktop.getByRole("region", { name: "Unscheduled work" });
  await undated.getByRole("button", { name: /Needs a date/ }).click();
  const editor = desktop.getByRole("dialog", { name: "Work item #" + unscheduled.number });
  await editor.getByText("Scheduling and labels", { exact: true }).click();
  await editor.getByLabel("Due date").fill("2028-03-02");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await editor.waitFor({ state: "hidden" });
  assert.equal((await call("/work/" + unscheduled.id, 200)).dueDate, "2028-03-02");
  await undated.getByRole("button", { name: /Needs a date/ }).waitFor({ state: "hidden" });

  await desktop.getByRole("button", { name: "Next month" }).click();
  await desktop.getByRole("heading", { name: "March 2028" }).waitFor();
  await bars(/March release/).waitFor();
  await bars(/Needs a date/).waitFor();
  assert.equal(await bars(/Cross-month ticket/).getAttribute("data-continues-before"), "true");
  await desktop.getByRole("button", { name: "Add sprint", exact: true }).click();
  const newSprint = desktop.getByRole("dialog", { name: "Sprint scheduling" });
  await newSprint.getByLabel("Sprint name").fill("New March sprint");
  await newSprint.getByLabel("Start date").fill("2028-03-12");
  await newSprint.getByLabel("End date").fill("2028-03-15");
  await newSprint.getByRole("button", { name: "Save sprint" }).click();
  const created = desktop.getByRole("dialog", { name: "New March sprint" });
  await created.getByRole("button", { name: "Close", exact: true }).click();
  await bars(/New March sprint/).first().waitFor();
  const unchanged = await call("/work/" + task.id, 200);
  for (const field of ["parentId", "status", "assigneeId", "startDate", "dueDate", "version"]) {
    assert.equal(unchanged[field], task[field], field);
  }

  const mobile = await openCalendar(2, "Pacific/Auckland", true);
  await mobile.getByRole("heading", { name: "March 2028" }).waitFor();
  const marchGrid = mobile.getByRole("group", { name: "Calendar days" });
  await marchGrid.getByRole("button", { name: /Cross-month sprint/ }).tap();
  const readOnly = mobile.getByRole("dialog", { name: "Cross-month sprint" });
  await readOnly.getByText("Updated on the calendar").waitFor();
  assert.equal(await readOnly.getByRole("button", { name: "Edit sprint" }).count(), 0);
  assert.equal(await mobile.getByRole("button", { name: "Add sprint" }).count(), 0);
  await readOnly.getByRole("button", { name: "Close", exact: true }).tap();
  await call("/sprints/" + sprint.id, 403, { account: 2, method: "PATCH", body: { ...sprintBody, revision: (await plan()).revision } });
  await call("/work/" + task.id, 403, { account: 2, method: "PATCH", body: { version: task.version, dueDate: "2028-03-05" } });
  await mobile.getByRole("button", { name: "Previous month" }).tap();
  const febGrid = mobile.getByRole("group", { name: "Calendar days" });
  await febGrid.getByRole("button", { name: /more events/ }).tap();
  await febGrid.getByRole("button", { name: /Overlap 4/ }).tap();
  const viewer = mobile.getByRole("dialog", { name: "Work item #" + overlaps[3].number });
  await viewer.waitFor();
  assert.equal(await viewer.getByRole("button", { name: "Save changes" }).count(), 0);
  await mobile.getByRole("button", { name: "Close dialog" }).tap();
  assert.ok(await febGrid.evaluate(grid => grid.scrollWidth <= grid.clientWidth));
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  console.log("Calendar passed: leap day and cross-month spans in two timezones, overlapping lanes, keyboard and touch, sprint edits, unscheduled ticket dates, role checks, and responsive overflow.");
} finally {
  await browser?.close();
  if (server?.httpServer) await new Promise(resolve => server.httpServer.close(resolve));
  await rm(outDir, { recursive: true, force: true });
}
