import { useCallback, useMemo, useState } from "react";
import { Link, Navigate, Route, Routes, useMatch, useNavigate } from "react-router-dom";
import PublicDemo from "../PublicEntry/PublicDemo.jsx";
import DashboardHome, { MyWork } from "../../pages/Dashboard/DashboardHome/DashboardHome.jsx";
import DashboardLayout from "../../pages/Dashboard/DashboardLayout/DashboardLayout.jsx";
import Landing from "../../pages/Landing/Landing.jsx";
import Login from "../../pages/Login/Login.jsx";
import Projects from "../../pages/Projects/Projects.jsx";
import Register from "../../pages/Register/Register.jsx";
import Settings from "../../pages/Settings/Settings.jsx";
import { useAuth } from "../../hooks/useAuth.js";
import useVisibleRefresh from "../../hooks/useVisibleRefresh.js";
import InvitationPage from "../../work/InvitationPage.jsx";
import ProjectDialog from "../../work/ProjectDialog.jsx";
import PublicProject from "../../work/PublicProject.jsx";
import WorkPage from "../../work/WorkPage.jsx";
import { workApi } from "../../work/api.js";
import { accessDenied } from "../../work/workModel.js";
import ProtectedRoute from "../ProtectedRoute/ProtectedRoute.jsx";
import "../../styles/entry.css";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";
const emptyProjects = [];

function App() {
  const { accountId, getToken, isLoading, logout } = useAuth();
  const navigate = useNavigate();
  const api = useMemo(() => workApi(API_BASE, getToken), [getToken]);
  const onDashboard = Boolean(useMatch({ path: "/dashboard", end: true }));
  const onOverview = Boolean(useMatch({ path: "/dashboard/overview", end: true }));
  const onPortfolio = onDashboard || onOverview;
  const onProjects = Boolean(useMatch("/projects/*"));
  const onSettings = Boolean(useMatch("/settings"));
  const [catalog, setCatalog] = useState(null);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [summary, setSummary] = useState(null);
  const [creationAccount, setCreationAccount] = useState(null);
  const current = catalog?.accountId === accountId ? catalog : null;
  const projects = current?.projects ?? null;
  const projectsKey = (projects || emptyProjects).filter(project => !project.archivedAt)
    .map(project => project._id).sort().join(",");
  const currentSummary = summary?.accountId === accountId ? summary : null;

  const loadProjects = useCallback(async signal => {
    try {
      const entries = await api("/squash/projects", { signal });
      if (signal.aborted) return;
      const activeIds = new Set(entries.filter(entry => !entry.archivedAt).map(entry => entry._id));
      setCatalog(prior => ({
        accountId,
        projects: entries,
        error: "",
        removed: prior?.accountId === accountId && prior.projects?.some(project =>
          !project.archivedAt && !activeIds.has(project._id)),
      }));
      setSummary(prior => {
        if (prior?.accountId !== accountId) return prior;
        const ids = Object.keys(prior.graphs);
        return ids.every(id => activeIds.has(id)) ? prior : {
          ...prior,
          graphs: Object.fromEntries(ids.filter(id => activeIds.has(id)).map(id => [id, prior.graphs[id]])),
        };
      });
    } catch (failure) {
      if (signal.aborted) return;
      if (accessDenied(failure)) setSummary(null);
      setCatalog(prior => ({
        accountId,
        projects: !accessDenied(failure) && prior?.accountId === accountId ? prior.projects : null,
        error: failure.message,
        admissionRequired: failure.code === "squash_admission_required",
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
      let denied = 0;
      reads.forEach((read, index) => {
        const id = ids[index];
        if (read.status === "fulfilled") {
          graphs[id] = read.value;
        } else {
          const previous = prior?.accountId === accountId && prior.graphs[id];
          if (accessDenied(read.reason)) {
            denied++;
          } else {
            unavailable++;
            if (previous) graphs[id] = previous;
          }
        }
      });
      return {
        accountId,
        projectsKey,
        graphs,
        error: [
          denied && "Work is no longer available in one or more projects.",
          unavailable && "Some project work could not be refreshed. Previously loaded work is shown where available.",
        ].filter(Boolean).join(" "),
      };
    });
  }, [accountId, api, projectsKey]);

  const signedIn = Boolean(accountId && !isLoading);
  useVisibleRefresh(loadProjects, 15000, signedIn && (onPortfolio || onProjects || onSettings), catalogRevision);
  useVisibleRefresh(loadSummary, 45000, signedIn && onPortfolio && Boolean(projectsKey), catalogRevision);

  const invalidate = useCallback(() => setCatalogRevision(value => value + 1), []);
  const syncProject = useCallback(project => {
    setCatalog(prior => {
      if (prior?.accountId && prior.accountId !== accountId) return prior;
      const entries = prior?.projects || emptyProjects;
      return {
        accountId,
        error: prior?.error || "",
        projects: entries.some(entry => entry._id === project._id)
          ? entries.map(entry => entry._id === project._id ? project : entry)
          : [...entries, project],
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
  const portfolio = {
    projects: projects || emptyProjects,
    graphs: currentSummary?.graphs || {},
    actorId: accountId,
    loading: Boolean((projectsKey && !currentSummary) || (!projects && !catalogError)),
    refreshing: Boolean(projectsKey && currentSummary && currentSummary.projectsKey !== projectsKey),
    loadError: [catalogError, projectsKey && currentSummary?.error].filter(Boolean).join(" "),
    accessChanged: current?.removed,
  };

  const openCreate = () => setCreationAccount(accountId);
  const closeCreate = () => setCreationAccount(null);

  return <Routes>
    <Route path="/public/demo" element={<PublicDemo />} />
    <Route path="/public/project/:projectId" element={<PublicProject />} />
    <Route path="/" element={<Landing />} />
    <Route path="/login" element={<Login />} />
    <Route path="/register" element={<Register />} />
    <Route path="/invite" element={<InvitationPage onAccepted={syncProject} />} />
    <Route element={<ProtectedRoute />}>
      <Route element={current?.admissionRequired ? <main className="sq-entry">
        <section className="sq-entry-card">
          <h1>Squash workspace access</h1>
          <p role="status">{catalogError}</p>
          <Link to="/public/demo">Explore the public demo</Link>
          <button type="button" className="sq-entry-primary" onClick={() => {
            void logout();
            navigate("/login", { replace: true });
          }}>Sign out to switch accounts</button>
        </section>
      </main> : <DashboardLayout api={api} key={accountId} projects={projects} onCreateProject={openCreate}>
        {creationAccount && creationAccount === accountId && <ProjectDialog api={api} onCreated={syncProject} onClose={closeCreate} />}
      </DashboardLayout>}>
        <Route path="/dashboard" element={<MyWork {...portfolio} />} />
        <Route path="/dashboard/overview" element={<DashboardHome {...portfolio} />} />
        <Route path="/projects" element={<Projects {...{ projects }} loadError={catalogError} onCreateProject={openCreate} onRetry={invalidate} />} />
        <Route path="/projects/:projectSlug/*" element={<WorkPage api={api} projectCatalog={projectCatalog} onProjectsChanged={syncProject} />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}

export default App;
