import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../hooks/useAuth.js";
import { workApi } from "../../work/api.js";

export default function DefectEvidence({ bug, project }) {
  const { token } = useAuth();
  const api = useMemo(() => workApi(import.meta.env.VITE_API_BASE_URL || "http://localhost:3001", token), [token]);
  const [comments, setComments] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [request, setRequest] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let revision = 0;
    async function load() {
      if (document.hidden) return;
      const current = ++revision;
      try {
        const records = await api("/squash/comments?bugId=" + bug._id, { signal: controller.signal });
        if (!controller.signal.aborted && current === revision) setComments(records);
      } catch (failure) {
        if (controller.signal.aborted || current !== revision) return;
        if ([401, 403, 404].includes(failure.status)) setComments([]);
        setError(failure.message);
      }
    }
    load();
    const timer = setInterval(load, 7000);
    window.addEventListener("focus", load);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [api, bug._id, request]);

  async function download(entry) {
    setError("");
    try {
      const blob = await api(entry.path, { download: true });
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = entry.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (failure) {
      setError(failure.message);
      if ([401, 403, 404].includes(failure.status)) setRequest(value => value + 1);
    }
  }

  async function migrate(event, commentId, index) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await api("/squash/comments/" + commentId + "/evidence/" + index, { method: "POST", body: data });
      form.reset();
      setRequest(value => value + 1);
      setNotice("Protected evidence saved.");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const canMigrate = project?.role === "owner" && !project.archivedAt;
  return <section className="bug__activity bug__tab-panel">
    <h2 className="bug__activity-title">Defect evidence</h2>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!comments && !error && <p role="status">Loading defect evidence</p>}
    {comments?.length === 0 && !error && <p>No defect comments or evidence entries.</p>}
    {comments?.map(comment => <article key={comment._id} className="bug__card">
      <p><strong>{comment.author?.name || "Project member"}</strong></p>
      <p className="bug__card-text">{comment.text}</p>
      {comment.evidence?.map(entry => <div key={entry.index} className="bug__quality-history">
        {entry.kind === "protected" ?
          <button type="button" onClick={() => download(entry)}>Download {entry.name}</button> : <>
            {entry.url ? <a href={entry.url} target="_blank" rel="noreferrer">Open legacy external evidence</a>
              : <span>Legacy evidence reference</span>}
            {canMigrate && <form className="bug__quality-form" onSubmit={event => migrate(event, comment._id, entry.index)}>
              <label>Upload a protected copy<input type="file" name="file" required /></label>
              <button type="submit" disabled={busy}>Save protected evidence</button>
            </form>}
          </>}
      </div>)}
    </article>)}
  </section>;
}
