import React, { useState } from "react";
import GitHubConnection from "./GitHubConnection.jsx";

const kinds = {
  commit: "Commits", pull: "Pull requests", workflow: "Workflow runs",
  check: "Status checks", deployment: "Deployments",
};

function EvidenceLink({ record }) {
  return <>
    <a href={record.url} target="_blank" rel="noreferrer">{record.title}</a>
    <small> {record.repository} · {kinds[record.kind]}
      {record.revision && <> · <code>{record.revision.slice(0, 12)}</code></>}
      {record.status && <> · {record.deployed ? "Deployed" : record.status}</>}
    </small>
  </>;
}

export default function TicketGitHubEvidence({ api, endpoint }) {
  const [data, setData] = useState(null);
  const [entries, setEntries] = useState(null);
  const [repository, setRepository] = useState("");
  const [kind, setKind] = useState("commit");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      setEntries(null);
      if ([401, 403, 404].includes(failure.status)) setData(null);
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function reload() {
    setEntries(null);
    const result = await api(endpoint);
    setData(result);
    if (!result.repositories.items.some(entry => String(entry.repositoryId || entry.id) === repository && entry.name))
      setRepository("");
  }

  return <section aria-label="GitHub evidence">
    <h3>GitHub evidence</h3>
    <GitHubConnection api={api} disabled={busy} onChanged={() => run(reload)} />
    <button type="button" disabled={busy} onClick={() => run(reload)}>{data ? "Refresh GitHub evidence" : "Load GitHub evidence"}</button>
    {error && <p className="wm-error" role="alert">{error}</p>}
    {data && <>
      {data.items.length === 0 && <p className="wm-muted">No GitHub references available.</p>}
      {data.items.map(({ id, record }) => <div key={id} className="wm-attachment">
        {record ? <EvidenceLink record={record} /> : <span>Unavailable GitHub reference</span>}
        {data.canWrite && <button type="button" disabled={busy} onClick={() => run(async () => {
          await api(endpoint + "/" + id, { method: "DELETE" });
          await reload();
        })}>Remove reference</button>}
      </div>)}
      <label>Repository
        <select aria-label="Repository" value={repository} disabled={busy} onChange={event => {
          setRepository(event.target.value);
          setEntries(null);
        }}>
          <option value="">Select repository</option>
          {data.repositories.items.filter(entry => (entry.repositoryId || entry.id) && entry.name).map(entry =>
            <option key={entry.id} value={entry.repositoryId || entry.id}>{entry.name}</option>)}
        </select>
      </label>
      <label>Evidence type
        <select aria-label="Evidence type" value={kind} disabled={busy} onChange={event => {
          setKind(event.target.value);
          setEntries(null);
        }}>
          {Object.entries(kinds).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select>
      </label>
      <button type="button" disabled={busy || !repository} onClick={() => run(async () => {
        const query = new URLSearchParams({ repositoryId: repository, kind });
        setEntries(await api(endpoint + "/browse?" + query));
      })}>Browse GitHub evidence</button>
      {entries?.length === 0 && <p className="wm-muted">No recent results.</p>}
      {entries?.map(record => <div className="wm-attachment" key={record.reference}>
        <EvidenceLink record={record} />
        {data.canWrite && <button type="button" disabled={busy} onClick={() => run(async () => {
          await api(endpoint, { method: "POST", body: {
            repositoryId: Number(repository), kind: record.kind, reference: record.reference,
          } });
          await reload();
        })}>Attach reference</button>}
      </div>)}
    </>}
  </section>;
}
