import React from "react";
import { ArrowDown, ArrowUp, Bug, CheckSquare2, ChevronsUp, CircleDot, Equal, GitBranch, Layers, MoreHorizontal, Package, Flag } from "lucide-react";
import { Select } from "./WorkEditor.jsx";
import { bugStatuses, isBlocked, planningTypes, priorities, statuses, types } from "./workModel.js";

const typeIcons = {
  bug: Bug, task: CheckSquare2, subtask: GitBranch, objective: Layers,
  release: Package, milestone: Flag,
};

const priorityIcons = { p5: ArrowDown, p4: ArrowDown, critical: ChevronsUp, high: ArrowUp, medium: Equal, low: ArrowDown };

export function TicketType({ item }) {
  const Icon = typeIcons[item.type] || CircleDot;
  return <span className="wm-ticket-type" data-type={item.type}><Icon size={14} aria-hidden="true" />{types[item.type]}</span>;
}

export function TicketPriority({ item }) {
  const Icon = priorityIcons[item.priority] || Equal;
  return <span className="wm-priority" data-priority={item.priority}><Icon size={14} aria-hidden="true" />{priorities[item.priority]}</span>;
}

function AssignedTo({ name, compact = false }) {
  const initials = name?.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase();
  if (compact) return <span className="wm-avatar" title={name || "Unassigned"} aria-label={name || "Unassigned"} role="img">{initials || "–"}</span>;
  return <span className="wm-assignee"><span className="wm-avatar" aria-hidden="true">{initials || "–"}</span><span>{name || "Unassigned"}</span></span>;
}

export function TicketStatus({ item }) {
  const status = item.complete && planningTypes.has(item.type) ? "done" : item.status;
  const label = (item.type === "bug" ? bugStatuses : statuses)[status] || bugStatuses[status];
  return <span className="wm-ticket-status" data-status={status}><i aria-hidden="true" />{label}</span>;
}

function TicketReadiness({ item, items, compact }) {
  if (item.complete) return compact ? null : <span className="wm-ready">Verified complete</span>;
  const blockers = [...new Set([...(item.revalidationIds || []), ...item.waitingOn])];
  const names = blockers.map(id => items.get(id)?.title || "#" + id).join(", ");
  if (item.revalidationIds?.length) return <span className="wm-waiting" title={names}>Revalidation required</span>;
  if (item.status === "blocked") return <span className="wm-waiting" title={names || undefined}>Blocked</span>;
  if (blockers.length) return <span className="wm-waiting" title={names}>Waiting on prerequisites</span>;
  if (item.status === "done") return <span className="wm-waiting">Historical Done</span>;
  if (item.readyToStart && !compact) return <span className="wm-ready">{item.status === "ready_for_delivery" ? "Ready for Delivery" : "Ready to start"}</span>;
  return compact ? null : <span className="wm-muted">—</span>;
}

export function TicketCard({ item, people, items, edit, change, canEdit, canAssign, busy, selected, setDragging, publicPreview }) {
  const movable = item.type !== "bug" && canEdit && !(item.automaticCompletion && item.complete);
  const parent = items.get(item.parentId);
  return <article className="wm-card wm-ticket-card" data-selected={selected}
    data-blocked={isBlocked(item)}
    draggable={Boolean(movable && !busy)} onDragStart={event => {
      if (!movable || busy) { event.preventDefault(); return; }
      event.dataTransfer.setData("application/x-squash-item", item.id);
      event.dataTransfer.effectAllowed = "move";
      setDragging(item.id);
    }} onDragEnd={() => setDragging(null)}>
    <div className="wm-card-top">
      <TicketType item={item} />
      <span className="wm-ticket-id" title={movable ? "Drag to move" : undefined}>{movable && <span aria-hidden="true">⠿ </span>}#{item.number}</span>
    </div>
    <button type="button" className="wm-item-title" title={item.title} onClick={() => edit(item)}>{item.title}</button>
    {parent && <span className="wm-parent" title={parent.title}><GitBranch size={12} aria-hidden="true" />#{parent.number} {parent.title}</span>}
    {!publicPreview && <TicketReadiness item={item} items={items} compact />}
    <div className="wm-card-meta">
      <TicketPriority item={item} />
      {item.type === "bug" && <TicketStatus item={item} />}
      {!publicPreview && <AssignedTo name={people[item.assigneeId]} compact />}
    </div>
    {canEdit && <details className="wm-card-menu">
      <summary aria-label={"Ticket actions for " + item.title} title="Ticket actions"><MoreHorizontal size={16} aria-hidden="true" /></summary>
      <div className="wm-card-edits">
        <Select options={priorities} disabled={busy} aria-label={"Priority for " + item.title}
          value={item.priority} onChange={event => change(item, { priority: event.target.value })} />
        {canAssign && <Select options={people} disabled={busy} placeholder="Unassigned" aria-label={"Assignee for " + item.title}
          value={item.assigneeId || ""} onChange={event => change(item, { assigneeId: event.target.value || null })} />}
        {movable && <Select className="wm-card-status" disabled={busy} options={statuses} aria-label={"Move " + item.title}
          value={item.complete ? "done" : item.status} onChange={event => change(item, { status: event.target.value })} />}
      </div>
    </details>}
  </article>;
}

export function TicketList({ visible, items, people, edit, selectedId, title, filtered, publicPreview }) {
  return <section className="wm-list" aria-label={title}>
    {visible.length ? <div className="wm-table-scroll" tabIndex={0} role="region" aria-label={title + " table"}>
      <table className="wm-table">
        <thead><tr>{["Ticket", "Title", "Type", "Priority", "Status", ...(publicPreview ? [] : ["Assignee", "Readiness"]), "Parent"].map(label =>
          <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{visible.map(item => {
          const parent = items.get(item.parentId);
          return <tr key={item.id} data-selected={item.id === selectedId}>
            <td><span className="wm-ticket-id">#{item.number}</span></td>
            <td className="wm-table-title"><button type="button" className="wm-item-title" onClick={() => edit(item)}>{item.title}</button></td>
            <td><TicketType item={item} /></td>
            <td><TicketPriority item={item} /></td>
            <td><TicketStatus item={item} /></td>
            {!publicPreview && <><td><AssignedTo name={people[item.assigneeId]} /></td>
              <td><TicketReadiness item={item} items={items} /></td></>}
            <td>{parent ? <span className="wm-table-parent" title={parent.title}><span className="wm-ticket-id">#{parent.number}</span> {parent.title}</span> : <span className="wm-muted">—</span>}</td>
          </tr>;
        })}</tbody>
      </table>
    </div> : <div className="wm-empty wm-list-empty">
      <strong>{filtered ? "No tickets match your filters" : "No tickets in this view"}</strong>
      <p>{filtered ? "Clear a filter or try a different search." : "Tickets will appear here when they enter this workspace."}</p>
    </div>}
  </section>;
}
