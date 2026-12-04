import { useMemo } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "../hooks/useAuth.js";
import { workApi } from "./api.js";
import WorkManagement from "./WorkManagement.jsx";

export default function WorkPage({ onProjectsChanged }) {
  const { token, user } = useAuth();
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const api = useMemo(() => workApi(import.meta.env.VITE_API_BASE_URL || "http://localhost:3001", token), [token]);
  return <WorkManagement key={user?._id || user?.id || token} api={api} initialProjectId={projectId} initialView={search.get("view")} linkedItemId={search.get("item") || ""} onProjectsChanged={onProjectsChanged}
    projectsLink={<Link to="/dashboard/projects">Back to Projects</Link>}
    linkedProject={id => navigate("/dashboard/work/" + id)} />;
}
