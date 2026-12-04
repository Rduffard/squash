import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import WorkEditor, { Select, WorkDialog } from "./WorkEditor.jsx";
import { accessDenied, bugStatuses, bugsForQA, canEditTicket, canRecoverDraft, itemLabel, optionMap, planningTypes, priorities, projectAccessLost, statuses, types } from "./workModel.js";
import { ProjectMembers, ProjectVisibility, ProjectLifecycle } from "./ProjectAccess.jsx";
import ProjectDemo from "./ProjectDemo.jsx";
import ProjectInvitations from "./ProjectInvitations.jsx";
import { getRepo, getRepoIssues } from "../utils/githubApi.js";
import "./work.css";

function Progress({ progress, label = "Work complete" }) {
  const { done, total } = progress;
  return <span className="wm-progress">
    <progress aria-label={label} max={total || 1} value={done} />
    <span>{done}/{total} complete</span>
  </span>;
}

function Readiness({ item, items }) {
  if (item.complete) return <span className="wm-ready">Verified complete</span>;
  if (item.revalidationIds?.length) {
    const names = [...new Set([...item.revalidationIds, ...item.waitingOn])]
      .map(id => items.get(id)?.title || id).join(", ");
    return <span className="wm-waiting">Revalidation required ({names})</span>;
  }
  if (item.waitingOn.length) {
    const names = item.waitingOn.map(id => items.get(id)?.title).filter(Boolean).join(", ");
    return <span className="wm-waiting" title={names}>Waiting on {names}</span>;
  }
  if (item.status === "done") return <span className="wm-waiting">Historical Done</span>;
  if (item.readyToStart) return <span className="wm-ready">Ready to start</span>;
  return null;
}

function Card({ item, people, items, edit, change, disabled, setDragging }) {
  return <article className="wm-card" draggable={item.type !== "bug" && !disabled && !(item.automaticCompletion && item.complete)} onDragStart={event => {
    event.dataTransfer.setData("application/x-squash-item", item.id);
    event.dataTransfer.effectAllowed = "move";
    setDragging(item.id);
  }} onDragEnd={() => setDragging(null)}>
    <div className="wm-card-top">
      <span className="wm-type" data-type={item.type}>{types[item.type]}</span>
      <small title="Drag to move"><span aria-hidden="true">â ¿ </span>#{item.number}</small>
    </div>
    <button type="button" className="wm-item-title" onClick={() => edit(item)}>{item.title}</button>
    {item.parentId && <div className="wm-parent">{items.get(item.parentId)?.title}</div>}
    <Readiness item={item} items={items} />
    {item.labels.length > 0 && <div className="wm-labels">{item.labels.map(label => <span key={label}>{label}</span>)}</div>}
    {(item.dueDate || item.estimate != null) && <div className="wm-card-meta">
      {item.dueDate && <span>Due <time dateTime={item.dueDate}>{item.dueDate}</time></span>}
      {item.estimate != null && <span>{item.estimate} pts</span>}
    </div>}
    <div className="wm-card-edits">
      <Select options={priorities} aria-label={"Priority for " + item.title} disabled={disabled}
        value={item.priority} onChange={event => change(item, { priority: event.target.value })} />
      <Select options={people} placeholder="Unassigned" aria-label={"Assignee for " + item.title} disabled={disabled}
        value={item.assigneeId || ""} onChange={event => change(item, { assigneeId: event.target.value || null })} />
      {item.type === "bug" ? <span>{bugStatuses[item.status]}</span> : <Select className="wm-card-status" options={statuses} aria-label={"Move " + item.title} disabled={disabled || (item.automaticCompletion && item.complete)}
        value={item.complete ? "done" : item.status} onChange={event => change(item, { status: event.target.value })} />}
    </div>
  </article>;
}

function Kanban({ visible, items, people, edit, change, create, disabled, allowDrop, qa = false }) {
  const [dragging, setDragItem] = useState(null);
  const [over, setOver] = useState(null);
  const [mobileLane, setMobileLane] = useState("");
  const board = useRef(null);
  const autoScroll = useRef(null);
  const frame = useRef(0);
  const lanes = qa ? { ...statuses, review: "Ready for QA", in_qa: "In QA" } : statuses;
  const rank = Object.keys(priorities);

  useLayoutEffect(() => {
    const element = board.current;
    const viewport = window.visualViewport;
    function fit() {
      const top = element.getBoundingClientRect().top + window.scrollY;
      const available = (viewport?.height || window.innerHeight) - top - 16;
      const height = Math.max(260, Math.floor(available)) + "px";
      if (element.style.getPropertyValue("--wm-board-height") !== height) {
        element.style.setProperty("--wm-board-height", height);
      }
    }
    const observer = new ResizeObserver(fit);
    observer.observe(element.parentElement);
    window.addEventListener("resize", fit);
    viewport?.addEventListener("resize", fit);
    fit();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
      viewport?.removeEventListener("resize", fit);
      cancelAnimationFrame(frame.current);
    };
  }, []);

  function stopScroll() {
    autoScroll.current = null;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }

  function scrollNearEdge(body, y) {
    const { top, bottom, height } = body.getBoundingClientRect();
    const threshold = Math.min(48, height / 3);
    const step = y < top + threshold ? -1 : y > bottom - threshold ? 1 : 0;
    if (!step || body.scrollHeight <= body.clientHeight) {
      stopScroll();
      return;
    }
    autoScroll.current = { body, step };
    if (frame.current) return;
    function advance() {
      const target = autoScroll.current;
      if (!target) return;
      const before = target.body.scrollTop;
      target.body.scrollTop += target.step * 10;
      if (target.body.scrollTop === before) {
        stopScroll();
        return;
      }
      frame.current = requestAnimationFrame(advance);
    }
    frame.current = requestAnimationFrame(advance);
  }
  function setDragging(id) {
    setDragItem(id);
    if (!id) {
      setOver(null);
      stopScroll();
    }
  }
  return <>
    <label className="wm-mobile-lane">Board column
      <Select options={lanes} placeholder="All columns" value={mobileLane}
        onChange={event => setMobileLane(event.target.value)} />
    </label>
    <div className={qa ? "wm-board wm-board--qa" : "wm-board"} ref={board} aria-label="Kanban board">
      {Object.entries(lanes).map(([status, name]) => {
        const lane = visible.filter(item => (item.complete ? "done" : item.status) === status)
          .sort((a, b) => rank.indexOf(b.priority) - rank.indexOf(a.priority) || a.number - b.number);
        return <section key={status} data-status={status} data-mobile-hidden={Boolean(mobileLane && mobileLane !== status)}
          className={"wm-lane" + (over === status ? " wm-lane--hover" : "")}
          onDragOver={event => {
            if (!dragging || !allowDrop) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setOver(status);
            scrollNearEdge(event.currentTarget.querySelector(".wm-lane-body"), event.clientY);
          }} onDragLeave={event => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
              setOver(null);
              stopScroll();
            }
          }} onDrop={event => {
            if (!dragging || !allowDrop) return;
            event.preventDefault();
            const item = items.get(event.dataTransfer.getData("application/x-squash-item"));
            if (item && status !== "in_qa" && item.status !== status) change(item, { status });
            setDragging(null);
          }}>
          <header className="wm-lane-head">
            <h3><i aria-hidden="true" />{name}<span>{status === "done" ? lane.filter(item => item.complete).length : lane.length}</span></h3>
            {create && status !== "in_qa" && <button type="button" aria-label={"Add item to " + name} onClick={() => create({ status })}>+</button>}
          </header>
          <div className="wm-lane-body" role="region" aria-label={name + " tickets"} tabIndex={0}>
            {lane.map(item => <Card key={item.id} {...{ item, people, items, edit, change, disabled, setDragging }} />)}
            {!lane.length && <p className="wm-lane-empty">No work items</p>}
          </div>
        </section>;
      })}
    </div>
  </>;
}

function WorkTree({ visible, all, items, edit, create }) {
  const [collapsed, setCollapsed] = useState(() => new Set());
  const id = React.useId();
  const included = new Set();
  for (const item of visible) {
    let ancestor = item;
    while (ancestor && !included.has(ancestor.id)) {
      included.add(ancestor.id);
      ancestor = items.get(ancestor.parentId);
    }
  }
  const groups = new Map();
  for (const item of all) {
    if (!included.has(item.id)) continue;
    if (!groups.has(item.parentId)) groups.set(item.parentId, []);
    groups.get(item.parentId).push(item);
  }

  function branch(parentId) {
    return <ul id={parentId ? id + parentId : undefined}>
      {(groups.get(parentId) || []).map(item => {
        const expandable = groups.has(item.id);
        const open = !collapsed.has(item.id);
        return <li key={item.id}>
          <div className="wm-tree-row">
            {expandable ? <button type="button" className="wm-tree-toggle"
              aria-label={(open ? "Collapse " : "Expand ") + item.title} aria-expanded={open}
              aria-controls={open ? id + item.id : undefined} onClick={() => setCollapsed(previous => {
                const next = new Set(previous);
                if (next.has(item.id)) next.delete(item.id);
                else next.add(item.id);
                return next;
              })}>{open ? "â–¾" : "â–¸"}</button> : <span className="wm-tree-toggle" />}
            <span className="wm-type" data-type={item.type}>{types[item.type]}</span>
            <button type="button" onClick={() => edit(item)} className="wm-item-title">{itemLabel(item)}</button>
            <span className="wm-tree-state">{item.complete || item.status === "done" || item.waitingOn.length || item.readyToStart
              ? <Readiness item={item} items={items} /> : (item.type === "bug" ? bugStatuses : statuses)[item.status]}</span>
            <Progress progress={item.type === "sprint" && !item.revalidationIds ? sprintProgress(all, item.id) : item.progress}
              label={item.title + " progress"} />
            {create && item.type !== "subtask" && item.type !== "sprint" && <button className="wm-tree-add" type="button"
              aria-label={"Add child to " + item.title} onClick={() =>
                create({ parentId: item.id, type: ["task", "bug"].includes(item.type) ? "subtask"
                  : ({ milestone: "release", release: "epic", epic: "story" })[item.type] || "task" })}>+</button>}
          </div>
          {expandable && open && branch(item.id)}
        </li>;
      })}
    </ul>;
  }

  return <section className="wm-tree" aria-label="Work tree">
    <header className="wm-tree-head">
      <h3>Project hierarchy</h3>
      <div className="wm-actions">
        <button type="button" onClick={() => setCollapsed(new Set())}>Expand all</button>
        <button type="button" onClick={() => setCollapsed(new Set(all.map(item => item.id)))}>Collapse all</button>
      </div>
    </header>
    {included.size ? branch(null) : <p className="wm-empty">No work items match this view.</p>}
  </section>;
}

function sprintProgress(items, id) {
  const assigned = items.filter(item => item.sprintId === id);
  return { done: assigned.filter(item => item.complete).length, total: assigned.length };
}

function ProjectDialog({ api, onClose, onCreated, onChanged, project, root, work, onRemoved }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState(project ? (project.archivedAt ? "lifecycle" : "member") : "project");
  const member = mode === "member";
  const visibility = mode === "visibility";
  const lifecycle = mode === "lifecycle";
  const invitations = mode === "invitations";
  const demo = mode === "demo";
  const managed = Boolean(project?.role);

  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      const result = await api(member ? root + "/members" : "/squash/projects" + (project && mode === "edit" ? "/" + project._id : ""), {
        method: mode === "edit" ? "PATCH" : "POST", body,
      });
      if (member) onChanged();
      else onCreated(result);
      onClose();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <WorkDialog title={project ? "Project settings" : "Create project"} onClose={onClose}>
    {project && <nav className="wm-tabs wm-dialog-tabs" aria-label="Project settings">
      <button type="button" disabled={Boolean(project.archivedAt)} aria-pressed={member} onClick={() => { setMode("member"); setError(""); }}>Members</button>
      <button type="button" disabled={Boolean(project.archivedAt)} aria-pressed={mode === "edit"} onClick={() => { setMode("edit"); setError(""); }}>Project details</button>
      {managed && <button type="button" disabled={Boolean(project.archivedAt)} aria-pressed={visibility} onClick={() => { setMode("visibility"); setError(""); }}>Visibility</button>}
      {managed && <button type="button" disabled={Boolean(project.archivedAt)} aria-pressed={invitations}
        onClick={() => { setMode("invitations"); setError(""); }}>Invitations</button>}
      {managed && <button type="button" disabled={Boolean(project.archivedAt)} aria-pressed={demo}
        onClick={() => { setMode("demo"); setError(""); }}>Public demo</button>}
      {managed && <button type="button" aria-pressed={lifecycle} onClick={() => { setMode("lifecycle"); setError(""); }}>Lifecycle</button>}
    </nav>}
    {error && <p className="wm-error" role="alert">{error}</p>}
    {demo ? <ProjectDemo api={api} project={project} items={work} onChanged={result => { onCreated(result); onChanged(); }} /> :
      invitations ? <ProjectInvitations api={api} project={project} /> :
      lifecycle ? <ProjectLifecycle api={api} project={project} onChanged={result => { onCreated(result); onChanged(); }} onRemoved={onRemoved} /> :
      managed && member ? <ProjectMembers api={api} root={"/squash/projects/" + project._id + "/members"} onChanged={onChanged} /> :
      visibility ? <ProjectVisibility api={api} project={project} onChanged={result => { onCreated(result); onChanged(); }} /> :
    <form key={mode} className="wm-form wm-form--single" onSubmit={submit}>
      {member ? <label>Crossworld account email<input type="email" name="email" required autoFocus /></label> :
        <>
          <label>Name<input name="name" minLength={2} maxLength={80} defaultValue={project?.name} required autoFocus /></label>
          <label>Description<textarea name="description" rows={3} maxLength={1000} defaultValue={project?.description} /></label>
          {project && <label>GitHub repository<input name="repoFullName" defaultValue={project.repoFullName || ""} placeholder="owner/repository" /></label>}
        </>}
      <footer className="wm-actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button className="wm-primary" disabled={busy}>{member ? "Add member" : mode === "edit" ? "Save project" : "Create project"}</button>
      </footer>
    </form>}
  </WorkDialog>;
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
  return <div>
    <a href={"https://github.com/" + name}>GitHub repository</a>
    {!info && <p role="status">Loading repository data?</p>}
    {info?.error && <p>{info.error}</p>}
    {info?.repo && <>
      <p>{info.repo.stargazers_count} stars ? {info.repo.forks_count} forks ? {info.repo.open_issues_count} open issues</p>
      <ul>{info.issues.map(issue => <li key={issue.id}><a href={issue.html_url}>{issue.title}</a></li>)}</ul>
    </>}
  </div>;
}

function ProjectWorkspace({ api, project, view, setView, onCreated, snapshot, keepDraft, onUnavailable, linkedItemId }) {
  const projectId = project._id;
  const closeUnavailable = useCallback(() => onUnavailable(projectId), [onUnavailable, projectId]);
  const checkpoint = useCallback(value => keepDraft(projectId, value), [keepDraft, projectId]);
  const root = "/squash/projects/" + project._id + "/work";
  const [model, setModel] = useState(null);
  const [mutationErrors, setMutationErrors] = useState({});
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [priority, setPriority] = useState("");
  const [assignee, setAssignee] = useState("");
  const [sprint, setSprint] = useState("");
  const [readiness, setReadiness] = useState("");
  const [itemType, setItemType] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [bugStatus, setBugStatus] = useState("");
  const [manualSelection, setManualSelection] = useState(null);
  const [dismissedLink, setDismissedLink] = useState("");
  const linked = linkedItemId && model?.items.find(item => item.id === linkedItemId);
  const selection = manualSelection || (linked && dismissedLink !== linkedItemId ? {
    ...linked, editable: canEditTicket(model, linked),
  } : null);
  function setSelection(item) {
    if (linkedItemId) setDismissedLink(linkedItemId);
    setManualSelection(item);
  }
  const [projectSettings, setProjectSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [recovering, setRecovering] = useState(false);
  const recoveryRequest = useRef(null);
  useLayoutEffect(() => () => recoveryRequest.current?.abort(), [api, root]);
  const [recoveryError, setRecoveryError] = useState("");
  const [recovered, setRecovered] = useState(null);
  const refreshData = useCallback(() => setRefresh(value => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let sequence = 0;
    async function load() {
      if (document.hidden) return;
      const request = ++sequence;
      try {
        const data = await api(root, { signal: controller.signal });
        if (!controller.signal.aborted && request === sequence) {
          setModel(data);
          if (data.role && !["owner", "worker"].includes(data.role)) {
            setManualSelection(previous => previous?.editable ? null : previous);
            setProjectSettings(false);
          }
          setError("");
        }
      } catch (failure) {
        if (!controller.signal.aborted && request === sequence) {
          if (accessDenied(failure)) {
            onUnavailable(projectId);
            return;
          }
          setError(failure.message);
        }
      }
    }
    load();
    const timer = setInterval(load, 7000);
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [api, root, refresh, onUnavailable, projectId]);

  function dismissMutation(key) {
    setMutationErrors(previous => {
      const remaining = { ...previous };
      delete remaining[key];
      return remaining;
    });
  }

  async function change(item, patch) {
    const key = item.id + ":" + Object.keys(patch).sort().join(",");
    setBusy(true);
    try {
      await api(root + "/" + item.id, { method: "PATCH", body: { ...patch, version: item.version } });
      dismissMutation(key);
    } catch (failure) {
      if (projectAccessLost(failure)) { closeUnavailable(); return; }
      setMutationErrors(previous => ({
        ...previous, [key]: { title: item.title, message: failure.message },
      }));
    } finally {
      refreshData();
      setBusy(false);
    }
  }

  if (!model) return <div className="wm-empty" role={error ? "alert" : "status"}>
    {error || "Loading project workâ€¦"} {error && <button onClick={() => { setError(""); refreshData(); }}>Retry</button>}
  </div>;

  const people = optionMap(model.people, person => person.name);
  const items = new Map(model.items.map(item => [item.id, item]));
  const searchText = search.trim().toLowerCase();
  const qa = view.startsWith("qa-");
  const board = view.endsWith("board");
  const list = ["tasks", "bugs", "qa-tasks", "qa-bugs"].includes(view);
  const visible = model.items.filter(item =>
    (view !== "backlog" || !item.complete) &&
    (view !== "releases" || ["release", "milestone"].includes(item.type)) &&
    (view !== "bugs" || item.type === "bug" && (bugStatus === "all" ||
      (bugStatus ? item.status === bugStatus : ["backlog", "ready", "in_progress"].includes(item.status)))) &&
    (view !== "qa-bugs" || item.type === "bug" && bugsForQA.has(item.status)) &&
    (!["tasks", "qa-tasks"].includes(view) || !planningTypes.has(item.type) && item.type !== "bug") &&
    (!["engineering-board", "tree", "tasks", "qa-board", "qa-tasks"].includes(view) ||
      (item.type === "bug" ? (view === "tree" || (qa ? bugsForQA.has(item.status) : ["backlog", "ready", "in_progress"].includes(item.status))) :
        (item.discipline === "qa") === qa)) &&
    (showArchived || !item.archivedAt) &&
    (!searchText || [item.title, item.description, "#" + item.number, ...item.labels].some(text => text.toLowerCase().includes(searchText))) &&
    (!priority || item.priority === priority) &&
    (!assignee || (item.assigneeId || "unassigned") === assignee) &&
    (!sprint || (item.sprintIds || (item.sprintId ? [item.sprintId] : [])).includes(sprint) ||
      (sprint === "unscheduled" && !(item.sprintIds?.length || item.sprintId)) || item.id === sprint) &&
    (!readiness || (readiness === "ready" ? item.readyToStart : item.waitingOn.length > 0)) &&
    (!itemType || item.type === itemType) &&
    (!board || itemType || !planningTypes.has(item.type)));
  const sprintSelected = Boolean(sprint && sprint !== "unscheduled");
  const canCreate = !project.archivedAt && (!model.role || ["owner", "worker", "qa"].includes(model.role));
  const offer = !project.archivedAt && !selection && snapshot && canRecoverDraft(model, snapshot) &&
    (!project.role || ["owner", "worker", "qa"].includes(project.role));
  async function recover() {
    recoveryRequest.current?.abort();
    const controller = new AbortController();
    recoveryRequest.current = controller;
    setRecovering(true);
    setRecoveryError("");
    try {
      const fresh = await api(root, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setModel(fresh);
      if (!canRecoverDraft(fresh, snapshot)) {
        setRecoveryError("Your current permissions do not allow draft recovery.");
        return;
      }
      const item = snapshot.id ? fresh.items.find(entry => entry.id === snapshot.id) : snapshot.draft;
      if (!item) {
        setRecoveryError("The original item is unavailable.");
        return;
      }
      setRecovered(snapshot);
      setSelection({ ...item, editable: true });
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (accessDenied(failure)) onUnavailable(projectId);
      else setRecoveryError(failure.message);
    } finally {
      if (recoveryRequest.current === controller) setRecovering(false);
    }
  }
  function open(item) {
    setRecovered(null);
    const editable = !project.archivedAt && !item.archivedAt &&
      (item.id ? canEditTicket(model, item) : canCreate);
    setSelection({ ...item, editable });
  }

  const create = canCreate && !offer && (model.role !== "qa" || qa || view === "bugs") ? defaults => {
    const type = defaults.type || (["bugs", "qa-bugs"].includes(view) ? "bug" : view === "releases" ? "release" : itemType || "task");
    open({ discipline: qa ? "qa" : "engineering", sprintId: sprintSelected && type !== "sprint" ? sprint : null, ...defaults,
      type, ...(type === "bug" && { status: "backlog" }) });
  } : null;
  const progress = sprintSelected ? (items.get(sprint)?.revalidationIds ? items.get(sprint).progress : sprintProgress(model.items, sprint)) : model.progress;

  const overview = view === "overview";
  const reports = view === "reports";
  return <>
    <nav className="wm-workspaces" aria-label="Project navigation">
      {[
        ["Project", [["overview", "Overview"], ["backlog", "Backlog"], ["releases", "Releases and Milestones"]]],
        ["Engineering", [["engineering-board", "Board"], ["tree", "Work Tree"], ["tasks", "Tasks"], ["bugs", "Bugs"]]],
        ["QA", [["qa-board", "Board"], ["qa-tasks", "Testing Tasks"], ["qa-bugs", "Bug Validations"]]],
        ["Shared", [["reports", "Reports"]]],
      ].map(([group, destinations]) => <div className="wm-tabs" role="group" aria-label={group} key={group}>
        <strong>{group}</strong>
        {destinations.map(([key, label]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>)}
        {group === "Shared" && model.canAddMembers && <button type="button" onClick={() => setProjectSettings(true)}>Project settings</button>}
      </div>)}
    </nav>
    {project.archivedAt && <p role="status">Archived project</p>}
    <div className="wm-summary">
      <Progress progress={progress} label={sprintSelected ? "Sprint progress" : "Project progress"} />
      <div className="wm-actions">
        <button type="button" onClick={() => { setError(""); refreshData(); }}>Refresh</button>
        {!overview && !reports && <label className="wm-check"><input type="checkbox" checked={showArchived} onChange={event => setShowArchived(event.target.checked)} />Show archived</label>}
        {create && !overview && !reports && <button type="button" className="wm-primary" onClick={() => create({})}>+ New item</button>}
      </div>
    </div>
    {offer && <div className="wm-actions" role="group" aria-label="Retained draft">
      <p>Unsaved work is available. Recover it to continue editing or discard it.</p>
      <button type="button" disabled={recovering} onClick={recover}>Recover draft</button>
      <button type="button" disabled={recovering} onClick={() => { checkpoint(null); setRecoveryError(""); }}>Discard draft</button>
    </div>}
    {!selection && snapshot && snapshot.actorId === model.actorId && !offer && <p role="status">Access changed. Unsaved work is retained in this tab.</p>}
    {recoveryError && <p role="alert">{recoveryError}</p>}
    {!overview && !reports && <div className="wm-filters">
      {view === "bugs" && <Select aria-label="Filter by bug status" placeholder="Needs development" options={{ all: "All bug statuses", ...bugStatuses }}
        value={bugStatus} onChange={event => setBugStatus(event.target.value)} />}
      <input type="search" placeholder="Search workâ€¦" aria-label="Search work" value={search}
        onChange={event => setSearch(event.target.value)} />
      <Select placeholder="All priorities" options={priorities} aria-label="Filter by priority" value={priority}
        onChange={event => setPriority(event.target.value)} />
      <Select placeholder="All assignees" options={{ unassigned: "Unassigned", ...people }} aria-label="Filter by assignee"
        value={assignee} onChange={event => setAssignee(event.target.value)} />
      <Select placeholder="All sprints" options={{ unscheduled: "No sprint", ...optionMap(model.items.filter(item => item.type === "sprint")) }}
        aria-label="Filter by sprint" value={sprint} onChange={event => setSprint(event.target.value)} />
      <Select placeholder="All readiness" options={{ ready: "Ready to start", waiting: "Waiting on prerequisites" }}
        aria-label="Filter by readiness" value={readiness} onChange={event => setReadiness(event.target.value)} />
      <Select placeholder={view === "tree" ? "All types" : "Delivery work"} options={types} aria-label="Filter by type"
        value={itemType} onChange={event => setItemType(event.target.value)} />
    </div>}
    {linkedItemId && !linked && <p role="status">Work item unavailable.</p>}
    {error && <p className="wm-error" role="alert">{error}</p>}
    {Object.entries(mutationErrors).map(([key, failure]) =>
      <p key={key} className="wm-error" role="alert">{failure.title}: {failure.message} <button type="button"
        onClick={() => dismissMutation(key)}>Dismiss</button></p>)}
    {overview ? <section className="wm-empty wm-overview">
      <h3>{project.name}</h3>
      <p>{project.description}</p>
      {project.repoFullName && <RepositoryOverview key={project.repoFullName} name={project.repoFullName} />}
    </section> : reports ? <section className="wm-tree" aria-label="Project completion report">
      <h3>Release and milestone completion</h3>
      {model.items.filter(item => ["release", "milestone"].includes(item.type) && !item.archivedAt).map(item =>
        <article className="wm-card" key={item.id}><button className="wm-item-title" onClick={() => open(item)}>{item.title}</button>
          <Progress progress={item.progress} label={item.title} /></article>)}
      {!model.items.some(item => ["release", "milestone"].includes(item.type) && !item.archivedAt) && <p>No releases or milestones yet.</p>}
    </section> : board ?
      <Kanban {...{ visible, items, people, change, create, qa }} edit={open} disabled={busy || !canCreate} allowDrop={!busy && canCreate} /> :
      list ? <section className="wm-tree" aria-label={view === "qa-bugs" ? "Bug validations" : "Tickets"}>
        {visible.length ? visible.map(item => <Card key={item.id} {...{ item, items, people, change }} edit={open} disabled setDragging={() => {}} />) : <p>No matching tickets.</p>}
      </section> : <WorkTree {...{ visible, items, create }} all={model.items} edit={open} />}
    {selection && <WorkEditor key={selection.id || "new"} {...{ selection, model, api, root, recovered }}
      onReportBug={selection.id && selection.discipline === "qa" && selection.type !== "bug" && !selection.archivedAt &&
        ["owner", "qa"].includes(model.role) && !project.archivedAt
        ? () => open({ type: "bug", testingTaskId: selection.id }) : undefined} projectArchived={Boolean(project.archivedAt)}
      onDraft={selection.editable ? checkpoint : undefined}
      onUnavailable={closeUnavailable} onChanged={refreshData}
      onRecoveryDenied={fresh => { setModel(fresh); setRecovered(null); setSelection(null); }}
      onDismiss={recovered ? () => { setRecovered(null); setSelection(null); } : undefined} onClose={() => {
        if (selection.editable) checkpoint(null);
        setRecovered(null);
        setSelection(null);
      }} />}
    {projectSettings && <ProjectDialog {...{ api, project, root, onCreated }} work={model.items} onChanged={refreshData} onRemoved={closeUnavailable}
      onClose={() => setProjectSettings(false)} />}
  </>;
}

export default function WorkManagement({ api, initialProjectId = "", linkedItemId, linkedProject, projectsLink, onProjectsChanged, onSignOut, initialView }) {
  const [projects, setProjects] = useState(null);
  const [drafts, setDrafts] = useState({});
  const keepDraft = useCallback((id, value) => {
    setDrafts(previous => {
      if (value) {
        if (JSON.stringify(previous[id]) === JSON.stringify(value)) return previous;
        return { ...previous, [id]: value };
      }
      if (!previous[id]) return previous;
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }, []);
  const onUnavailable = useCallback(id => {
    setProjects(previous => previous && previous.filter(project => project._id !== id));
    setRequest(value => value + 1);
  }, []);
  const [selectedId, setProjectId] = useState(initialProjectId);
  const projectId = linkedProject ? initialProjectId : selectedId;
  const [view, setView] = useState(initialView || "engineering-board");

  const [error, setError] = useState("");
  const [addingProject, setAddingProject] = useState(false);
  const [request, setRequest] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let latest = 0;
    async function load() {
      if (document.hidden) return;
      const id = ++latest;
      try {
        const data = await api("/squash/projects", { signal: controller.signal });
        if (controller.signal.aborted || id !== latest) return;
        setProjects(data);
        setError("");
      } catch (failure) {
        if (!controller.signal.aborted && id === latest) setError(failure.message);
      }
    }
    load();
    const timer = setInterval(load, 15000);
    document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [api, request]);

  const hasUnavailableDraft = projects && Object.keys(drafts).some(id => !projects.some(item => item._id === id));
  const project = projectId ? projects?.find(item => item._id === projectId) : projects?.[0];
  function onCreated(created) {
    setProjectId(created._id);
    setProjects(previous => previous.some(item => item._id === created._id)
      ? previous.map(item => item._id === created._id ? created : item)
      : [...previous, created]);
    linkedProject?.(created._id);
    onProjectsChanged?.(created);
    setRequest(value => value + 1);
  }

  return <section className="wm" aria-label="Project work">
    <header className="wm-header">
      <div>
        <h2>Work Management</h2>
      </div>
      <div className="wm-actions">
        {projects?.length > 0 && <Select aria-label="Project" placeholder={project ? undefined : "Select a project"} options={Object.fromEntries(projects.map(item => [item._id, item.name + (item.role !== "owner" ? " (shared)" : "") + (item.archivedAt ? " (archived)" : "")]))}
          value={project?._id || ""} onChange={event => {
            if (!event.target.value) return;
            setProjectId(event.target.value);
            linkedProject?.(event.target.value);
          }} />}
        <button type="button" disabled={!projects} onClick={() => setAddingProject(true)}>+ Project</button>
        {onSignOut && <button type="button" onClick={onSignOut}>Disconnect Squash</button>}
      </div>
    </header>
    {error ? <p className="wm-error" role="alert">{error} <button type="button" onClick={() => setRequest(value => value + 1)}>Retry</button></p> :
      !projects ? <p className="wm-empty" role="status">Loading projectsâ€¦</p> : null}
    {hasUnavailableDraft && <p role="status">Access changed. Unsaved work is retained in this tab.</p>}
    {projects && !project && (projectId
      ? <div className="wm-empty" role="status"><p>Project unavailable</p>{projectsLink}</div>
      : <p className="wm-empty">Create a project to start organizing your work.</p>)}
    {project && <ProjectWorkspace key={project._id + ":" + (project.role || "")} {...{ api, project, onCreated, keepDraft, onUnavailable, linkedItemId, view, setView }} snapshot={drafts[project._id]} />}
    {addingProject && <ProjectDialog {...{ api, onCreated }} onClose={() => setAddingProject(false)} />}
  </section>;
}
