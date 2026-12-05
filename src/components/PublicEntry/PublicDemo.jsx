import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Link, Navigate } from "react-router-dom";
import { PublicHeader, PublicSignature } from "./PublicFrame.jsx";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";
const projectPath = id => "/public/project/" + encodeURIComponent(id);

export default function PublicDemo() {
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(API_BASE + "/squash/projects/demos", {
      signal: controller.signal, credentials: "omit", cache: "no-store",
    }).then(async response => {
      if (!response.ok) throw new Error();
      const entries = await response.json();
      if (!Array.isArray(entries)) throw new Error();
      if (!controller.signal.aborted) {
        setProjects(entries.filter(entry => typeof entry?.id === "string" && typeof entry.name === "string"));
      }
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [attempt]);

  if (projects?.length === 1) return <Navigate to={projectPath(projects[0].id)} replace />;

  return (
    <div className="sq-public-page">
      <PublicHeader />
      <main className="sq-public-catalog">
        <h1>Explore Squash</h1>
        {error ? (
          <>
            <p role="alert">The demo couldn’t load.</p>
            <button className="sq-public-action" onClick={() => {
              setError(false);
              setAttempt(value => value + 1);
            }}>Try again</button>
          </>
        ) : projects === null ? <p role="status">Loading the public demo…</p> : projects.length ? (
          <ul className="sq-public-projects">
            {projects.map(project => (
              <li key={project.id}>
                <Link to={projectPath(project.id)}>
                  <strong>{project.name}</strong>
                  <ArrowUpRight aria-hidden="true" size={20} />
                  {typeof project.summary === "string" && <p>{project.summary}</p>}
                </Link>
              </li>
            ))}
          </ul>
        ) : <p>No public projects are available right now.</p>}
      </main>
      <PublicSignature />
    </div>
  );
}
