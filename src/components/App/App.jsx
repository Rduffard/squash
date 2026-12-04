// src/components/App/App.jsx
import { useCallback, useState } from "react";
import { Routes, Route, Navigate, useLocation, useParams } from "react-router-dom";

import Landing from "../../pages/Landing/Landing.jsx";
import Login from "../../pages/Login/Login.jsx";
import Register from "../../pages/Register/Register.jsx";

// Dashboard shell + subpages
import DashboardLayout from "../../pages/Dashboard/DashboardLayout/DashboardLayout.jsx";
import DashboardHome from "../../pages/Dashboard/DashboardHome/DashboardHome.jsx";

import PublicProject from "../../work/PublicProject.jsx";
import InvitationPage from "../../work/InvitationPage.jsx";
import WorkPage from "../../work/WorkPage.jsx";
import Projects from "../../pages/Projects/Projects.jsx";
import Settings from "../../pages/Settings/Settings.jsx";

import ProtectedRoute from "../../components/ProtectedRoute/ProtectedRoute.jsx";
import { useAuth } from "../../hooks/useAuth";
import useVisibleRefresh from "../../hooks/useVisibleRefresh.js";

// ✅ NEW
import Preloader from "../../components/common/Preloader/Preloader.jsx";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";
const emptyCatalog = { projects: [], bugs: [], loadError: "" };

function asArray(value) {
  return [value, value?.projects, value?.bugs, value?.data].find(Array.isArray) || [];
}

function ProjectRedirect() {
  const { projectId } = useParams();
  return <Navigate to={"/dashboard/work/" + projectId + "?view=overview"} replace />;
}
function BugRedirect({ bugs }) {
  const { bugId } = useParams();
  const bug = bugs.find(item => item._id === bugId);
  return <Navigate to={bug ? "/dashboard/work/" + bug.projectId + "?item=" + bugId : "/dashboard/work?view=bugs"} replace />;
}

function App() {
  const { accountId, getToken, isLoading } = useAuth();
  const { pathname } = useLocation();
  const [catalog, setCatalog] = useState(null);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const needsCatalog = Boolean(accountId && !isLoading && /^\/dashboard(?:\/?|\/projects\/?|\/bugs\/[^/]+\/?)$/i.test(pathname));
  const current = catalog?.accountId === accountId ? catalog : null;
  const { projects, bugs, loadError } = current || emptyCatalog;
  const loading = needsCatalog && !current;

  const loadCatalog = useCallback(async signal => {
    const token = await getToken();
    if (!token || signal.aborted) return;
    async function fetchJson(path) {
      const res = await fetch(API_BASE + path, {
        headers: { Authorization: `Bearer ${token}` }, signal,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw Object.assign(new Error(data?.message || data?.error || `Request failed (${res.status})`), {
          status: res.status,
        });
      }
      return asArray(data);
    }
    const results = await Promise.allSettled([fetchJson("/squash/projects"), fetchJson("/squash/bugs")]);
    if (signal.aborted) return;
    const collection = (result, fallback) => {
      if (result.status === "fulfilled") return result.value;
      return [401, 403, 404].includes(result.reason.status) ? [] : fallback;
    };
    setCatalog(previous => {
      const prior = previous?.accountId === accountId ? previous : emptyCatalog;
      return {
        accountId,
        projects: collection(results[0], prior.projects),
        bugs: collection(results[1], prior.bugs),
        loadError: results.map((result, index) => result.status === "rejected"
          ? (index === 0 ? "Projects: " : "QA defects: ") + result.reason.message : "").filter(Boolean).join(" "),
      };
    });
  }, [accountId, getToken]);
  useVisibleRefresh(loadCatalog, 15000, needsCatalog, catalogRevision);

  const syncWorkProject = useCallback(project => {
    setCatalog(previous => {
      if (previous?.accountId !== accountId || !previous) return previous;
      return {
        ...previous,
        projects: previous.projects.some(entry => entry._id === project._id)
          ? previous.projects.map(entry => entry._id === project._id ? project : entry)
          : [project, ...previous.projects],
      };
    });
    setCatalogRevision(previous => previous + 1);
  }, [accountId]);

  // --- Projects ---
  const addProject = useCallback(
    async (newProject) => {
      const token = await getToken();
      const res = await fetch(`${API_BASE}/squash/projects`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(newProject),
      });

      const created = await res.json().catch(() => null);

      if (!res.ok) {
        const message =
          created?.message || created?.error || "Failed to create project";
        throw new Error(message);
      }

      syncWorkProject(created);
      return created;
    },
    [getToken, syncWorkProject],
  );

  // ✅ NEW: Full-screen preloader during initial authenticated fetch
  // (Does not block Landing/Login/Register when logged out)
  if (loading) {
    return <Preloader text="Loading your workspace..." />;
  }

  return (
    <Routes>
        <Route path="/public/project/:projectId" element={<PublicProject />} />
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/invite" element={<InvitationPage onAccepted={syncWorkProject} />} />

      <Route element={<ProtectedRoute />}>
        <Route
          path="/dashboard"
          element={<DashboardLayout loading={loading} loadError={loadError} />}
        >
          <Route
            index
            element={
              <DashboardHome
                projects={projects}
                bugs={bugs}
                loading={loading}
                loadError={loadError}
              />
            }
          />

          <Route
            path="projects"
            element={
              <Projects
                projects={projects}
                bugs={bugs}
                addProject={addProject}
                loading={loading}
                loadError={loadError}
              />
            }
          />

          <Route path="projects/:projectId" element={<ProjectRedirect />} />
          <Route path="bugs" element={<Navigate to="/dashboard/work?view=bugs" replace />} />
          <Route path="bugs/:bugId" element={<BugRedirect bugs={bugs} />} />
          <Route path="work/:projectId?" element={<WorkPage onProjectsChanged={syncWorkProject} />} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
