import React, { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import WorkEditor, { Select } from "./WorkEditor.jsx";
import { accessDenied, bugsForQA, canEditTicket, canRecoverDraft, disciplines, isBacklogItem, isBlocked, isReadyToStart, optionMap, planningTypes, priorities, projectAccessLost, types } from "./workModel.js";
import { ChevronRight, Columns3, List, Plus, RotateCw, Search, SlidersHorizontal } from "lucide-react";
import WorkspaceLayout from "./WorkspaceLayout.jsx";
import ProjectExplorer from "./ProjectExplorer.jsx";
import ProjectDialog from "./ProjectDialog.jsx";
import { labels, workspaceView } from "./workspaceViews.js";
import { TicketList } from "./WorkTickets.jsx";
import Kanban from "./Kanban.jsx";
import ProjectOverview from "./ProjectOverview.jsx";
import { ProjectHierarchy } from "./ProjectHierarchy.jsx";
import DefectWorkspace from "./DefectWorkspace.jsx";
import { useWorkspacePreference } from "../hooks/useWorkspacePreference.js";
import useVisibleRefresh from "../hooks/useVisibleRefresh.js";
import "./work.css";

const actionableTypes = Object.fromEntries(Object.entries(types).filter(([type]) => !planningTypes.has(type)));
const defectType = { bug: types.bug };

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
  const [readiness, setReadiness] = useState("");
  const [itemType, setItemType] = useState("");
  const [discipline, setDiscipline] = useState("");
  const [showArchived, setShowArchived] = useState(false);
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
  const defects = view === "bugs" || view === "qa-bugs";
  const backlog = view === "backlog";
  const planning = backlog || view === "tree";
  const shownType = backlog && planningTypes.has(itemType) ? "" : itemType;
  const shownDiscipline = planning ? discipline : "";
  const visible = model.items.filter(item =>
    (!backlog || isBacklogItem(item)) &&
    (!work ||
      (item.type === "bug" ? (qa ? bugsForQA.has(item.status) : ["backlog", "ready", "in_progress"].includes(item.status)) :
        (item.discipline === "qa") === qa)) &&
    (showArchived || !item.archivedAt) &&
    (!searchText || [item.title, item.description, "#" + item.number, ...item.labels].some(text => text.toLowerCase().includes(searchText))) &&
    (!priority || item.priority === priority) &&
    (!assignee || (item.assigneeId || "unassigned") === assignee) &&
    (!readiness || (readiness === "ready" ? isReadyToStart(item) : isBlocked(item))) &&
    (!shownDiscipline || (item.discipline || "engineering") === shownDiscipline) &&
    (!shownType || item.type === shownType) &&
    (!work || shownType || !planningTypes.has(item.type)));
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
  function open(item, section) {
    if (item.id) setLastSelectedId(item.id);
    setRecovered(null);
    const editable = !snapshot && !project.archivedAt && !item.archivedAt &&
      (item.id ? canEditTicket(model, item) : canCreate);
    setSelection({ ...item, editable, section });
  }

  const create = canCreate && !offer && (model.role !== "qa" || qa || view === "bugs") ? defaults => {
    const creationTypes = defects ? defectType : view === "tree" && model.role === "owner" ? types : actionableTypes;
    const defaultType = Object.hasOwn(creationTypes, shownType) ? shownType : "task";
    const type = defaults.type || (defects ? "bug" : defaultType);
    open({ discipline: qa ? "qa" : "engineering", ...defaults,
      type, creationTypes, ...(type === "bug" && { status: "backlog" }) });
  } : null;

  const overview = view === "overview";
  const filterCount = [priority, assignee, readiness, shownType, shownDiscipline, showArchived].filter(Boolean).length;
  const filtered = Boolean(searchText || filterCount);
  const { group, label } = labels[view];
  function resetFilters() {
    setSearch("");
    setPriority("");
    setAssignee("");
    setReadiness("");
    setItemType("");
    setDiscipline("");
    setShowArchived(false);
  }

  return <>
    <header className="wm-page-head">
      <div>
        {overview ? <p className="wm-breadcrumb">Project overview</p> : <>
          <p className="wm-breadcrumb"><span>{project.name}</span><ChevronRight size={13} aria-hidden="true" />{group}</p>
          <h1>{label}</h1>
        </>}
      </div>
      <div className="wm-actions">
        {project.archivedAt && <span className="wm-archived" role="status">Archived project</span>}
        <button type="button" title="Refresh" aria-label="Refresh" className="wm-icon-action"
          onClick={() => { setError(""); refreshData(); }}><RotateCw size={16} aria-hidden="true" /></button>
        {create && !overview && <button type="button" className="wm-primary wm-add-item" aria-label="+ New item" onClick={() => create({})}>
          <span aria-hidden="true">+</span> New item
        </button>}
      </div>
    </header>
    {work && <div className="wm-summary">
      <div className="wm-summary-views">
        <div className="wm-view-switch" role="group" aria-label="Work presentation">
          <button type="button" aria-pressed={board} onClick={() => setFormat("board")}><Columns3 size={15} aria-hidden="true" />Board</button>
          <button type="button" aria-pressed={!board} onClick={() => setFormat("list")}><List size={15} aria-hidden="true" />List</button>
        </div>
        <span className="wm-result-count" role="status">{visible.length} {visible.length === 1 ? "ticket" : "tickets"}</span>
      </div>
    </div>}
    {offer && <div className="wm-actions wm-retained" role="group" aria-label="Retained draft">
      <p>Unsaved work is available. Recover it to continue editing or discard it.</p>
      <button type="button" disabled={recovering} onClick={recover}>Recover draft</button>
      <button type="button" disabled={recovering} onClick={() => { checkpoint(null); setRecoveryError(""); }}>Discard draft</button>
    </div>}
    {!selection && snapshot && snapshot.actorId === model.actorId && !offer && <p role="status">Access changed. Unsaved work is retained in this tab.</p>}
    {recoveryError && <p role="alert">{recoveryError}</p>}
    {!overview && !defects && <div className="wm-filters">
      <label className="wm-search"><Search aria-hidden="true" size={15} /><input type="search" placeholder="Search work…" aria-label="Search work" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <button type="button" className="wm-filter-trigger" aria-expanded={showFilters} aria-controls={filtersId}
        onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal size={15} aria-hidden="true" />Filters{filterCount > 0 && " (" + filterCount + ")"}</button>
      <div className="wm-filter-options" data-open={showFilters} id={filtersId}>
        <Select placeholder="All priorities" options={priorities} aria-label="Filter by priority" value={priority}
          onChange={event => setPriority(event.target.value)} />
        <Select placeholder="All assignees" options={{ unassigned: "Unassigned", ...people }} aria-label="Filter by assignee"
          value={assignee} onChange={event => setAssignee(event.target.value)} />
        <Select placeholder="All readiness" options={{ ready: "Ready to start", waiting: "Blocked or waiting" }}
          aria-label="Filter by readiness" value={readiness} onChange={event => setReadiness(event.target.value)} />
        <Select placeholder={work ? "Delivery work" : "All types"} options={backlog ? actionableTypes : types} aria-label="Filter by type"
          value={shownType} onChange={event => setItemType(event.target.value)} />
        {planning && <Select placeholder="All disciplines" options={disciplines} aria-label="Filter by discipline"
          value={shownDiscipline} onChange={event => setDiscipline(event.target.value)} />}
        <label className="wm-check wm-show-archived"><input type="checkbox" checked={showArchived} onChange={event => setShowArchived(event.target.checked)} />Archived</label>
        {filtered && <button className="wm-clear" type="button" onClick={resetFilters}>Clear filters</button>}
      </div>
    </div>}
    {linkedItemId && !linked && <p role="status">Work item unavailable.</p>}
    {error && <p className="wm-error" role="alert">{error}</p>}
    {Object.entries(mutationErrors).map(([key, failure]) =>
      <p key={key} className="wm-error" role="alert">{failure.title}: {failure.message} <button type="button"
        onClick={() => dismissMutation(key)}>Dismiss</button></p>)}
    {overview ? <ProjectOverview {...{ project, model }} edit={open} navigate={setView} /> : board ?
      <Kanban key={view} {...{ visible, items, people, change, create, qa, filtered, busy }} edit={open}
        selectedId={selection?.id || lastSelectedId} canAssign={model.role === "owner"}
        canEdit={item => !project.archivedAt && !item.archivedAt && canEditTicket(model, item)} allowDrop={!busy && canCreate} /> :
      work ? <TicketList {...{ visible, items, people, filtered }} edit={open}
        selectedId={selection?.id || lastSelectedId} title="Tickets" /> : defects ?
      <DefectWorkspace key={view} {...{ model, people, items, qa }} edit={open} selectedId={selection?.id || lastSelectedId} /> :
      <ProjectHierarchy key={view} variant={view} {...{ visible, items, people, create, change, busy, filtered }} all={model.items} edit={open}
        canCreatePlanning={model.role === "owner"}
        canEdit={item => !snapshot && !project.archivedAt && !item.archivedAt && canEditTicket(model, item)} />}
    {selection && <WorkEditor key={selection.id || "new"} {...{ selection, model, api, root, recovered }}
      onOpenRelated={open} onReportBug={selection.id && selection.discipline === "qa" && selection.type !== "bug" && !selection.archivedAt &&
        ["owner", "qa"].includes(model.role) && !project.archivedAt
        ? () => open({ type: "bug", creationTypes: defectType, testingTaskId: selection.id }) : undefined} projectArchived={Boolean(project.archivedAt)}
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

export default function WorkManagement({ api, initialProjectId = "", linkedItemId, linkedProject, projectsLink, onProjectsChanged, onSignOut, initialView, onViewChange, applicationLinks, accountControls, draftState, projectCatalog }) {
  const [localProjects, setLocalProjects] = useState(null);
  const projects = projectCatalog ? projectCatalog.projects : localProjects;
  const removeProject = projectCatalog?.removeProject;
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
    if (removeProject) removeProject(id);
    else {
      setLocalProjects(previous => previous && previous.filter(project => project._id !== id));
      setRequest(value => value + 1);
    }
  }, [removeProject]);
  const [selectedId, setProjectId] = useState(initialProjectId);
  const projectId = linkedProject ? initialProjectId : selectedId;
  const [localView, setLocalView] = useState(() => workspaceView(initialView));
  const [engineeringFormat, setEngineeringFormat] = useWorkspacePreference("engineering-format", "board");
  const [qaFormat, setQAFormat] = useWorkspacePreference("qa-format", "board");
  const view = onViewChange ? workspaceView(initialView) : localView;
  const qaWorkspace = view === "qa-work";
  const preferredFormat = qaWorkspace ? qaFormat : engineeringFormat;
  const format = preferredFormat === "list" ? "list" : "board";
  function setView(next) {
    if (onViewChange) onViewChange(next);
    else setLocalView(next);
  }
  function setFormat(next) {
    if (qaWorkspace) setQAFormat(next);
    else setEngineeringFormat(next);
  }

  const [localError, setLocalError] = useState("");
  const error = projectCatalog ? projectCatalog.error : localError;
  const [addingProject, setAddingProject] = useState(false);
  const loadProjects = useCallback(async signal => {
    try {
      const data = await api("/squash/projects", { signal });
      if (signal.aborted) return;
      setLocalProjects(data);
      setLocalError("");
    } catch (failure) {
      if (!signal.aborted) setLocalError(failure.message);
    }
  }, [api]);
  useVisibleRefresh(loadProjects, 15000, !projectCatalog, request);

  const hasUnavailableDraft = projects && Object.keys(drafts).some(id => !projects.some(item => item._id === id));
  const project = projectId ? projects?.find(item => item._id === projectId) : projects?.[0];
  function onCreated(created) {
    setProjectId(created._id);
    if (!projectCatalog) setLocalProjects(previous => previous.some(item => item._id === created._id)
      ? previous.map(item => item._id === created._id ? created : item)
      : [...previous, created]);
    if (project?._id !== created._id) linkedProject?.(created._id);
    onProjectsChanged?.(created);
    if (!projectCatalog) setRequest(value => value + 1);
  }

  return <WorkspaceLayout
    applicationLinks={applicationLinks}
    accountControls={accountControls || (onSignOut && (() => <div className="sq-account">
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
      {!projectCatalog && <button type="button" className="sq-icon-button sq-project-add" title="New project" aria-label="+ Project"
        disabled={!projects} onClick={() => { setAddingProject(true); closeNavigation(); }}><Plus size={16} aria-hidden="true" /></button>}
    </div>}
    navigation={closeNavigation => project && <ProjectExplorer {...{ view, setView }}
      canManage={!project.role || project.role === "owner"} openSettings={() => setSettingsId(project._id)} onNavigate={closeNavigation} />}>
    <section className="wm wm--workspace" aria-label="Project work">
      {error && <p className="wm-error" role="alert">{error} <button type="button" onClick={() => projectCatalog ? projectCatalog.invalidate() : setRequest(value => value + 1)}>Retry</button></p>}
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
