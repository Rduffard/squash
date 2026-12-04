import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, Route, Routes, useLocation, useMatch, useParams } from "react-router-dom";
import DashboardHome from "../../pages/Dashboard/DashboardHome/DashboardHome.jsx";
import DashboardLayout from "../../pages/Dashboard/DashboardLayout/DashboardLayout.jsx";
import Landing from "../../pages/Landing/Landing.jsx";
import Login from "../../pages/Login/Login.jsx";
import Projects from "../../pages/Projects/Projects.jsx";
import Register from "../../pages/Register/Register.jsx";
import Settings from "../../pages/Settings/Settings.jsx";
import { useAuth } from "../../hooks/useAuth.js";
import useVisibleRefresh from "../../hooks/useVisibleRefresh.js";
import InvitationPage from "../../work/InvitationPage.jsx";
import PublicProject from "../../work/PublicProject.jsx";
import WorkPage from "../../work/WorkPage.jsx";
import { workApi } from "../../work/api.js";
import { accessDenied } from "../../work/workModel.js";
import ProtectedRoute from "../ProtectedRoute/ProtectedRoute.jsx";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";
const emptyProjects = [];

function ProjectRedirect() {
  const { projectId } = useParams();
  const { search, hash } = useLocation();
  const query = new URLSearchParams(search);
  if (!query.has("view")) query.set("view", "overview");
  return <Navigate to={{ pathname: "/dashboard/work/" + encodeURIComponent(projectId), search: query.toString(), hash }} replace />;
}

function BugRedirect({ api }) {
  const { bugId } = useParams();
  const [result, setResult] = useState(null);
  const current = result?.id === bugId ? result : null;
  useEffect(() => {
    const controller = new AbortController();
    api("/squash/bugs", { signal: controller.signal }).then(bugs => {
      if (controller.signal.aborted) return;
      const bug = bugs.find(entry => entry._id === bugId);
      setResult({ id: bugId, projectId: bug?.projectId });
    }, () => {
      if (!controller.signal.aborted) setResult({ id: bugId, error: true });
    });
    return () => controller.abort();
  }, [api, bugId]);

  if (!current) return <p className="wm wm-empty" role="status">Finding the ticket…</p>;
  if (current.error) return <p className="wm wm-error" role="alert">The ticket link could not be opened. Reload to try again.</p>;
  return <Navigate replace to={current.projectId
    ? "/dashboard/work/" + encodeURIComponent(current.projectId) + "?view=bugs&item=" + encodeURIComponent(bugId)
    : "/dashboard/work?view=bugs"} />;
}

function App() {
  const { accountId, getToken, isLoading } = useAuth();
  const api = useMemo(() => workApi(API_BASE, getToken), [getToken]);
  const onDashboard = Boolean(useMatch({ path: "/dashboard", end: true }));
  const onProjects = Boolean(useMatch({ path: "/dashboard/projects", end: true }));
  const onWorkspace = Boolean(useMatch("/dashboard/work/:projectId?"));
  const [catalog, setCatalog] = useState(null);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [summary, setSummary] = useState(null);
  const current = catalog?.accountId === accountId ? catalog : null;
  const projects = current?.projects ?? null;
  const projectsKey = (projects || emptyProjects).filter(project => !project.archivedAt)
    .map(project => project._id).sort().join(",");
  const currentSummary = summary?.accountId === accountId ? summary : null;

  const loadProjects = useCallback(async signal => {
    try {
      const entries = await api("/squash/projects", { signal });
      if (!signal.aborted) setCatalog({ accountId, projects: entries, error: "" });
    } catch (failure) {
      if (signal.aborted) return;
      setCatalog(prior => ({
        accountId,
        projects: !accessDenied(failure) && prior?.accountId === accountId ? prior.projects : null,
        error: failure.message,
      }));
    }
  }, [accountId, api]);

  const loadSummary = useCallback(async signal => {
    const ids = projectsKey.split(",");
    const reads = await Promise.allSettled(ids.map(id => api("/squash/projects/" + id + "/work", { signal })));
    if (signal.aborted) return;
    setSummary(prior => {
      const graphs = {};
      let unavailable = 0;
      reads.forEach((read, index) => {
        const id = ids[index];
        if (read.status === "fulfilled") {
          graphs[id] = read.value;
        } else {
          unavailable++;
          const previous = prior?.accountId === accountId && prior.graphs[id];
          if (previous && !accessDenied(read.reason)) graphs[id] = previous;
        }
      });
      return {
        accountId,
        projectsKey,
        graphs,
        error: unavailable ? "Project progress could not be refreshed for " + unavailable + (unavailable === 1 ? " project." : " projects.") : "",
      };
    });
  }, [accountId, api, projectsKey]);

  const signedIn = Boolean(accountId && !isLoading);
  useVisibleRefresh(loadProjects, 15000, signedIn && (onDashboard || onProjects || onWorkspace), catalogRevision);
  useVisibleRefresh(loadSummary, 45000, signedIn && onDashboard && Boolean(projectsKey));

  const invalidate = useCallback(() => setCatalogRevision(value => value + 1), []);
  const syncProject = useCallback(project => {
    setCatalog(prior => {
      if (prior?.accountId !== accountId || !prior.projects) return prior;
      return {
        ...prior,
        projects: prior.projects.some(entry => entry._id === project._id)
          ? prior.projects.map(entry => entry._id === project._id ? project : entry)
          : [...prior.projects, project],
      };
    });
    invalidate();
  }, [accountId, invalidate]);
  const removeProject = useCallback(id => {
    setCatalog(prior => prior?.accountId === accountId && prior.projects
      ? { ...prior, projects: prior.projects.filter(project => project._id !== id) }
      : prior);
    invalidate();
  }, [accountId, invalidate]);
  const catalogError = current?.error || "";
  const projectCatalog = { projects, error: catalogError, invalidate, removeProject };
  const dashboardLoading = Boolean((projectsKey && !currentSummary) || (!projects && !catalogError));

  return <Routes>
    <Route path="/public/project/:projectId" element={<PublicProject />} />
    <Route path="/" element={<Landing />} />
    <Route path="/login" element={<Login />} />
    <Route path="/register" element={<Register />} />
    <Route path="/invite" element={<InvitationPage onAccepted={syncProject} />} />
    <Route element={<ProtectedRoute />}>
      <Route path="/dashboard" element={<DashboardLayout key={accountId} />}>
        <Route index element={<DashboardHome projects={projects || emptyProjects} graphs={currentSummary?.graphs || {}}
          actorId={accountId} loading={dashboardLoading} refreshing={Boolean(projectsKey && currentSummary && currentSummary.projectsKey !== projectsKey)}
          loadError={[catalogError, projectsKey && currentSummary?.error].filter(Boolean).join(" ")} />} />
        <Route path="projects" element={<Projects api={api} {...{ projects }} loadError={catalogError} onCreated={syncProject} onRetry={invalidate} />} />
        <Route path="projects/:projectId" element={<ProjectRedirect />} />
        <Route path="bugs" element={<Navigate to="/dashboard/work?view=bugs" replace />} />
        <Route path="bugs/:bugId" element={<BugRedirect key={accountId} api={api} />} />
        <Route path="work/:projectId?" element={<WorkPage api={api} projectCatalog={projectCatalog} onProjectsChanged={syncProject} />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}

export default App;
