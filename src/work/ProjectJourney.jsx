import React, { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, CalendarDays, Check, ChevronDown, ChevronUp, Circle, Compass, Mountain, OctagonAlert } from "lucide-react";
import MountainLandscape from "./MountainLandscape.jsx";
import { surveyMountain } from "./mountainGeometry.js";
import { isBlocked, releaseStates, targetComplete } from "./workModel.js";

const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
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
  if (item.releaseState && current) return "current";
  if ((item.type === "release" ? item.status === "blocked" : isBlocked(item)) || details.blocked.length) return "blocked";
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

function JourneyStop({ point, width, selected, select, today, onNavigate }) {
  const { x, y, item, current, state, labelSide } = point;
  const active = item.id === selected?.id;
  const date = item.dueDate;
  const overdue = state !== "done" && date && date < today;
  const stateLabel = releaseStates[item.releaseState] ||
    (state === "done" ? item.releaseVersion ? "Delivered" : "Complete" : current ? "Current" : "Upcoming");
  const StatusIcon = statusIcons[state];
  const { done, total } = item.progress;
  const description = [
    item.title,
    date ? fullDate.format(dateValue(date)) : "no due date",
    stateLabel,
    point.blocked && "has blockers",
    overdue && "overdue",
    !item.releaseState && item.releaseVersion && state !== "done" && (item.releaseReady ? "ready to deliver" : "readiness pending"),
    total ? `${done} of ${total} work units verified` : "no tracked work",
  ].filter(Boolean).join(", ");

  return <button type="button" className="sq-journey-stop" data-kind={item.type} data-state={state}
    data-current={current} data-label-side={labelSide}
    style={{
      "--stop-x": `${x}px`, "--stop-y": `${y}px`,
      "--stop-label-width": `${(labelSide === "right" ? width - x : x) - 32}px`,
    }}
    aria-label={description} aria-pressed={active} aria-controls="squash-journey-detail"
    title={description} onClick={() => select(item.id)} onKeyDown={onNavigate}>
    <span className="sq-journey-point">
      <StatusIcon size={17} aria-hidden="true" />
    </span>
    <span className="sq-journey-stop-label">
      <strong>{item.title}</strong>
    </span>
  </button>;
}

export default function ProjectJourney({
  targets, targetDetails, currentIds, currentTargetId, today, selected, select, empty,
  emptyTitle = empty ? "No work items yet" : "No delivery targets yet",
  emptyHint = "Add a release in Work Tree to start the journey.",
  onWorkTree, current, viewControls, scopeKey, detail,
}) {
  const heading = useId();
  const instructions = useId();
  const region = useRef(null);
  const scroll = useRef(null);
  const [{ width, labelSizes }, setLayout] = useState(() => ({ width: 800, labelSizes: new Map() }));
  useVisibleMotion(region);

  const selectionIndex = targets.findIndex(item => item.id === selected?.id);
  const terrain = surveyMountain(targets, width, labelSizes, currentTargetId);
  const points = terrain.landmarks.map(point => {
    const { item } = point;
    const current = currentIds.has(item.id);
    const details = targetDetails.get(item.id);
    const state = targetState(item, details, current);
    return {
      ...point, current,
      state,
      blocked: state === "blocked" || (state === "current" && (isBlocked(item) || details.blocked.length > 0)),
    };
  });
  const states = points.map(({ item, state }, index) => {
    // The active landmark sits at the start of this edge, one landmark below.
    const previous = points[index - 1];
    if (previous && previous.item.id === currentTargetId) return "current";
    const reached = item.id === currentTargetId && previous?.state === "done";
    return state === "done" || reached ? "done" : "planned";
  });
  const lastDone = targets.findLast(targetComplete);

  useEffect(() => {
    const scroller = scroll.current;
    const labels = [...scroller.querySelectorAll(".sq-journey-stop-label")];
    const observer = new ResizeObserver(() => {
      const width = scroller.clientWidth;
      if (!width) return;
      const labelSizes = new Map(labels.map((label, index) => [
        targets[index].id, { width: label.offsetWidth, height: label.offsetHeight },
      ]));
      setLayout(previous => {
        const unchanged = previous.width === width && previous.labelSizes.size === labelSizes.size &&
          [...labelSizes].every(([id, size]) => {
            const measured = previous.labelSizes.get(id);
            return measured?.width === size.width && measured.height === size.height;
          });
        return unchanged ? previous : { width, labelSizes };
      });
    });
    observer.observe(scroller);
    labels.forEach(label => observer.observe(label));
    return () => observer.disconnect();
  }, [targets]);

  useEffect(() => {
    scroll.current.scrollTop = 0;
  }, [scopeKey]);

  const selectedY = points[selectionIndex]?.y;

  useEffect(() => {
    const scroller = scroll.current;
    const active = scroller.querySelector(".sq-journey-stop[aria-pressed=true] .sq-journey-point");
    if (active) {
      const { top, bottom, height } = active.getBoundingClientRect();
      const viewport = scroller.getBoundingClientRect();
      const above = top - (viewport.top + 8);
      const below = bottom - (viewport.bottom - 8);
      const offset = above < 0 ? above : Math.max(0, below);
      // Center a distant stop, and keep the surrounding artwork in view for a small adjustment.
      scroller.scrollTop += Math.abs(offset) > viewport.height / 3
        ? top + height / 2 - (viewport.top + viewport.height / 2)
        : offset;
    }
  }, [scopeKey, selected?.id, selectedY, terrain.height]);

  function navigate(index, focus) {
    const target = targets[index];
    if (!target) return;
    select(target.id);
    if (focus) scroll.current.querySelectorAll(".sq-journey-stop")[index]?.focus({ preventScroll: true });
  }

  function onNavigate(event, index) {
    const destinations = {
      ArrowDown: index - 1, ArrowLeft: index - 1,
      ArrowUp: index + 1, ArrowRight: index + 1,
      Home: 0, End: targets.length - 1,
    };
    if (!Object.hasOwn(destinations, event.key) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    navigate(destinations[event.key], true);
  }

  return <section className="sq-journey" aria-labelledby={heading} ref={region}>
    <div className="sq-journey-hero">
      <header className="sq-journey-header">
        <div className="sq-journey-heading">
          <h2 id={heading}><Mountain size={20} aria-hidden="true" />Project journey</h2>
          {viewControls}
          {current}
        </div>
      </header>

      {targets.length > 1 && <span id={instructions} className="sq-journey-instructions">Scroll to explore the mountain. With a landmark selected, use Up to climb or Down to descend. Home jumps to the first landmark and End jumps to the last landmark.</span>}
      <div className="sq-journey-scroll" ref={scroll}>
        <div className="sq-journey-chart" role="group" aria-label="Delivery targets"
          aria-describedby={targets.length > 1 ? instructions : undefined} style={{ "--sq-map-height": `${terrain.height}px` }}>
          {points.length > 0 && <MountainLandscape {...{ terrain, states, width }} />}
          {points.map((point, index) => <JourneyStop key={point.item.id} {...{ point, width, selected, select, today }}
            onNavigate={event => onNavigate(event, index)} />)}
          {!points.length && <div className="sq-journey-blank">
            <CalendarDays size={20} aria-hidden="true" />
            <h3>{emptyTitle}</h3>
            <span>{emptyHint}</span>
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
            aria-label="Previous journey stop"><ChevronDown size={18} aria-hidden="true" /></button>
          <span aria-live="polite">{selectionIndex + 1} / {targets.length}</span>
          <button type="button" onClick={() => navigate(selectionIndex + 1)} aria-disabled={selectionIndex === targets.length - 1}
            aria-label="Next journey stop"><ChevronUp size={18} aria-hidden="true" /></button>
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
