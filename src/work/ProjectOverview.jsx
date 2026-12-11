import React, { useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import ProjectDescription from "./ProjectDescription.jsx";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Bug, CalendarDays, Check, ChevronDown, CircleAlert, GitBranch, History, ListTodo } from "lucide-react";
import ProjectJourney from "./ProjectJourney.jsx";
import { bugsForQA, bugStatuses, bugTriageStages, disciplines, hasOpenMilestoneCriteria, hasUnmetPrerequisites, isBlocked, isRecordedAudit, planningTypes, priorities, statuses, targetComplete, types, workTreeGroups } from "./workModel.js";
import "./ProjectOverview.css";
import { releaseStates } from "./workModel.js";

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

function currentTargets(targets, kind) {
  const candidates = targets.filter(item => !targetComplete(item));
  const active = candidates.filter(item => item.releaseState
    ? item.releaseState !== "planned"
    : activeStatuses.has(item.status) || item.releaseReady);
  return active.length
    ? { items: active, label: "Current " + kind, currentId: active[0].id }
    : { items: candidates.slice(0, 1), label: "Next " + kind };
}

function summarize(model) {
  const items = new Map(model.items.map(item => [item.id, item]));
  const active = model.items.filter(item => !item.archivedAt && !item.removedAt);
  const groups = workTreeGroups(active);
  const targets = [];
  function collectTargets(parent) {
    for (const item of groups.get(parent) || []) {
      if (deliveryTypes.has(item.type) && !isRecordedAudit(item)) targets.push(item);
      collectTargets(item.id);
    }
  }
  collectTargets(null);
  const releaseTargets = targets.filter(item => item.type === "release");
  const targetOrder = new Map(targets.map((item, index) => [item.id, index]));
  const scope = new Map(targets.map(item => [item.id, []]));
  const outstanding = active.filter(isOutstanding);
  const blocked = outstanding.filter(isBlocked).sort(comparePriority);
  const waiting = outstanding.filter(item => !isBlocked(item) && hasUnmetPrerequisites(item)).sort(comparePriority);
  const awaitingQA = outstanding.filter(item => !isBlocked(item) && !hasUnmetPrerequisites(item) &&
    (item.type === "bug" ? bugsForQA.has(item.status) : item.discipline !== "qa" && item.status === "review")).sort(comparePriority);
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
      milestones: related.filter(entry => entry.type === "milestone" && targetOrder.has(entry.id))
        .sort((a, b) => targetOrder.get(a.id) - targetOrder.get(b.id)),
      outstanding: related.filter(entry => !planningTypes.has(entry.type) && isOutstanding(entry)).sort(comparePriority),
      verified: related.filter(entry => !planningTypes.has(entry.type) && entry.complete).sort(compareDates),
      blocked: related.filter(entry => isOutstanding(entry) && isBlocked(entry)).sort(comparePriority),
    }];
  }));

  const releases = currentTargets(releaseTargets, "release");
  const scopedMilestoneIds = new Set(releaseTargets.flatMap(item => targetDetails.get(item.id).milestones.map(entry => entry.id)));
  const standaloneMilestones = targets.filter(item => item.type === "milestone" && !scopedMilestoneIds.has(item.id));
  const audits = active.filter(isRecordedAudit);
  const achievements = active.filter(item => planningTypes.has(item.type) &&
    targetComplete(item))
    .sort((a, b) => compareDates(b, a));
  const activity = active.map(item => ({ item, time: Date.parse(item.updatedAt || item.createdAt) }))
    .filter(entry => Number.isFinite(entry.time)).sort((a, b) => b.time - a.time);
  const people = new Map((model.people || []).map(person => [person.id, person.name]));
  return { items, active, releaseTargets, targetDetails, standaloneMilestones, releases, achievements, audits, blocked, waiting, awaitingQA, defects, assignments, deadlines, activity, people };
}

function OverviewDate({ date }) {
  return <time dateTime={date}>{dateFormat.format(new Date(date + "T00:00:00Z"))}</time>;
}

function Status({ item }) {
  if (item.type === "release") return statuses[item.status];
  if (item.complete) return item.type === "bug" ? bugStatuses[item.status] : statuses.done;
  if (isRecordedAudit(item)) return "Recorded audit";
  return (item.type === "bug" ? bugStatuses : statuses)[item.status];
}

function TextAction({ children, onClick }) {
  return <button type="button" className="sq-overview-action" onClick={onClick}>
    {children}<ArrowRight aria-hidden="true" size={15} />
  </button>;
}

function WorkspaceLink({ view, format, search, navigate, workspacePath, children }) {
  if (!workspacePath) return <TextAction onClick={() => navigate(view, format)}>{children}</TextAction>;
  return <Link className="sq-overview-action" to={workspacePath(view, format) + (search || "")}>{children}<ArrowRight size={15} aria-hidden="true" /></Link>;
}

function TicketLink({ item, edit, children }) {
  return <button type="button" className="sq-overview-ticket" onClick={() => edit(item)}>
    <span>#{item.number}</span><strong>{item.title}</strong>{children}
  </button>;
}

function BlockerLinks({ item, items, edit }) {
  const dependencies = [...new Set([...(item.waitingOn || []), ...(item.revalidationIds || [])])]
    .map(id => items.get(id)).filter(Boolean);
  const label = isBlocked(item) ? "Blocked" : item.revalidationIds?.length ? "Revalidation required" : "Waiting on prerequisites";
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
    <dd>
      {(expanded ? plan.items : plan.items.slice(0, 2)).map(item => <button type="button"
        key={item.id} aria-pressed={selectedId === item.id} aria-controls="squash-journey-detail" onClick={() => select(item.id)}>
        <span>{item.title}</span><ArrowDownRight size={14} aria-hidden="true" /></button>)}
      {plan.items.length > 2 && <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        {expanded ? "Show fewer" : `Show ${plan.items.length - 2} more`}
      </button>}
    </dd>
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

function ScopedProgress({ item }) {
  const { done, total } = item.progress;
  return total ? Math.round(100 * done / total) + "% verified" : "No tracked work";
}

function TargetDetail({ item, detail, items, edit, today, id, headingTag = "h2", children }) {
  const heading = useId();
  const Heading = headingTag;
  const complete = targetComplete(item);
  const blocked = item.type === "release" ? !complete && item.status === "blocked" : isBlocked(item);
  const criteriaPending = hasOpenMilestoneCriteria(item);
  const overdue = !complete && item.dueDate && item.dueDate < today;
  return <section className="sq-journey-detail" id={id} aria-labelledby={heading}>
    <div className="sq-journey-detail-main">
      <div className="sq-journey-detail-meta">
        <span>{types[item.type]} · #{item.number}{item.releaseVersion && ` · ${item.releaseVersion}`}</span>
        <span data-tone={complete ? "done" : blocked || detail.blocked.length ? "alert" : undefined}>
          {releaseStates[item.releaseState] || (complete ? item.releaseVersion ? "Delivered" : "Complete"
            : criteriaPending ? "Required criteria pending" : blocked ? "Blocked" : detail.blocked.length ? "Scope has blockers"
            : overdue ? "Overdue" : item.releaseVersion ? "Planned" : <Status item={item} />)}
        </span>
      </div>
      <Heading className="sq-journey-detail-title" id={heading}>{item.title}</Heading>
      {item.description && <p className="sq-journey-description">{item.description}</p>}
      <div className="sq-journey-detail-meta">
        <span>{item.dueDate ? <>{overdue ? "Overdue · " : complete ? "Planned due " : "Due "}<OverviewDate date={item.dueDate} /></> : "No due date"}</span>
        <span>{item.progress.total ? `${item.progress.done} of ${item.progress.total} work units verified` : "No tracked work in this scope"}</span>
        {item.progress.total > 0 && <span><ScopedProgress item={item} /></span>}
        {item.releaseVersion && <span>{item.releaseDelivery ? <>Delivered <OverviewDate date={item.releaseDelivery.at.slice(0, 10)} /></>
          : "Delivery not recorded"}</span>}
      </div>
      {item.releaseVersion && !item.releaseState && !complete && <p className="sq-overview-note">{item.releaseReady ? "Ready to deliver" : "Readiness pending"}</p>}
      {item.parentId && items.has(item.parentId) && <div className="sq-journey-parent">
        <GitBranch size={14} aria-hidden="true" /><TicketLink item={items.get(item.parentId)} edit={edit} />
      </div>}
      {(blocked || hasUnmetPrerequisites(item)) && <BlockerLinks {...{ item, items, edit }} />}
      {item.type === "release" ? <TextAction onClick={() => edit(item, "release")}>Release details</TextAction>
        : <TextAction onClick={() => edit(item)}>Open {types[item.type].toLowerCase()} ticket</TextAction>}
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
      <BriefList entries={detail.blocked} empty="No blocked tickets in this scope." expandLabel="blocked tickets"
        render={entry => <li key={entry.id}><TicketLink item={entry} edit={edit} /><BlockerLinks item={entry} {...{ items, edit }} /></li>} />
    </div>
    {children}
  </section>;
}

function MilestoneBrowser({ entries, targetDetails, items, edit, today, standalone = false }) {
  const heading = useId();
  const details = useId();
  const [selectedId, setSelectedId] = useState(null);
  const selected = entries.find(item => item.id === selectedId);
  const Heading = standalone ? "h2" : "h3";
  if (!entries.length) return null;

  return <section className={standalone ? "sq-overview-focus sq-journey-milestones" : "sq-journey-milestones"} aria-labelledby={heading}>
    <Heading className="sq-journey-milestones-title" id={heading}>{standalone ? "Milestones outside releases" : "Milestones"}</Heading>
    <ul className="sq-overview-brief">
      {entries.map(item => <li key={item.id}>
        <button type="button" className="sq-overview-ticket" aria-controls={details} aria-expanded={selected?.id === item.id}
          onClick={() => setSelectedId(selectedId === item.id ? null : item.id)}>
          <strong>{item.title}</strong><ChevronDown size={14} aria-hidden="true" />
        </button>
      </li>)}
    </ul>
    <div id={details} className="sq-journey-milestone-detail" hidden={!selected}>
      {selected && <TargetDetail key={selected.id} item={selected} detail={targetDetails.get(selected.id)}
        headingTag={standalone ? "h3" : "h4"} {...{ items, edit, today }} />}
    </div>
  </section>;
}

function defaultLandmark(targets, plan) {
  return plan.items[0] || targets.findLast(targetComplete) || targets[0];
}

function OverviewJourney({ releaseTargets, targetDetails, releases, items, edit, today, empty, navigate }) {
  const releasePicker = useId();
  const [view, setView] = useState("releases");
  const [releaseId, setReleaseId] = useState(null);
  const [milestoneId, setMilestoneId] = useState(null);
  const release = releaseTargets.find(item => item.id === releaseId) || defaultLandmark(releaseTargets, releases);
  const milestonesVisible = view === "milestones" && Boolean(release);
  const targets = milestonesVisible ? targetDetails.get(release.id).milestones : releaseTargets;
  const plan = milestonesVisible ? currentTargets(targets, "milestone") : releases;
  const selected = milestonesVisible
    ? targets.find(item => item.id === milestoneId) || defaultLandmark(targets, plan)
    : release;
  const selectedDetail = selected && targetDetails.get(selected.id);
  const currentIds = new Set(plan.currentId ? milestonesVisible ? plan.items.map(item => item.id) : [plan.currentId] : []);

  function selectRelease(id) {
    setReleaseId(id);
    if (id !== release?.id) setMilestoneId(null);
  }

  const viewControls = <div className="sq-journey-views" role="group" aria-label="Roadmap view">
    <button type="button" aria-pressed={!milestonesVisible} onClick={() => setView("releases")}>Releases</button>
    <button type="button" aria-pressed={milestonesVisible} disabled={!release}
      onClick={() => setView("milestones")}>Milestones</button>
  </div>;

  const current = milestonesVisible
    ? <div className="sq-journey-release-select">
      <label htmlFor={releasePicker}>Selected release</label>
      <select id={releasePicker} value={release.id} onChange={event => selectRelease(event.target.value)}>
        {releaseTargets.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select>
    </div>
    : releases.items.length > 0 && <dl className="sq-journey-current">
      <TargetLinks plan={releases} select={selectRelease} selectedId={release?.id} />
    </dl>;

  return <ProjectJourney {...{ targets, targetDetails, currentIds, today, selected, current, viewControls }}
    currentTargetId={plan.currentId} scopeKey={milestonesVisible ? release.id : "releases"}
    select={milestonesVisible ? setMilestoneId : selectRelease} empty={empty}
    emptyTitle={milestonesVisible ? "No milestones in this release" : undefined}
    emptyHint={milestonesVisible ? "Add a milestone to this release in Work Tree." : undefined}
    onWorkTree={() => navigate("tree")}
    detail={selected && <TargetDetail key={selected.id} item={selected} detail={selectedDetail} id="squash-journey-detail" {...{ items, edit, today }}>
      {selected.type === "release" &&
        <MilestoneBrowser entries={selectedDetail.milestones} {...{ targetDetails, items, edit, today }} />}
    </TargetDetail>} />;
}

export default function ProjectOverview({ project, model, edit, navigate, workspacePath }) {
  const today = todayFormat.format(new Date());
  const summary = useMemo(() => summarize(model), [model]);
  const { items, active, releaseTargets, targetDetails, standaloneMilestones, releases, achievements, audits, blocked, waiting, awaitingQA, defects, assignments, deadlines, activity, people } = summary;
  const pendingAcceptance = releaseTargets.filter(item => item.releaseState === "awaiting_acceptance");
  const { done, total } = model.progress;
  const dueSoon = deadlines.filter(item => item.dueDate >= today);
  const overdue = deadlines.filter(item => item.dueDate < today);
  const ownAssignments = assignments.filter(item => item.assigneeId && item.assigneeId === model.actorId);
  const surfacedWork = ownAssignments.length ? ownAssignments : assignments;
  const objectives = active.filter(item => item.type === "objective" && !targetComplete(item));
  const triage = defects.filter(item => bugTriageStages.includes(item.status));
  const unassigned = assignments.filter(item => !item.assigneeId).length;
  const repo = /^[^/]+\/[^/]+$/.test(project.repoFullName || "") ? project.repoFullName.split("/").map(encodeURIComponent).join("/") : null;

  function focusSection(id) {
    const section = document.getElementById(id);
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: "nearest" });
  }

  return <div className="sq-project-overview">
    <header className="sq-overview-intro">
      <div><h1>{project.name}</h1><ProjectDescription description={project.description} /></div>
      {repo && <a href={`https://github.com/${repo}`}><GitBranch size={15} aria-hidden="true" /> GitHub repository <ArrowUpRight size={14} aria-hidden="true" /></a>}
    </header>

    {pendingAcceptance.length > 0 && <FocusSection heading="Awaiting owner acceptance" icon={CircleAlert}>
      <ul>{pendingAcceptance.map(item => <li key={item.id}>
        <TicketLink item={item} edit={() => edit(item, "release")}>
          <span>Review release</span>
        </TicketLink>
      </li>)}</ul>
    </FocusSection>}

    <nav className="sq-overview-links" aria-label="Project workspaces">
      <WorkspaceLink view="tree" {...{ navigate, workspacePath }}>Work Tree</WorkspaceLink>
      <WorkspaceLink view="engineering-work" format="list" {...{ navigate, workspacePath }}>Engineering work list</WorkspaceLink>
      <WorkspaceLink view="qa-work" format="list" {...{ navigate, workspacePath }}>QA work list</WorkspaceLink>
      <WorkspaceLink view="bugs" search="?queue=triage" {...{ navigate, workspacePath }}>Bug triage</WorkspaceLink>
      {model.canAddMembers && <WorkspaceLink view="settings" {...{ navigate, workspacePath }}>Project Settings</WorkspaceLink>}
    </nav>

    <OverviewJourney {...{ releaseTargets, targetDetails, releases, items, edit, today, navigate }} empty={!active.length} />

    <MilestoneBrowser standalone entries={standaloneMilestones} {...{ targetDetails, items, edit, today }} />

    {total > 0 && done === total && <p className="sq-overview-note">All tracked work is verified. Work Tree is open for future planning.</p>}

    {active.length > 0 && <>
      <div className="sq-overview-pulse" aria-label="Project status">
        <button type="button" onClick={() => navigate("backlog")}><ListTodo size={19} aria-hidden="true" /><strong>{total - done}</strong><span>Outstanding work units</span><ArrowRight size={15} aria-hidden="true" /></button>
        <button type="button" onClick={() => focusSection("squash-project-blockers")}><CircleAlert size={19} aria-hidden="true" /><strong>{blocked.length}</strong><span>Blocked tickets</span><ArrowDownRight size={15} aria-hidden="true" /></button>
        <button type="button" onClick={() => focusSection("squash-project-defects")}><Bug size={19} aria-hidden="true" /><strong>{defects.length}</strong><span>Open defects</span><ArrowDownRight size={15} aria-hidden="true" /></button>
        <button type="button" onClick={() => focusSection("squash-project-deadlines")}><CalendarDays size={19} aria-hidden="true" /><strong>{overdue.length}</strong><span>Overdue tickets</span><ArrowDownRight size={15} aria-hidden="true" /></button>
      </div>

      <div className="sq-overview-columns">
        <div className="sq-overview-column">
          <div id="squash-project-blockers" className="sq-overview-anchor" tabIndex={-1}>
            <FocusSection heading="Blockers requiring attention" icon={CircleAlert}>
              <BriefList entries={blocked} empty="No tickets are blocked." expandLabel="blocked tickets"
                render={item => <li key={item.id}><TicketLink {...{ item, edit }} /><BlockerLinks {...{ item, items, edit }} /></li>} />
            </FocusSection>
          </div>
          <FocusSection heading="Waiting on prerequisites" icon={GitBranch}>
            <BriefList entries={waiting} empty="No tickets are waiting on prerequisites." expandLabel="waiting tickets"
              render={item => <li key={item.id}><TicketLink {...{ item, edit }} /><BlockerLinks {...{ item, items, edit }} /></li>} />
          </FocusSection>
          <FocusSection heading="Awaiting QA" icon={ListTodo}>
            <BriefList entries={awaitingQA} empty="No Engineering tickets are awaiting QA." expandLabel="QA handoffs"
              render={item => <li key={item.id}><TicketLink {...{ item, edit }} /><small><Status item={item} /></small></li>} />
          </FocusSection>
          <FocusSection heading={ownAssignments.length ? "Assigned to you" : "Outstanding assignments"} icon={ListTodo}
            action={<TextAction onClick={() => navigate("backlog")}>Open backlog</TextAction>}>
            <p className="sq-overview-note">{unassigned} unassigned</p>
            <BriefList entries={surfacedWork} empty="No outstanding delivery assignments."
              render={item => <li key={item.id}><TicketLink {...{ item, edit }} />
                <small>{people.get(item.assigneeId) || "Unassigned"} · <Status item={item} /></small></li>} />
          </FocusSection>
          <div id="squash-project-defects" className="sq-overview-anchor" tabIndex={-1}>
            <FocusSection heading="Open defects" icon={Bug} action={<TextAction onClick={() => navigate("bugs")}>Open bugs</TextAction>}>
              <p className="sq-overview-note">{triage.length} in triage</p>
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
          {objectives.length > 0 && <FocusSection heading="Planned objectives" icon={GitBranch}>
            <BriefList entries={objectives} expandLabel="objectives" render={item => <li key={item.id}>
              <TicketLink {...{ item, edit }} /><small><ScopedProgress item={item} /></small>
            </li>} />
          </FocusSection>}
          <FocusSection heading="Completed achievements" icon={Check} action={<TextAction onClick={() => navigate("tree")}>Open work tree</TextAction>}>
            <BriefList entries={[...audits, ...achievements]} empty="No verified releases, milestones, or objectives yet."
              render={item => <li key={item.id}><TicketLink {...{ item, edit }} /><small>{isRecordedAudit(item)
                ? "Recorded audit · No delivery scope" : <>{types[item.type]} complete &middot; <ScopedProgress item={item} /></>}</small></li>} />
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
