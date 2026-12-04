import { useId, useState } from "react";
import { ArrowRight, CalendarDays, CircleAlert, Folder, History, ListTodo } from "lucide-react";
import { Link } from "react-router-dom";
import { bugStatuses, priorities, statuses, types } from "../../../work/workModel.js";
import "./DashboardHome.css";

const overview = "?view=overview";
const pageSize = 5;
const priorityRank = Object.keys(priorities);
const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const activityFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function workspace(project) {
  return "/dashboard/work/" + encodeURIComponent(project._id);
}

function statusOf(item) {
  return item.complete && item.type !== "bug" ? "Complete" : (item.type === "bug" ? bugStatuses : statuses)[item.status];
}

function isOutstanding(item) {
  return !item.complete && !(item.type === "bug" && ["done", "rejected"].includes(item.status));
}

function blockedState(item) {
  if (item.revalidationIds?.length) return "Revalidation required";
  if (item.status === "blocked") return "Blocked";
  return item.waitingOn?.length ? "Waiting on prerequisites" : "";
}

function comparePriority(a, b) {
  return priorityRank.indexOf(b.item.priority) - priorityRank.indexOf(a.item.priority) ||
    (a.item.dueDate || "9999").localeCompare(b.item.dueDate || "9999");
}

function DashboardPanel({ title, icon, action, children }) {
  const heading = useId();
  const Icon = icon;
  return <section className="dashboard__panel" aria-labelledby={heading}>
    <header className="dashboard__panel-header">
      <h2 id={heading}><Icon size={16} aria-hidden="true" />{title}</h2>
      {action}
    </header>
    {children}
  </section>;
}

function DashboardList({ entries, render, empty, label }) {
  const [expanded, setExpanded] = useState(false);
  const list = useId();
  if (!entries.length) return <p className="dashboard__blank">{empty}</p>;
  return <>
    <ul className="dashboard__list" id={list}>
      {(expanded ? entries : entries.slice(0, pageSize)).map(render)}
    </ul>
    {entries.length > pageSize && <button type="button" className="dashboard__show-all" aria-controls={list}
      aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? "Show fewer" : "Show all " + entries.length}<span className="sq-sr-only"> {label}</span>
    </button>}
  </>;
}

function ProjectRow({ project, graph, pending }) {
  const progress = graph?.progress;
  return <li>
    <Link className="dashboard__project-row" to={workspace(project) + overview}>
      <strong>{project.name}</strong>
      {progress?.total ? <span className="dashboard__project-progress">
        <progress aria-label={project.name + " completion"} value={progress.done} max={progress.total} />
        <small>{progress.done} / {progress.total} verified</small>
      </span> : <small>{progress ? "No tracked work" : pending ? "Loading progress…" : "Progress unavailable"}</small>}
      <ArrowRight size={16} aria-hidden="true" />
    </Link>
  </li>;
}

function WorkRow({ entry: { item, project }, badge, tone, time }) {
  return <li>
    <Link className="dashboard__work-row" to={workspace(project) + "?item=" + encodeURIComponent(item.id)}>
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

export default function DashboardHome({ projects = [], graphs = {}, actorId, loading, refreshing, loadError }) {
  const active = projects.filter(project => !project.archivedAt);
  const loaded = active.filter(project => graphs[project._id]);
  const missing = active.length - loaded.length;
  const hasCoverage = loaded.length > 0 || active.length === 0 && !loading && !loadError;
  const allWork = loaded.flatMap(project => graphs[project._id].items
    .filter(item => !item.archivedAt)
    .map(item => ({ item, project, assignee: graphs[project._id].actorId || actorId })));
  const outstanding = allWork.filter(({ item }) => isOutstanding(item));
  const assigned = outstanding.filter(({ item, assignee }) => item.assigneeId && item.assigneeId === assignee).sort(comparePriority);
  const blockers = outstanding.filter(({ item }) => blockedState(item)).sort(comparePriority);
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
  const keyFor = ({ project, item }) => project._id + ":" + item.id;

  return <section className="dashboard">
    <header className="dashboard__page-header">
      <h1>Dashboard</h1>
    </header>

    {loadError && <p className="dashboard__error" role="status">{loadError}</p>}
    {loading && !projects.length ? <p className="dashboard__blank" role="status">Loading your projects…</p> :
      !projects.length && !loadError ? <section className="dashboard__panel dashboard__empty">
        <h2>No projects yet</h2>
        <p>Open the project directory to create your first project.</p>
        <Link className="dashboard__action" to="/dashboard/projects">Project directory <ArrowRight size={15} aria-hidden="true" /></Link>
      </section> : <>
        <dl className="dashboard__metrics" aria-label="Portfolio summary">
          <div><dt>Active projects</dt><dd>{projects.length || !loadError ? active.length : "—"}</dd><small>{projects.length} accessible</small></div>
          <div><dt>Verified completion</dt><dd>{hasCoverage && progress.total ? Math.round(100 * progress.done / progress.total) + "%" : "—"}</dd>
            <small>{hasCoverage ? progress.done + " of " + progress.total + " work units" : "Progress unavailable"}</small></div>
          <div><dt>Assigned to you</dt><dd>{hasCoverage ? assigned.length : "—"}</dd><small>Outstanding tickets</small></div>
          <div><dt>Blocked or waiting</dt><dd data-tone={blockers.length ? "attention" : undefined}>{hasCoverage ? blockers.length : "—"}</dd>
            <small>Across active projects</small></div>
        </dl>
        {missing > 0 && <p className="dashboard__coverage" role="status">Work summaries available for {loaded.length} of {active.length} active projects.</p>}
        <div className="dashboard__columns">
          <div className="dashboard__stack">
            <DashboardPanel title="Project progress" icon={Folder}
              action={<Link className="dashboard__action" to="/dashboard/projects">Project directory <ArrowRight size={14} aria-hidden="true" /></Link>}>
              <DashboardList label="active projects" entries={active} empty="No active projects."
                render={project => <ProjectRow key={project._id} project={project} graph={graphs[project._id]} pending={loading || refreshing} />} />
            </DashboardPanel>
            <DashboardPanel title="Assigned to you" icon={ListTodo}>
              <DashboardList label="assigned tickets" entries={assigned} empty={emptyStatus || "No outstanding tickets are assigned to you."}
                render={entry => <WorkRow key={keyFor(entry)} entry={entry} badge={blockedState(entry.item) || statusOf(entry.item)}
                  tone={blockedState(entry.item) ? "attention" : undefined} />} />
            </DashboardPanel>
            <DashboardPanel title="Recent activity" icon={History}>
              <DashboardList label="recent updates" entries={activity} empty={emptyStatus || "No ticket activity in active projects yet."}
                render={entry => <WorkRow key={keyFor(entry)} entry={entry}
                  badge={entry.item.updatedAt && entry.item.updatedAt !== entry.item.createdAt ? "Updated" : "Created"}
                  time={<time dateTime={new Date(entry.timestamp).toISOString()}>{activityFormat.format(entry.timestamp)}</time>} />} />
            </DashboardPanel>
          </div>
          <div className="dashboard__stack">
            <DashboardPanel title="Blocked or waiting" icon={CircleAlert}>
              <DashboardList label="blocked tickets" entries={blockers} empty={emptyStatus || "No blocked tickets or outstanding prerequisites."}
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
          </div>
        </div>
      </>}
  </section>;
}
