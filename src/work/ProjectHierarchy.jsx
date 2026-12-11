import React, { useId, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GitBranch, Plus } from "lucide-react";
import { Select } from "./WorkEditor.jsx";
import { TicketStatus, TicketType } from "./WorkTickets.jsx";
import { disciplines, hasUnmetPrerequisites, isBlocked, isReadyToStart, isRecordedAudit, itemLabel, planningTypes, priorities, types, workTreeGroups } from "./workModel.js";
import WorkTable from "./WorkTable.jsx";
import { compareWorkTickets, workComparator } from "./workQuery.js";
import "./ProjectHierarchy.css";
import { releaseStates, targetComplete } from "./workModel.js";

const priorityOrder = Object.keys(priorities).reverse();
const childTypes = { release: "milestone", milestone: "objective", objective: "task", task: "subtask", bug: "subtask" };
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });

function ancestors(item, items) {
  const parents = [];
  const seen = new Set([item.id]);
  for (let parent = items.get(item.parentId); parent && !seen.has(parent.id); parent = items.get(parent.parentId)) {
    seen.add(parent.id);
    parents.push(parent);
  }
  return parents;
}

function DueDate({ date }) {
  return <time dateTime={date}>{dateFormat.format(new Date(date + "T00:00:00Z"))}</time>;
}

function TicketLink({ item, edit, detail, className = "wm-structure-link" }) {
  return <button type="button" className={className} aria-label={detail ? `${detail} ${itemLabel(item)}` : undefined}
    title={itemLabel(item)} onClick={() => edit(item)}>
    <span className="wm-structure-key">#{item.number}</span> <span>{item.title}</span>
  </button>;
}

function TicketIdentity({ item, edit, children }) {
  return <div className="wm-structure-identity">
    <TicketLink {...{ item, edit }} className="wm-structure-title" />
    <div className="wm-structure-meta"><TicketType item={item} />{children}</div>
  </div>;
}

function DependencyState({ item, items, edit, showsStatus }) {
  let label;
  if (item.archivedAt) label = "Archived";
  else if (item.complete) label = "Verified complete";
  else if (isRecordedAudit(item)) label = "Recorded audit";
  else if (item.revalidationIds?.length) label = "Revalidation required";
  else if (item.status === "blocked") label = "Blocked";
  else if (item.waitingOn.length) label = "Waiting on prerequisites";
  else if (item.status === "done" && item.type !== "bug") label = "Historical Done";
  else if (isReadyToStart(item)) label = "Ready to start";
  if (!label) return null;

  const blocked = isBlocked(item) && !item.archivedAt;
  const ids = !item.archivedAt && hasUnmetPrerequisites(item) ? [...new Set([...item.waitingOn, ...(item.revalidationIds || [])])] : [];
  const dependencies = ids.map(id => items.get(id)).filter(Boolean);
  const showLabel = !showsStatus || label !== "Blocked";
  if (!showLabel && !ids.length) return null;
  return <div className="wm-structure-readiness" data-tone={blocked ? "blocked" : item.complete || isReadyToStart(item) ? "ready" : undefined}>
    {showLabel && <span>{label}</span>}
    {ids.length > 0 && <ul className="wm-structure-prerequisites" aria-label="Blocking prerequisites">
      {dependencies.slice(0, 2).map(dependency => <li key={dependency.id}>
        <TicketLink item={dependency} edit={edit} detail="Open prerequisite" />
      </li>)}
      {dependencies.length > 2 && <li><button type="button" className="wm-structure-link" onClick={() => edit(item)}
        aria-label={`Open ${itemLabel(item)} for all prerequisites`}>+{dependencies.length - 2} more</button></li>}
      {dependencies.length < ids.length && <li>Some prerequisite tickets are unavailable.</li>}
    </ul>}
  </div>;
}

function BacklogScope({ item, items, edit }) {
  const parents = ancestors(item, items);
  const parent = parents[0];
  const delivery = parents.find(entry => entry.type === "release" || entry.type === "milestone");
  if (!parent) return <span className="wm-structure-muted">Unscoped</span>;
  return <div className="wm-queue-scope">
    <div><GitBranch size={13} aria-hidden="true" /><TicketLink item={parent} edit={edit} detail="Open parent" /></div>
    {delivery && parent !== delivery && <div><span>{types[delivery.type]}</span><TicketLink item={delivery} edit={edit} detail={`Open ${types[delivery.type].toLowerCase()}`} /></div>}
  </div>;
}

function compareDueDates(a, b) {
  return (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || compareWorkTickets(a, b);
}

function PriorityBacklog({ visible, items, people = {}, edit, publicPreview, canEdit, change, busy, filtered, moveRank, rankFiltered, tableScope, selectedId, sort, renderSelection, selectionContext }) {
  const byPriority = new Map();
  for (const item of visible) {
    if (!byPriority.has(item.priority)) byPriority.set(item.priority, []);
    byPriority.get(item.priority).push(item);
  }
  const ready = visible.filter(isReadyToStart).length;
  const blocked = visible.filter(item => !item.archivedAt && isBlocked(item)).length;
  const groups = priorityOrder.filter(priority => byPriority.has(priority)).map(priority => ({
    title: priorities[priority] + " priority", priority,
    rows: byPriority.get(priority).sort((a, b) => (a.backlogRank ?? Infinity) - (b.backlogRank ?? Infinity) || compareDueDates(a, b)),
  }));
  const extras = [
    { id: "scope", label: "Scope", width: 142, render: item => <BacklogScope {...{ item, items, edit }} /> },
    ...(!publicPreview ? [
      { id: "due", label: "Due date", width: 104, hidden: !visible.some(item => item.dueDate), render: item => item.dueDate ? <DueDate date={item.dueDate} /> : "—" },
    ] : []),
    ...(!publicPreview && (visible.some(item => canEdit?.(item)) || (moveRank && !rankFiltered)) ? [{
      id: "actions", label: "Actions", width: 185, required: true,
      render: (item, index, entries) => <div className="wm-queue-priority">
        {canEdit?.(item) && <Select options={priorities} aria-label={`Priority for ${item.title}`} value={item.priority}
          disabled={busy} onChange={event => change(item, { priority: event.target.value })} />}
        {moveRank && !rankFiltered && entries.length > 1 && <div className="wm-queue-rank">
          {[["up", <ArrowUp size={16} aria-hidden="true" />, index === 0],
            ["down", <ArrowDown size={16} aria-hidden="true" />, index === entries.length - 1]].map(([direction, icon, edge]) =>
            <button type="button" key={direction} aria-disabled={edge || busy}
              aria-label={`Move ${itemLabel(item)} ${direction} in ${priorities[item.priority]} priority`}
              onClick={() => { if (!edge && !busy) void moveRank(item, direction); }}>
              {icon}
            </button>)}
        </div>}
      </div>,
    }] : []),
  ];
  return <div className="wm-structure wm-queue"><WorkTable title="Priority backlog" scope={tableScope || "public-backlog"}
    {...{ groups: sort ? undefined : groups, visible: sort ? [...visible].sort(workComparator(sort)) : undefined, items, people, edit, extras, selectedId, publicPreview, renderSelection, selectionContext }} backlog
    empty={<p className="wm-empty">{filtered ? "No outstanding work matches these filters." : "No outstanding work."}</p>}>
    <header className="wm-structure-head">
      <h2>Outstanding work <span>{visible.length}</span></h2>
      {!publicPreview && visible.length > 0 && <div className="wm-queue-counts">
        <span><i data-tone="ready" aria-hidden="true" />{ready} ready to start</span>
        <span><i data-tone="blocked" aria-hidden="true" />{blocked} blocked</span>
      </div>}
    </header>
    {moveRank && rankFiltered && <p className="wm-empty" role="status">Clear filters other than priority to change backlog order.</p>}
  </WorkTable></div>;
}

function hierarchyGroups(visible, all, items) {
  const included = new Set();
  for (const item of visible) {
    for (let current = item; current && !included.has(current.id); current = items.get(current.parentId)) included.add(current.id);
  }

  return workTreeGroups(all.filter(item => included.has(item.id)));
}

function readTreePreferences(key) {
  try {
    const saved = key ? JSON.parse(localStorage.getItem(key)) : null;
    return {
      density: saved?.density === "compact" ? "compact" : "comfortable",
      collapseCompleted: saved?.collapseCompleted === true,
      overrides: Object.fromEntries(Object.entries(saved?.overrides || {}).filter(([, value]) => typeof value === "boolean")),
    };
  } catch {
    return { density: "comfortable", collapseCompleted: false, overrides: {} };
  }
}

function PlanningTree({ visible, all, items, edit, create, publicPreview, canCreatePlanning, canEdit, canEditScope, filtered, treeStorageKey, linkedId }) {
  const [preferences, setPreferences] = useState(() => readTreePreferences(treeStorageKey));
  const [filteredOverrides, setFilteredOverrides] = useState({});
  const linked = items.get(linkedId);
  const linkedParents = new Set(linked ? ancestors(linked, items).map(parent => parent.id) : []);

  function savePreferences(changes) {
    const next = { ...preferences, ...changes };
    setPreferences(next);
    if (!treeStorageKey) return;
    try {
      localStorage.setItem(treeStorageKey, JSON.stringify(next));
    } catch {
      // Storage may be unavailable. Keep preferences for the current view.
    }
  }

  function setExpansion(overrides) {
    if (filtered) setFilteredOverrides(overrides);
    else savePreferences({ overrides });
  }

  const overrides = filtered ? filteredOverrides : preferences.overrides;
  const id = useId();
  const groups = hierarchyGroups(visible, all, items);
  const activeParents = new Set();
  const blockedCounts = new Map();
  const incompleteBranches = new Set();
  for (const item of all) {
    if (item.archivedAt) continue;
    if (item.parentId) activeParents.add(item.parentId);
    if (!item.complete) {
      for (const parent of ancestors(item, items)) incompleteBranches.add(parent.id);
    }
    if (isBlocked(item)) {
      for (const parent of ancestors(item, items)) blockedCounts.set(parent.id, (blockedCounts.get(parent.id) || 0) + 1);
    }
  }

  function branch(parentId, depth = 0) {
    return <ul className="wm-structure-list" role="list" id={parentId ? id + parentId : undefined} data-deep={depth > 6}>
      {(groups.get(parentId) || []).map(item => {
        const children = groups.has(item.id);
        const autoClosed = !filtered && preferences.collapseCompleted && item.complete && !incompleteBranches.has(item.id);
        const open = linkedParents.has(item.id) || (overrides[item.id] ?? !autoClosed);
        const Caret = open ? ChevronDown : ChevronRight;
        const blockedCount = blockedCounts.get(item.id) || 0;
        const preferredChild = childTypes[item.type];
        const childType = !canCreatePlanning && planningTypes.has(preferredChild) ? "task" : preferredChild;
        const canAddChild = create && childType && !item.archivedAt;
        const rollup = activeParents.has(item.id) || planningTypes.has(item.type);
        const showsStatus = !planningTypes.has(item.type) || publicPreview;
        return <li key={item.id}>
          <div className="wm-tree-row" data-type={item.type} data-planning={planningTypes.has(item.type)}
            data-complete={!publicPreview && (item.releaseState || item.type === "milestone" ? targetComplete(item) : Boolean(item.complete))}
            style={{ "--tree-depth": Math.min(depth, 6) }}>
            {children && <button type="button" className="wm-structure-icon wm-tree-toggle" aria-label={(open ? "Collapse " : "Expand ") + item.title}
              aria-expanded={open} aria-controls={open ? id + item.id : undefined} onClick={() => setExpansion({ ...overrides, [item.id]: !open })}><Caret size={15} aria-hidden="true" /></button>}
            <TicketIdentity {...{ item, edit }}>
              {!publicPreview && !planningTypes.has(item.type) && <span>{disciplines[item.discipline] || disciplines.engineering}</span>}
              {depth > 6 && <TicketLink item={items.get(parentId)} edit={edit} detail="Open parent" />}
              {item.releaseVersion && <span>{item.releaseVersion}{item.releaseCodename ? ` · ${item.releaseCodename}` : ""}</span>}
              {canEdit?.(item) && item.roadmapOrder != null && <span>Order {item.roadmapOrder}</span>}
              {item.dueDate && <span>Due <DueDate date={item.dueDate} /></span>}
              {blockedCount > 0 && <span className="wm-tree-blocked">{blockedCount} blocked {blockedCount === 1 ? "ticket" : "tickets"}</span>}
            </TicketIdentity>
            <div className="wm-tree-state">
              {showsStatus && <TicketStatus item={item} />}
              {!publicPreview && (!item.releaseVersion || item.complete) && <DependencyState {...{ item, items, edit }} showsStatus={showsStatus} />}
              {item.releaseVersion && <div className="wm-structure-readiness">
                <span>{releaseStates[item.releaseState] || (item.releaseReady ? "Ready to deliver" : "Readiness pending")}</span>
                <span>{item.releaseDelivery ? <>Delivered <DueDate date={item.releaseDelivery.at.slice(0, 10)} /></> : "Delivery not recorded"}</span>
              </div>}
              {!publicPreview && item.type === "release" && <button type="button" className="wm-structure-link wm-tree-action"
                aria-label={"Release details for " + itemLabel(item)} onClick={() => edit(item, "release")}>Release details</button>}
              {canEditScope && !item.archivedAt && ["task", "bug"].includes(item.type) && <button type="button" className="wm-structure-link wm-tree-action"
                aria-label={"Edit scope for " + itemLabel(item)} onClick={() => edit(item, "scope")}>Edit scope</button>}
              {canEdit?.(item) && planningTypes.has(item.type) && <button type="button" className="wm-structure-link wm-tree-action"
                aria-label={"Edit plan for " + itemLabel(item)} onClick={() => edit(item, "plan")}>Edit plan</button>}
            </div>
            {rollup && <div className="wm-tree-rollup">
              {item.progress?.total ? <>
                <progress aria-label={item.title + " progress"} max={item.progress.total} value={item.progress.done} />
                <span>{item.progress.done} / {item.progress.total} {publicPreview ? "marked done" : "complete"}</span>
              </> : <span>No scoped work</span>}
            </div>}
            {canAddChild && <button type="button" className="wm-structure-icon wm-tree-add"
              aria-label={`Add child to ${item.title}`} title={`Add ${types[childType].toLowerCase()}`}
              onClick={() => create({ parentId: item.id, type: childType })}><Plus size={15} aria-hidden="true" /></button>}
          </div>
          {children && open && branch(item.id, depth + 1)}
        </li>;
      })}
    </ul>;
  }

  const expandable = [...groups.keys()].filter(Boolean);
  function setAllOpen(open) {
    setExpansion(Object.fromEntries(expandable.map(itemId => [itemId, open])));
  }

  return <section className="wm-structure wm-tree" aria-label="Work tree" data-density={preferences.density}>
    <header className="wm-structure-head">
      <h2>Project hierarchy <span>{visible.length}</span></h2>
      <div className="wm-actions">
        {expandable.length > 0 && <>
          <button type="button" onClick={() => setAllOpen(true)}>Expand all</button>
          <button type="button" onClick={() => setAllOpen(false)}>Collapse all</button>
        </>}
        {canCreatePlanning && create && <>
          <button type="button" onClick={() => create({ type: "release" })}>Add release</button>
          <button type="button" onClick={() => create({ type: "milestone" })}>Add milestone</button>
          <button type="button" onClick={() => create({ type: "objective" })}>Add objective</button>
        </>}
      </div>
    </header>
    {!publicPreview && <div className="wm-tree-preferences">
      <label>Row density <select value={preferences.density} onChange={event => savePreferences({ density: event.target.value })}>
        <option value="comfortable">Comfortable</option>
        <option value="compact">Compact</option>
      </select></label>
      <label><input type="checkbox" checked={preferences.collapseCompleted}
        onChange={event => savePreferences({
          collapseCompleted: event.target.checked,
          overrides: Object.fromEntries(Object.entries(preferences.overrides).filter(([, open]) => !open)),
        })} /> Collapse completed branches</label>
    </div>}
    {groups.size ? branch(null) : <p className="wm-empty">{filtered ? "No work items match these filters." : "Your project hierarchy is empty."}</p>}
  </section>;
}

export function ProjectHierarchy({ variant, ...props }) {
  return variant === "backlog" ? <PriorityBacklog {...props} /> : <PlanningTree key={props.treeStorageKey} {...props} />;
}
