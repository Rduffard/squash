import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { bugStatuses, statuses, types } from "./workModel.js";
import "./work.css";

function Demonstration({ items }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const parent = new Map(items.map(item => [item.number, item.title]));
  const shown = items.filter(item => (!status || item.status === status) &&
    ("#" + item.number + " " + item.title).toLowerCase().includes(search.trim().toLowerCase()));
  return <section aria-label="Public demonstration work" className="wm-public-demo">
    <h2>Demonstration work</h2>
    <div className="wm-filters">
      <label>Find work<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <label>Status<select value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">All statuses</option>
        {Object.entries({ ...statuses, in_qa: "In QA", deferred: "Deferred", rejected: "Rejected" }).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select></label>
    </div>
    <ol className="wm-history">
      {shown.map(item => <li key={item.number}>
        <h3>#{item.number} {item.title}</h3>
        <p>{types[item.type]} &middot; {(item.type === "bug" ? bugStatuses : statuses)[item.status]} &middot; {item.priority} priority</p>
        {item.parentNumber && <p>Part of #{item.parentNumber} {parent.get(item.parentNumber)}</p>}
      </li>)}
    </ol>
    {!shown.length && <p>No demonstration items match.</p>}
  </section>;
}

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
      {current.project.demo?.length > 0 && <Demonstration key={projectId} items={current.project.demo} />}
    </> : <h1>Project unavailable</h1>}
  </main>;
}
