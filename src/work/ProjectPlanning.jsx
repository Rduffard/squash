import React, { useId, useState } from "react";
import { bugStatuses, priorities, statuses, types } from "./workModel.js";
import linty from "./linty-idle-poster.png";
import "./ProjectPlanning.css";

const releaseTypes = new Set(["release", "milestone"]);
const priorityOrder = Object.keys(priorities);

function currentStatus(item) {
  return (item.type === "bug" ? bugStatuses : statuses)[item.status];
}

function comparePriority(a, b) {
  return priorityOrder.indexOf(b.priority) - priorityOrder.indexOf(a.priority) || a.number - b.number;
}

function Progress({ value: { done, total }, label }) {
  return <div className="wm-plan-progress">
    <progress aria-label={label} max={total || 1} value={done} />
    <span>{done} / {total} marked done</span>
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

export function ProjectOverview({ project, model, edit, navigate }) {
  const published = new Map(model.items.map(item => [item.id, item]));
  const blocked = model.items.filter(item => item.status === "blocked").sort(comparePriority);
  const defects = model.items.filter(item => item.type === "bug" && !["done", "rejected"].includes(item.status)).sort(comparePriority);
  const releases = model.items.filter(item => !item.complete && releaseTypes.has(item.type)).sort((a, b) => a.number - b.number);
  const { total, done } = model.progress;

  return <div className="wm-project-overview">
    <header className="wm-overview-intro">
      <div>
        <h1>{project.name}</h1>
        {project.description && <p>{project.description}</p>}
      </div>
      <img className="sq-public-overview-linty" src={linty} width="384" height="288" alt="Linty, the orange caterpillar" />
    </header>
    {!published.size ? <section className="wm-overview-empty" aria-label="Empty project">
      <div><h2>No snapshot published</h2>
        <p>This project has shared its overview.</p>
      </div>
    </section> :
      <div className="wm-overview-metrics">
        <section className="wm-overview-completion" aria-label="Published progress">
          <h2>Published progress</h2>
          <strong>{total ? `${Math.round(done / total * 100)}%` : "—"}</strong>
          <Progress value={model.progress} label="Tickets marked done" />
        </section>
        <dl>
          <div><dt>Outstanding work</dt><dd>{total - done}</dd><button type="button" className="wm-plan-link" onClick={() => navigate("backlog")}>Open backlog <span aria-hidden="true">→</span></button></div>
          <div><dt>Blocked tickets</dt><dd data-tone={blocked.length ? "blocked" : undefined}>{blocked.length}</dd></div>
          <div><dt>Open defects</dt><dd>{defects.length}</dd></div>
        </dl>
      </div>}
    {published.size > 0 && <div className="wm-overview-grid">
      <div className="wm-overview-stack">
        <OverviewPanel heading="Releases and milestones"
          action={<button className="wm-plan-link" type="button" onClick={() => navigate("tree")}>Open plan <span aria-hidden="true">→</span></button>}>
          <OverviewList entries={releases} edit={edit} empty="No active releases or milestones."
            describe={item => <>{types[item.type]}{published.has(item.parentId) ? ` · ${published.get(item.parentId).title}` : ""}</>}
            trailing={item => <Progress value={item.progress} label={item.title + " completion"} />} />
        </OverviewPanel>
        <OverviewPanel heading="Blocked work">
          <OverviewList entries={blocked} edit={edit} empty="No published tickets are marked Blocked." describe={currentStatus}
            trailing={item => <span className="wm-plan-priority" data-priority={item.priority}>{priorities[item.priority]}</span>} />
        </OverviewPanel>
        <OverviewPanel heading="Open defects">
          <OverviewList entries={defects} edit={edit} empty="No open defects."
            describe={currentStatus} trailing={item => <span className="wm-plan-priority" data-priority={item.priority}>{priorities[item.priority]}</span>} />
        </OverviewPanel>
      </div>
      <div className="wm-overview-stack">
        <OverviewPanel heading="Explore the workspaces">
          <div className="wm-overview-disciplines">
            {[["engineering", "Engineering"], ["qa", "QA"]].map(([key, label]) => <div key={key}>
              <button type="button" className="wm-plan-link" onClick={() => navigate(key + "-work")}>
                {label} workspace <span aria-hidden="true">→</span>
              </button>
            </div>)}
            <p className="wm-overview-note">Browse delivery tickets in Engineering and follow bug handoffs in QA.</p>
          </div>
        </OverviewPanel>
      </div>
    </div>}
  </div>;
}
