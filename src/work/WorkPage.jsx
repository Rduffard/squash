import { useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../hooks/useAuth.js";
import { workApi } from "./api.js";
import WorkManagement from "./WorkManagement.jsx";

export default function WorkPage({ onProjectsChanged }) {
  const { token } = useAuth();
  const { projectId } = useParams();
  const navigate = useNavigate();
  const api = useMemo(() => workApi(import.meta.env.VITE_API_BASE_URL || "http://localhost:3001", token), [token]);
  return <WorkManagement api={api} initialProjectId={projectId} onProjectsChanged={onProjectsChanged}
    linkedProject={id => navigate("/dashboard/work/" + id, { replace: true })} />;
}
