import React, { useId, useState } from "react";
import { ArrowUpRight, Bug, CheckCircle2, ClipboardCheck, FlaskConical, Inbox, List, Search, SlidersHorizontal } from "lucide-react";
import { Select } from "./WorkEditor.jsx";
import WorkTable from "./WorkTable.jsx";
import { bugStatuses, bugTriageStages, disciplines, itemLabel, priorities, severity } from "./workModel.js";
import { matchesWorkFilters, readWorkQuery, workComparator, workSorts } from "./workQuery.js";
import "./defectWorkspace.css";

const engineeringQueues = [
  { id: "development", title: "Needs development", stages: ["backlog", "ready", "in_progress"], icon: Bug },
  { id: "triage", title: "Triage", stages: bugTriageStages, icon: Inbox },
  { id: "handoff", title: "With QA", stages: ["review", "in_qa"], icon: ClipboardCheck },
  { id: "all", title: "All bugs", stages: Object.keys(bugStatuses), icon: List },
];

const qaQueues = [
  { id: "validation", title: "Validation queue", stages: ["review", "in_qa"], icon: ClipboardCheck },
  { id: "review", title: "Ready for QA", stages: ["review"], icon: Inbox },
  { id: "in_qa", title: "In QA", stages: ["in_qa"], icon: FlaskConical },
  { id: "done", title: "Closed", stages: ["done"], icon: CheckCircle2 },
];

const evidenceActions = { review: "Review handoff", in_qa: "Verification", done: "Verification history" };

function blockersFor(item) {
  return [...new Set([...(item.waitingOn || []), ...(item.revalidationIds || [])])];
}

export default function DefectWorkspace({ model, people, items, qa, edit, selectedId, tableScope, renderSelection, selectionContext, filters, changeFilter, applyFilters, savedQueries, tags, creativeOptions }) {
  const queues = qa ? qaQueues : engineeringQueues;
  const { search, sort, showArchived } = filters;
  const [showFilters, setShowFilters] = useState(false);
  const filtersId = useId();
  const queue = queues.find(entry => entry.id === filters.queue) || queues[0];
  const query = search.trim().toLowerCase();
  const filterCount = [filters.status, filters.severity, filters.priority, filters.assignee, filters.readiness, filters.discipline, filters.creativeDiscipline, filters.tag, showArchived].filter(Boolean).length;
  const bugs = model.items.filter(item => item.type === "bug" && (showArchived || !item.archivedAt));
  const counts = Object.fromEntries(queues.map(entry => [entry.id, bugs.filter(item => entry.stages.includes(item.status)).length]));
  const activeFilters = { ...filters, itemType: "", status: qa ? "" : filters.status };
  const visible = bugs.filter(item =>
    queue.stages.includes(item.status) &&
    (!activeFilters.status || item.status === activeFilters.status) &&
    (!filters.severity || item.severity === filters.severity) &&
    matchesWorkFilters(item, activeFilters, {
      ready: qa ? item => !item.archivedAt && item.status === "review" && blockersFor(item).length === 0 : undefined,
      searchFields: [item.reproduction, item.expected, item.actual, items.get(item.testingTaskId)?.title, items.get(item.parentId)?.title],
    })).sort(workComparator(sort));

  const extras = [
    { id: "severity", label: "Severity", width: 95, render: item =>
      <span className="wm-defect-severity" data-severity={item.severity}>{severity[item.severity] || "—"}</span> },
    { id: "source", label: "Found in", width: 120, render: item => {
      const source = items.get(item.testingTaskId);
      return source ? <button type="button" className="wm-item-title" onClick={() => edit(source)}>{itemLabel(source)}</button> : "—";
    } },
    { id: "actions", label: "Actions", width: 145, required: true, render: item => {
      const triage = !qa && !["review", "in_qa"].includes(item.status);
      const action = triage ? "Open triage" : evidenceActions[item.status];
      return action ? <button type="button" className="wm-defect-evidence" aria-label={action + " for " + itemLabel(item)}
        onClick={() => edit(item, triage ? "triage" : "verification")}>{action}<ArrowUpRight aria-hidden="true" size={14} /></button> : "—";
    } },
  ];

  const filter = changeFilter;

  return <section className="wm-defects" aria-label={qa ? "Bug validations" : "Engineering bugs"}>
    <div className="wm-defect-queues" role="group" aria-label={qa ? "Validation stages" : "Defect queues"}>
      {queues.map(entry => {
        const Icon = entry.icon;
        return <button key={entry.id} type="button" aria-pressed={entry.id === queue.id} onClick={() => applyFilters({ ...filters, queue: entry.id, status: "" })}><Icon aria-hidden="true" size={17} /><span>{entry.title}</span><strong>{counts[entry.id]}</strong></button>;
      })}
    </div>
    <div className="wm-filters wm-defect-filters">
      <label className="wm-search"><Search aria-hidden="true" size={15} /><input type="search" placeholder="Search defect reports…"
        aria-label="Search work" maxLength={200} value={search} onChange={event => filter("search", event.target.value)} /></label>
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
        <Select aria-label="Filter by creative discipline" placeholder="All creative disciplines" options={creativeOptions}
          value={filters.creativeDiscipline} onChange={event => filter("creativeDiscipline", event.target.value)} />
        <Select aria-label="Sort work" placeholder="Default order" options={workSorts}
          value={sort} onChange={event => filter("sort", event.target.value)} />
        <label className="wm-check wm-show-archived"><input type="checkbox" checked={showArchived}
          onChange={event => filter("showArchived", event.target.checked)} />Archived</label>
        {Boolean(query || filterCount || sort || filters.queue) && <button type="button" className="wm-clear"
          onClick={() => applyFilters(readWorkQuery())}>Clear filters</button>}
        {savedQueries}
      </div>
    </div>
    <p className="wm-result-count wm-defect-count" role="status">{visible.length} {visible.length === 1 ? "bug" : "bugs"}</p>
    <WorkTable title={queue.title + " defects"} scope={tableScope} {...{ visible, items, people, edit, selectedId, extras, renderSelection }}
      selectionContext={JSON.stringify([selectionContext, queue.id])}
      empty={<div className="wm-empty wm-list-empty">
        <strong>{query || filterCount ? "No bugs match your filters" : "No bugs in this queue"}</strong>
        {!query && !filterCount && queue.id === "validation" && <p>Engineering fixes appear here when they are handed to QA.</p>}
      </div>} />
  </section>;
}
