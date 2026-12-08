import React, { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, CircleAlert, Flag, Mountain, Package } from "lucide-react";
import { hasOpenMilestoneCriteria, isBlocked, targetComplete } from "./workModel.js";

const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const pageSize = 6;
const trailHeights = [179, 139, 160, 97, 122, 66];

function dateValue(date) {
  return new Date(date + "T00:00:00Z");
}

function targetTone(item, details, today) {
  if (targetComplete(item)) return "done";
  if (hasOpenMilestoneCriteria(item) || isBlocked(item) || details.get(item.id).blocked.length) return "blocked";
  if (item.dueDate && item.dueDate < today) return "overdue";
  return "planned";
}

function trailPath(from, to) {
  const mid = (from.x + to.x) / 2;
  return `M${from.x} ${from.y} C${mid} ${from.y - 18},${mid + 10} ${to.y + 18},${to.x} ${to.y}`;
}

function MountainScene({ points }) {
  const id = useId();
  const sections = points.map((point, index) => {
    const from = points[index - 1] || { x: point.x - 74, y: point.y + 13 };
    return {
      key: point.item.id, path: trailPath(from, point), active: point.current,
      complete: targetComplete(point.item), ratio: point.ratio,
    };
  });

  return <svg className="sq-journey-scene" viewBox="0 0 1000 260" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id={id + "far"} x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox">
        <stop stopColor="#776154" stopOpacity=".48" /><stop offset="1" stopColor="#2d2526" stopOpacity=".36" />
      </linearGradient>
      <linearGradient id={id + "mid"} x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox">
        <stop stopColor="#57453d" /><stop offset="1" stopColor="#231f20" />
      </linearGradient>
      <linearGradient id={id + "front"} x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox">
        <stop stopColor="#3e3330" /><stop offset="1" stopColor="#201b1b" />
      </linearGradient>
      <radialGradient id={id + "sun"} cx=".64" cy=".29" r=".54">
        <stop stopColor="#b9613f" stopOpacity=".42" /><stop offset="1" stopColor="#663c35" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={id + "route"}>
        <stop stopColor="#c47a55" /><stop offset=".64" stopColor="#ffc291" /><stop offset="1" stopColor="#ff9b5f" />
      </linearGradient>
    </defs>
    <rect width="1000" height="260" fill={`url(#${id}sun)`} />
    <g fill="none" stroke="#edb99c" strokeOpacity=".18" strokeWidth=".8">
      <circle cx="683" cy="89" r="43" /><circle cx="683" cy="89" r="54" strokeDasharray="1 5" />
      <path d="M536 89h98m99 0h96M683 28v9m0 105v9" />
    </g>
    <path d="M0 191 70 134 109 144 158 118 213 132 271 117 317 134 380 106 425 143 470 115 528 122 566 88 606 117 664 64 703 94 740 122 774 95 818 116 872 62 914 83 964 40 1000 61V260H0Z"
      fill={`url(#${id}far)`} stroke="#9d7967" strokeOpacity=".28" />
    <path d="M271 117 309 150 318 134m62-28 21 48 24-11 16 19m125-74 20 47 20-18m58-53 12 38 27-8 20 46m149-78 11 43 31-22 15 21m35-64 5 37 31-16"
      fill="none" stroke="#cf9a7d" strokeOpacity=".23" />
    <path d="M0 184 60 199 111 166 141 174 226 129 269 133 306 167 358 154 418 180 459 162 498 170 552 135 593 149 660 105 704 146 755 107 785 112 841 78 878 106 929 78 960 97 1000 80V260H0Z"
      fill={`url(#${id}mid)`} stroke="#a6745b" strokeOpacity=".35" />
    <path d="M226 129 237 166 269 133l37 34 24 24m222-56 11 29 30-15 26 32m41-76 16 37 28 4 22 24m115-92 8 32 29-4m51-28 12 30 19-11 10 32"
      fill="none" stroke="#cb8b6c" strokeOpacity=".21" />
    <path d="M0 221 58 218 119 202 170 211 223 184 260 186 321 207 384 186 426 210 483 188 529 192 581 165 626 180 666 169 705 178 755 148 798 159 840 130 892 145 936 125 1000 130V260H0Z"
      fill={`url(#${id}front)`} stroke="#b7826a" strokeOpacity=".23" />
    <g fill="none" stroke="#c68d70" strokeOpacity=".13" strokeWidth=".85">
      <path d="M0 232q73-21 126-13t103-8 96-2 104 5 119-14 113-5 114-21 130-18 95-12" />
      <path d="M0 240q73-21 126-13t103-8 96-2 104 5 119-14 113-5 114-21 130-18 95-12" />
      <path d="M0 249q73-21 126-13t103-8 96-2 104 5 119-14 113-5 114-21 130-18 95-12" />
      <path d="M0 258q73-21 126-13t103-8 96-2 104 5 119-14 113-5 114-21 130-18 95-12" />
    </g>
    <g fill="none" strokeLinecap="round">
      {sections.map(({ key, path, active, complete, ratio }) => <g key={key}>
        {active && <path d={path} className="sq-journey-path-active" vectorEffect="non-scaling-stroke" />}
        {!active && !complete && <path d={path} className="sq-journey-path-future" vectorEffect="non-scaling-stroke" />}
        {(complete || ratio > 0) && <path d={path} pathLength="1" className="sq-journey-path-complete"
          stroke={`url(#${id}route)`} strokeDasharray={complete ? undefined : `${ratio} 1`} vectorEffect="non-scaling-stroke" />}
      </g>)}
    </g>
  </svg>;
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

function JourneyStop({ point, selected, select, latest, targetDetails, today }) {
  const { x, y, item, current } = point;
  const date = item.dueDate;
  const tone = targetTone(item, targetDetails, today);
  const state = tone === "done" ? item.releaseVersion ? "Delivered" : "Complete" : current ? "Current" : "Upcoming";
  const MainIcon = item.type === "milestone" ? Flag : Package;
  const Icon = tone === "done" ? Check : tone === "blocked" || tone === "overdue" ? CircleAlert : MainIcon;
  const { done, total } = item.progress;
  const description = [item.title, date ? fullDate.format(dateValue(date)) : "no due date", state,
    tone === "blocked" && (hasOpenMilestoneCriteria(item) ? "required criteria pending" : "has blockers"), tone === "overdue" && "overdue",
    item.releaseVersion && !targetComplete(item) && (item.releaseReady ? "ready to deliver" : "readiness pending"),
    total ? `${done} of ${total} work units verified` : "no tracked work"].filter(Boolean).join(", ");
  return <button type="button" className="sq-journey-stop" data-state={tone} data-current={current} data-latest={latest}
    style={{ "--stop-x": x / 10 + "%", "--stop-y": y / 2.6 + "%" }} aria-label={description} aria-pressed={item.id === selected?.id}
    aria-controls="squash-journey-detail" title={description} onClick={() => select(item.id)}>
    <span className="sq-journey-point"><Icon size={14} aria-hidden="true" /></span>
    <span className="sq-journey-stop-label"><strong>{item.title}</strong>
      {date ? <time dateTime={date}>{shortDate.format(dateValue(date))}</time> : <small>No due date</small>}
      <small>{state}{total > 0 && ` · ${done}/${total} verified`}</small>
    </span>
  </button>;
}

export default function ProjectJourney({ targets, targetDetails, currentIds, today, selected, select, progress, empty, onWorkTree, current, detail }) {
  const heading = useId();
  const region = useRef(null);
  const scroll = useRef(null);
  useVisibleMotion(region);
  const selectionIndex = targets.findIndex(item => item.id === selected?.id);
  const selectionPage = Math.max(0, Math.floor(selectionIndex / pageSize));
  const pages = Math.ceil(targets.length / pageSize);
  const [requested, setRequested] = useState(null);
  const page = requested && requested.selectedId === selected?.id ? Math.max(0, Math.min(requested.page, pages - 1)) : selectionPage;
  const pageOffset = page * pageSize;
  const stops = targets.slice(pageOffset, pageOffset + pageSize);
  const points = stops.map((item, index) => ({
    item, x: stops.length === 1 ? 500 : 112 + index * 776 / (stops.length - 1),
    y: stops.length === 1 ? 134 : trailHeights[index], current: currentIds.has(item.id),
    ratio: item.progress.total ? item.progress.done / item.progress.total : 0,
  }));
  const lastDone = targets.findLast(targetComplete);
  const selectionOnPage = selectionIndex >= pageOffset && selectionIndex < pageOffset + pageSize;
  const percent = progress.total ? Math.round(100 * progress.done / progress.total) : 0;

  useEffect(() => {
    const scroller = scroll.current;
    const point = selectionOnPage && scroller.querySelector(".sq-journey-stop[aria-pressed=true]");
    scroller.scrollLeft = point ? point.offsetLeft - scroller.clientWidth / 2 : 0;
  }, [page, selected?.id, selectionOnPage]);

  function changePage(next) {
    setRequested({ selectedId: selected?.id, page: next });
  }

  return <section className="sq-journey" aria-labelledby={heading} ref={region} data-empty={empty}>
    <div className="sq-journey-hero">
      <header className="sq-journey-header">
        <div className="sq-journey-heading">
          <h2 id={heading}><Mountain size={20} aria-hidden="true" />Project journey</h2>
          {current}
        </div>
        <div className="sq-journey-completion">
          <span>Project progress</span>
          <strong>{progress.total ? `${percent}%` : "—"}</strong>
          <div className="sq-journey-meter" role={progress.total ? "progressbar" : undefined} aria-label="Verified project progress"
            aria-valuenow={progress.total ? percent : undefined} aria-valuetext={progress.total ? `${progress.done} of ${progress.total} work units verified` : undefined}>
            <i style={{ "--sq-progress": `${percent}%` }} />
          </div>
          <small>{progress.total ? `${progress.done} / ${progress.total} work units verified` : "No tracked work yet"}</small>
        </div>
      </header>

      <div className="sq-journey-scroll" ref={scroll}>
        <div className="sq-journey-chart" role="group" aria-label="Delivery targets" style={{ "--sq-stops": points.length }}>
          <MountainScene points={points} />
          {points.map(point => <JourneyStop key={point.item.id} {...{ point, selected, select, targetDetails, today }} latest={lastDone?.id === point.item.id} />)}
          {!points.length && <div className="sq-journey-blank">
            <CalendarDays size={20} aria-hidden="true" />
            <h3>{empty ? "No work items yet" : "No delivery targets yet"}</h3>
            <span>{empty ? "Add the first release, milestone, or delivery ticket in Work Tree." : "Add a release or milestone in Work Tree."}</span>
          </div>}
        </div>
      </div>

      <footer className="sq-journey-footer">
        {targets.length > 0 && <div className="sq-journey-key" aria-label="Journey legend">
          <span><i data-mark="done" /> Complete</span>
          <span><i data-mark="current" /> Current</span>
          <span><i data-mark="planned" /> Upcoming</span>
          <span><i data-mark="blocked" /> Blocked or overdue</span>
          <small>Work Tree order</small>
        </div>}
        {pages > 1 && <div className="sq-journey-pages" role="group" aria-label="Journey pages">
          <button type="button" onClick={() => changePage(page - 1)} disabled={page === 0} aria-label="Previous journey page"><ChevronLeft size={17} aria-hidden="true" /></button>
          <span aria-live="polite">{page + 1} / {pages}</span>
          <button type="button" onClick={() => changePage(page + 1)} disabled={page + 1 === pages} aria-label="Next journey page"><ChevronRight size={17} aria-hidden="true" /></button>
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
