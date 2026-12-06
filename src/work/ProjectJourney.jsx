import React, { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, CircleAlert, Flag, Mountain, Package } from "lucide-react";
import { isBlocked, types } from "./workModel.js";

const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const pageSize = 6;
const trailHeights = [179, 139, 160, 97, 122, 66];

function dateValue(date) {
  return new Date(date + "T00:00:00Z");
}

const targetComplete = item => item.releaseVersion ? Boolean(item.releaseDelivery) : item.complete;

function trailGroups(targets) {
  const dated = new Map();
  const unscheduled = [];
  for (const target of targets) {
    if (!target.dueDate) {
      unscheduled.push(target);
      continue;
    }
    if (!dated.has(target.dueDate)) dated.set(target.dueDate, []);
    dated.get(target.dueDate).push(target);
  }
  return { groups: [...dated].map(([date, items]) => ({ date, items })), unscheduled };
}

function targetTone(item, details, today) {
  if (targetComplete(item)) return "done";
  if (isBlocked(item) || details.get(item.id).blocked.length) return "blocked";
  if (item.dueDate && item.dueDate < today) return "overdue";
  return "planned";
}

function trailPath(from, to) {
  const mid = (from.x + to.x) / 2;
  return `M${from.x} ${from.y} C${mid} ${from.y - 18},${mid + 10} ${to.y + 18},${to.x} ${to.y}`;
}

function MountainScene({ points, currentDate }) {
  const id = useId();
  const sections = points.map((point, index) => {
    const from = points[index - 1] || { x: point.x - 74, y: point.y + 13, allDone: point.allDone };
    return {
      date: point.date, path: trailPath(from, point), active: point.date === currentDate,
      complete: point.allDone && from.allDone,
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
      {sections.map(({ date, path, active, complete }) => <g key={date}>
        {(complete || active) && <path d={path} className="sq-journey-path-halo" vectorEffect="non-scaling-stroke" />}
        <path d={path} className={active ? "sq-journey-path-active" : complete ? "sq-journey-path-complete" : "sq-journey-path-future"}
          style={complete || active ? { stroke: `url(#${id}route)` } : undefined} vectorEffect="non-scaling-stroke" />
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

function DatedStop({ stop, selected, select, currentIds, latest, targetDetails, today }) {
  const { x, y, date, items, allDone } = stop;
  const current = items.some(item => currentIds.has(item.id));
  const pressed = items.some(item => item.id === selected?.id);
  const target = items.find(item => currentIds.has(item.id)) || items.find(item => !targetComplete(item)) || items[0];
  const tone = allDone ? "done" : items.map(item => targetTone(item, targetDetails, today))
    .find(value => value === "blocked" || value === "overdue") || "planned";
  const MainIcon = target.type === "milestone" ? Flag : Package;
  const Icon = tone === "done" ? Check : tone === "blocked" || tone === "overdue" ? CircleAlert : MainIcon;
  const label = items.length === 1 ? target.title : `${items.length} delivery targets`;
  const description = [label, fullDate.format(dateValue(date)), allDone && "complete", latest && "latest completed date",
    current && "current or next target", tone === "blocked" && "has blockers", tone === "overdue" && "overdue"].filter(Boolean).join(", ");
  return <button type="button" className="sq-journey-stop" data-state={tone} data-current={current} data-latest={latest}
    style={{ "--stop-x": x / 10 + "%", "--stop-y": y / 2.6 + "%" }} aria-label={description} aria-pressed={pressed}
    aria-controls="squash-journey-detail" title={description} onClick={() => select(target.id)}>
    <span className="sq-journey-point"><Icon size={14} aria-hidden="true" /></span>
    <span className="sq-journey-stop-label"><strong>{label}</strong><time dateTime={date}>{shortDate.format(dateValue(date))}</time></span>
  </button>;
}

export default function ProjectJourney({ targets, targetDetails, currentIds, today, selected, select, progress, empty, onWorkTree, current, detail }) {
  const heading = useId();
  const region = useRef(null);
  const scroll = useRef(null);
  useVisibleMotion(region);
  const { groups, unscheduled } = trailGroups(targets);
  const selectionIndex = groups.findIndex(group => group.date === selected?.dueDate);
  const selectionPage = Math.max(0, Math.floor(selectionIndex / pageSize));
  const pages = Math.ceil(groups.length / pageSize);
  const [requested, setRequested] = useState(null);
  const page = requested && requested.selectedId === selected?.id ? Math.max(0, Math.min(requested.page, pages - 1)) : selectionPage;
  const pageOffset = page * pageSize;
  const stops = groups.slice(pageOffset, pageOffset + pageSize);
  const points = stops.map((stop, index) => ({
    ...stop, x: stops.length === 1 ? 500 : 112 + index * 776 / (stops.length - 1),
    y: stops.length === 1 ? 134 : trailHeights[index], allDone: stop.items.every(targetComplete),
  }));
  const activeDate = groups.find(group => group.items.some(item => currentIds.has(item.id)))?.date;
  const lastDoneGroup = groups.findLast(group => group.items.some(targetComplete));
  const lastDone = lastDoneGroup?.items.find(targetComplete);
  const sameDate = groups[selectionIndex]?.items || [];
  const selectionOnPage = selectionIndex >= pageOffset && selectionIndex < pageOffset + pageSize;
  const percent = progress.total ? Math.round(100 * progress.done / progress.total) : 0;

  useEffect(() => {
    const scroller = scroll.current;
    const point = selectionOnPage && scroller.querySelector(".sq-journey-stop[aria-pressed=true]");
    scroller.scrollLeft = point ? point.offsetLeft - scroller.clientWidth / 2 : 0;
  }, [page, selected?.dueDate, selectionOnPage]);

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
          <div className="sq-journey-meter" role="progressbar" aria-label="Verified project progress"
            aria-valuenow={percent} aria-valuetext={progress.total ? `${progress.done} of ${progress.total} work units verified` : "No tracked work"}>
            <i style={{ "--sq-progress": `${percent}%` }} />
          </div>
          <small>{progress.total ? `${progress.done} / ${progress.total} work units verified` : "No tracked work yet"}</small>
        </div>
      </header>

      <div className="sq-journey-scroll" ref={scroll}>
        <div className="sq-journey-chart" role="group" aria-label="Dated delivery targets" style={{ "--sq-stops": points.length }}>
          <MountainScene {...{ points, currentDate: activeDate }} />
          {points.map(stop => <DatedStop key={stop.date} {...{ stop, selected, select, currentIds, targetDetails, today }} latest={lastDoneGroup?.date === stop.date} />)}
          {!points.length && <div className="sq-journey-blank">
            <CalendarDays size={20} aria-hidden="true" />
            <h3>{empty ? "No work items yet" : targets.length ? "No delivery dates set" : "No delivery targets yet"}</h3>
            <span>{targets.length ? "Choose an unscheduled target below." : empty ? "Add the first release, milestone, or delivery ticket in Work Tree." : "Add a release or milestone in Work Tree."}</span>
          </div>}
        </div>
      </div>

      <footer className="sq-journey-footer">
        {groups.length > 0 && <div className="sq-journey-key" aria-label="Journey legend">
          <span><i data-mark="done" /> Complete</span>
          <span><i data-mark="current" /> Current or next</span>
          <span><i data-mark="planned" /> Planned</span>
          <span><i data-mark="blocked" /> Blocked or overdue</span>
          <small>Ordered by due date</small>
        </div>}
        {pages > 1 && <div className="sq-journey-pages" role="group" aria-label="Journey pages">
          <button type="button" onClick={() => changePage(page - 1)} disabled={page === 0} aria-label="Earlier delivery dates"><ChevronLeft size={17} aria-hidden="true" /></button>
          <span aria-live="polite">{page + 1} / {pages}</span>
          <button type="button" onClick={() => changePage(page + 1)} disabled={page + 1 === pages} aria-label="Later delivery dates"><ChevronRight size={17} aria-hidden="true" /></button>
        </div>}
        <button type="button" className="sq-overview-action" onClick={onWorkTree}>Open work tree <ArrowRight size={15} aria-hidden="true" /></button>
      </footer>
    </div>

    {(lastDone || unscheduled.length > 0 || sameDate.length > 1) && <div className="sq-journey-options">
      {lastDone && <div className="sq-journey-last"><Check size={15} aria-hidden="true" />
        <span>Latest completed by due date</span>
        <button type="button" onClick={() => select(lastDone.id)} aria-controls="squash-journey-detail">{lastDone.title}</button>
      </div>}
      {sameDate.length > 1 && <label><span>Targets due <time dateTime={selected.dueDate}>{shortDate.format(dateValue(selected.dueDate))}</time></span>
        <select aria-label="Targets sharing this due date" value={selected.id} onChange={event => select(event.target.value)}>
          {sameDate.map(item => <option key={item.id} value={item.id}>{types[item.type]} · {item.title}</option>)}
        </select>
      </label>}
      {unscheduled.length > 0 && <label><span>Unscheduled targets</span>
        <select aria-label="Unscheduled targets" value={selected?.dueDate ? "" : selected?.id || ""} onChange={event => select(event.target.value)}>
          <option value="">Choose a target ({unscheduled.length})</option>
          {unscheduled.map(item => <option key={item.id} value={item.id}>{types[item.type]} · {item.title}</option>)}
        </select>
      </label>}
    </div>}
    {detail}
  </section>;
}
