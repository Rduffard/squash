import { useEffect, useState } from "react";
import { ChevronRight, Columns3, List, LockKeyhole, Search } from "lucide-react";
import { useParams, useSearchParams } from "react-router-dom";
import { PublicHeader, PublicSignature } from "../components/PublicEntry/PublicFrame.jsx";
import Kanban from "./Kanban.jsx";
import ProjectExplorer from "./ProjectExplorer.jsx";
import { ProjectHierarchy } from "./ProjectHierarchy.jsx";
import { ProjectOverview } from "./ProjectPlanning.jsx";
import { Select, WorkDialog } from "./WorkEditor.jsx";
import WorkspaceLayout from "./WorkspaceLayout.jsx";
import { TicketList, TicketPriority, TicketStatus, TicketType } from "./WorkTickets.jsx";
import { bugStatuses, bugsForQA, isBacklogItem, itemLabel, planningTypes, priorities, statuses, types } from "./workModel.js";
import { isScheduleView, labels } from "./workspaceViews.js";
import "./work.css";
import "./publicProject.css";

const apiBase = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";
const preferenceScope = "public-explorer";
const engineeringBugStatuses = new Set(["backlog", "ready", "in_progress"]);

function publishedModel(demo) {
  const byId = new Map();
  for (const { number, title, type, status, priority, parentNumber, discipline } of demo) {
    const knownStatuses = type === "bug" ? bugStatuses : statuses;
    if (!Number.isSafeInteger(number) || number < 1 || typeof title !== "string" ||
      !Object.hasOwn(types, type) || !Object.hasOwn(knownStatuses, status) || !Object.hasOwn(priorities, priority)) continue;
    const id = String(number);
    byId.set(id, { id, number, title, type, status, priority, parentNumber,
      discipline: discipline === "qa" ? "qa" : "engineering", complete: status === "done", waitingOn: [] });
  }

  const items = [...byId.values()].map(({ parentNumber, ...item }) => ({
    ...item,
    parentId: byId.has(String(parentNumber)) ? String(parentNumber) : null,
    progress: { done: 0, total: 0 },
  }));
  const byNumber = new Map(items.map(item => [item.id, item]));
  let done = 0;
  for (const item of items) {
    if (item.complete) done++;
    const seen = new Set();
    for (let ancestor = item; ancestor && !seen.has(ancestor.id); ancestor = byNumber.get(ancestor.parentId)) {
      seen.add(ancestor.id);
      ancestor.progress.total++;
      if (item.complete) ancestor.progress.done++;
    }
  }
  return { items, progress: { done, total: items.length } };
}

function matchesView(item, view) {
  switch (view) {
    case "engineering-work":
      return item.type === "bug" ? engineeringBugStatuses.has(item.status) :
        !planningTypes.has(item.type) && item.discipline === "engineering";
    case "bugs":
      return item.type === "bug";
    case "qa-work":
      return item.type === "bug" ? bugsForQA.has(item.status) :
        !planningTypes.has(item.type) && item.discipline === "qa";
    case "qa-bugs":
      return item.type === "bug" && bugsForQA.has(item.status);
    case "backlog":
      return isBacklogItem(item);
    default:
      return true;
  }
}

function PublishedTicket({ item, items, onClose, open }) {
  const parent = items.get(item.parentId);
  const children = [...items.values()].filter(entry => entry.parentId === item.id);
  function openRelated(event, related) {
    event.currentTarget.closest("dialog")?.querySelector("header button")?.focus();
    open(related);
  }
  return <WorkDialog title={"Work item #" + item.number} subtitle={item.title} onClose={onClose} drawer>
    <div className="sq-published-ticket">
      <dl>
        <div><dt>Type</dt><dd><TicketType item={item} /></dd></div>
        <div><dt>Status</dt><dd><TicketStatus item={item} /></dd></div>
        <div><dt>Priority</dt><dd><TicketPriority item={item} /></dd></div>
      </dl>
      {(parent || children.length > 0) && <section className="sq-published-relations">
        <h3>Published relationships</h3>
        {parent && <div><h4>Parent</h4><button type="button" className="wm-plan-link" onClick={event => openRelated(event, parent)}>{itemLabel(parent)}</button></div>}
        {children.length > 0 && <div><h4>Children</h4><ul>{children.map(child => <li key={child.id}>
          <button type="button" className="wm-plan-link" onClick={event => openRelated(event, child)}>{itemLabel(child)}</button>
        </li>)}</ul></div>}
      </section>}
    </div>
  </WorkDialog>;
}

function PublishedWorkspace({ project, model }) {
  const [query, setQuery] = useSearchParams();
  const [search, setSearch] = useState("");
  const [priority, setPriority] = useState("");
  const requestedView = query.get("view");
  const view = Object.hasOwn(labels, requestedView) && requestedView !== "management" && !isScheduleView(requestedView)
    ? requestedView : "overview";
  const format = query.get("format") === "list" ? "list" : "board";
  const items = new Map(model.items.map(item => [item.id, item]));
  const selection = items.get(query.get("item"));
  const term = search.trim().toLowerCase();
  const filtered = Boolean(term || priority);
  const work = view === "engineering-work" || view === "qa-work";
  const board = work && format === "board";
  const list = work || view === "bugs" || view === "qa-bugs";
  const qa = view.startsWith("qa-");
  const overview = view === "overview";
  const visible = model.items.filter(item => matchesView(item, view) &&
    (!term || itemLabel(item).toLowerCase().includes(term)) && (!priority || item.priority === priority));

  function changeView(next) {
    setQuery(previous => {
      const updated = new URLSearchParams(previous);
      updated.set("view", next);
      updated.delete("item");
      return updated;
    }, { preventScrollReset: true });
    window.scrollTo(0, 0);
  }

  function changeFormat(next) {
    setQuery(previous => {
      const updated = new URLSearchParams(previous);
      if (next === "list") updated.set("format", next);
      else updated.delete("format");
      return updated;
    }, { preventScrollReset: true });
  }

  function select(item) {
    setQuery(previous => {
      const updated = new URLSearchParams(previous);
      if (item) updated.set("item", item.id);
      else updated.delete("item");
      return updated;
    }, { replace: true, preventScrollReset: true });
  }

  return <WorkspaceLayout mainLabel="Public demonstration work" preferenceScope={preferenceScope} workspaceLabel="Workspace explorer"
    navigation={onNavigate => <>
      <div className="sq-public-context"><LockKeyhole size={13} aria-hidden="true" />Read-only snapshot</div>
      <ProjectExplorer view={view} setView={changeView} onNavigate={onNavigate} preferenceScope={preferenceScope} publicSnapshot />
    </>}>
    <div className="wm sq-public-workspace">
      {overview ? <ProjectOverview {...{ project, model }} edit={select} navigate={changeView} /> : <>
        <header className="wm-page-head">
          <div>
            <p className="wm-breadcrumb"><span>{project.name}</span><ChevronRight size={13} aria-hidden="true" />{labels[view].group}</p>
            <h1>{labels[view].label}</h1>
            {view === "qa-work" && <p className="sq-public-qa-note">Explore testing assignments and defects ready for QA.</p>}
          </div>
        </header>
        <div className="wm-summary">
          <div className="wm-summary-views">
            {work && <div className="wm-view-switch" role="group" aria-label="Work presentation">
              <button type="button" aria-pressed={board} onClick={() => changeFormat("board")}><Columns3 size={15} aria-hidden="true" />Board</button>
              <button type="button" aria-pressed={!board} onClick={() => changeFormat("list")}><List size={15} aria-hidden="true" />List</button>
            </div>}
            <span className="wm-result-count" role="status">{visible.length} {visible.length === 1 ? "ticket" : "tickets"}</span>
          </div>
        </div>
        <div className="wm-filters">
          <label className="wm-search"><Search aria-hidden="true" size={15} /><input type="search" placeholder="Search work…"
            aria-label="Search work" value={search} onChange={event => setSearch(event.target.value)} /></label>
          <Select placeholder="All priorities" options={priorities} aria-label="Filter by priority" value={priority}
            onChange={event => setPriority(event.target.value)} />
          {filtered && <button className="wm-clear" type="button" onClick={() => { setSearch(""); setPriority(""); }}>Clear filters</button>}
        </div>
        {board ? <Kanban key={view} {...{ items, visible, qa, filtered }} edit={select} selectedId={selection?.id} publicPreview /> :
          list ? <TicketList {...{ items, visible, filtered }} edit={select} selectedId={selection?.id}
            title={view === "qa-bugs" ? "Bug validations" : "Tickets"} publicPreview /> :
            <ProjectHierarchy key={view} variant={view} {...{ items, visible, filtered }} all={model.items} edit={select} publicPreview />}
      </>}
      {query.has("item") && !selection && <p role="status">This ticket is unavailable in the published snapshot.</p>}
      {selection && <PublishedTicket item={selection} items={items} onClose={() => select(null)} open={select} />}
    </div>
  </WorkspaceLayout>;
}

function PublicSnapshot({ projectId }) {
  const [view, setView] = useState(null);
  useEffect(() => {
    const abort = new AbortController();
    fetch(apiBase + "/squash/projects/" + encodeURIComponent(projectId) + "/public", {
      signal: abort.signal, credentials: "omit", cache: "no-store",
    }).then(async response => {
      if (!response.ok) throw new Error("Project unavailable");
      const { name, summary, demo } = await response.json();
      if (typeof name !== "string") throw new Error("Project unavailable");
      const project = { name, description: typeof summary === "string" ? summary : "" };
      const model = publishedModel(Array.isArray(demo) ? demo : []);
      if (!abort.signal.aborted) setView({ project, model });
    }).catch(() => {
      if (!abort.signal.aborted) setView({ project: null });
    });
    return () => abort.abort();
  }, [projectId]);

  return view?.project ? <PublishedWorkspace project={view.project} model={view.model} /> :
    <main className="sq-public-project-state">
      {view ? <h1>Project unavailable</h1> : <p role="status">Loading project…</p>}
    </main>;
}

export default function PublicProject() {
  const { projectId } = useParams();
  return <div className="sq-public-page sq-public-project">
    <PublicHeader />
    <PublicSnapshot key={projectId} projectId={projectId} />
    <PublicSignature />
  </div>;
}
