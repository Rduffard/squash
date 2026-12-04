import { useMemo } from "react";
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "../hooks/useAuth.js";
import DashboardNavigation from "../pages/Dashboard/DashboardLayout/DashboardNavigation.jsx";
import { workApi } from "./api.js";
import WorkManagement from "./WorkManagement.jsx";

export default function WorkPage({ onProjectsChanged }) {
  const { accountId, getToken } = useAuth();
  const { projectId } = useParams();
  const draftState = useOutletContext();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  const api = useMemo(() => workApi(import.meta.env.VITE_API_BASE_URL || "http://localhost:3001", getToken), [getToken]);

  function changeView(view, replace) {
    setSearch(previous => {
      const next = new URLSearchParams(previous);
      next.set("view", view);
      if (!replace) next.delete("item");
      return next;
    }, { replace, preventScrollReset: true });
  }

  function changeProject(id) {
    const next = new URLSearchParams(search);
    next.delete("item");
    navigate({ pathname: "/dashboard/work/" + id, search: next.toString() });
    window.scrollTo(0, 0);
  }

  return <WorkManagement key={accountId} api={api} initialProjectId={projectId} initialView={search.get("view")}
    draftState={draftState} linkedItemId={search.get("item") || ""} onProjectsChanged={onProjectsChanged}
    applicationLinks={onNavigate => <DashboardNavigation contextual onNavigate={onNavigate} />}
    projectsLink={<Link to="/dashboard/projects">Back to Projects</Link>}
    linkedProject={changeProject} onViewChange={changeView} />;
}
