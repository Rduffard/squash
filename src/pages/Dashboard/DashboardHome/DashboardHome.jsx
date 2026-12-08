import { useId, useState } from "react";
import { ArrowRight, CalendarDays, CircleAlert, ClipboardCheck, CodeXml, History, ListTodo } from "lucide-react";
import { Link } from "react-router-dom";
import ProjectIcon from "../../../work/ProjectIcon.jsx";
import { bugsForQA, bugStatuses, canEditTicket, hasUnmetPrerequisites, isBlocked, isReadyToStart, isRecordedAudit, priorities, statuses, types } from "../../../work/workModel.js";
import { projectPath, ticketPath, ticketWorkspace } from "../../../work/workspaceViews.js";
import "./DashboardHome.css";

const pageSize = 5;
const priorityRank = Object.keys(priorities);
const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const activityFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function statusOf(item) {
  return item.complete && item.type !== "bug" ? "Complete" : (item.type === "bug" ? bugStatuses : statuses)[item.status];
}

function isOutstanding(item) {
  return !item.complete && !isRecordedAudit(item) && !(item.type === "bug" && ["done", "rejected"].includes(item.status));
}

function blockedState(item) {
  if (isBlocked(item)) return "Blocked";
  if (item.revalidationIds?.length) return "Revalidation required";
  return item.waitingOn?.length ? "Waiting on prerequisites" : "";
}

function comparePriority(a, b) {
  return priorityRank.indexOf(b.item.priority) - priorityRank.indexOf(a.item.priority) ||
    (a.item.dueDate || "9999").localeCompare(b.item.dueDate || "9999");
}

function DashboardPanel({ title, icon, children }) {
  const heading = useId();
  const Icon = icon;
  return <section className="dashboard__panel" aria-labelledby={heading}>
    <header className="dashboard__panel-header">
      <h2 id={heading}><Icon size={16} aria-hidden="true" />{title}</h2>
    </header>
    {children}
  </section>;
}

function DashboardList({ entries, render, empty, label, className = "dashboard__list" }) {
  const [expanded, setExpanded] = useState(false);
  const list = useId();
  if (!entries.length) return <p className="dashboard__blank">{empty}</p>;
  return <>
    <ul className={className} id={list}>
      {(expanded ? entries : entries.slice(0, pageSize)).map(render)}
    </ul>
    {entries.length > pageSize && <button type="button" className="dashboard__show-all" aria-controls={list}
      aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? "Show fewer" : "Show all " + entries.length}<span className="sq-sr-only"> {label}</span>
    </button>}
  </>;
}

function WorkspaceCard({ project, graph, pending }) {
  const progress = graph?.progress;
  return <li className="dashboard__workspace-card">
    <Link className="dashboard__workspace" to={projectPath(project)} aria-label={project.name + " — open workspace"}>
      <span className="dashboard__workspace-header">
        <span className="dashboard__workspace-icon"><ProjectIcon project={project} size={18} /></span>
        <span className="dashboard__workspace-action">Open workspace <ArrowRight size={15} aria-hidden="true" /></span>
      </span>
      <span className="dashboard__workspace-name">
        <strong>{project.name}</strong>
        {project.description && <small>{project.description}</small>}
      </span>
      {progress?.total ? <span className="dashboard__project-progress">
        <progress aria-label={project.name + " completion"} value={progress.done} max={progress.total} />
        <small>{progress.done} / {progress.total} verified</small>
      </span> : <small>{progress ? "No tracked work" : pending ? "Loading progress…" : "Progress unavailable"}</small>}
    </Link>
    <div className="dashboard__workspace-shortcuts">
      <Link to={projectPath(project, "engineering-work")} aria-label={"Engineering workspace for " + project.name}>
        <CodeXml size={15} aria-hidden="true" />Engineering work
      </Link>
      <Link to={projectPath(project, "qa-work")} aria-label={"QA workspace for " + project.name}>
        <ClipboardCheck size={15} aria-hidden="true" />QA work
      </Link>
    </div>
  </li>;
}

function WorkRow({ entry: { item, project }, badge, tone, time }) {
  return <li>
    <Link className="dashboard__work-row" to={ticketPath(project, item.number)}
      state={{ workspace: projectPath(project, ticketWorkspace(item)) }}>
      <div>
        <div className="dashboard__work-title"><span>#{item.number}</span><strong>{item.title}</strong></div>
        <small>{project.name} · {types[item.type]}</small>
      </div>
      <div className="dashboard__row-detail" data-tone={tone}>
        {badge && <span>{badge}</span>}
        {time}
      </div>
    </Link>
  </li>;
}

function WorkDeadline({ due }) {
  return <time dateTime={due}>{dayFormat.format(new Date(due + "T00:00:00Z"))}</time>;
}

const keyFor = ({ project, item }) => project._id + ":" + item.id;

export function MyWork({ projects, graphs, actorId, loading, refreshing, loadError, accessChanged }) {
  const active = projects.filter(project => !project.archivedAt);
  const loaded = active.filter(project => graphs[project._id]);
  const visible = loaded.flatMap(project => {
    const graph = graphs[project._id];
    const actor = graph.actorId || actorId;
    const role = project.role || graph.role;
    return graph.items.filter(item => !item.archivedAt && isOutstanding(item)).map(item => ({
      item, project, role,
      assigned: Boolean(actor && item.assigneeId === actor),
      editable: canEditTicket({ role, actorId: actor }, item),
    }));
  });
  const assigned = visible.filter(entry => entry.assigned).sort(comparePriority);
  const canStart = ({ item, editable, role }) => editable && (item.type !== "bug" || role !== "qa");
  const ready = assigned.filter(entry => canStart(entry) && isReadyToStart(entry.item));
  const corrections = assigned.filter(entry => canStart(entry) && entry.item.type === "bug" &&
    ["ready", "in_progress"].includes(entry.item.status));
  const awaitsValidation = ({ item, role }) => ["owner", "qa"].includes(role) && item.type === "bug" && bugsForQA.has(item.status);
  const validations = visible.filter(awaitsValidation).sort(comparePriority);
  const related = visible.filter(entry => entry.assigned || awaitsValidation(entry));
  const blocked = related.filter(({ item }) => isBlocked(item)).sort(comparePriority);
  const waiting = related.filter(({ item }) => !isBlocked(item) && hasUnmetPrerequisites(item)).sort(comparePriority);
  const deadlines = related.filter(({ item }) => item.dueDate)
    .sort((a, b) => a.item.dueDate.localeCompare(b.item.dueDate) || comparePriority(a, b));
  const today = new Intl.DateTimeFormat("sv-SE").format(new Date());
  const dueNow = deadlines.filter(({ item }) => item.dueDate <= today).length;
  const [showAttention, setShowAttention] = useState(false);
  const attentionId = useId();
  const needsAttention = related.filter(({ item }) => blockedState(item) || item.dueDate && item.dueDate <= today);
  const pending = loading || refreshing;
  const missing = loaded.length !== active.length;
  const emptyStatus = pending ? "Loading project work…" : missing ? "Some project work is unavailable." : "";

  function list(title, icon, entries, empty, badge = item => blockedState(item) || statusOf(item)) {
    return <DashboardPanel title={title} icon={icon}>
      <DashboardList label={title.toLowerCase()} entries={entries} empty={emptyStatus || empty}
        render={entry => <WorkRow key={keyFor(entry)} entry={entry} badge={badge(entry.item)}
          tone={blockedState(entry.item) || entry.item.dueDate && entry.item.dueDate < today ? "attention" : undefined}
          time={entry.item.dueDate && <WorkDeadline due={entry.item.dueDate} />} />} />
    </DashboardPanel>;
  }

  return <section className="dashboard">
    <header className="dashboard__page-header">
      <h1>My Work</h1>
      <button type="button" className="dashboard__action" aria-expanded={showAttention} aria-controls={attentionId}
        onClick={() => setShowAttention(value => !value)}>
        <CircleAlert size={16} aria-hidden="true" /> Notifications{needsAttention.length > 0 && " (" + needsAttention.length + ")"}
      </button>
    </header>
    <div id={attentionId} hidden={!showAttention}>
      <DashboardPanel title="Needs attention" icon={CircleAlert}>
        <p role="status">{blocked.length} blocked · {dueNow} due today or overdue</p>
        <DashboardList entries={needsAttention} empty="No urgent work notifications." label="work notifications"
          render={entry => <WorkRow key={keyFor(entry)} entry={entry} tone="attention"
            badge={blockedState(entry.item) || (entry.item.dueDate < today ? "Overdue" : "Due today")}
            time={entry.item.dueDate && <WorkDeadline due={entry.item.dueDate} />} />} />
      </DashboardPanel>
    </div>
    {loadError && <p className="dashboard__error" role="status">{loadError}</p>}
    {accessChanged && <p className="dashboard__coverage" role="status">One or more projects are no longer available in My Work.</p>}
    {loading && !projects.length ? <p className="dashboard__blank" role="status">Loading your projects…</p> :
      !projects.length && !loadError ? <section className="dashboard__panel dashboard__empty">
        <h2>No projects yet</h2>
        <Link className="dashboard__action" to="/projects">Open project directory <ArrowRight size={15} aria-hidden="true" /></Link>
      </section> : projects.length > 0 && <div className="dashboard__columns">
        {list("Assigned to you", ListTodo, assigned, "No outstanding tickets are assigned to you.")}
        {list("Ready to start", ListTodo, ready, "No assigned tickets are ready to start.", () => "Ready to start")}
        {list("Bug corrections", CodeXml, corrections, "No bug corrections are assigned to you.")}
        {list("Bug validations", ClipboardCheck, validations, "No bugs are awaiting validation in projects where you can perform QA.")}
        {list("Blocked tickets", CircleAlert, blocked, "No relevant tickets are blocked.")}
        {list("Waiting on prerequisites", ListTodo, waiting, "No outstanding prerequisites.")}
        {list("Deadlines", CalendarDays, deadlines, "No deadlines on your outstanding work.", item => item.dueDate < today ? "Overdue" : "Due")}
      </div>}
  </section>;
}

export default function DashboardHome({ projects = [], graphs = {}, actorId, loading, refreshing, loadError }) {
  const workspacesHeading = useId();
  const active = projects.filter(project => !project.archivedAt);
  const loaded = active.filter(project => graphs[project._id]);
  const missing = active.length - loaded.length;
  const allWork = loaded.flatMap(project => graphs[project._id].items
    .filter(item => !item.archivedAt)
    .map(item => ({ item, project, assignee: graphs[project._id].actorId || actorId })));
  const outstanding = allWork.filter(({ item }) => isOutstanding(item));
  const assigned = outstanding.filter(({ item, assignee }) => item.assigneeId && item.assigneeId === assignee).sort(comparePriority);
  const blockers = outstanding.filter(({ item }) => isBlocked(item)).sort(comparePriority);
  const deadlines = outstanding.filter(({ item }) => item.dueDate || item.type === "milestone")
    .sort((a, b) => (a.item.dueDate || "9999").localeCompare(b.item.dueDate || "9999"));
  const activity = allWork.map(entry => ({
    ...entry, timestamp: Date.parse(entry.item.updatedAt || entry.item.createdAt),
  })).filter(entry => Number.isFinite(entry.timestamp)).sort((a, b) => b.timestamp - a.timestamp);
  const progress = loaded.reduce((counts, project) => {
    const value = graphs[project._id].progress;
    return { done: counts.done + value.done, total: counts.total + value.total };
  }, { done: 0, total: 0 });
  const today = new Intl.DateTimeFormat("sv-SE").format(new Date());
  const emptyStatus = loading || refreshing ? "Waiting for project work…" : missing ? "Work summaries are incomplete." : "";

  return <section className="dashboard">
    <header className="dashboard__page-header">
      <h1>Dashboard</h1>
    </header>

    {loadError && <p className="dashboard__error" role="status">{loadError}</p>}
    {loading && !projects.length ? <p className="dashboard__blank" role="status">Loading your projects…</p> :
      !projects.length && !loadError ? <section className="dashboard__panel dashboard__empty">
        <h2>No projects yet</h2>
        <Link className="dashboard__action" to="/projects">Open project directory <ArrowRight size={15} aria-hidden="true" /></Link>
      </section> : <>
        <section className="dashboard__workspaces" aria-labelledby={workspacesHeading}>
          <header className="dashboard__section-header">
            <h2 id={workspacesHeading}>Project workspaces</h2>
            <Link className="dashboard__action" to="/projects">Project directory <ArrowRight size={15} aria-hidden="true" /></Link>
          </header>
          <DashboardList label="active projects" entries={active} empty="No active projects." className="dashboard__workspace-grid"
            render={project => <WorkspaceCard key={project._id} project={project} graph={graphs[project._id]} pending={loading || refreshing} />} />
          {missing > 0 ? <p className="dashboard__coverage" role="status">Work summaries available for {loaded.length} of {active.length} active projects.</p> :
            active.length > 1 && progress.total > 0 && <p className="dashboard__coverage">{progress.done} of {progress.total} work units verified across {active.length} projects</p>}
        </section>
        <div className="dashboard__columns">
          <DashboardPanel title="Assigned to you" icon={ListTodo}>
            <DashboardList label="assigned tickets" entries={assigned} empty={emptyStatus || "No outstanding tickets are assigned to you."}
              render={entry => <WorkRow key={keyFor(entry)} entry={entry} badge={blockedState(entry.item) || statusOf(entry.item)}
                tone={blockedState(entry.item) ? "attention" : undefined} />} />
          </DashboardPanel>
          <DashboardPanel title="Blocked tickets" icon={CircleAlert}>
            <DashboardList label="blocked tickets" entries={blockers} empty={emptyStatus || "No blocked tickets."}
              render={entry => <WorkRow key={keyFor(entry)} entry={entry} badge={blockedState(entry.item)} tone="attention" />} />
          </DashboardPanel>
          <DashboardPanel title="Deadlines and milestones" icon={CalendarDays}>
            <DashboardList label="deadlines and milestones" entries={deadlines} empty={emptyStatus || "No upcoming deadlines or open milestones."}
              render={entry => {
                const due = entry.item.dueDate;
                const overdue = due && due < today;
                return <WorkRow key={keyFor(entry)} entry={entry} badge={overdue ? "Overdue" : due ? "Due" : "Unscheduled"}
                  tone={overdue ? "attention" : undefined}
                  time={due && <time dateTime={due}>{dayFormat.format(new Date(due + "T00:00:00Z"))}</time>} />;
              }} />
          </DashboardPanel>
          <DashboardPanel title="Recent activity" icon={History}>
            <DashboardList label="recent updates" entries={activity} empty={emptyStatus || "No ticket activity in active projects yet."}
              render={entry => <WorkRow key={keyFor(entry)} entry={entry}
                badge={entry.item.updatedAt && entry.item.updatedAt !== entry.item.createdAt ? "Updated" : "Created"}
                time={<time dateTime={new Date(entry.timestamp).toISOString()}>{activityFormat.format(entry.timestamp)}</time>} />} />
          </DashboardPanel>
        </div>
      </>}
  </section>;
}
