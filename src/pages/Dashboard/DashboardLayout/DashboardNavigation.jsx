import { NavLink, useNavigate } from "react-router-dom";
import { CircleUserRound, Columns3, FolderOpen, LayoutDashboard, LogOut } from "lucide-react";
import { useAuth } from "../../../hooks/useAuth.js";
import { getUserDisplayName } from "../../../utils/userDisplay.js";

export default function DashboardNavigation({ contextual, onNavigate }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  return <nav aria-label="Application navigation" className="sq-app-nav">
    <NavLink to="/dashboard" end className="sq-nav-link" onClick={onNavigate}><LayoutDashboard size={16} aria-hidden="true" />Dashboard</NavLink>
    <NavLink to="/dashboard/projects" className="sq-nav-link" onClick={onNavigate}><FolderOpen size={16} aria-hidden="true" />Projects</NavLink>
    {!contextual && <NavLink to="/dashboard/work" className="sq-nav-link" onClick={onNavigate}><Columns3 size={16} aria-hidden="true" />Work</NavLink>}
    <div className="sq-account">
      <NavLink to="/dashboard/settings" className="sq-nav-link sq-account-name" onClick={onNavigate} aria-label="Account settings"><CircleUserRound size={19} aria-hidden="true" /><span>{getUserDisplayName(user)}</span></NavLink>
      <button type="button" className="sq-icon-button" title="Logout" aria-label="Logout" onClick={() => {
        onNavigate();
        void logout();
        navigate("/login");
      }}><LogOut size={16} aria-hidden="true" /></button>
    </div>
  </nav>;
}
