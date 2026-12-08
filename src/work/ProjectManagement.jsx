import { useId, useState } from "react";
import { ArrowRight } from "lucide-react";
import { hasUnmetPrerequisites, isBacklogItem, isBlocked, priorities } from "./workModel.js";

const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const isoDate = new Intl.DateTimeFormat("sv-SE");
const priorityOrder = Object.keys(priorities);
const previewSize = 5;

function compareDue(a, b) {
  return (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || a.number - b.number;
}

function comparePriority(a, b) {
  return priorityOrder.indexOf(b.priority) - priorityOrder.indexOf(a.priority) || compareDue(a, b);
}

function DueDate({ value }) {
  return <time dateTime={value}>{dateLabel.format(new Date(value + "T00:00:00Z"))}</time>;
}

function Queue({ title, entries, empty, open, detail, destination, action, navigate }) {
  const headingId = useId();
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  return <section className="sq-overview-focus" aria-labelledby={headingId}>
    <header>
      <h2 id={headingId}>{title}</h2>
      <button type="button" className="sq-overview-action" onClick={() => navigate(destination)}>
        {action}<ArrowRight size={15} aria-hidden="true" />
      </button>
    </header>
    {entries.length ? <>
      <ul id={listId} className="sq-overview-brief">
        {(expanded ? entries : entries.slice(0, previewSize)).map(item => <li key={item.id}>
          <button type="button" className="sq-overview-ticket" onClick={() => open(item)}>
            <span>#{item.number}</span><strong>{item.title}</strong>
          </button>
          <small>{detail(item)}</small>
        </li>)}
      </ul>
      {entries.length > previewSize && <button type="button" className="sq-overview-action"
        aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(!expanded)}>
        {expanded ? "Show fewer" : `Show all ${entries.length}`}
      </button>}
    </> : <p className="sq-overview-note">{empty}</p>}
  </section>;
}

export default function ProjectManagement({ model, people, open, navigate }) {
  if (model.role !== "owner") return <div className="wm-empty">
    <p>Project management is available to the project owner.</p>
    <button type="button" onClick={() => navigate("overview")}>Open overview</button>
  </div>;

  const today = isoDate.format(new Date());
  const active = model.items.filter(item => !item.archivedAt && !item.removedAt);
  const actionable = active.filter(item => isBacklogItem(item) && !(item.type === "bug" && item.status === "done"));
  const unassigned = actionable.filter(item => !item.assigneeId).sort(comparePriority);
  const triage = actionable.filter(item => item.type === "bug" && item.status === "backlog").sort(comparePriority);
  const overdue = actionable.filter(item => item.assigneeId && item.dueDate && item.dueDate < today).sort(compareDue);
  const blockers = active.filter(isBlocked).sort(comparePriority);
  const waiting = active.filter(item => !isBlocked(item) && hasUnmetPrerequisites(item)).sort(comparePriority);
  const releases = active.filter(item => item.type === "release" && !item.releaseDelivery &&
    (item.releaseVersion ? !item.releaseReady || item.dueDate && item.dueDate < today : isBlocked(item) || hasUnmetPrerequisites(item)))
    .sort(compareDue);

  return <div className="sq-project-overview"><div className="sq-overview-columns">
    <Queue title="Unassigned work" entries={unassigned} empty="No outstanding work is unassigned."
      action="Open backlog" destination="backlog" detail={item => `${priorities[item.priority]} priority`} {...{ open, navigate }} />
    <Queue title="Bug triage" entries={triage} empty="No bugs are awaiting triage."
      action="Open bugs" destination="bugs" detail={item => `${priorities[item.priority]} priority`} {...{ open, navigate }} />
    <Queue title="Overdue assignments" entries={overdue} empty="No outstanding assignments are overdue."
      action="Open backlog" destination="backlog" detail={item => <>{people[item.assigneeId] || "Assigned"} · <DueDate value={item.dueDate} /></>}
      {...{ open, navigate }} />
    <Queue title="Blockers" entries={blockers} empty="No work is blocked."
      action="Open work tree" destination="tree" detail={() => "Blocked"} {...{ open, navigate }} />
    <Queue title="Waiting on prerequisites" entries={waiting} empty="No outstanding prerequisites."
      action="Open work tree" destination="tree" detail={item => item.revalidationIds?.length
        ? "Revalidation required" : "Prerequisites outstanding"} {...{ open, navigate }} />
    <Queue title="Release risks" entries={releases} empty="No planned releases are overdue or awaiting readiness."
      action="Open work tree" destination="tree" detail={item => <>
        {item.releaseVersion && `${item.releaseVersion} · `}
        {item.releaseVersion ? item.releaseReady ? "Ready to deliver" : "Readiness pending" : isBlocked(item) ? "Blocked" : "Waiting on prerequisites"}
        {item.dueDate && <> · {item.dueDate < today ? "Overdue " : "Due "}<DueDate value={item.dueDate} /></>}
      </>} {...{ open, navigate }} />
  </div></div>;
}
