import React, { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, CalendarDays, Castle, Check, ChevronLeft, ChevronRight, Circle, Compass, Flag, Landmark, Mountain, MountainSnow, OctagonAlert } from "lucide-react";
import MountainTrail from "./MountainTrail.jsx";
import { hasOpenMilestoneCriteria, isBlocked, targetComplete } from "./workModel.js";

const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const sceneHeight = 414;
const stopSpacing = 184;
const mapGutter = 104;
const releaseLandmarks = [Castle, MountainSnow, Landmark];
const legend = [
  { state: "done", label: "Complete" },
  { state: "current", label: "Current" },
  { state: "planned", label: "Upcoming" },
  { state: "blocked", label: "Blocked" },
];
const statusIcons = { done: Check, current: Compass, planned: Circle, blocked: OctagonAlert };

function dateValue(date) {
  return new Date(date + "T00:00:00Z");
}

function targetState(item, details, current) {
  if (targetComplete(item)) return "done";
  if (isBlocked(item) || details.blocked.length) return "blocked";
  return current ? "current" : "planned";
}

function useVisibleMotion(ref) {
  useEffect(() => {
    const node = ref.current;
    let inView = false;
    function sync() {
      node.dataset.animating = String(inView && !document.hidden);
    }
    const observer = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; sync(); });
    observer.observe(node);
    document.addEventListener("visibilitychange", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [ref]);
}

function JourneyStop({ point, width, selected, select, latest, today, onNavigate }) {
  const { x, y, item, current, state } = point;
  const active = item.id === selected?.id;
  const date = item.dueDate;
  const overdue = state !== "done" && date && date < today;
  const stateLabel = state === "done" ? item.releaseVersion ? "Delivered" : "Complete" : current ? "Current" : "Upcoming";
  const LandmarkIcon = item.type === "milestone" ? Flag : releaseLandmarks[item.number % releaseLandmarks.length];
  const StatusIcon = statusIcons[state];
  const { done, total } = item.progress;
  const description = [
    item.title,
    date ? fullDate.format(dateValue(date)) : "no due date",
    stateLabel,
    state === "blocked" && "has blockers",
    hasOpenMilestoneCriteria(item) && "required criteria pending",
    overdue && "overdue",
    item.releaseVersion && state !== "done" && (item.releaseReady ? "ready to deliver" : "readiness pending"),
    total ? `${done} of ${total} work units verified` : "no tracked work",
  ].filter(Boolean).join(", ");

  return <button type="button" className="sq-journey-stop" data-kind={item.type} data-state={state}
    data-current={current} data-latest={latest} data-overdue={Boolean(overdue)}
    style={{ "--stop-x": `${100 * x / width}%`, "--stop-y": `${100 * y / sceneHeight}%` }}
    aria-label={description} aria-pressed={active} aria-controls="squash-journey-detail"
    title={description} onClick={() => select(item.id)} onKeyDown={onNavigate}>
    <span className="sq-journey-point">
      <LandmarkIcon size={item.type === "release" ? 22 : 15} aria-hidden="true" />
      <span className="sq-journey-status"><StatusIcon size={10} aria-hidden="true" /></span>
    </span>
    <span className="sq-journey-stop-label">
      <strong>{item.title}</strong>
      {date ? <time dateTime={date}>{shortDate.format(dateValue(date))}</time> : <small>No due date</small>}
      <small>{stateLabel}{state === "blocked" && " · Blocked"}{overdue && " · Overdue"}{total > 0 && ` · ${done}/${total} verified`}</small>
    </span>
  </button>;
}

export default function ProjectJourney({ targets, targetDetails, currentIds, today, selected, select, empty, onWorkTree, current, detail }) {
  const heading = useId();
  const instructions = useId();
  const region = useRef(null);
  const scroll = useRef(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  useVisibleMotion(region);

  const selectionIndex = targets.findIndex(item => item.id === selected?.id);
  const width = Math.max(viewportWidth, 2 * mapGutter + Math.max(0, targets.length - 1) * stopSpacing);
  const intervals = Math.max(1, targets.length - 1);
  const ascent = Math.min(210, 104 * intervals);
  const grades = 5;
  const points = targets.map((item, index) => {
    const current = currentIds.has(item.id);
    const span = index / intervals;
    // Longer roadmaps alternate traverses with five steeper grades.
    const elevation = intervals > 8 ? (span + 2 * Math.floor(span * grades) / grades) / 3 : span;
    return {
      item, current,
      x: targets.length === 1 ? width / 2 : mapGutter + span * (width - 2 * mapGutter),
      y: targets.length === 1 ? 244 : 286 - ascent * elevation,
      state: targetState(item, targetDetails.get(item.id), current),
      ratio: item.progress.total ? item.progress.done / item.progress.total : 0,
    };
  });
  const lastDone = targets.findLast(targetComplete);

  useEffect(() => {
    const scroller = scroll.current;
    const observer = new ResizeObserver(() => setViewportWidth(scroller.clientWidth));
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const scroller = scroll.current;
    const active = scroller.querySelector(".sq-journey-stop[aria-pressed=true]");
    if (active) {
      const { left, width } = active.getBoundingClientRect();
      const viewport = scroller.getBoundingClientRect();
      scroller.scrollLeft += left + width / 2 - viewport.left - viewport.width / 2;
    }
  }, [selected?.id, targets.length, width]);

  function navigate(index, focus) {
    const target = targets[index];
    if (!target) return;
    select(target.id);
    if (focus) scroll.current.querySelectorAll(".sq-journey-stop")[index]?.focus({ preventScroll: true });
  }

  function onNavigate(event, index) {
    const destinations = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: targets.length - 1 };
    if (!Object.hasOwn(destinations, event.key) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    navigate(destinations[event.key], true);
  }

  return <section className="sq-journey" aria-labelledby={heading} ref={region} data-empty={empty}>
    <div className="sq-journey-hero">
      <header className="sq-journey-header">
        <div className="sq-journey-heading">
          <h2 id={heading}><Mountain size={20} aria-hidden="true" />Project journey</h2>
          {current}
        </div>

      </header>

      {targets.length > 1 && <span id={instructions} className="sq-journey-instructions">Scroll the landscape or use the arrow keys while focused on a stop. Home and End jump to either end.</span>}
      <div className="sq-journey-scroll" ref={scroll}>
        <div className="sq-journey-chart" role="group" aria-label="Delivery targets"
          aria-describedby={targets.length > 1 ? instructions : undefined} style={{ "--sq-map-width": `${width}px`, "--sq-map-height": `${sceneHeight}px` }}>
          <MountainTrail {...{ points, width }} height={sceneHeight} />
          {points.map((point, index) => <JourneyStop key={point.item.id} {...{ point, width, selected, select, today }}
            latest={lastDone?.id === point.item.id} onNavigate={event => onNavigate(event, index)} />)}
          {!points.length && <div className="sq-journey-blank">
            <CalendarDays size={20} aria-hidden="true" />
            <h3>{empty ? "No work items yet" : "No delivery targets yet"}</h3>
            <span>{empty ? "Add the first release, milestone, or delivery ticket in Work Tree." : "Add a release or milestone in Work Tree."}</span>
          </div>}
        </div>
      </div>

      <footer className="sq-journey-footer">
        {targets.length > 0 && <div className="sq-journey-key" aria-label="Journey legend">
          {legend.map(({ state, label }) => {
            const Icon = statusIcons[state];
            return <span key={state} data-mark={state}><Icon size={13} aria-hidden="true" />{label}</span>;
          })}
        </div>}
        {targets.length > 1 && <div className="sq-journey-navigation" role="group" aria-label="Journey navigation">
          <button type="button" onClick={() => navigate(selectionIndex - 1)} aria-disabled={selectionIndex <= 0}
            aria-label="Previous journey stop"><ChevronLeft size={18} aria-hidden="true" /></button>
          <span aria-live="polite">{selectionIndex + 1} / {targets.length}</span>
          <button type="button" onClick={() => navigate(selectionIndex + 1)} aria-disabled={selectionIndex === targets.length - 1}
            aria-label="Next journey stop"><ChevronRight size={18} aria-hidden="true" /></button>
        </div>}
        <button type="button" className="sq-overview-action" onClick={onWorkTree}>Open work tree <ArrowRight size={15} aria-hidden="true" /></button>
      </footer>
    </div>

    {lastDone && <div className="sq-journey-options">
      <div className="sq-journey-last"><Check size={15} aria-hidden="true" />
        <span>Last completed in plan</span>
        <button type="button" onClick={() => select(lastDone.id)} aria-controls="squash-journey-detail">{lastDone.title}</button>
      </div>
    </div>}
    {detail}
  </section>;
}
