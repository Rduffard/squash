import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useOutletContext } from "react-router-dom";
import { WorkWorkspace } from "./WorkManagement.jsx";
import { projectDestination, projectPath, rememberFormat, ticketPath, workspaceOrigin } from "./workspaceViews.js";
import { readWorkQuery, writeWorkQuery } from "./workQuery.js";

export default function WorkPage({ api, projectCatalog, onProjectsChanged }) {
  const location = useLocation();
  const navigate = useNavigate();
  const draftState = useOutletContext();
  const pendingWorkspace = useRef(null);
  const destination = projectDestination(location.pathname);

  const { slug, ticketNumber } = destination || {};
  const workspace = ticketNumber ? workspaceOrigin(location.state, slug) : location.pathname;
  const workspaceSearch = ticketNumber ? location.state?.workspaceSearch : location.search;
  const { view, format } = workspace ? projectDestination(workspace) : {};
  const project = projectCatalog.projects?.find(entry => entry.slug === slug);
  const savedView = new URLSearchParams(workspaceSearch).get("savedView");
  const fetchKey = project?._id + ":" + savedView + ":" + view;
  const [loadedView, setLoadedView] = useState(null);
  useEffect(() => {
    if (!project?._id || !savedView) return;
    const controller = new AbortController();
    api("/squash/projects/" + project._id + "/saved-queries/" + encodeURIComponent(savedView), { signal: controller.signal })
      .then(entry => {
        if (!controller.signal.aborted) setLoadedView({ key: fetchKey, entry: entry?.view === view ? entry : null });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadedView({ key: fetchKey, entry: null });
      });
    return () => controller.abort();
  }, [api, fetchKey, project?._id, savedView, view]);

  if (!destination) return <div className="wm wm-empty" role="status">
    <p>Workspace unavailable</p>
    <Link to="/projects">Project directory</Link>
  </div>;
  const restoredSearch = savedView ? loadedView?.entry?.query : workspaceSearch;
  const historyDepth = ticketNumber && workspace &&
    Number.isSafeInteger(location.state.depth) ? location.state.depth : 0;

  function workspaceLocation() {
    return pendingWorkspace.current?.key === location.key ? pendingWorkspace.current.destination :
      { pathname: location.pathname, search: workspaceSearch, hash: location.hash };
  }

  function navigateWorkspace(destination, settings = {}) {
    pendingWorkspace.current = { key: location.key, destination };
    navigate(destination, { preventScrollReset: true, ...settings });
  }

  function changeView(next) {
    const path = projectPath(slug, next);
    if (path !== workspaceLocation().pathname) navigateWorkspace({ pathname: path });
  }

  function changeFormat(next) {
    const current = workspaceLocation();
    const path = projectPath(slug, view, next);
    if (path === current.pathname) return;
    rememberFormat(view, next);
    navigateWorkspace({ ...current, pathname: path });
  }

  function openTicket(item, section, baseView, baseFormat) {
    const path = ticketPath(slug, item.number);
    if (path === location.pathname) return;
    navigate(path, {
      state: { workspace: workspace || projectPath(slug, baseView, baseFormat), workspaceSearch,
        depth: !ticketNumber || historyDepth ? historyDepth + 1 : 0, section },
      preventScrollReset: true,
    });
  }

  function closeTicket(fallbackView) {
    if (historyDepth > 0) navigate(-historyDepth);
    else navigate({ pathname: workspace || projectPath(slug, fallbackView), search: workspaceSearch },
      { replace: true, preventScrollReset: true });
  }

  function changeFilters(filters, merge = false) {
    const current = workspaceLocation();
    const params = new URLSearchParams(current.search);
    params.delete("savedView");
    const search = writeWorkQuery(merge ? { ...readWorkQuery(savedView ? restoredSearch : current.search), ...filters } : filters, params);
    if (ticketNumber) {
      pendingWorkspace.current = { key: location.key, destination: { ...current, search } };
      navigate(location, { replace: true, state: { ...location.state, workspaceSearch: search }, preventScrollReset: true });
    } else {
      // Replacing an in-flight mode change would drop its history entry.
      navigateWorkspace({ ...current, search }, { replace: current.pathname === location.pathname });
    }
  }

  function updateProject(updated) {
    onProjectsChanged(updated);
    if (updated.slug !== slug) navigate(projectPath(updated, view, format), { replace: true });
  }

  if (location.pathname.replace(/\/$/, "") === projectPath(slug) + "/management") {
    return <Navigate replace to={{ pathname: projectPath(slug), search: location.search, hash: location.hash }} />;
  }

  if (project && savedView && (loadedView?.key !== fetchKey || !restoredSearch)) return <div className="wm wm-empty" role="status">
    {loadedView?.key !== fetchKey ? "Loading saved view..." : <>
      <p>Saved view unavailable.</p>
      <Link to={workspace || projectPath(project, view, format)}>Open workspace</Link>
    </>}
  </div>;

  return <WorkWorkspace {...{ api, project, projectCatalog, draftState, view, format, ticketNumber }}
    navigationKey={location.key} ticketSection={location.state?.section} onOpenTicket={openTicket} onCloseTicket={closeTicket}
    filterSearch={restoredSearch} onFilterChange={changeFilters} activeSaved={savedView ? loadedView?.entry : undefined}
    workspacePath={(next, presentation) => projectPath(slug, next, presentation)}
    ticketHref={number => ticketPath(slug, number)} setView={changeView} setFormat={changeFormat} onUpdated={updateProject}
    onDeleted={() => navigate("/projects", { replace: true })} projectsLink={<Link to="/projects">Project directory</Link>} />;
}
