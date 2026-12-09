import React, { useId, useRef, useState } from "react";
import { useWorkspacePreference } from "../hooks/useWorkspacePreference.js";
import { TicketPriority, TicketStatus, TicketType } from "./WorkTickets.jsx";
import { disciplines, isReadyToStart, isRecordedAudit, itemLabel } from "./workModel.js";

const minimumWidth = 72;
const maximumWidth = 480;
const emptyCell = <span className="wm-muted">—</span>;

function dependencyIds(item) {
  return [...new Set([...(item.prerequisiteIds || []), ...(item.waitingOn || []), ...(item.revalidationIds || [])])];
}

function relatedTicket(item, edit, label) {
  if (!item) return emptyCell;
  return <button type="button" className="wm-item-title" aria-label={label && label + " " + itemLabel(item)}
    onClick={() => edit(item)}>{itemLabel(item)}</button>;
}

export default function WorkTable({ title, visible, groups, items, people = {}, edit, selectedId, scope,
  extras = [], backlog, publicPreview, empty, selectable = !publicPreview, renderSelection, selectionContext, children }) {
  const [preferences, setPreferences] = useWorkspacePreference("columns", {}, scope);
  const [dependencyId, setDependencyId] = useState(null);
  const dialog = useRef(null);
  const dialogTitle = useId();
  const rows = groups ? groups.flatMap(group => group.rows) : visible;
  const selectionScope = JSON.stringify([selectionContext, rows.map(item => item.id).sort()]);
  const [selection, setSelection] = useState({ scope: selectionScope, ids: [] });
  if (selection.scope !== selectionScope) setSelection({ scope: selectionScope, ids: [] });
  const selected = new Set(selection.scope === selectionScope ? selection.ids : []);

  function toggleSelection(id, checked) {
    if (checked) selected.add(id);
    else selected.delete(id);
    const ids = [...selected];
    setSelection({ scope: selectionScope, ids });
  }

  function readiness(item) {
    const ids = dependencyIds(item);
    const label = item.complete ? "Verified complete" : isRecordedAudit(item) ? "Recorded audit" :
      item.revalidationIds?.length ? "Revalidation required" : item.status === "blocked" ? "Blocked" :
      item.waitingOn?.length ? "Waiting on prerequisites" : item.status === "done" && item.type !== "bug" ? "Historical Done" :
      isReadyToStart(item) ? "Ready to start" : "Dependencies";
    if (!ids.length) return label === "Dependencies" ? emptyCell : label;
    return <button type="button" className="wm-item-title" aria-label={label + " for " + itemLabel(item)}
      onClick={() => { setDependencyId(item.id); dialog.current.showModal(); }}>{label} ({ids.length})</button>;
  }

  const columns = [
    { id: "ticket", label: "Ticket", width: 72, required: true, render: item => <span className="wm-ticket-id">#{item.number}</span> },
    { id: "title", label: "Title", width: 200, required: true, render: item => <>
      <button type="button" className="wm-item-title" aria-label={backlog ? itemLabel(item) : undefined}
        onClick={() => edit(item)}>{item.title}</button>
      {item.archivedAt && <span className="wm-archived">Archived</span>}
    </> },
    { id: "status", label: "Status", width: 112, required: true, render: item => <TicketStatus item={item} /> },
    { id: "type", label: "Type", width: 95, hidden: backlog || extras.some(column => column.id === "severity"), render: item => <TicketType item={item} /> },
    { id: "priority", label: "Priority", width: 88, render: item => <TicketPriority item={item} /> },
    ...(!publicPreview ? [
      { id: "assignee", label: "Assignee", width: 105, render: item => people[item.assigneeId] || "Unassigned" },
      { id: "discipline", label: "Discipline", width: 96, hidden: !backlog, render: item => disciplines[item.discipline] || disciplines.engineering },
      { id: "tags", label: "Tags", width: 128, hidden: true, render: item => item.labels?.join(", ") || emptyCell },
      { id: "readiness", label: "Readiness", width: 135, required: true, render: readiness },
    ] : []),
    { id: "parent", label: "Parent", width: 145, hidden: extras.some(column => column.id === "scope" || column.id === "source"),
      render: item => relatedTicket(items.get(item.parentId), edit, "Open parent") },
    ...extras,
  ];
  const shown = column => column.required || (preferences[column.id]?.shown ?? !column.hidden);
  const width = column => {
    const value = preferences[column.id]?.width;
    return Number.isFinite(value) ? Math.max(minimumWidth, Math.min(maximumWidth, value)) : column.width;
  };
  const active = columns.filter(shown);
  const tableWidth = active.reduce((sum, column) => sum + width(column), selectable ? 44 : 0);
  const current = items.get(dependencyId);

  function update(column, changes) {
    setPreferences(previous => ({ ...previous, [column.id]: { ...previous[column.id], ...changes } }));
  }

  function renderTable(entries, name) {
    return <div className="wm-list wm-table-scroll" tabIndex={0} role="region" aria-label={name + " table"}>
      <table className="wm-table wm-shared-table" aria-label={name} style={{ minWidth: tableWidth }}>
        <colgroup>
          {selectable && <col style={{ width: 44 }} />}
          {active.map(column => <col key={column.id} style={{ width: width(column) }} />)}
        </colgroup>
        <thead><tr>
          {selectable && <th scope="col"><span className="wm-table-sr-only">Selection</span></th>}
          {active.map(column => <th key={column.id} scope="col" className={"wm-table-cell-" + column.id}>{column.label}</th>)}
        </tr></thead>
        <tbody>{entries.map((item, index) => <tr key={item.id} data-selected={item.id === selectedId} data-ticket-id={item.id}>
          {selectable && <td><input type="checkbox" checked={selected.has(item.id)} aria-label={"Select " + itemLabel(item)}
            onChange={event => toggleSelection(item.id, event.target.checked)} /></td>}
          {active.map(column => <td key={column.id} className={"wm-table-cell-" + column.id}>{column.render(item, index, entries)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>;
  }

  return <section className="wm-work-table" aria-label={title}>
    {children}
    {rows.length > 0 && <div className="wm-table-tools">
      <details>
        <summary>Table fields and widths</summary>
        <div className="wm-table-fields">
          {columns.map(column => <div key={column.id}>
            {column.required ? <span>{column.label}</span> : <label><input type="checkbox" checked={shown(column)}
              onChange={event => update(column, { shown: event.target.checked })} /> {column.label}</label>}
            {shown(column) && <input type="range" aria-label={column.label + " column width"} min={minimumWidth} max={maximumWidth}
              step={1} value={width(column)} onChange={event => update(column, { width: Number(event.target.value) })} />}
          </div>)}
          <button type="button" onClick={() => setPreferences({})}>Reset fields and widths</button>
        </div>
      </details>
      {selectable && <span role="status">{selected.size > 0 ? selected.size + " selected in this view" : ""}</span>}
      {selectable && selected.size > 0 && <button type="button" onClick={() => setSelection({ scope: selectionScope, ids: [] })}>Clear selection</button>}
    </div>}
    {selectable && renderSelection?.(rows.filter(item => selected.has(item.id)))}
    {rows.length === 0 ? empty : groups ? groups.map(group => <section key={group.title} className="wm-queue-group" aria-label={group.title}>
      <h3 data-priority={group.priority}>{group.title} <span>{group.rows.length}</span></h3>
      {renderTable(group.rows, group.title)}
    </section>) : renderTable(rows, title)}
    {!publicPreview && <dialog ref={dialog} className="wm-table-dependencies" aria-labelledby={dialogTitle} onClose={() => setDependencyId(null)}>
      <h2 id={dialogTitle}>{current ? "Dependencies for " + itemLabel(current) : "Dependencies"}</h2>
      {current && <ul>{dependencyIds(current).map(id => {
        const target = items.get(id);
        const status = current.revalidationIds?.includes(id) ? "Revalidation required" : current.waitingOn?.includes(id) ? "Waiting on prerequisite" : "Prerequisite";
        return <li key={id}>{status} {target ? <button type="button" className="wm-item-title" aria-label={"Open prerequisite " + itemLabel(target)}
          onClick={event => { event.currentTarget.closest("dialog").close(); edit(target); }}>{itemLabel(target)}</button> : "· Ticket unavailable"}</li>;
      })}</ul>}
      <form method="dialog"><button type="submit">Close</button></form>
    </dialog>}
  </section>;
}
