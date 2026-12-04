import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import DashboardNavigation, { AccountControls } from "../pages/Dashboard/DashboardLayout/DashboardNavigation.jsx";
import WorkManagement from "./WorkManagement.jsx";

export default function WorkPage({ api, projectCatalog, onProjectsChanged }) {
  const { projectId } = useParams();
  const draftState = useOutletContext();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();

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

  return <WorkManagement api={api} projectCatalog={projectCatalog} initialProjectId={projectId} initialView={search.get("view")}
    draftState={draftState} linkedItemId={search.get("item") || ""} onProjectsChanged={onProjectsChanged}
    applicationLinks={onNavigate => <DashboardNavigation project onNavigate={onNavigate} />}
    accountControls={onNavigate => <AccountControls onNavigate={onNavigate} />}
    projectsLink={<Link to="/dashboard/projects">Back to Projects</Link>}
    linkedProject={changeProject} onViewChange={changeView} />;
}
