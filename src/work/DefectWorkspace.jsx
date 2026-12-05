import React, { useId, useState } from "react";
import { ArrowUpRight, Bug, CheckCircle2, ClipboardCheck, FlaskConical, Inbox, List, Search, SlidersHorizontal } from "lucide-react";
import { Select } from "./WorkEditor.jsx";
import { TicketPriority, TicketStatus } from "./WorkTickets.jsx";
import { bugStatuses, itemLabel, priorities, severity } from "./workModel.js";
import "./defectWorkspace.css";

const engineeringQueues = [
  { id: "development", title: "Needs development", stages: ["backlog", "ready", "in_progress"], icon: Bug },
  { id: "handoff", title: "With QA", stages: ["review", "in_qa"], icon: ClipboardCheck },
  { id: "all", title: "All bugs", stages: Object.keys(bugStatuses), icon: List },
];

const qaQueues = [
  { id: "validation", title: "Validation queue", stages: ["review", "in_qa"], icon: ClipboardCheck },
  { id: "review", title: "Ready for QA", stages: ["review"], icon: Inbox },
  { id: "in_qa", title: "In QA", stages: ["in_qa"], icon: FlaskConical },
  { id: "done", title: "Closed", stages: ["done"], icon: CheckCircle2 },
];

const emptyFilters = { status: "", priority: "", severity: "", assignee: "", readiness: "", archived: false };
const priorityOrder = Object.keys(priorities);
const evidenceActions = { review: "Review handoff", in_qa: "Verification", done: "Verification history" };

function blockersFor(item) {
  return [...new Set([...(item.waitingOn || []), ...(item.revalidationIds || [])])];
}

function DefectRow({ item, items, people, edit, selected }) {
  const source = items.get(item.testingTaskId);
  const blockers = blockersFor(item);
  const blocker = items.get(blockers[0]);
  const action = evidenceActions[item.status];
  return <li className="wm-defect-row" data-selected={selected}>
    <div className="wm-defect-identity">
      <span className="wm-ticket-id">#{item.number}</span>
      <button className="wm-item-title" type="button" onClick={() => edit(item)}>{item.title}</button>
      {item.archivedAt && <span className="wm-archived">Archived</span>}
      {source && <div className="wm-defect-context">
        <span>Found in</span>
        <button type="button" title={itemLabel(source)} onClick={() => edit(source)}>{itemLabel(source)}</button>
      </div>}
      {blockers.length > 0 && <div className="wm-defect-context wm-defect-context--waiting">
        <span>{item.revalidationIds?.length ? "Revalidation required" : "Waiting on"}</span>
        {blocker ? <button type="button" title={itemLabel(blocker)} onClick={() => edit(blocker)}>#{blocker.number} {blocker.title}</button>
          : <span>{blockers.length} {blockers.length === 1 ? "prerequisite" : "prerequisites"}</span>}
        {blocker && blockers.length > 1 && <span>+{blockers.length - 1}</span>}
      </div>}
    </div>
    <dl className="wm-defect-meta">
      <div><dt>Status</dt><dd><TicketStatus item={item} /></dd></div>
      <div><dt>Severity</dt><dd className="wm-defect-severity" data-severity={item.severity}>{severity[item.severity] || "—"}</dd></div>
      <div><dt>Priority</dt><dd><TicketPriority item={item} /></dd></div>
      <div><dt>Assignee</dt><dd>{people[item.assigneeId] || "Unassigned"}</dd></div>
    </dl>
    {action && <button type="button" className="wm-defect-evidence" aria-label={action + " for " + itemLabel(item)}
      onClick={() => edit(item, "verification")}>{action}<ArrowUpRight aria-hidden="true" size={14} /></button>}
  </li>;
}

export default function DefectWorkspace({ model, people, items, qa, edit, selectedId }) {
  const queues = qa ? qaQueues : engineeringQueues;
  const [queueId, setQueueId] = useState(queues[0].id);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(emptyFilters);
  const [showFilters, setShowFilters] = useState(false);
  const filtersId = useId();
  const queue = queues.find(entry => entry.id === queueId);
  const query = search.trim().toLowerCase();
  const filterCount = Object.values(filters).filter(Boolean).length;
  const bugs = model.items.filter(item => item.type === "bug" && (filters.archived || !item.archivedAt));
  const counts = Object.fromEntries(queues.map(entry => [entry.id, bugs.filter(item => entry.stages.includes(item.status)).length]));
  const visible = bugs.filter(item => {
    if (!queue.stages.includes(item.status) || (filters.status && item.status !== filters.status) ||
        (filters.severity && item.severity !== filters.severity) || (filters.priority && item.priority !== filters.priority) ||
        (filters.assignee && (item.assigneeId || "unassigned") !== filters.assignee)) return false;
    const blocked = blockersFor(item).length > 0;
    const ready = !item.archivedAt && (qa ? item.status === "review" && !blocked : item.readyToStart);
    if (filters.readiness === "waiting" && !blocked || filters.readiness === "ready" && !ready) return false;
    return !query || [item.title, item.description, `#${item.number}`, item.reproduction, item.expected, item.actual,
      items.get(item.testingTaskId)?.title, ...(item.labels || [])].some(value => value?.toLowerCase().includes(query));
  }).sort((a, b) => priorityOrder.indexOf(b.priority) - priorityOrder.indexOf(a.priority) || a.number - b.number);

  function filter(key, value) {
    setFilters(previous => ({ ...previous, [key]: value }));
  }

  return <section className="wm-defects" aria-label={qa ? "Bug validations" : "Engineering bugs"}>
    <div className="wm-defect-queues" role="group" aria-label={qa ? "Validation stages" : "Defect queues"}>
      {queues.map(entry => {
        const Icon = entry.icon;
        return <button key={entry.id} type="button" aria-pressed={entry.id === queueId} onClick={() => {
          setQueueId(entry.id);
          filter("status", "");
        }}><Icon aria-hidden="true" size={17} /><span>{entry.title}</span><strong>{counts[entry.id]}</strong></button>;
      })}
    </div>
    <div className="wm-filters wm-defect-filters">
      <label className="wm-search"><Search aria-hidden="true" size={15} /><input type="search" placeholder="Search defect reports…"
        aria-label="Search work" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <button type="button" className="wm-defect-filter-trigger" aria-expanded={showFilters} aria-controls={filtersId}
        onClick={() => setShowFilters(previous => !previous)}><SlidersHorizontal size={15} aria-hidden="true" />Filters{filterCount > 0 && " (" + filterCount + ")"}</button>
      <div className="wm-defect-filter-options" id={filtersId} hidden={!showFilters}>
        {!qa && <Select aria-label="Filter by bug status" placeholder="All queue statuses"
          options={Object.fromEntries(queue.stages.map(status => [status, bugStatuses[status]]))}
          value={filters.status} onChange={event => filter("status", event.target.value)} />}
        <Select aria-label="Filter by severity" placeholder="All severities" options={severity}
          value={filters.severity} onChange={event => filter("severity", event.target.value)} />
        <Select aria-label="Filter by priority" placeholder="All priorities" options={priorities}
          value={filters.priority} onChange={event => filter("priority", event.target.value)} />
        <Select aria-label="Filter by assignee" placeholder="All assignees" options={{ unassigned: "Unassigned", ...people }}
          value={filters.assignee} onChange={event => filter("assignee", event.target.value)} />
        <Select aria-label="Filter by readiness" placeholder="All readiness" options={{ ready: qa ? "Ready to validate" : "Ready to start", waiting: "Waiting on prerequisites" }}
          value={filters.readiness} onChange={event => filter("readiness", event.target.value)} />
        <label className="wm-check wm-show-archived"><input type="checkbox" checked={filters.archived}
          onChange={event => filter("archived", event.target.checked)} />Archived</label>
        {Boolean(query || filterCount) && <button type="button" className="wm-clear"
          onClick={() => { setSearch(""); setFilters(emptyFilters); }}>Clear filters</button>}
      </div>
    </div>
    <p className="wm-result-count wm-defect-count" role="status">{visible.length} {visible.length === 1 ? "bug" : "bugs"}</p>
    {visible.length > 0 ? <ul className="wm-list wm-defect-results" aria-label={queue.title + " defects"}>
      {visible.map(item => <DefectRow key={item.id} {...{ item, items, people, edit }} selected={selectedId === item.id} />)}
    </ul> : <div className="wm-empty wm-list-empty">
      <strong>{query || filterCount ? "No bugs match your filters" : "No bugs in this queue"}</strong>
      {!query && !filterCount && queue.id === "validation" && <p>Engineering fixes appear here when they are handed to QA.</p>}
    </div>}
  </section>;
}
