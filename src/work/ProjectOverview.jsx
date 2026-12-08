import React, { useId, useMemo, useState } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Bug, CalendarDays, Check, CircleAlert, GitBranch, History, ListTodo } from "lucide-react";
import ProjectJourney from "./ProjectJourney.jsx";
import { bugStatuses, disciplines, hasOpenMilestoneCriteria, isBlocked, isRecordedAudit, planningTypes, priorities, statuses, targetComplete, types } from "./workModel.js";
import "./ProjectOverview.css";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const activityFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const todayFormat = new Intl.DateTimeFormat("sv-SE");
const deliveryTypes = new Set(["milestone", "release"]);
const priorityOrder = Object.keys(priorities);
const activeStatuses = new Set(["in_progress", "review"]);
const resolvedDefectStatuses = new Set(["done", "rejected"]);

function isOutstanding(item) {
  return !item.complete && !isRecordedAudit(item) &&
    (item.type !== "bug" || !resolvedDefectStatuses.has(item.status) || isBlocked(item));
}

function compareDates(a, b) {
  return (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || a.number - b.number;
}

function comparePriority(a, b) {
  return priorityOrder.indexOf(b.priority) - priorityOrder.indexOf(a.priority) || compareDates(a, b);
}

function currentTargets(targets, type) {
  const candidates = targets.filter(item => item.type === type && !targetComplete(item));
  const active = candidates.filter(item => activeStatuses.has(item.status) || item.releaseReady);
  return active.length
    ? { items: active, label: `Current ${types[type].toLowerCase()}` }
    : { items: candidates.slice(0, 1), label: `Next ${types[type].toLowerCase()}` };
}

function summarize(model) {
  const items = new Map(model.items.map(item => [item.id, item]));
  const active = model.items.filter(item => !item.archivedAt && !item.removedAt);
  const delivery = active.filter(item => deliveryTypes.has(item.type) && !isRecordedAudit(item));
  const releasesById = new Map(delivery.filter(item => item.type === "release").map(item => [item.id, []]));
  for (const item of delivery) {
    if (item.type === "milestone") releasesById.get(item.parentId)?.push(item);
  }
  // Match Work Tree: walk the project model in sibling order, with milestones under their release.
  const targets = delivery.filter(item => !releasesById.has(item.parentId))
    .flatMap(item => [item, ...(releasesById.get(item.id) || [])]);
  const scope = new Map(targets.map(item => [item.id, []]));
  const outstanding = active.filter(isOutstanding);
  const blocked = outstanding.filter(isBlocked).sort(comparePriority);
  const defects = outstanding.filter(item => item.type === "bug" && !resolvedDefectStatuses.has(item.status)).sort(comparePriority);
  const assignments = outstanding.filter(item => !planningTypes.has(item.type)).sort(comparePriority);
  const deadlines = outstanding.filter(item => item.dueDate).sort(compareDates);

  for (const item of active.filter(item => !isRecordedAudit(item))) {
    const visited = new Set([item.id]);
    for (let parent = items.get(item.parentId); parent && !visited.has(parent.id); parent = items.get(parent.parentId)) {
      visited.add(parent.id);
      scope.get(parent.id)?.push(item);
    }
  }

  const targetDetails = new Map(targets.map(item => {
    const related = scope.get(item.id);
    return [item.id, {
      outstanding: related.filter(entry => !planningTypes.has(entry.type) && isOutstanding(entry)).sort(comparePriority),
      verified: related.filter(entry => !planningTypes.has(entry.type) && entry.complete).sort(compareDates),
      blocked: related.filter(entry => isOutstanding(entry) && isBlocked(entry)).sort(comparePriority),
    }];
  }));

  const releases = currentTargets(targets, "release");
  const releaseIds = new Set(releases.items.map(item => item.id));
  const milestonesInScope = currentTargets(targets.filter(item => releaseIds.has(item.parentId)), "milestone");
  const milestones = milestonesInScope.items.length ? milestonesInScope : currentTargets(targets, "milestone");
  const audits = active.filter(isRecordedAudit);
  const achievements = active.filter(item => planningTypes.has(item.type) &&
    targetComplete(item))
    .sort((a, b) => compareDates(b, a));
  const activity = active.map(item => ({ item, time: Date.parse(item.updatedAt || item.createdAt) }))
    .filter(entry => Number.isFinite(entry.time)).sort((a, b) => b.time - a.time);
  const people = new Map((model.people || []).map(person => [person.id, person.name]));
  return { items, active, targets, targetDetails, milestones, releases, achievements, audits, blocked, defects, assignments, deadlines, activity, people };
}

function OverviewDate({ date }) {
  return <time dateTime={date}>{dateFormat.format(new Date(date + "T00:00:00Z"))}</time>;
}

function Status({ item }) {
  if (item.complete) return item.type === "bug" ? bugStatuses[item.status] : statuses.done;
  if (isRecordedAudit(item)) return "Recorded audit";
  return (item.type === "bug" ? bugStatuses : statuses)[item.status];
}

function TextAction({ children, onClick }) {
  return <button type="button" className="sq-overview-action" onClick={onClick}>
    {children}<ArrowRight aria-hidden="true" size={15} />
  </button>;
}

function TicketLink({ item, edit, children }) {
  return <button type="button" className="sq-overview-ticket" onClick={() => edit(item)}>
    <span>#{item.number}</span><strong>{item.title}</strong>{children}
  </button>;
}

function BlockerLinks({ item, items, edit }) {
  const dependencies = [...new Set([...(item.waitingOn || []), ...(item.revalidationIds || [])])]
    .map(id => items.get(id)).filter(Boolean);
  const label = item.revalidationIds?.length ? "Revalidation required" : item.status === "blocked" ? "Blocked" : "Waiting on prerequisites";
  return <div className="sq-overview-blocker">
    <span>{label}</span>
    {dependencies.slice(0, 3).map(dependency => <button type="button" key={dependency.id} onClick={() => edit(dependency)}
      title={dependency.title} aria-label={`Open prerequisite #${dependency.number} ${dependency.title}`}>#{dependency.number}</button>)}
    {dependencies.length > 3 && <span>+{dependencies.length - 3} more</span>}
  </div>;
}

function TargetLinks({ plan, select, selectedId }) {
  const [expanded, setExpanded] = useState(false);
  return <div>
    <dt>{plan.label}</dt>
    <dd>{plan.items.length ? <>
      {(expanded ? plan.items : plan.items.slice(0, 2)).map(item => <button type="button"
        key={item.id} aria-pressed={selectedId === item.id} onClick={() => select(item.id)}><span>{item.title}</span><ArrowDownRight size={14} aria-hidden="true" /></button>)}
      {plan.items.length > 2 && <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        {expanded ? "Show fewer" : `Show ${plan.items.length - 2} more`}
      </button>}
    </> : <span>No outstanding target</span>}</dd>
  </div>;
}

function FocusSection({ heading, icon, children, action }) {
  const id = useId();
  const Icon = icon;
  return <section className="sq-overview-focus" aria-labelledby={id}>
    <header><h2 id={id}><Icon size={16} aria-hidden="true" />{heading}</h2>{action}</header>
    {children}
  </section>;
}

function BriefList({ entries, empty, render, expandLabel }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  if (!entries.length) return <p className="sq-overview-note">{empty}</p>;
  return <>
    <ul id={id} className="sq-overview-brief">{(expanded ? entries : entries.slice(0, 3)).map(render)}</ul>
    {expandLabel && entries.length > 3 && <button type="button" className="sq-overview-action"
      aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
      {expanded ? `Show fewer ${expandLabel}` : `Show all ${entries.length} ${expandLabel}`}
    </button>}
  </>;
}

function TargetDetail({ item, detail, items, edit, today }) {
  const heading = useId();
  const complete = targetComplete(item);
  const blocked = isBlocked(item);
  const criteriaPending = hasOpenMilestoneCriteria(item);
  const overdue = !complete && item.dueDate && item.dueDate < today;
  return <section className="sq-journey-detail" id="squash-journey-detail" aria-labelledby={heading}>
    <div className="sq-journey-detail-main">
      <div className="sq-journey-detail-meta">
        <span>{types[item.type]} · #{item.number}{item.releaseVersion && ` · ${item.releaseVersion}`}</span>
        <span data-tone={complete ? "done" : criteriaPending || blocked || overdue || detail.blocked.length ? "alert" : undefined}>
          {complete ? item.releaseVersion ? "Delivered" : "Complete"
            : criteriaPending ? "Required criteria pending" : blocked ? "Blocked or waiting" : detail.blocked.length ? "Scope has blockers"
            : overdue ? "Overdue" : item.releaseVersion ? "Planned" : <Status item={item} />}
        </span>
      </div>
      <h2 id={heading}>{item.title}</h2>
      {item.description && <p className="sq-journey-description">{item.description}</p>}
      <div className="sq-journey-detail-meta">
        <span data-tone={overdue ? "alert" : undefined}>{item.dueDate ? <>{overdue ? "Overdue · " : complete ? "Planned due " : "Due "}<OverviewDate date={item.dueDate} /></> : "No due date"}</span>
        <span>{item.progress.total ? `${item.progress.done} of ${item.progress.total} work units verified` : "No tracked work in this scope"}</span>
        {item.releaseVersion && <span>{item.releaseDelivery ? <>Delivered <OverviewDate date={item.releaseDelivery.at.slice(0, 10)} /></>
          : "Delivery not recorded"}</span>}
      </div>
      {item.releaseVersion && !complete && <p className="sq-overview-note">{item.releaseReady ? "Ready to deliver" : "Readiness pending"}</p>}
      {item.parentId && items.has(item.parentId) && <div className="sq-journey-parent">
        <GitBranch size={14} aria-hidden="true" /><TicketLink item={items.get(item.parentId)} edit={edit} />
      </div>}
      {blocked && <BlockerLinks {...{ item, items, edit }} />}
      <TextAction onClick={() => edit(item)}>Open {types[item.type].toLowerCase()} ticket</TextAction>
    </div>
    <div className="sq-journey-scope">
      <h3>Outstanding work <span>{detail.outstanding.length}</span></h3>
      <BriefList entries={detail.outstanding} empty="No outstanding delivery tickets in this scope." expandLabel="outstanding tickets"
        render={entry => <li key={entry.id}><TicketLink item={entry} edit={edit} /></li>} />
      {detail.verified.length > 0 && <>
        <h3>Verified work <span>{detail.verified.length}</span></h3>
        <BriefList entries={detail.verified} expandLabel="verified tickets"
          render={entry => <li key={entry.id}><TicketLink item={entry} edit={edit} /></li>} />
      </>}
    </div>
    <div className="sq-journey-scope">
      <h3>Blocked in this scope <span>{detail.blocked.length}</span></h3>
      <BriefList entries={detail.blocked} empty="No blocked or waiting tickets in this scope." expandLabel="blocked tickets"
        render={entry => <li key={entry.id}><TicketLink item={entry} edit={edit} /><BlockerLinks item={entry} {...{ items, edit }} /></li>} />
    </div>
  </section>;
}

export default function ProjectOverview({ project, model, edit, navigate }) {
  const today = todayFormat.format(new Date());
  const summary = useMemo(() => summarize(model), [model]);
  const { items, active, targets, targetDetails, milestones, releases, achievements, audits, blocked, defects, assignments, deadlines, activity, people } = summary;
  const [selectedId, setSelectedId] = useState(null);
  const currentIds = new Set([...milestones.items, ...releases.items].map(item => item.id));
  const defaultTarget = releases.items[0] || milestones.items[0] || targets.findLast(targetComplete) || targets[0];
  const selected = targets.find(item => item.id === selectedId) || defaultTarget;
  const { done, total } = model.progress;
  const dueSoon = deadlines.filter(item => item.dueDate >= today);
  const overdue = deadlines.filter(item => item.dueDate < today);
  const ownAssignments = assignments.filter(item => item.assigneeId && item.assigneeId === model.actorId);
  const surfacedWork = ownAssignments.length ? ownAssignments : assignments;
  const repo = /^[^/]+\/[^/]+$/.test(project.repoFullName || "") ? project.repoFullName.split("/").map(encodeURIComponent).join("/") : null;

  function focusSection(id) {
    const section = document.getElementById(id);
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: "nearest" });
  }

  return <div className="sq-project-overview">
    <header className="sq-overview-intro">
      <div><h1>{project.name}</h1>{project.description && <p>{project.description}</p>}</div>
      {repo && <a href={`https://github.com/${repo}`}><GitBranch size={15} aria-hidden="true" /> GitHub repository <ArrowUpRight size={14} aria-hidden="true" /></a>}
    </header>

    <ProjectJourney {...{ targets, targetDetails, currentIds, today, selected }} select={setSelectedId} progress={model.progress} empty={!active.length}
      onWorkTree={() => navigate("tree")}
      current={active.length > 0 && <dl className="sq-journey-current">
        <TargetLinks plan={releases} select={setSelectedId} selectedId={selected?.id} />
        <TargetLinks plan={milestones} select={setSelectedId} selectedId={selected?.id} />
      </dl>}
      detail={selected && <TargetDetail key={selected.id} item={selected} detail={targetDetails.get(selected.id)} {...{ items, edit, today }} />} />

    {active.length > 0 && <>
      <div className="sq-overview-pulse" aria-label="Project status">
        <button type="button" onClick={() => navigate("backlog")}><ListTodo size={19} aria-hidden="true" /><strong>{total - done}</strong><span>Outstanding work units</span><ArrowRight size={15} aria-hidden="true" /></button>
        <button type="button" onClick={() => focusSection("squash-project-blockers")}><CircleAlert size={19} aria-hidden="true" /><strong>{blocked.length}</strong><span>Blocked or waiting</span><ArrowDownRight size={15} aria-hidden="true" /></button>
        <button type="button" onClick={() => focusSection("squash-project-defects")}><Bug size={19} aria-hidden="true" /><strong>{defects.length}</strong><span>Open defects</span><ArrowDownRight size={15} aria-hidden="true" /></button>
        <button type="button" onClick={() => focusSection("squash-project-deadlines")}><CalendarDays size={19} aria-hidden="true" /><strong>{overdue.length}</strong><span>Overdue tickets</span><ArrowDownRight size={15} aria-hidden="true" /></button>
      </div>

      <div className="sq-overview-columns">
        <div className="sq-overview-column">
          <div id="squash-project-blockers" className="sq-overview-anchor" tabIndex={-1}>
            <FocusSection heading="Blockers requiring attention" icon={CircleAlert}>
              <BriefList entries={blocked} empty="No tickets are blocked or waiting."
                render={item => <li key={item.id}><TicketLink {...{ item, edit }} /><BlockerLinks {...{ item, items, edit }} /></li>} />
            </FocusSection>
          </div>
          <FocusSection heading={ownAssignments.length ? "Assigned to you" : "Outstanding assignments"} icon={ListTodo}
            action={<TextAction onClick={() => navigate("backlog")}>Open backlog</TextAction>}>
            <BriefList entries={surfacedWork} empty="No outstanding delivery assignments."
              render={item => <li key={item.id}><TicketLink {...{ item, edit }} />
                <small>{people.get(item.assigneeId) || "Unassigned"} · <Status item={item} /></small></li>} />
          </FocusSection>
          <div id="squash-project-defects" className="sq-overview-anchor" tabIndex={-1}>
            <FocusSection heading="Open defects" icon={Bug} action={<TextAction onClick={() => navigate("bugs")}>Open bugs</TextAction>}>
              <BriefList entries={defects} empty="No open defects."
                render={item => <li key={item.id}><TicketLink {...{ item, edit }} />
                  <small><Status item={item} /> · {priorities[item.priority]} priority</small></li>} />
            </FocusSection>
          </div>
        </div>
        <div className="sq-overview-column">
          <section className="sq-overview-delivery" aria-label="Discipline progress">
            {Object.entries(disciplines).map(([discipline, label]) => {
              const tickets = active.filter(item => !planningTypes.has(item.type) && item.type !== "bug" && (item.discipline || "engineering") === discipline);
              const verified = tickets.filter(item => item.complete).length;
              return <div key={discipline}>
                <TextAction onClick={() => navigate(discipline + "-work")}>{label}</TextAction>
                <progress value={verified} max={tickets.length || 1} aria-label={`${label} verified ticket progress`} />
                <p>{tickets.length ? `${verified} / ${tickets.length} delivery tickets complete` : "No delivery tickets"}</p>
              </div>;
            })}
          </section>
          <div id="squash-project-deadlines" className="sq-overview-anchor" tabIndex={-1}>
            <FocusSection heading="Deadlines" icon={CalendarDays}>
              <BriefList entries={[...overdue.slice(0, 2), ...dueSoon.slice(0, 3 - Math.min(2, overdue.length))]}
                empty="No due dates on outstanding work."
                render={item => <li key={item.id}><TicketLink {...{ item, edit }} />
                  <small data-tone={item.dueDate < today ? "alert" : undefined}>{item.dueDate < today ? "Overdue · " : "Due · "}<OverviewDate date={item.dueDate} /></small></li>} />
            </FocusSection>
          </div>
          <FocusSection heading="Completed achievements" icon={Check} action={<TextAction onClick={() => navigate("tree")}>Open work tree</TextAction>}>
            <BriefList entries={[...audits, ...achievements]} empty="No verified releases, milestones, or objectives yet."
              render={item => <li key={item.id}><TicketLink {...{ item, edit }} /><small>{isRecordedAudit(item)
                ? "Recorded audit · No delivery scope" : types[item.type] + " complete"}</small></li>} />
          </FocusSection>
          <FocusSection heading="Recent activity" icon={History}>
            <BriefList entries={activity} empty="No ticket activity yet."
              render={({ item, time }) => <li key={item.id}><TicketLink {...{ item, edit }} />
                <small>{item.updatedAt && item.updatedAt !== item.createdAt ? "Updated" : "Created"} · <time dateTime={new Date(time).toISOString()}>{activityFormat.format(time)}</time></small></li>} />
          </FocusSection>
        </div>
      </div>
    </>}
  </div>;
}
