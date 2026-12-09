import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const counts = [0, 1, 2, 5, 10, 20, 50];
const sites = ["Lowland approach", "Windward saddle", "Ridge camp", "High weather station", "Western traverse"];

function makeStops(count, kind, parentId = null) {
  const current = Math.floor(count / 2);
  return Array.from({ length: count }, (_, index) => {
    const number = (kind === "release" ? 100 : 200) + index;
    return {
      id: kind + "-" + number,
      number,
      title: (index + 1) + " " + sites[index % sites.length] + (index % 10 === 4 ? " survey and eastern observatory restoration" : ""),
      type: kind,
      parentId,
      roadmapOrder: index + 1,
      status: index < current ? "done" : index === current ? "in_progress" : "backlog",
      complete: index < current,
      progress: { done: index < current ? 1 : 0, total: 1 },
      prerequisiteIds: [],
      waitingOn: [],
    };
  });
}

function reorderStops(entries) {
  const split = Math.floor(entries.length / 2);
  return [...entries.slice(split), ...entries.slice(0, split)].map((item, index) => ({
    ...item, roadmapOrder: index + 1,
  }));
}

async function assertScene(page, entries, kind, context) {
  const titles = entries.map(item => item.title);
  await page.waitForFunction(({ titles, kind }) => {
    const markers = [...document.querySelectorAll(".sq-journey-stop")];
    const scroller = document.querySelector(".sq-journey-scroll");
    const scene = scroller?.querySelector(".sq-journey-scene");
    if (!scroller || markers.length !== titles.length) return false;
    if (titles.length && scene?.viewBox.baseVal.width !== scroller.clientWidth) return false;
    return markers.every((marker, index) => marker.dataset.kind === kind && marker.querySelector("strong").textContent === titles[index]);
  }, { titles, kind });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const metrics = await page.locator(".sq-journey-scroll").evaluate(scroller => {
    const chart = scroller.querySelector(".sq-journey-chart");
    const scene = chart.querySelector(".sq-journey-scene");
    const sceneBounds = chart.getBoundingClientRect();
    const facePaths = [...(scene?.querySelectorAll(".sq-journey-face") ?? [])].map(face => face.getAttribute("d"));
    const markers = [...chart.querySelectorAll(".sq-journey-stop")];
    const sections = [...chart.querySelectorAll("[data-trail-state]")];
    const routeRects = markers.map(marker => marker.querySelector(".sq-journey-point").getBoundingClientRect());
    const labels = markers.map(marker => marker.querySelector(".sq-journey-stop-label"));
    const labelRects = labels.map(label => label.getBoundingClientRect());
    const titles = labels.map(label => label.textContent);
    const inside = box => box.left >= sceneBounds.left - 1 && box.right <= sceneBounds.right + 1 &&
      box.top >= sceneBounds.top - 1 && box.bottom <= sceneBounds.bottom + 1;
    const intersects = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const clipped = [];
    const collisions = [];
    labelRects.forEach((label, index) => {
      const text = labels[index].querySelector("strong");
      if (!inside(label) || !inside(routeRects[index]) || text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > text.clientHeight + 1) {
        clipped.push(titles[index]);
      }
      routeRects.forEach((marker, otherIndex) => {
        if (index !== otherIndex && intersects(label, marker)) collisions.push([titles[index], titles[otherIndex], "marker"]);
        if (index < otherIndex && intersects(label, labelRects[otherIndex])) collisions.push([titles[index], titles[otherIndex], "label"]);
      });
    });

    let shared = sections.length === markers.length;
    let alignment = 0;
    let largestGap = 0;
    let previousEnd;
    sections.forEach((section, index) => {
      const route = section.querySelector(".sq-journey-route");
      const href = route.getAttribute("href");
      const path = document.getElementById(href.slice(1));
      const length = path.getTotalLength();
      const matrix = route.getScreenCTM();
      const start = path.getPointAtLength(0).matrixTransform(matrix);
      const end = path.getPointAtLength(length).matrixTransform(matrix);
      const marker = routeRects[index];
      const curve = path.getAttribute("d");
      shared &&= length > 0 && start.y > end.y && facePaths.filter(face => face.startsWith(curve)).length >= 2 &&
        [...section.querySelectorAll("use")].every(use => use.getAttribute("href") === href);
      alignment = Math.max(alignment, Math.hypot(end.x - (marker.left + marker.width / 2), end.y - (marker.top + marker.height / 2)));
      if (previousEnd) {
        alignment = Math.max(alignment, Math.hypot(start.x - previousEnd.x, start.y - previousEnd.y));
        largestGap = Math.max(largestGap, start.y - end.y);
      }
      previousEnd = end;
    });
    const continuation = scene?.querySelector(".sq-journey-continuation");
    if (continuation && previousEnd) {
      const href = continuation.getAttribute("href");
      const path = document.getElementById(href.slice(1));
      const start = path.getPointAtLength(0).matrixTransform(continuation.getScreenCTM());
      alignment = Math.max(alignment, Math.hypot(start.x - previousEnd.x, start.y - previousEnd.y));
    }
    const selectedIndex = markers.findIndex(marker => marker.getAttribute("aria-pressed") === "true");
    const selectedBounds = routeRects[selectedIndex];
    const viewportBounds = scroller.getBoundingClientRect();
    const selectedVisible = selectedBounds && selectedBounds.top >= viewportBounds.top - 1 &&
      selectedBounds.bottom <= viewportBounds.bottom + 1;
    return {
      shared, alignment, largestGap, collisions, clipped, selectedVisible,
      height: scroller.clientHeight,
      extent: scroller.scrollHeight,
      fitted: scroller.scrollWidth <= scroller.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1,
      selected: titles[selectedIndex],
      current: markers.filter(marker => marker.dataset.current === "true").map(marker => marker.querySelector("strong").textContent),
      gold: chart.querySelectorAll(".sq-journey-path-glint").length,
    };
  });
  assert.ok(metrics.shared, context + " route segments and terrain seams");
  assert.ok(metrics.alignment < 1, context + " alignment " + metrics.alignment + " px");
  assert.deepEqual(metrics.clipped, [], context + " clipped labels or landmarks");
  assert.deepEqual(metrics.collisions, [], context + " overlapping labels or landmarks");
  assert.ok(metrics.height > 0 && metrics.height <= 360 && metrics.fitted, context + " viewport height or fit");
  assert.ok(metrics.largestGap <= 140, context + " excessive gap between landmarks");
  if (entries.length === 50) assert.ok(metrics.extent > metrics.height * 2, context + " tall journey is internally scrollable");
  if (entries.length) assert.ok(titles.includes(metrics.selected) && metrics.selectedVisible, context + " selected landmark is visible");
  const current = entries.findIndex(item => item.status === "in_progress");
  assert.deepEqual(metrics.current, current >= 0 ? [titles[current]] : [], context + " only underway work is current");
  assert.equal(metrics.gold, current >= 0 && current < entries.length - 1 ? 1 : 0, context + " outgoing gold");
  return metrics.selected;
}

export async function verifyRoadmapCounts({ browser, page, mobile, landscapePath, workUrl, auth, evidence }) {
  const baseline = await page.request.get(workUrl, { headers: auth });
  assert.equal(baseline.status(), 200, await baseline.text());
  const model = await baseline.json();
  const narrow = await browser.newPage({
    viewport: { width: 320, height: 850 }, hasTouch: true, isMobile: true,
    storageState: await page.context().storageState(),
  });
  if (evidence) await mkdir(evidence, { recursive: true });
  try {
    for (const view of [page, mobile, narrow]) {
      const viewport = view.viewportSize().width;
      let items = [];
      let revision = model.revision;
      const intercept = async route => route.fulfill({ json: { ...model, items, revision } });
      await view.route(workUrl, intercept);
      try {
        await view.goto(landscapePath);
        const journey = view.getByRole("region", { name: "Project journey", exact: true });
        const modes = journey.getByRole("group", { name: "Roadmap view", exact: true });
        const releases = modes.getByRole("button", { name: "Releases", exact: true });
        const milestones = modes.getByRole("button", { name: "Milestones", exact: true });
        const refresh = view.getByRole("button", { name: "Refresh", exact: true });
        async function present(entries, kind, context, additional = []) {
          items = [...entries, ...additional];
          revision++;
          await refresh.click();
          return assertScene(view, entries, kind, viewport + "px " + context);
        }
        await releases.waitFor();
        assert.equal(await releases.getAttribute("aria-pressed"), "true");
        assert.ok(await milestones.isDisabled());
        for (const count of counts) await present(makeStops(count, "release"), "release", count + " releases");
        if (evidence) {
          await journey.locator(".sq-journey-hero").screenshot({ path: resolve(evidence, viewport + "-50-releases.png") });
        }
        const many = makeStops(50, "release");
        const scope = many.find(item => item.status === "in_progress");
        await journey.locator('.sq-journey-stop[aria-pressed="true"]').click();
        assert.equal(await present(reorderStops(many), "release", "reordered releases"), scope.title);
        await present(many.filter(item => item.id !== scope.id), "release", "removed selected release");

        items = [scope];
        revision++;
        await refresh.click();
        await assertScene(view, [scope], "release", viewport + "px release for milestone matrix");
        await milestones.click();
        await journey.getByText("No milestones in this release", { exact: true }).waitFor();
        const queued = makeStops(5, "milestone", scope.id).map(item => ({
          ...item, status: "backlog", complete: false, progress: { done: 0, total: 1 },
        }));
        assert.equal(await present(queued, "milestone", "next milestone is upcoming", [scope]), queued[0].title);
        assert.ok(await journey.locator(".sq-journey-scroll").evaluate(scroller => scroller.scrollTop <= 24),
          "A short milestone view keeps the panorama in frame when revealing the next stop");
        for (const count of counts) await present(makeStops(count, "milestone", scope.id), "milestone", count + " milestones", [scope]);
        if (evidence) {
          await journey.locator(".sq-journey-hero").screenshot({ path: resolve(evidence, viewport + "-50-milestones.png") });
        }
        const scoped = makeStops(50, "milestone", scope.id);
        const activeMilestone = scoped.find(item => item.status === "in_progress");
        await journey.locator('.sq-journey-stop[aria-pressed="true"]').click();
        assert.equal(await present(reorderStops(scoped), "milestone", "reordered milestones", [scope]), activeMilestone.title);
        await present(scoped.filter(item => item.id !== activeMilestone.id), "milestone", "removed selected milestone", [scope]);
        await releases.click();
        await assertScene(view, [scope], "release", viewport + "px release scope after milestone matrix");
        console.log("Journey count, live update, labels, and terrain checks passed at " + viewport + "px");
      } finally {
        await view.unroute(workUrl, intercept);
      }
    }
  } finally {
    await narrow.close();
  }
}
