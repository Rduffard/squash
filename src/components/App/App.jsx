// src/components/App/App.jsx
import { useCallback, useEffect, useState } from "react";
import { Routes, Route, Navigate, useParams } from "react-router-dom";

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

// ✅ NEW
import Preloader from "../../components/common/Preloader/Preloader.jsx";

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
  const { token, user } = useAuth();

  const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";

  const [projects, setProjects] = useState([]);
  const [bugs, setBugs] = useState([]);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");

  function asArray(maybe) {
    if (Array.isArray(maybe)) return maybe;
    if (Array.isArray(maybe?.projects)) return maybe.projects;
    if (Array.isArray(maybe?.bugs)) return maybe.bugs;
    if (Array.isArray(maybe?.data)) return maybe.data;
    return [];
  }

  // --- initial load (when user+token are ready) ---
  useEffect(() => {
    let ignore = false;

    async function fetchJson(url) {
      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const message =
          data?.message || data?.error || `Request failed (${res.status})`;
        throw new Error(message);
      }

      return data;
    }

    async function load() {
      if (!user || !token) {
        setProjects([]);
        setBugs([]);
        setLoadError("");
        return;
      }

      try {
        setLoading(true);
        setLoadError("");

        const results = await Promise.allSettled([
          fetchJson(API_BASE + "/squash/projects").then(data => {
            if (!ignore) setProjects(asArray(data));
          }),
          fetchJson(API_BASE + "/squash/bugs").then(data => {
            if (!ignore) setBugs(asArray(data));
          }),
        ]);
        if (!ignore) setLoadError(results.map((result, index) => result.status === "rejected"
          ? (index === 0 ? "Projects: " : "QA defects: ") + result.reason.message : "").filter(Boolean).join(" "));
      } catch (e) {
        if (ignore) return;
        setLoadError(e.message || "Failed to load data");
        setProjects([]);
        setBugs([]);
      } finally {
        if (!ignore) setLoading(false);
      }
    }

    load();

    return () => {
      ignore = true;
    };
  }, [API_BASE, user, token]);

  // --- Projects ---
  const addProject = useCallback(
    async (newProject) => {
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

      setProjects((prev) => [created, ...prev]);
      return created;
    },
    [API_BASE, token],
  );

  const syncWorkProject = useCallback((project) => {
     setProjects(previous => previous.some(entry => entry._id === project._id)
       ? previous.map(entry => entry._id === project._id ? project : entry)
       : [project, ...previous]);
   }, []);

  // ✅ NEW: Full-screen preloader during initial authenticated fetch
  // (Does not block Landing/Login/Register when logged out)
  if (user && token && loading) {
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
