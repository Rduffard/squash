import React, { useState } from "react";
import GitHubConnection from "./GitHubConnection.jsx";

export default function ProjectRepositories({ api, project }) {
  const [links, setLinks] = useState(null);
  const [installations, setInstallations] = useState({ items: [], nextPage: null });
  const [repositories, setRepositories] = useState({ items: [], nextPage: null });
  const [installation, setInstallation] = useState("");
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const connection = "/squash/github";
  const endpoint = "/squash/projects/" + project._id + "/github/repositories";

  async function run(action) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (failure) {
      if (failure.status === 403 || failure.status === 404) {
        setRepositories({ items: [], nextPage: null });
        setSelected("");
      }
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function load(page = 1) {
    setLinks(await api(endpoint));
    const result = await api(connection + "/repositories?page=" + page);
    setInstallations(previous => ({
      ...result, items: page === 1 ? result.items : [...previous.items, ...result.items],
    }));
  }

  async function browse(id, page = 1) {
    setInstallation(id);
    setSelected("");
    if (page === 1) setRepositories({ items: [], nextPage: null });
    if (!id) return;
    const query = new URLSearchParams({ installationId: id, page });
    const result = await api(connection + "/repositories?" + query);
    setRepositories(previous => ({
      ...result, items: page === 1 ? result.items : [...previous.items, ...result.items],
    }));
  }

  async function change(id, remove) {
    try {
      await api(endpoint, { method: "PATCH", body: { id, remove, version: links.version } });
    } finally {
      setLinks(await api(endpoint));
    }
    setSelected("");
    setMessage(remove ? "Repository removed." : "Repository added.");
  }

  return <section className="wm-form wm-form--single" aria-label="GitHub repositories">
    <GitHubConnection api={api} disabled={busy} onChanged={connected => run(async () => {
      setInstallation("");
      setInstallations({ items: [], nextPage: null });
      setRepositories({ items: [], nextPage: null });
      setSelected("");
      if (connected) await load();
      else setLinks(await api(endpoint));
    })} />
    <button type="button" disabled={busy} onClick={() => run(() => load())}>Load repositories</button>
    {error && <p className="wm-error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {links && <>
      <h2>Linked repositories</h2>
      {!links.items.length && <p>No linked repositories.</p>}
      {links.items.map(link => <div className="wm-actions" key={link.id}>
        <span>{link.name ? <a href={"https://github.com/" + link.name.split("/").map(encodeURIComponent).join("/")}
          target="_blank" rel="noreferrer">{link.name}</a> : "Unavailable repository"}</span>
        <button type="button" disabled={busy} onClick={() => run(() => change(link.id, true))}
          aria-label={"Remove " + (link.name || "unavailable repository")}>Remove</button>
      </div>)}
    </>}
    {installations.items.length > 0 && <label>GitHub installation
      <select aria-label="GitHub installation" disabled={busy} value={installation} onChange={event => run(() => browse(event.target.value))}>
        <option value="">Select installation</option>
        {installations.items.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
      </select>
    </label>}
    {installations.nextPage && <button type="button" disabled={busy}
      onClick={() => run(() => load(installations.nextPage))}>More installations</button>}
    {installation && <label>Repository
      <select aria-label="Repository" disabled={busy} value={selected} onChange={event => setSelected(event.target.value)}>
        <option value="">Select repository</option>
        {repositories.items.map(item => <option value={item.id} key={item.id}
          disabled={links?.items.some(link => link.id === item.id || link.name?.toLowerCase() === item.name.toLowerCase())}>{item.name}</option>)}
      </select>
    </label>}
    {repositories.nextPage && <button type="button" disabled={busy}
      onClick={() => run(() => browse(installation, repositories.nextPage))}>More repositories</button>}
    {installation && <button type="button" className="wm-primary" disabled={busy || !selected || !links}
      onClick={() => run(() => change(Number(selected), false))}>Add repository</button>}
  </section>;
}
