import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { CircleUserRound, FolderOpen, LayoutDashboard, ListTodo, LogOut, Plus } from "lucide-react";
import { useAuth } from "../../../hooks/useAuth.js";
import { getUserDisplayName } from "../../../utils/userDisplay.js";
import { PortfolioExplorer } from "../../../work/ProjectExplorer.jsx";
import { projectDestination, projectPath, workspaceOrigin } from "../../../work/workspaceViews.js";

export default function DashboardNavigation({ api, projects, onCreateProject, onNavigate, preferenceScope }) {
  const location = useLocation();
  const destination = projectDestination(location.pathname);
  const workspace = destination?.ticketNumber
    ? location.state?.workspace && projectDestination(workspaceOrigin(location.state, destination.slug))
    : destination;
  const activeProjectId = destination && projects?.find(project => project.slug === destination.slug)?._id;

  return <nav aria-label="Application navigation" className="sq-app-nav">
    <div className="sq-app-links">
      <NavLink to="/dashboard" end className="sq-nav-link" onClick={onNavigate}><ListTodo size={16} aria-hidden="true" />My Work</NavLink>
      <NavLink to="/dashboard/overview" end className="sq-nav-link" onClick={onNavigate}><LayoutDashboard size={16} aria-hidden="true" />Portfolio overview</NavLink>
      <div className="sq-project-directory">
        <NavLink to="/projects" end className="sq-nav-link" onClick={onNavigate}><FolderOpen size={16} aria-hidden="true" />Projects</NavLink>
        <button className="sq-icon-button sq-project-add" type="button" title="New project" aria-label="New project"
          onClick={() => { onNavigate(); onCreateProject(); }}><Plus size={16} aria-hidden="true" /></button>
      </div>
    </div>
    <PortfolioExplorer {...{ api, projects, activeProjectId, preferenceScope }} view={workspace?.view} activeSavedView={new URLSearchParams(location.search).get("savedView")}
      hrefFor={(project, view) => projectPath(project, view,
        project._id === activeProjectId && view === workspace?.view ? workspace.format : undefined)}
      onNavigate={onNavigate} />
  </nav>;
}

export function AccountControls({ onNavigate }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  return <nav aria-label="Account controls" className="sq-account">
    <NavLink to="/settings" className="sq-nav-link sq-account-name" onClick={onNavigate}
      title="Account settings" aria-label="Account settings"><CircleUserRound size={19} aria-hidden="true" /><span>{getUserDisplayName(user)}</span></NavLink>
    <button type="button" className="sq-icon-button" title="Logout" aria-label="Logout" onClick={() => {
      onNavigate();
      void logout();
      navigate("/login", { replace: true });
    }}><LogOut size={16} aria-hidden="true" /></button>
  </nav>;
}
