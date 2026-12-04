import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import "./work.css";

export default function PublicProject() {
  const { projectId } = useParams();
  const [view, setView] = useState(null);
  const current = view?.id === projectId ? view : null;
  useEffect(() => {
    const api = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";
    const abort = new AbortController();
    fetch(api + "/squash/projects/" + encodeURIComponent(projectId) + "/public", {
      signal: abort.signal, credentials: "omit", cache: "no-store",
    }).then(async res => {
      if (!res.ok) throw new Error();
      const project = await res.json();
      if (!abort.signal.aborted) setView({ id: projectId, project });
    }).catch(() => {
      if (!abort.signal.aborted) setView({ id: projectId, project: null });
    });
    return () => abort.abort();
  }, [projectId]);

  return <main className="wm wm-empty">
    {!current ? <p role="status">Loading project</p> : current.project ? <>
      <h1>{current.project.name}</h1>
      {current.project.summary && <p>{current.project.summary}</p>}
    </> : <h1>Project unavailable</h1>}
  </main>;
}
