import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import WorkEditor, { Select, WorkDialog } from "./WorkEditor.jsx";
import { accessDenied, bugStatuses, bugsForQA, canEditTicket, canRecoverDraft, optionMap, planningTypes, priorities, projectAccessLost, statuses, types } from "./workModel.js";
import { ProjectMembers, ProjectVisibility, ProjectLifecycle } from "./ProjectAccess.jsx";
import ProjectDemo from "./ProjectDemo.jsx";
import ProjectInvitations from "./ProjectInvitations.jsx";
import { ChevronRight, Columns3, List, Plus, RotateCw, Search, SlidersHorizontal } from "lucide-react";
import WorkspaceLayout from "./WorkspaceLayout.jsx";
import ProjectExplorer from "./ProjectExplorer.jsx";
import { labels, workspaceView } from "./workspaceViews.js";
import { TicketCard, TicketList } from "./WorkTickets.jsx";
import { ProjectOverview, ProjectHierarchy } from "./ProjectPlanning.jsx";
import { useWorkspacePreference } from "../hooks/useWorkspacePreference.js";
import useVisibleRefresh from "../hooks/useVisibleRefresh.js";
import "./work.css";

function Progress({ progress, label = "Work complete" }) {
  const { done, total } = progress;
  return <span className="wm-progress">
    <progress aria-label={label} max={total || 1} value={done} />
    <span>{done}/{total} complete</span>
  </span>;
}

function Kanban({ visible, items, people, edit, change, create, canEdit, canAssign, busy, allowDrop, selectedId, filtered, qa = false }) {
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

  function scrollNearEdge(body, x, y) {
    const { top, bottom, height } = body.getBoundingClientRect();
    const threshold = Math.min(48, height / 3);
    const step = y < top + threshold ? -1 : y > bottom - threshold ? 1 : 0;
    const { left, right } = board.current.getBoundingClientRect();
    const horizontal = x > right - 35 ? 1 : x > 0 && x < left + 35 ? -1 : 0;
    if ((!step || body.scrollHeight <= body.clientHeight) && (!horizontal || board.current.scrollWidth <= board.current.clientWidth)) {
      stopScroll();
      return;
    }
    autoScroll.current = { body, step, horizontal };
    if (frame.current) return;
    function advance() {
      const target = autoScroll.current;
      if (!target) return;
      const before = target.body.scrollTop;
      target.body.scrollTop += target.step * 10;
      const previousLeft = board.current.scrollLeft;
      board.current.scrollLeft += target.horizontal * 8;
      if (target.body.scrollTop === before && board.current.scrollLeft === previousLeft) {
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
    <div className={qa ? "wm-board wm-board--qa" : "wm-board"} ref={board} role="region" tabIndex={0} aria-label="Kanban board">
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
            scrollNearEdge(event.currentTarget.querySelector(".wm-lane-body"), event.clientX, event.clientY);
          }} onDragLeave={event => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
              setOver(null);
              stopScroll();
            }
          }} onDrop={event => {
            if (!dragging || !allowDrop) return;
            event.preventDefault();
            const item = items.get(event.dataTransfer.getData("application/x-squash-item"));
            if (item && item.type !== "bug" && canEdit(item) && status !== "in_qa" && item.status !== status) change(item, { status });
            setDragging(null);
          }}>
          <header className="wm-lane-head">
            <h3><i aria-hidden="true" />{name}<span title={status === "done" ? lane.filter(item => item.complete).length + " verified complete" : undefined}>{lane.length}</span></h3>
            {create && status !== "in_qa" && <button type="button" aria-label={"Add item to " + name} onClick={() => create({ status })}>+</button>}
          </header>
          <div className="wm-lane-body" role="region" aria-label={name + " tickets"} tabIndex={0}>
            {lane.map(item => <TicketCard key={item.id} {...{ item, people, items, edit, change, canAssign, busy, setDragging }} canEdit={canEdit(item)} selected={item.id === selectedId} />)}
            {!lane.length && <p className="wm-lane-empty">{filtered ? "No matching tickets" : "No tickets yet"}</p>}
          </div>
        </section>;
      })}
    </div>
  </>;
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

function ProjectWorkspace({ api, project, view, setView, format, setFormat, onCreated, snapshot, keepDraft, onUnavailable, linkedItemId, projectSettings, closeSettings }) {
  const projectId = project._id;
  const closeUnavailable = useCallback(() => onUnavailable(projectId), [onUnavailable, projectId]);
  const checkpoint = useCallback((value, ticketId) => keepDraft(projectId, value, ticketId), [keepDraft, projectId]);
  const root = "/squash/projects/" + project._id + "/work";
  const [model, setModel] = useState(null);
  const [mutationErrors, setMutationErrors] = useState({});
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const filtersId = useId();
  const [priority, setPriority] = useState("");
  const [assignee, setAssignee] = useState("");
  const [sprint, setSprint] = useState("");
  const [readiness, setReadiness] = useState("");
  const [itemType, setItemType] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [bugStatus, setBugStatus] = useState("");
  const [manualSelection, setManualSelection] = useState(null);
  const [lastSelectedId, setLastSelectedId] = useState(null);
  const [handledLink, setHandledLink] = useState("");
  const linked = linkedItemId && model?.items.find(item => item.id === linkedItemId);
  if (model && (linkedItemId || "") !== handledLink) {
    setHandledLink(linkedItemId || "");
    if (linked && !snapshot) {
      setLastSelectedId(linked.id);
      setManualSelection({ ...linked, editable: !project.archivedAt && !linked.archivedAt && canEditTicket(model, linked) });
    }
  }
  const selection = manualSelection;
  const setSelection = setManualSelection;
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [recovering, setRecovering] = useState(false);
  const recoveryRequest = useRef(null);
  useLayoutEffect(() => () => recoveryRequest.current?.abort(), [api, root]);
  const [recoveryError, setRecoveryError] = useState("");
  const [recovered, setRecovered] = useState(null);
  const refreshData = useCallback(() => setRefresh(value => value + 1), []);

  const loadWork = useCallback(async signal => {
    try {
      const data = await api(root, { signal });
      if (signal.aborted) return;
      setModel(data);
      if (data.role) setManualSelection(previous => {
        if (!previous?.editable) return previous;
        if (previous.id) {
          const current = data.items.find(item => item.id === previous.id);
          return current && canEditTicket(data, current) ? previous : null;
        }
        return ["owner", "worker"].includes(data.role) ||
          data.role === "qa" && (previous.discipline === "qa" || previous.type === "bug") ? previous : null;
      });
      setError("");
    } catch (failure) {
      if (signal.aborted) return;
      if (accessDenied(failure)) onUnavailable(projectId);
      else setError(failure.message);
    }
  }, [api, root, onUnavailable, projectId]);
  useVisibleRefresh(loadWork, 7000, true, refresh);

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
    {error || "Loading project work…"} {error && <button onClick={() => { setError(""); refreshData(); }}>Retry</button>}
  </div>;

  const people = optionMap(model.people, person => person.name);
  const items = new Map(model.items.map(item => [item.id, item]));
  const searchText = search.trim().toLowerCase();
  const qa = view.startsWith("qa-");
  const work = view === "engineering-work" || view === "qa-work";
  const board = work && format === "board";
  const list = work || view === "bugs" || view === "qa-bugs";
  const visible = model.items.filter(item =>
    (view !== "backlog" || !item.complete) &&
    (view !== "bugs" || item.type === "bug" && (bugStatus === "all" ||
      (bugStatus ? item.status === bugStatus : ["backlog", "ready", "in_progress"].includes(item.status)))) &&
    (view !== "qa-bugs" || item.type === "bug" && bugsForQA.has(item.status)) &&
    (!work && view !== "tree" ||
      (item.type === "bug" ? (view === "tree" || (qa ? bugsForQA.has(item.status) : ["backlog", "ready", "in_progress"].includes(item.status))) :
        (item.discipline === "qa") === qa)) &&
    (showArchived || !item.archivedAt) &&
    (!searchText || [item.title, item.description, "#" + item.number, ...item.labels].some(text => text.toLowerCase().includes(searchText))) &&
    (!priority || item.priority === priority) &&
    (!assignee || (item.assigneeId || "unassigned") === assignee) &&
    (!sprint || (item.sprintIds || (item.sprintId ? [item.sprintId] : [])).includes(sprint) ||
      (sprint === "unscheduled" && !(item.sprintIds?.length || item.sprintId)) || item.id === sprint) &&
    (!readiness || (readiness === "ready" ? item.readyToStart : item.waitingOn.length > 0 || item.status === "blocked" || item.revalidationIds?.length > 0)) &&
    (!itemType || item.type === itemType) &&
    (!work || itemType || !planningTypes.has(item.type)));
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
      if (item.id) setLastSelectedId(item.id);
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
    if (item.id) setLastSelectedId(item.id);
    setRecovered(null);
    const editable = !snapshot && !project.archivedAt && !item.archivedAt &&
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
  const filterCount = [view === "bugs" && bugStatus, priority, assignee, sprint, readiness, itemType, showArchived].filter(Boolean).length;
  const filtered = Boolean(searchText || filterCount);
  const { group, label } = labels[view];
  function resetFilters() {
    setSearch("");
    setBugStatus("");
    setPriority("");
    setAssignee("");
    setSprint("");
    setReadiness("");
    setItemType("");
    setShowArchived(false);
  }

  return <>
    <header className="wm-page-head">
      <div>
        <p className="wm-breadcrumb"><span>{project.name}</span><ChevronRight size={13} aria-hidden="true" />{group}</p>
        {!overview && <h1>{work ? group + " work" : label}</h1>}
      </div>
      <div className="wm-actions">
        {project.archivedAt && <span className="wm-archived" role="status">Archived project</span>}
        <button type="button" title="Refresh" aria-label="Refresh" className="wm-icon-action"
          onClick={() => { setError(""); refreshData(); }}><RotateCw size={16} aria-hidden="true" /></button>
        {create && !overview && !reports && <button type="button" className="wm-primary wm-add-item" aria-label="+ New item" onClick={() => create({})}>
          <span aria-hidden="true">+</span> New item
        </button>}
      </div>
    </header>
    {!overview && !reports && <div className="wm-summary">
      <div className="wm-summary-views">
        {work && <div className="wm-view-switch" role="group" aria-label="Work presentation">
          <button type="button" aria-pressed={board} onClick={() => setFormat("board")}><Columns3 size={15} aria-hidden="true" />Board</button>
          <button type="button" aria-pressed={!board} onClick={() => setFormat("list")}><List size={15} aria-hidden="true" />List</button>
        </div>}
        {list && <span className="wm-result-count" role="status">{visible.length} {visible.length === 1 ? "ticket" : "tickets"}</span>}
      </div>
      <Progress progress={progress} label={sprintSelected ? "Sprint progress" : "Project progress"} />
    </div>}
    {offer && <div className="wm-actions wm-retained" role="group" aria-label="Retained draft">
      <p>Unsaved work is available. Recover it to continue editing or discard it.</p>
      <button type="button" disabled={recovering} onClick={recover}>Recover draft</button>
      <button type="button" disabled={recovering} onClick={() => { checkpoint(null); setRecoveryError(""); }}>Discard draft</button>
    </div>}
    {!selection && snapshot && snapshot.actorId === model.actorId && !offer && <p role="status">Access changed. Unsaved work is retained in this tab.</p>}
    {recoveryError && <p role="alert">{recoveryError}</p>}
    {!overview && !reports && <div className="wm-filters">
      <label className="wm-search"><Search aria-hidden="true" size={15} /><input type="search" placeholder="Search work…" aria-label="Search work" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <button type="button" className="wm-filter-trigger" aria-expanded={showFilters} aria-controls={filtersId}
        onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal size={15} aria-hidden="true" />Filters{filterCount > 0 && " (" + filterCount + ")"}</button>
      <div className="wm-filter-options" data-open={showFilters} id={filtersId}>
        {view === "bugs" && <Select aria-label="Filter by bug status" placeholder="Needs development" options={{ all: "All bug statuses", ...bugStatuses }}
          value={bugStatus} onChange={event => setBugStatus(event.target.value)} />}
        <Select placeholder="All priorities" options={priorities} aria-label="Filter by priority" value={priority}
          onChange={event => setPriority(event.target.value)} />
        <Select placeholder="All assignees" options={{ unassigned: "Unassigned", ...people }} aria-label="Filter by assignee"
          value={assignee} onChange={event => setAssignee(event.target.value)} />
        <Select placeholder="All sprints" options={{ unscheduled: "No sprint", ...optionMap(model.items.filter(item => item.type === "sprint")) }}
          aria-label="Filter by sprint" value={sprint} onChange={event => setSprint(event.target.value)} />
        <Select placeholder="All readiness" options={{ ready: "Ready to start", waiting: "Blocked or waiting" }}
          aria-label="Filter by readiness" value={readiness} onChange={event => setReadiness(event.target.value)} />
        <Select placeholder={work ? "Delivery work" : "All types"} options={types} aria-label="Filter by type"
          value={itemType} onChange={event => setItemType(event.target.value)} />
        <label className="wm-check wm-show-archived"><input type="checkbox" checked={showArchived} onChange={event => setShowArchived(event.target.checked)} />Archived</label>
        {filtered && <button className="wm-clear" type="button" onClick={resetFilters}>Clear filters</button>}
      </div>
    </div>}
    {linkedItemId && !linked && <p role="status">Work item unavailable.</p>}
    {error && <p className="wm-error" role="alert">{error}</p>}
    {Object.entries(mutationErrors).map(([key, failure]) =>
      <p key={key} className="wm-error" role="alert">{failure.title}: {failure.message} <button type="button"
        onClick={() => dismissMutation(key)}>Dismiss</button></p>)}
    {overview ? <ProjectOverview {...{ project, model }} edit={open} navigate={setView} /> :
      reports ? <section className="wm-report" aria-label="Project completion report">
        <h2>Release and milestone completion</h2>
        {model.items.filter(item => ["release", "milestone"].includes(item.type) && !item.archivedAt).map(item =>
          <div className="wm-report-row" key={item.id}>
            <span className="wm-type" data-type={item.type}>{types[item.type]}</span>
            <button className="wm-item-title" type="button" onClick={() => open(item)}>{item.title}</button>
            <Progress progress={item.progress} label={item.title} />
          </div>)}
        {!model.items.some(item => ["release", "milestone"].includes(item.type) && !item.archivedAt) && <p className="wm-empty">No releases or milestones yet.</p>}
      </section> : board ?
      <Kanban key={view} {...{ visible, items, people, change, create, qa, filtered, busy }} edit={open}
        selectedId={selection?.id || lastSelectedId} canAssign={model.role === "owner"}
        canEdit={item => !project.archivedAt && !item.archivedAt && canEditTicket(model, item)} allowDrop={!busy && canCreate} /> :
      list ? <TicketList {...{ visible, items, people, filtered }} edit={open}
        selectedId={selection?.id || lastSelectedId} title={view === "qa-bugs" ? "Bug validations" : "Tickets"} /> :
      <ProjectHierarchy key={view} variant={view} {...{ visible, items, people, create }} all={model.items} edit={open} />}
    {selection && <WorkEditor key={selection.id || "new"} {...{ selection, model, api, root, recovered }}
      onOpenRelated={open} onReportBug={selection.id && selection.discipline === "qa" && selection.type !== "bug" && !selection.archivedAt &&
        ["owner", "qa"].includes(model.role) && !project.archivedAt
        ? () => open({ type: "bug", testingTaskId: selection.id }) : undefined} projectArchived={Boolean(project.archivedAt)}
      onDraft={selection.editable ? checkpoint : undefined}
      onUnavailable={closeUnavailable} onChanged={refreshData}
      onRecoveryDenied={fresh => { setModel(fresh); setRecovered(null); setSelection(null); }}
      onDismiss={() => { setRecovered(null); setSelection(null); }} onClose={() => {
        if (selection.editable) checkpoint(null, selection.id || "new");
        setRecovered(null);
        setSelection(null);
      }} />}
    {projectSettings && model.canAddMembers && <ProjectDialog {...{ api, project, root, onCreated }} work={model.items} onChanged={refreshData} onRemoved={closeUnavailable}
      onClose={closeSettings} />}
  </>;
}

export default function WorkManagement({ api, initialProjectId = "", linkedItemId, linkedProject, projectsLink, onProjectsChanged, onSignOut, initialView, onViewChange, applicationLinks, draftState }) {
  const [projects, setProjects] = useState(null);
  const localDraftState = useState({});
  const [drafts, setDrafts] = draftState || localDraftState;
  const [request, setRequest] = useState(0);
  const [settingsId, setSettingsId] = useState("");
  const keepDraft = useCallback((id, value, ticketId) => {
    setDrafts(previous => {
      if (value) {
        if (JSON.stringify(previous[id]) === JSON.stringify(value)) return previous;
        return { ...previous, [id]: value };
      }
      if (!previous[id] || (ticketId && (previous[id].id || "new") !== ticketId)) return previous;
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }, [setDrafts]);
  const onUnavailable = useCallback(id => {
    setSettingsId("");
    setProjects(previous => previous && previous.filter(project => project._id !== id));
    setRequest(value => value + 1);
  }, []);
  const [selectedId, setProjectId] = useState(initialProjectId);
  const projectId = linkedProject ? initialProjectId : selectedId;
  const [localView, setLocalView] = useState(() => workspaceView(initialView));
  const [engineeringFormat, setEngineeringFormat] = useWorkspacePreference("engineering-format", "board");
  const [qaFormat, setQAFormat] = useWorkspacePreference("qa-format", "board");
  const [previousAlias, setPreviousAlias] = useState(null);
  const view = onViewChange ? workspaceView(initialView) : localView;
  const qaWorkspace = view === "qa-work";
  const legacyFormat = ["tasks", "qa-tasks"].includes(initialView) ? "list" :
    ["engineering-board", "qa-board"].includes(initialView) ? "board" : null;
  const preferredFormat = qaWorkspace ? qaFormat : engineeringFormat;
  const format = legacyFormat && (onViewChange || previousAlias !== initialView) ? legacyFormat : preferredFormat === "list" ? "list" : "board";
  function setView(next, replace = false) {
    setLocalView(next);
    onViewChange?.(next, replace);
  }
  function setFormat(next) {
    if (qaWorkspace) setQAFormat(next);
    else setEngineeringFormat(next);
    if (legacyFormat) {
      if (!onViewChange) setPreviousAlias(initialView);
      setView(view, true);
    }
  }

  const [error, setError] = useState("");
  const [addingProject, setAddingProject] = useState(false);
  const loadProjects = useCallback(async signal => {
    try {
      const data = await api("/squash/projects", { signal });
      if (signal.aborted) return;
      setProjects(data);
      setError("");
    } catch (failure) {
      if (!signal.aborted) setError(failure.message);
    }
  }, [api]);
  useVisibleRefresh(loadProjects, 15000, true, request);

  const hasUnavailableDraft = projects && Object.keys(drafts).some(id => !projects.some(item => item._id === id));
  const project = projectId ? projects?.find(item => item._id === projectId) : projects?.[0];
  function onCreated(created) {
    setProjectId(created._id);
    setProjects(previous => previous.some(item => item._id === created._id)
      ? previous.map(item => item._id === created._id ? created : item)
      : [...previous, created]);
    if (project?._id !== created._id) linkedProject?.(created._id);
    onProjectsChanged?.(created);
    setRequest(value => value + 1);
  }

  return <WorkspaceLayout
    applicationLinks={applicationLinks || (onSignOut && (() => <div className="sq-app-nav">
      <button className="sq-nav-link" type="button" onClick={onSignOut}>Disconnect Squash</button>
    </div>))}
    projectTools={closeNavigation => <div className="sq-project-tools">
      {projects?.length > 0 && <label>
        <span>Current project</span>
        <Select aria-label="Project" placeholder={project ? undefined : "Select a project"}
          options={Object.fromEntries(projects.map(item => [item._id, item.name + (item.role !== "owner" ? " (shared)" : "") + (item.archivedAt ? " (archived)" : "")]))}
          value={project?._id || ""} onChange={event => {
            if (!event.target.value) return;
            setProjectId(event.target.value);
            setSettingsId("");
            linkedProject?.(event.target.value);
            closeNavigation();
          }} />
      </label>}
      <button type="button" className="sq-icon-button sq-project-add" title="New project" aria-label="+ Project"
        disabled={!projects} onClick={() => { setAddingProject(true); closeNavigation(); }}><Plus size={16} aria-hidden="true" /></button>
    </div>}
    navigation={closeNavigation => project && <ProjectExplorer {...{ view, setView }}
      canManage={!project.role || project.role === "owner"} openSettings={() => setSettingsId(project._id)} onNavigate={closeNavigation} />}>
    <section className="wm wm--workspace" aria-label="Project work">
      {error && <p className="wm-error" role="alert">{error} <button type="button" onClick={() => setRequest(value => value + 1)}>Retry</button></p>}
      {hasUnavailableDraft && <p className="wm-empty" role="status">Access changed. Unsaved work is retained in this tab.</p>}
      {!projects && !error && <p className="wm-empty" role="status">Loading projects…</p>}
      {projects && !project && (projectId
        ? <div className="wm-empty" role="status"><p>Project unavailable</p>{projectsLink}</div>
        : <div className="wm-empty"><h1>No projects yet</h1>
          <p>Create a project to start organizing your work.</p>
          <button type="button" className="wm-primary" onClick={() => setAddingProject(true)}>Create project</button>
        </div>)}
      {project && <ProjectWorkspace key={project._id + ":" + (project.role || "")} {...{ api, project, onCreated, keepDraft, onUnavailable, linkedItemId, view, setView, format, setFormat }}
        projectSettings={settingsId === project._id} closeSettings={() => setSettingsId("")} snapshot={drafts[project._id]} />}
      {addingProject && <ProjectDialog {...{ api, onCreated }} onClose={() => setAddingProject(false)} />}
    </section>
  </WorkspaceLayout>;
}
