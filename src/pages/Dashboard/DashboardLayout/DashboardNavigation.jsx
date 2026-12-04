import { Link, NavLink, useNavigate } from "react-router-dom";
import { ArrowLeft, CircleUserRound, FolderOpen, LayoutDashboard, LogOut } from "lucide-react";
import { useAuth } from "../../../hooks/useAuth.js";
import { getUserDisplayName } from "../../../utils/userDisplay.js";

export default function DashboardNavigation({ project, onNavigate }) {
  if (project) {
    return <nav className="sq-workspace-return" aria-label="Leave project workspace">
      <Link className="sq-nav-link" to="/dashboard" onClick={onNavigate}>
        <ArrowLeft size={16} aria-hidden="true" />Back to Dashboard
      </Link>
    </nav>;
  }

  return <nav aria-label="Application navigation" className="sq-app-nav">
    <NavLink to="/dashboard" end className="sq-nav-link" onClick={onNavigate}><LayoutDashboard size={16} aria-hidden="true" />Dashboard</NavLink>
    <NavLink to="/dashboard/projects" className="sq-nav-link" onClick={onNavigate}><FolderOpen size={16} aria-hidden="true" />Projects</NavLink>
  </nav>;
}

export function AccountControls({ onNavigate }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  return <nav aria-label="Account controls" className="sq-account">
    <NavLink to="/dashboard/settings" className="sq-nav-link sq-account-name" onClick={onNavigate}
      title="Account settings" aria-label="Account settings"><CircleUserRound size={19} aria-hidden="true" /><span>{getUserDisplayName(user)}</span></NavLink>
    <button type="button" className="sq-icon-button" title="Logout" aria-label="Logout" onClick={() => {
      onNavigate();
      void logout();
      navigate("/login", { replace: true });
    }}><LogOut size={16} aria-hidden="true" /></button>
  </nav>;
}
