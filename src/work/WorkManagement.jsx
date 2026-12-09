import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import WorkEditor, { Select } from "./WorkEditor.jsx";
import { accessDenied, bugsForQA, canEditTicket, canPlanRoadmap, canRecoverDraft, disciplines, isBacklogItem, optionMap, planningTypes, priorities, projectAccessLost, types } from "./workModel.js";
import { ChevronRight, Columns3, List, Plus, RotateCw, Search, SlidersHorizontal } from "lucide-react";
import WorkspaceLayout from "./WorkspaceLayout.jsx";
import { PortfolioExplorer } from "./ProjectExplorer.jsx";
import ProjectDialog from "./ProjectDialog.jsx";
import { isScheduleView, labels, preferredFormat, ticketPath, ticketWorkspace, workspaceView } from "./workspaceViews.js";
import WorkTable from "./WorkTable.jsx";
import BulkWorkActions from "./BulkWorkActions.jsx";
import Kanban from "./Kanban.jsx";
import ProjectOverview from "./ProjectOverview.jsx";
import { ProjectHierarchy } from "./ProjectHierarchy.jsx";
import DefectWorkspace from "./DefectWorkspace.jsx";
import ProjectSchedule from "./ProjectSchedule.jsx";
import SavedWorkQueries from "./SavedWorkQueries.jsx";
import { classificationOptions, filtersForView, matchesWorkFilters, readWorkQuery, workComparator, workSorts } from "./workQuery.js";
import { useWorkspacePreference } from "../hooks/useWorkspacePreference.js";
import useVisibleRefresh from "../hooks/useVisibleRefresh.js";
import "./work.css";

const actionableTypes = Object.fromEntries(Object.entries(types).filter(([type]) => !planningTypes.has(type)));
const defectType = { bug: types.bug };
const squashOrigin = "https://squash.crossworldcreative.com";

function ProjectWorkspace({ api, project, view: workspaceView, setView, format: workspaceFormat, setFormat, onUpdated, onDeleted, snapshot, keepDraft, onUnavailable,
  ticketNumber, ticketSection, ticketHref, onOpenTicket, onCloseTicket, navigationKey, projectUrlOrigin, filterSearch, onFilterChange, workspacePath, activeSaved }) {
  const projectId = project._id;
  const closeUnavailable = useCallback(() => onUnavailable(projectId), [onUnavailable, projectId]);
  const checkpoint = useCallback((value, ticketId) => keepDraft(projectId, value, ticketId), [keepDraft, projectId]);
  const root = "/squash/projects/" + project._id + "/work";
  const [model, setModel] = useState(null);
  const [mutationErrors, setMutationErrors] = useState({});
  const [error, setError] = useState("");
  const [taxonomy, setTaxonomy] = useState(null);
  const taxonomyEndpoint = "/squash/projects/" + projectId + "/work-taxonomy";
  useEffect(() => {
    const controller = new AbortController();
    api(taxonomyEndpoint, { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted && Array.isArray(value?.disciplines)) setTaxonomy(value);
    }).catch(() => {});
    return () => controller.abort();
  }, [api, taxonomyEndpoint]);
  const [showFilters, setShowFilters] = useState(false);
  const filtersId = useId();

  const [embeddedFilters, setEmbeddedFilters] = useState({});
  const [newSelection, setNewSelection] = useState(null);
  const [lastSelectedId, setLastSelectedId] = useState(null);
  const [recovery, setRecovery] = useState(null);
  const [editorRoute, setEditorRoute] = useState(null);
  const linked = ticketNumber && model?.items.find(item => String(item.number) === ticketNumber);
  const view = workspaceView || ticketWorkspace(linked);
  const format = workspaceFormat || preferredFormat(view);
  const filters = filtersForView(onFilterChange ? readWorkQuery(filterSearch) : embeddedFilters[view] || readWorkQuery(), view);
  const { search, priority, assignee, readiness, itemType, discipline, creativeDiscipline, tag, sort, showArchived } = filters;
  function applyFilters(next) {
    if (onFilterChange) onFilterChange(next);
    else setEmbeddedFilters(previous => ({ ...previous, [view]: next }));
  }
  function changeFilter(key, value) {
    if (onFilterChange) onFilterChange({ [key]: value }, true);
    else applyFilters({ ...filters, [key]: value });
  }
  const route = navigationKey + ":" + (linked?.id || "");
  const recoveredTicket = linked && recovery?.snapshot.id === linked.id && (!recovery.key || recovery.key === navigationKey);
  if (editorRoute?.key !== route) {
    setEditorRoute({ key: route, editable: !snapshot || Boolean(recoveredTicket) });
    if (newSelection && newSelection.key !== navigationKey) setNewSelection(null);
    if (recovery?.key && recovery.key !== navigationKey) setRecovery(null);
    else if (recoveredTicket && !recovery.key) setRecovery({ ...recovery, key: navigationKey });
    if (linked) setLastSelectedId(linked.id);
  }
  const canScopeLinked = linked && ticketSection === "scope" && canPlanRoadmap(model) &&
    ["task", "bug"].includes(linked.type);
  const canEditLinked = linked && !project.archivedAt && !linked.archivedAt && (canEditTicket(model, linked) || canScopeLinked);
  const waitingForDraft = linked && snapshot?.id === linked.id &&
    (!editorRoute?.editable || !canEditLinked) && !recoveredTicket;
  const selection = newSelection?.item || (linked && !waitingForDraft && {
    ...linked, section: ticketSection, scopeOnly: Boolean(canScopeLinked && !canEditTicket(model, linked)), editable: Boolean(editorRoute?.editable && canEditLinked),
  });
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [recovering, setRecovering] = useState(false);
  const recoveryRequest = useRef(null);
  useLayoutEffect(() => () => recoveryRequest.current?.abort(), [api, root, navigationKey]);
  const [recoveryError, setRecoveryError] = useState("");
  const refreshData = useCallback(() => setRefresh(value => value + 1), []);

  const loadWork = useCallback(async signal => {
    try {
      const data = await api(root, { signal });
      if (signal.aborted) return;
      setModel(data);
      if (data.role) setNewSelection(previous => {
        if (!previous?.item.editable) return previous;
        if (planningTypes.has(previous.item.type)) return canPlanRoadmap(data) ? previous : null;
        return ["owner", "worker"].includes(data.role) ||
          data.role === "qa" && (previous.item.discipline === "qa" || previous.item.type === "bug") ? previous : null;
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

  function patchTicket(item, patch, signal) {
    return api(root + "/" + item.id, { method: "PATCH", body: { ...patch, version: item.version }, signal });
  }

  async function change(item, patch) {
    const key = item.id + ":" + Object.keys(patch).sort().join(",");
    setBusy(true);
    try {
      await patchTicket(item, patch);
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

  async function moveRank(item, direction) {
    const key = item.id + ":rank";
    setBusy(true);
    try {
      await api(root + "/" + item.id + "/rank", { method: "PATCH", body: { direction, revision: model.revision } });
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
  const schedule = isScheduleView(view);
  const planning = backlog || view === "tree";
  const shownType = itemType;
  const shownDiscipline = planning || work ? discipline : "";
  const tags = classificationOptions(taxonomy?.tags, model.items.flatMap(item => item.labels || []), tag);
  const creativeOptions = classificationOptions(taxonomy?.disciplines, model.items.map(item => item.creativeDiscipline), creativeDiscipline);
  const queryEndpoint = "/squash/projects/" + projectId + "/saved-queries";
  const savedQueries = model.actorId && <SavedWorkQueries key={`${model.actorId}:${projectId}:${view}:${activeSaved?.id || ""}`}
    api={api} endpoint={queryEndpoint} view={view} activeEntry={activeSaved}
    storageKey={`squash:work-queries:${model.actorId}:${projectId}:${view}`} filters={filters} onApply={applyFilters} />;
  const activeFilters = { ...filters, discipline: shownDiscipline };
  const matching = model.items.filter(item =>
    (!backlog || isBacklogItem(item)) &&
    (!work ||
      (item.type === "bug" ? (qa ? bugsForQA.has(item.status) : ["backlog", "ready", "in_progress", "review", "in_qa"].includes(item.status)) :
        (item.discipline === "qa") === qa)) &&
    matchesWorkFilters(item, activeFilters) &&
    (!work || shownType || !planningTypes.has(item.type)));
  const visible = work && !board ? matching.sort(workComparator(sort)) : matching;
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
      setRecovery({ snapshot, key: item.id && linked?.id !== item.id ? null : navigationKey });
      if (item.id) {
        if (linked?.id === item.id) setEditorRoute({ key: route, editable: true });
        else onOpenTicket(item, snapshot.editingSection || snapshot.section, view, format);
      } else setNewSelection({ key: navigationKey, item: { ...item, editable: true } });
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (accessDenied(failure)) onUnavailable(projectId);
      else setRecoveryError(failure.message);
    } finally {
      if (recoveryRequest.current === controller) setRecovering(false);
    }
  }
  function open(item, section) {
    setRecovery(null);
    if (item.id) onOpenTicket(item, section, view, format);
    else setNewSelection({ key: navigationKey, item: { ...item, section, editable: !snapshot && canCreate } });
  }

  function dismissEditor() {
    setRecovery(null);
    if (newSelection) setNewSelection(null);
    else onCloseTicket(view);
  }

  const create = canCreate && !offer && (model.role !== "qa" || qa || view === "bugs") ? defaults => {
    const creationTypes = defects ? defectType : view === "tree" && canPlanRoadmap(model) ? types : actionableTypes;
    const defaultType = Object.hasOwn(creationTypes, shownType) ? shownType : "task";
    const type = defaults.type || (defects ? "bug" : defaultType);
    open({ discipline: qa ? "qa" : "engineering", ...defaults,
      type, creationTypes, ...(type === "bug" && { status: "backlog" }) },
      view === "tree" && model.supportsReleasePlanning && planningTypes.has(type) ? "plan" : undefined);
  } : null;

  if (view === "settings") return model.canAddMembers
    ? <ProjectDialog inline {...{ api, project, onUpdated, projectUrlOrigin }} work={model.items} onChanged={refreshData} onRemoved={onDeleted} {...{ taxonomy, taxonomyEndpoint, setTaxonomy }} />
    : <p className="wm-empty" role="status">Project settings are unavailable for your role.</p>;

  const overview = view === "overview";
  const filterCount = [priority, assignee, readiness, shownType, shownDiscipline, creativeDiscipline, tag, showArchived].filter(Boolean).length;
  const filtered = Boolean(searchText || filterCount);
  const { group, label } = labels[view];
  const tableScope = "work-table:" + (model.actorId || "local") + ":" + projectId + ":" + view;
  const selectedId = selection?.id || lastSelectedId;
  const selectionContext = JSON.stringify(filters);
  const renderSelection = !snapshot && !project.archivedAt && ["owner", "worker", "qa"].includes(model.role)
    ? selected => <BulkWorkActions rows={selected} {...{ model, patchTicket, refreshData, busy }}
      onUnavailable={closeUnavailable} /> : undefined;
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
        {create && !overview && !schedule && <button type="button" className="wm-primary wm-add-item" aria-label="+ New item" onClick={() => create({})}>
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
    {!overview && !defects && !schedule && <div className="wm-filters">
      <label className="wm-search"><Search aria-hidden="true" size={15} /><input type="search" placeholder="Search work…" aria-label="Search work" maxLength={200} value={search} onChange={event => changeFilter("search", event.target.value)} /></label>
      <button type="button" className="wm-filter-trigger" aria-expanded={showFilters} aria-controls={filtersId}
        onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal size={15} aria-hidden="true" />Filters{filterCount > 0 && " (" + filterCount + ")"}</button>
      <div className="wm-filter-options" data-open={showFilters} id={filtersId}>
        <Select placeholder="All priorities" options={priorities} aria-label="Filter by priority" value={priority}
          onChange={event => changeFilter("priority", event.target.value)} />
        <Select placeholder="All assignees" options={{ unassigned: "Unassigned", ...people }} aria-label="Filter by assignee"
          value={assignee} onChange={event => changeFilter("assignee", event.target.value)} />
        <Select placeholder="All readiness" options={{ ready: "Ready to start", waiting: "Blocked or waiting" }}
          aria-label="Filter by readiness" value={readiness} onChange={event => changeFilter("readiness", event.target.value)} />
        <Select placeholder={work ? "Delivery work" : "All types"} options={backlog ? actionableTypes : types} aria-label="Filter by type"
          value={shownType} onChange={event => changeFilter("itemType", event.target.value)} />
        {(planning || work) && <Select placeholder="All disciplines" options={disciplines} aria-label="Filter by discipline"
          value={shownDiscipline} onChange={event => changeFilter("discipline", event.target.value)} />}
        <Select placeholder="All tags" options={tags} aria-label="Filter by tag"
          value={tag} onChange={event => changeFilter("tag", event.target.value)} />
        <Select placeholder="All creative disciplines" options={creativeOptions} aria-label="Filter by creative discipline"
          value={creativeDiscipline} onChange={event => changeFilter("creativeDiscipline", event.target.value)} />
        {(backlog || work && !board) && <Select placeholder="Default order" options={workSorts} aria-label="Sort work"
          value={sort} onChange={event => changeFilter("sort", event.target.value)} />}
        <label className="wm-check wm-show-archived"><input type="checkbox" checked={showArchived} onChange={event => changeFilter("showArchived", event.target.checked)} />Archived</label>
        {(filtered || sort) && <button className="wm-clear" type="button" onClick={() => applyFilters(readWorkQuery())}>Clear filters</button>}
        {savedQueries}
      </div>
    </div>}
    {ticketNumber && !linked && <p role="status">Work item unavailable. <button type="button" onClick={() => onCloseTicket(view)}>Close ticket</button></p>}
    {error && <p className="wm-error" role="alert">{error}</p>}
    {Object.entries(mutationErrors).map(([key, failure]) =>
      <p key={key} className="wm-error" role="alert">{failure.title}: {failure.message} <button type="button"
        onClick={() => dismissMutation(key)}>Dismiss</button></p>)}
    {schedule ? <ProjectSchedule {...{ api, project, model, view, refresh }} open={open}
      onUnavailable={closeUnavailable} onChanged={refreshData} /> :
      overview ? <ProjectOverview {...{ project, model }} edit={open} navigate={(next, presentation) => {
        setView(next);
        if (presentation) setFormat(presentation, next);
      }} workspacePath={workspacePath} /> : board ?
      <Kanban key={view} {...{ visible, items, people, change, create, qa, filtered, busy }} edit={open}
        selectedId={selection?.id || lastSelectedId} canAssign={model.role === "owner"}
        canEdit={item => !project.archivedAt && !item.archivedAt && canEditTicket(model, item)} allowDrop={!busy && canCreate} /> :
      work ? <WorkTable key={tableScope} {...{ visible, items, people, selectedId, renderSelection, selectionContext }} edit={open} scope={tableScope} title="Tickets"
        empty={<div className="wm-empty wm-list-empty">
          <strong>{filtered ? "No tickets match your filters" : "No tickets in this view"}</strong>
          <p>{filtered ? "Clear a filter or try a different search." : "Tickets will appear here when they enter this workspace."}</p>
        </div>} /> : defects ?
      <DefectWorkspace key={view} {...{ model, people, items, qa, tableScope, selectedId, renderSelection, selectionContext, filters, changeFilter, applyFilters, savedQueries, tags, creativeOptions }} edit={open} /> :
      <ProjectHierarchy key={view} variant={view} {...{ visible, items, people, create, change, busy, filtered, tableScope, selectedId, renderSelection, selectionContext }} all={model.items} edit={open} sort={sort}
        treeStorageKey={model.actorId ? `squash:work-tree:${model.actorId}:${projectId}` : undefined} linkedId={linked?.id}
        moveRank={model.canRankBacklog && !snapshot && !project.archivedAt && !showArchived ? moveRank : undefined}
        rankFiltered={Boolean(searchText || assignee || readiness || shownDiscipline || shownType || creativeDiscipline || tag || sort)}
        canCreatePlanning={canPlanRoadmap(model)}
        canEditScope={canPlanRoadmap(model) && !snapshot && !project.archivedAt}
        canEdit={item => !snapshot && !project.archivedAt && !item.archivedAt && canEditTicket(model, item)} />}
    {selection && <WorkEditor key={selection.id || "new"} {...{ selection, model, api, root, ticketHref }}
      taxonomy={taxonomy} recovered={recovery && (recovery.snapshot.id || "") === (selection.id || "") ? recovery.snapshot : null}
      onOpenRelated={open} onReportBug={selection.id && selection.discipline === "qa" && selection.type !== "bug" && !selection.archivedAt &&
        ["owner", "qa"].includes(model.role) && !project.archivedAt
        ? () => open({ type: "bug", creationTypes: defectType, testingTaskId: selection.id }) : undefined} projectArchived={Boolean(project.archivedAt)}
      onDraft={selection.editable ? checkpoint : undefined}
      onUnavailable={closeUnavailable} onChanged={refreshData}
      onRecoveryDenied={fresh => { setModel(fresh); dismissEditor(); }}
      onDismiss={dismissEditor} onClose={() => {
        if (selection.editable) checkpoint(null, selection.id || "new");
        dismissEditor();
      }} />}
  </>;
}

export function WorkWorkspace({ api, project, projectCatalog, draftState, view, format, setView, setFormat, ticketNumber, ticketSection,
  ticketHref, onOpenTicket, onCloseTicket, navigationKey, onUpdated, onDeleted, projectsLink, onCreateProject, projectUrlOrigin,
  filterSearch, onFilterChange, workspacePath, activeSaved }) {
  const { projects, error, invalidate, removeProject } = projectCatalog;
  const [drafts, setDrafts] = draftState;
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
  const hasUnavailableDraft = projects && Object.keys(drafts).some(id => !projects.some(item => item._id === id));

  return <section className="wm wm--workspace" aria-label="Project work">
    {error && <p className="wm-error" role="alert">{error} <button type="button" onClick={invalidate}>Retry</button></p>}
    {hasUnavailableDraft && <p className="wm-empty" role="status">Access changed. Unsaved work is retained in this tab.</p>}
    {!projects && !error && <p className="wm-empty" role="status">Loading projects…</p>}
    {projects && !project && (onCreateProject && !projects.length
      ? <div className="wm-empty"><h1>No projects yet</h1>
        <p>Create a project to start organizing your work.</p>
        <button type="button" className="wm-primary" onClick={onCreateProject}>Create project</button>
      </div>
      : <div className="wm-empty" role="status"><p>Project unavailable</p>{projectsLink}</div>)}
    {project && <ProjectWorkspace key={project._id + ":" + (project.role || "")}
      {...{ api, project, onUpdated, keepDraft, view, setView, format, setFormat, navigationKey,
        ticketNumber, ticketSection, ticketHref, onOpenTicket, onCloseTicket, projectUrlOrigin, filterSearch, onFilterChange, workspacePath, activeSaved }}
      snapshot={drafts[project._id]} onUnavailable={removeProject} onDeleted={() => {
        removeProject(project._id);
        onDeleted?.();
      }} />}
  </section>;
}

export default function WorkManagement({ api, initialProjectId = "", onProjectsChanged, onSignOut, initialView }) {
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState("");
  const [request, setRequest] = useState(0);
  const [addingProject, setAddingProject] = useState(false);
  const draftState = useState({});
  const [selectedId, setProjectId] = useState(initialProjectId);
  const [view, setView] = useState(() => workspaceView(initialView));
  const [engineeringFormat, setEngineeringFormat] = useWorkspacePreference("engineering-format", "board");
  const [qaFormat, setQAFormat] = useWorkspacePreference("qa-format", "board");
  const qaWorkspace = view === "qa-work";
  const preferredFormat = qaWorkspace ? qaFormat : engineeringFormat;
  const format = preferredFormat === "list" ? "list" : "board";
  const [ticket, setTicket] = useState(null);

  function setFormat(next, target = view) {
    if (target === "qa-work") setQAFormat(next);
    else setEngineeringFormat(next);
  }

  const invalidate = useCallback(() => setRequest(value => value + 1), []);
  const removeProject = useCallback(id => {
    setProjects(previous => previous?.filter(project => project._id !== id));
    invalidate();
  }, [invalidate]);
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

  const project = selectedId ? projects?.find(item => item._id === selectedId) : projects?.find(item => !item.archivedAt);
  function updateProject(updated) {
    setProjects(previous => previous?.some(item => item._id === updated._id)
      ? previous.map(item => item._id === updated._id ? updated : item)
      : [...(previous || []), updated]);
    onProjectsChanged?.(updated);
    invalidate();
  }

  function chooseProject(entry, next) {
    setProjectId(entry._id);
    setView(next);
    setTicket(null);
  }

  return <WorkspaceLayout accountControls={onSignOut && (() =>
    <button className="sq-nav-link" type="button" onClick={onSignOut}>Disconnect Squash</button>)}
    navigation={closeNavigation => <nav aria-label="Project navigation">
      <button type="button" className="sq-nav-link" onClick={() => { setAddingProject(true); closeNavigation(); }}>
        <Plus size={16} aria-hidden="true" />Create project
      </button>
      <PortfolioExplorer {...{ api, projects, view }} externalOrigin={squashOrigin} activeProjectId={project?._id}
        onNavigate={(entry, next) => { chooseProject(entry, next); closeNavigation(); }} />
      <a className="sq-nav-link" href={squashOrigin + "/projects"}>Project directory</a>
    </nav>}>
    <WorkWorkspace {...{ api, project, draftState, view, format, setView, setFormat }} projectUrlOrigin={squashOrigin}
      projectCatalog={{ projects, error, invalidate, removeProject }} navigationKey={view + ":" + (ticket?.number || "")}
      ticketNumber={ticket && String(ticket.number)} ticketSection={ticket?.section}
      ticketHref={number => squashOrigin + ticketPath(project, number)}
      onOpenTicket={(item, section) => setTicket({ number: item.number, section })}
      onCloseTicket={() => setTicket(null)} onUpdated={updateProject} onDeleted={() => setProjectId("")}
      onCreateProject={() => setAddingProject(true)} />
    {addingProject && <ProjectDialog api={api} projectUrlOrigin={squashOrigin} onCreated={created => {
      updateProject(created);
      chooseProject(created, "overview");
    }} onClose={() => setAddingProject(false)} />}
  </WorkspaceLayout>;
}
