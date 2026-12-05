import React, { useEffect, useId, useState } from "react";
import { ChevronDown, ChevronRight, GitBranch, Plus } from "lucide-react";
import { getRepo, getRepoIssues } from "../utils/githubApi.js";
import { TicketType } from "./WorkTickets.jsx";
import { bugStatuses, itemLabel, planningTypes, priorities, statuses, types } from "./workModel.js";
import linty from "./linty-idle-poster.png";
import "./ProjectPlanning.css";

const releaseTypes = new Set(["release", "milestone"]);
const priorityOrder = Object.keys(priorities);
const childTypes = { milestone: "release", release: "objective", objective: "task", task: "subtask", bug: "subtask" };
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });

function currentStatus(item) {
  return (item.type === "bug" ? bugStatuses : statuses)[item.status];
}

function isBlocked(item) {
  return !item.complete && (item.status === "blocked" || item.waitingOn.length > 0 || item.revalidationIds?.length > 0);
}

function blockers(item, items) {
  const ids = new Set([...item.waitingOn, ...(item.revalidationIds || [])]);
  return [...ids].map(id => items.get(id)).filter(Boolean).map(itemLabel).join(", ");
}

function compareDueDates(a, b) {
  if (a.dueDate === b.dueDate) return a.number - b.number;
  if (!a.dueDate || !b.dueDate) return a.dueDate ? -1 : 1;
  return a.dueDate.localeCompare(b.dueDate);
}

function comparePriority(a, b) {
  return priorityOrder.indexOf(b.priority) - priorityOrder.indexOf(a.priority) || a.number - b.number;
}

function DueDate({ date }) {
  return date && <time dateTime={date}>{dateFormat.format(new Date(date + "T00:00:00Z"))}</time>;
}

function Progress({ value: { done, total }, label, publicPreview }) {
  return <div className="wm-plan-progress">
    <progress aria-label={label} max={total || 1} value={done} />
    <span>{done} / {total} {publicPreview ? "marked done" : "complete"}</span>
  </div>;
}

function ItemTitle({ item, edit }) {
  return <button type="button" className="wm-plan-title" onClick={() => edit(item)}>
    <span className="wm-plan-key">#{item.number}</span>{" "}<span>{item.title}</span>
  </button>;
}

function OverviewPanel({ heading, children, action }) {
  const id = useId();
  return <section className="wm-overview-panel" aria-labelledby={id}>
    <header><h2 id={id}>{heading}</h2>{action}</header>
    {children}
  </section>;
}

function OverviewList({ entries, edit, empty, describe, trailing }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const limit = 5;
  if (!entries.length) return <p className="wm-overview-note">{empty}</p>;
  return <>
    <ul id={id} className="wm-overview-list">
      {(expanded ? entries : entries.slice(0, limit)).map(item => <li key={item.id}>
        <div>
          <ItemTitle {...{ item, edit }} />
          <div className="wm-overview-note">{describe(item)}</div>
        </div>
        {trailing && <div className="wm-overview-list-end">{trailing(item)}</div>}
      </li>)}
    </ul>
    {entries.length > limit && <button type="button" className="wm-plan-link wm-overview-more" aria-controls={id}
      aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? "Show fewer" : `Show all ${entries.length}`}</button>}
  </>;
}

function RepositoryOverview({ name }) {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let current = true;
    Promise.all([getRepo(name), getRepoIssues(name, { state: "open", perPage: 10 })]).then(
      ([repo, issues]) => { if (current) setInfo({ repo, issues }); },
      () => { if (current) setInfo({ error: "GitHub issue data is unavailable." }); },
    );
    return () => { current = false; };
  }, [name]);

  return <OverviewPanel heading="Repository" action={<a href={"https://github.com/" + name}>GitHub repository</a>}>
    {!info && <p className="wm-overview-note" role="status">Loading repository data…</p>}
    {info?.error && <p className="wm-overview-note">{info.error}</p>}
    {info?.repo && <>
      <p className="wm-overview-note">{info.repo.stargazers_count} stars · {info.repo.forks_count} forks · {info.repo.open_issues_count} open issues</p>
      <ul className="wm-overview-list">
        {info.issues.map(issue => <li key={issue.id}><a href={issue.html_url}>{issue.title}</a></li>)}
      </ul>
    </>}
  </OverviewPanel>;
}

export function ProjectOverview({ project, model, edit, navigate, publicPreview }) {
  const items = new Map(model.items.map(item => [item.id, item]));
  const active = model.items.filter(item => !item.archivedAt);
  const incomplete = active.filter(item => !item.complete);
  const blocked = incomplete.filter(isBlocked).sort(comparePriority);
  const defects = active.filter(item => item.type === "bug" && !["done", "rejected"].includes(item.status)).sort(comparePriority);
  const releases = incomplete.filter(item => releaseTypes.has(item.type)).sort(compareDueDates);
  const deadlines = incomplete.filter(item => item.dueDate).sort(compareDueDates);
  const today = new Intl.DateTimeFormat("sv-SE").format(new Date());
  const { total, done } = model.progress;
  const disciplineWork = active.filter(item => !planningTypes.has(item.type) && item.type !== "bug");

  return <div className="wm-project-overview">
    <header className="wm-overview-intro">
      <div>
        <h1>{project.name}</h1>
        {project.description && <p>{project.description}</p>}
      </div>
      {publicPreview && <img className="sq-public-overview-linty" src={linty} width="384" height="288" alt="Linty, the orange caterpillar" />}
    </header>
    {!active.length ? <section className="wm-overview-empty" aria-label="Empty project">
      {!publicPreview && <img src={linty} width="384" height="288" alt="Linty, the orange caterpillar" />}
      <div><h2>{publicPreview ? "No snapshot published" : "No work items yet"}</h2>
        <p>{publicPreview ? "This project has shared its overview." : "Open the backlog to plan the first tickets for this project."}</p>
        {!publicPreview && <button type="button" className="wm-primary" onClick={() => navigate("backlog")}>Open backlog</button>}
      </div>
    </section> :
      <div className="wm-overview-metrics">
        <section className="wm-overview-completion" aria-label={publicPreview ? "Published progress" : "Project completion"}>
          <h2>{publicPreview ? "Published progress" : "Project completion"}</h2>
          <strong>{total ? `${Math.round(done / total * 100)}%` : "—"}</strong>
          <Progress value={model.progress} label={publicPreview ? "Tickets marked done" : "Verified project completion"} publicPreview={publicPreview} />
        </section>
        <dl>
          <div><dt>Outstanding work</dt><dd>{total - done}</dd><button type="button" className="wm-plan-link" onClick={() => navigate("backlog")}>Open backlog <span aria-hidden="true">→</span></button></div>
          <div><dt>Blocked tickets</dt><dd data-tone={blocked.length ? "blocked" : undefined}>{blocked.length}</dd></div>
          <div><dt>Open defects</dt><dd>{defects.length}</dd></div>
        </dl>
      </div>}
    {(active.length > 0 || project.repoFullName) && <div className="wm-overview-grid">
      {active.length > 0 && <div className="wm-overview-stack">
        <OverviewPanel heading="Releases and milestones"
          action={<button className="wm-plan-link" type="button" onClick={() => navigate("releases")}>Open plan <span aria-hidden="true">→</span></button>}>
          <OverviewList entries={releases} edit={edit} empty="No active releases or milestones."
            describe={item => <>{types[item.type]}{item.parentId && items.has(item.parentId) ? ` · ${items.get(item.parentId).title}` : ""}
              {item.dueDate && <> · <DueDate date={item.dueDate} /></>}</>}
            trailing={item => <Progress value={item.progress} label={item.title + " completion"} publicPreview={publicPreview} />} />
        </OverviewPanel>
        <OverviewPanel heading={publicPreview ? "Blocked work" : "Blocked and waiting"}>
          <OverviewList entries={blocked} edit={edit} empty={publicPreview ? "No published tickets are marked Blocked." : "No tickets are blocked or waiting on prerequisites."}
            describe={item => {
              const dependencies = blockers(item, items);
              return dependencies ? `Waiting on ${dependencies}` : currentStatus(item);
            }}
            trailing={item => <span className="wm-plan-priority" data-priority={item.priority}>{priorities[item.priority]}</span>} />
        </OverviewPanel>
        <OverviewPanel heading="Open defects">
          <OverviewList entries={defects} edit={edit} empty="No open defects."
            describe={currentStatus} trailing={item => <span className="wm-plan-priority" data-priority={item.priority}>{priorities[item.priority]}</span>} />
        </OverviewPanel>
      </div>}
      <div className="wm-overview-stack">
        {active.length > 0 && <>
          <OverviewPanel heading={publicPreview ? "Explore the workspaces" : "Engineering and QA progress"}>
            <div className="wm-overview-disciplines">
              {[["engineering", "Engineering"], ["qa", "QA"]].map(([key, label]) => {
                const tickets = disciplineWork.filter(item => (item.discipline || "engineering") === key);
                const completed = tickets.filter(item => item.complete).length;
                return <div key={key}>
                  <button type="button" className="wm-plan-link" onClick={() => navigate(key + "-work")}>
                    {label} workspace <span aria-hidden="true">→</span>
                  </button>
                  {!publicPreview && <Progress value={{ done: completed, total: tickets.length }} label={label + " ticket completion"} />}
                </div>;
              })}
              <p className="wm-overview-note">{publicPreview ? "Browse delivery tickets in Engineering and follow bug handoffs in QA." : "Verified delivery tickets by discipline"}</p>
            </div>
          </OverviewPanel>
          {!publicPreview && <OverviewPanel heading="Deadlines">
            <OverviewList entries={deadlines} edit={edit} empty="No deadlines on outstanding work."
              describe={item => types[item.type]}
              trailing={item => <span className="wm-overview-date" data-overdue={item.dueDate < today}>
                {item.dueDate < today && "Overdue · "}<DueDate date={item.dueDate} />
              </span>} />
          </OverviewPanel>}
        </>}
        {project.repoFullName && <RepositoryOverview key={project.repoFullName} name={project.repoFullName} />}
      </div>
    </div>}
  </div>;
}

function lineage(item, items) {
  const path = [];
  for (let current = item; current && !path.includes(current); current = items.get(current.parentId)) path.push(current);
  return path;
}

function hierarchyGroups(visible, all, items, deliveryOnly) {
  const included = new Set();
  for (const item of visible) {
    for (const ancestor of lineage(item, items)) {
      if (!deliveryOnly || releaseTypes.has(ancestor.type)) included.add(ancestor.id);
    }
  }

  const groups = new Map();
  for (const item of all) {
    if (!included.has(item.id)) continue;
    const parent = included.has(item.parentId) ? item.parentId : null;
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent).push(item);
  }
  return groups;
}

function deliveryBlockers(all, items) {
  const counts = new Map();
  for (const item of all) {
    if (item.archivedAt || !isBlocked(item)) continue;
    for (const parent of lineage(items.get(item.parentId), items)) {
      if (releaseTypes.has(parent.type)) counts.set(parent.id, (counts.get(parent.id) || 0) + 1);
    }
  }
  return counts;
}

function HierarchyState({ item, items, publicPreview }) {
  const blocked = isBlocked(item);
  const requiresRevalidation = item.revalidationIds?.length > 0;
  const note = blocked && blockers(item, items);
  return <div className="wm-plan-state">
    <span className="wm-plan-status" data-state={item.archivedAt ? "archived" : item.complete ? "done" : blocked ? "blocked" : item.status}>
      {publicPreview ? currentStatus(item) : item.archivedAt ? "Archived" : requiresRevalidation ? "Revalidation required" :
        item.complete ? "Verified complete" : note && item.status !== "blocked" ? "Waiting" :
          item.status === "done" && item.type !== "bug" ? "Historical Done" : currentStatus(item)}
    </span>
    {note && <span className="wm-plan-blockers" title={note}>Waiting on {note}</span>}
  </div>;
}

function AddChild({ item, create }) {
  const childType = childTypes[item.type];
  return create && childType && !item.archivedAt && <button type="button" className="wm-plan-icon wm-plan-add"
    aria-label={"Add child to " + item.title} onClick={() => create({ parentId: item.id, type: childType })}>
    <Plus size={15} aria-hidden="true" />
  </button>;
}

function PriorityBacklog({ visible, items, people, edit, create, publicPreview }) {
  const byPriority = new Map();
  for (const item of visible) {
    if (!byPriority.has(item.priority)) byPriority.set(item.priority, []);
    byPriority.get(item.priority).push(item);
  }
  return <section className="wm-planning wm-priority-backlog" aria-label="Priority backlog">
    <header className="wm-planning-head"><h2>Outstanding work <span>{visible.length}</span></h2></header>
    {visible.length === 0 && <p className="wm-empty">No outstanding work matches this view.</p>}
    {[...priorityOrder].reverse().map(priority => {
      const entries = byPriority.get(priority);
      if (!entries?.length) return null;
      return <section key={priority} aria-label={priorities[priority] + " priority"}>
        <h3 className="wm-backlog-priority" data-priority={priority}>{priorities[priority]} priority <span>{entries.length}</span></h3>
        <ul>
          {entries.sort(compareDueDates).map(item => {
            const parent = items.get(item.parentId);
            return <li className="wm-backlog-row" key={item.id}>
              <div className="wm-plan-identity">
                <ItemTitle {...{ item, edit }} />
                <div className="wm-plan-meta">
                  <TicketType item={item} />
                  {parent && <button type="button" className="wm-backlog-parent" aria-label={"Open parent " + itemLabel(parent)}
                    title={parent.title} onClick={() => edit(parent)}>
                    <GitBranch size={12} aria-hidden="true" /><span>{itemLabel(parent)}</span>
                  </button>}
                </div>
              </div>
              <HierarchyState {...{ item, items, publicPreview }} />
              {!publicPreview && <div className="wm-backlog-owner">
                <span>{people[item.assigneeId] || "Unassigned"}</span>
                {item.dueDate && <span>Due <DueDate date={item.dueDate} /></span>}
              </div>}
              <AddChild {...{ item, create }} />
            </li>;
          })}
        </ul>
      </section>;
    })}
  </section>;
}

const hierarchyLabels = {
  releases: { region: "Release and milestone hierarchy", heading: "Delivery plan", empty: "No releases or milestones match this view." },
  tree: { region: "Work tree", heading: "Project hierarchy", empty: "No work items match this view." },
};

function PlanningTree({ variant, visible, all, items, edit, create, publicPreview }) {
  const [collapsed, setCollapsed] = useState(() => new Set());
  const id = useId();
  const releases = variant === "releases";
  const groups = hierarchyGroups(visible, all, items, releases);
  const { region, heading, empty } = hierarchyLabels[variant];
  const included = [...groups.values()].flat();
  const expandable = included.filter(item => groups.has(item.id));
  const blocked = releases ? deliveryBlockers(all, items) : null;

  function branch(parentId) {
    const entries = groups.get(parentId) || [];
    const ordered = releases ? [...entries].sort(compareDueDates) : entries;
    return <ul id={parentId ? id + parentId : undefined}>
      {ordered.map(item => {
        const children = groups.get(item.id);
        const open = !collapsed.has(item.id);
        const Caret = open ? ChevronDown : ChevronRight;
        const blockedCount = blocked?.get(item.id) || 0;
        return <li key={item.id}>
          <div className="wm-plan-row" data-type={item.type}>
            {children ? <button type="button" className="wm-plan-icon" aria-label={(open ? "Collapse " : "Expand ") + item.title}
              aria-expanded={open} aria-controls={open ? id + item.id : undefined} onClick={() => setCollapsed(previous => {
                const next = new Set(previous);
                if (next.has(item.id)) next.delete(item.id);
                else next.add(item.id);
                return next;
              })}><Caret size={15} aria-hidden="true" /></button> : <span />}
            <div className="wm-plan-identity">
              <ItemTitle {...{ item, edit }} />
              <div className="wm-plan-meta">
                <TicketType item={item} />
                {item.dueDate && <span>Due <DueDate date={item.dueDate} /></span>}
                {blockedCount > 0 && <span className="wm-plan-blocked-total">{blockedCount} blocked {blockedCount === 1 ? "ticket" : "tickets"}</span>}
              </div>
            </div>
            <HierarchyState {...{ item, items, publicPreview }} />
            {(releases || children || planningTypes.has(item.type) || item.progress.total > 1) &&
              <Progress value={item.progress} label={item.title + " progress"} publicPreview={publicPreview} />}
            <AddChild {...{ item, create }} />
          </div>
          {children && open && branch(item.id)}
        </li>;
      })}
    </ul>;
  }

  return <section className={"wm-planning " + (releases ? "wm-delivery-plan" : "wm-work-tree")} aria-label={region}>
    <header className="wm-planning-head">
      <h2>{heading} <span>{releases ? included.length : visible.length}</span></h2>
      {expandable.length > 0 && <div className="wm-actions">
        <button type="button" onClick={() => setCollapsed(new Set())}>Expand all</button>
        <button type="button" onClick={() => setCollapsed(new Set(expandable.map(item => item.id)))}>Collapse all</button>
      </div>}
    </header>
    {groups.size ? branch(null) : <p className="wm-empty">{empty}</p>}
  </section>;
}

export function ProjectHierarchy({ variant = "tree", ...props }) {
  return variant === "backlog" ? <PriorityBacklog {...props} /> : <PlanningTree variant={variant} {...props} />;
}
