import React, { useId, useState } from "react";
import { ArrowUpRight, Bug, CheckCircle2, ClipboardCheck, FlaskConical, Inbox, List, Search, SlidersHorizontal } from "lucide-react";
import { Select } from "./WorkEditor.jsx";
import WorkTable from "./WorkTable.jsx";
import { bugStatuses, disciplines, itemLabel, priorities, severity } from "./workModel.js";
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

const emptyFilters = { status: "", priority: "", severity: "", assignee: "", readiness: "", archived: false, discipline: "", tag: "" };
const priorityOrder = Object.keys(priorities);
const evidenceActions = { review: "Review handoff", in_qa: "Verification", done: "Verification history" };

function blockersFor(item) {
  return [...new Set([...(item.waitingOn || []), ...(item.revalidationIds || [])])];
}

export default function DefectWorkspace({ model, people, items, qa, edit, selectedId, tableScope }) {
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
  const tags = Object.fromEntries([...new Set(bugs.flatMap(item => item.labels || []))].sort().map(tag => [tag, tag]));
  const counts = Object.fromEntries(queues.map(entry => [entry.id, bugs.filter(item => entry.stages.includes(item.status)).length]));
  const visible = bugs.filter(item => {
    if (!queue.stages.includes(item.status) || (filters.status && item.status !== filters.status) ||
        (filters.severity && item.severity !== filters.severity) || (filters.priority && item.priority !== filters.priority) ||
        (filters.assignee && (item.assigneeId || "unassigned") !== filters.assignee)) return false;
    if ((filters.discipline && (item.discipline || "engineering") !== filters.discipline) ||
        (filters.tag && !item.labels?.includes(filters.tag))) return false;
    const blocked = blockersFor(item).length > 0;
    const ready = !item.archivedAt && (qa ? item.status === "review" && !blocked : item.readyToStart);
    if (filters.readiness === "waiting" && !blocked || filters.readiness === "ready" && !ready) return false;
    return !query || [item.title, item.description, `#${item.number}`, item.reproduction, item.expected, item.actual,
      items.get(item.testingTaskId)?.title, ...(item.labels || [])].some(value => value?.toLowerCase().includes(query));
  }).sort((a, b) => priorityOrder.indexOf(b.priority) - priorityOrder.indexOf(a.priority) || a.number - b.number);

  const extras = [
    { id: "severity", label: "Severity", width: 95, render: item =>
      <span className="wm-defect-severity" data-severity={item.severity}>{severity[item.severity] || "—"}</span> },
    { id: "source", label: "Found in", width: 120, render: item => {
      const source = items.get(item.testingTaskId);
      return source ? <button type="button" className="wm-item-title" onClick={() => edit(source)}>{itemLabel(source)}</button> : "—";
    } },
    { id: "actions", label: "Actions", width: 145, required: true, render: item => {
      const action = evidenceActions[item.status];
      return action ? <button type="button" className="wm-defect-evidence" aria-label={action + " for " + itemLabel(item)}
        onClick={() => edit(item, "verification")}>{action}<ArrowUpRight aria-hidden="true" size={14} /></button> : "—";
    } },
  ];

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
        <Select aria-label="Filter by discipline" placeholder="All disciplines" options={disciplines}
          value={filters.discipline} onChange={event => filter("discipline", event.target.value)} />
        <Select aria-label="Filter by tag" placeholder="All tags" options={tags}
          value={filters.tag} onChange={event => filter("tag", event.target.value)} />
        <label className="wm-check wm-show-archived"><input type="checkbox" checked={filters.archived}
          onChange={event => filter("archived", event.target.checked)} />Archived</label>
        {Boolean(query || filterCount) && <button type="button" className="wm-clear"
          onClick={() => { setSearch(""); setFilters(emptyFilters); }}>Clear filters</button>}
      </div>
    </div>
    <p className="wm-result-count wm-defect-count" role="status">{visible.length} {visible.length === 1 ? "bug" : "bugs"}</p>
    <WorkTable title={queue.title + " defects"} scope={tableScope} {...{ visible, items, people, edit, selectedId, extras }}
      empty={<div className="wm-empty wm-list-empty">
        <strong>{query || filterCount ? "No bugs match your filters" : "No bugs in this queue"}</strong>
        {!query && !filterCount && queue.id === "validation" && <p>Engineering fixes appear here when they are handed to QA.</p>}
      </div>} />
  </section>;
}
