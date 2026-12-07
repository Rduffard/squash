import React, { useEffect, useId, useState } from "react";
import { readWorkQuery, writeWorkQuery } from "./workQuery.js";

const limit = 20;

function readSaved(key) {
  try {
    const values = JSON.parse(localStorage.getItem(key));
    return Array.isArray(values) ? values.filter(entry => typeof entry?.name === "string" &&
      typeof entry.query === "string").slice(0, limit) : [];
  } catch {
    return [];
  }
}

export default function SavedWorkQueries({ api, endpoint, view, storageKey, filters, onApply }) {
  const formId = useId();
  const [entries, setEntries] = useState(() => readSaved(storageKey));
  const [selected, setSelected] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const query = writeWorkQuery(filters);
  const [remote, setRemote] = useState(null);
  const [offset, setOffset] = useState(0);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api(endpoint + "?" + new URLSearchParams({ view, offset }), { signal: controller.signal })
      .then(page => {
        if (!controller.signal.aborted) setRemote(Array.isArray(page?.entries) ? page : null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRemote(null);
      });
    return () => controller.abort();
  }, [api, endpoint, view, offset, reload]);

  const choices = [...entries.map(entry => ({ ...entry, key: "local:" + entry.name })),
    ...(remote?.entries || []).map(entry => ({ ...entry, key: "server:" + entry.id }))];

  function refresh() {
    setOffset(0);
    setReload(value => value + 1);
  }

  async function saveRemote(label, value) {
    setBusy(true);
    setMessage("");
    try {
      await api(endpoint, { method: "POST", body: { view, name: label, query: value } });
      refresh();
      setMessage("Query saved to your account.");
      return true;
    } catch (error) {
      setMessage(error.message || "The query could not be saved to your account.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function persist(next) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setEntries(next);
      return true;
    } catch {
      setMessage("This browser could not save the query.");
      return false;
    }
  }

  async function save(event) {
    event.preventDefault();
    const label = name.trim();
    if (!label || !query || busy) return;
    if (remote) {
      if (await saveRemote(label, query)) {
        setName("");
        setShowForm(false);
      }
      return;
    }
    if (entries.some(entry => entry.name.toLowerCase() === label.toLowerCase())) {
      setMessage("Use a different query name.");
      return;
    }
    if (entries.length >= limit || !persist([...entries, { name: label, query }])) return;
    setSelected("local:" + label);
    setName("");
    setShowForm(false);
    setMessage("Query saved in this browser.");
  }

  function choose(event) {
    const label = event.target.value;
    setSelected(label);
    setMessage("");
    const entry = choices.find(item => item.key === label);
    if (entry) onApply(readWorkQuery(entry.query));
  }

  const saved = choices.find(entry => entry.key === selected);

  async function remove() {
    if (saved.id) {
      setBusy(true);
      try {
        await api(endpoint + "/" + saved.id, { method: "DELETE" });
        refresh();
      } catch (error) {
        setMessage(error.message || "The query could not be removed.");
        return;
      } finally {
        setBusy(false);
      }
    } else if (!persist(entries.filter(entry => entry.name !== saved.name))) return;
    setSelected("");
    setMessage("Saved query removed.");
  }

  return <div className="wm-saved-queries">
    <select aria-label="Saved queries" value={selected} onChange={choose}>
      <option value="">Saved queries</option>
      {choices.map(entry => <option key={entry.key} value={entry.key}>{entry.name}{remote && !entry.id ? " (this browser)" : ""}</option>)}
    </select>
    <button type="button" disabled={!query || busy || (!remote && entries.length >= limit)} aria-controls={formId} aria-expanded={showForm}
      onClick={() => { setShowForm(!showForm); setMessage(""); }}>Save query</button>
    {saved && <>
      <button type="button" onClick={() => onApply(readWorkQuery(saved.query))}>Apply query</button>
      <button type="button" disabled={busy} aria-label={`Remove saved query ${saved.name}`} onClick={remove}>Remove</button>
    </>}
    {remote && saved && !saved.id && <button type="button" disabled={busy}
      onClick={() => saveRemote(saved.name, saved.query)}>Save to account</button>}
    {remote && offset > 0 && <button type="button" onClick={() => setOffset(Math.max(0, offset - limit))}>Previous queries</button>}
    {remote?.nextOffset != null && <button type="button" onClick={() => setOffset(remote.nextOffset)}>Next queries</button>}
    <form id={formId} hidden={!showForm} onSubmit={save}>
      <label>Query name <input required maxLength={60} value={name} onChange={event => setName(event.target.value)} /></label>
      <button type="submit" disabled={busy}>Save</button>
    </form>
    {message && <span role="status">{message}</span>}
  </div>;
}
