import { useRef } from "react";
import { Link, useLocation, useNavigate, useOutletContext } from "react-router-dom";
import { WorkWorkspace } from "./WorkManagement.jsx";
import { projectDestination, projectPath, rememberFormat, ticketPath, workspaceOrigin } from "./workspaceViews.js";
import { readWorkQuery, writeWorkQuery } from "./workQuery.js";

export default function WorkPage({ api, projectCatalog, onProjectsChanged }) {
  const location = useLocation();
  const navigate = useNavigate();
  const draftState = useOutletContext();
  const pendingFilter = useRef(null);
  const destination = projectDestination(location.pathname);

  if (!destination) return <div className="wm wm-empty" role="status">
    <p>Workspace unavailable</p>
    <Link to="/projects">Project directory</Link>
  </div>;

  const { slug, ticketNumber } = destination;
  const workspace = ticketNumber ? workspaceOrigin(location.state, slug) : location.pathname;
  const workspaceSearch = ticketNumber ? location.state?.workspaceSearch : location.search;
  const { view, format } = workspace ? projectDestination(workspace) : {};
  const project = projectCatalog.projects?.find(entry => entry.slug === slug);
  const historyDepth = ticketNumber && workspace &&
    Number.isSafeInteger(location.state.depth) ? location.state.depth : 0;

  function changeView(next) {
    const path = projectPath(slug, next);
    if (path !== location.pathname) navigate(path, { preventScrollReset: true });
  }

  function changeFormat(next) {
    if (next === format) return;
    rememberFormat(view, next);
    navigate({ pathname: projectPath(slug, view, next), search: location.search }, { preventScrollReset: true });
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
    const current = pendingFilter.current?.key === location.key ? pendingFilter.current.search : workspaceSearch;
    const search = writeWorkQuery(merge ? { ...readWorkQuery(current), ...filters } : filters, current);
    pendingFilter.current = { key: location.key, search };
    if (ticketNumber) navigate(location, { replace: true, state: { ...location.state, workspaceSearch: search }, preventScrollReset: true });
    else navigate({ pathname: location.pathname, search, hash: location.hash }, { replace: true, preventScrollReset: true });
  }

  function updateProject(updated) {
    onProjectsChanged(updated);
    if (updated.slug !== slug) navigate(projectPath(updated, view, format), { replace: true });
  }

  return <WorkWorkspace {...{ api, project, projectCatalog, draftState, view, format, ticketNumber }}
    navigationKey={location.key} ticketSection={location.state?.section} onOpenTicket={openTicket} onCloseTicket={closeTicket}
    filterSearch={workspaceSearch} onFilterChange={changeFilters}
    ticketHref={number => ticketPath(slug, number)} setView={changeView} setFormat={changeFormat} onUpdated={updateProject}
    onDeleted={() => navigate("/projects", { replace: true })} projectsLink={<Link to="/projects">Project directory</Link>} />;
}
