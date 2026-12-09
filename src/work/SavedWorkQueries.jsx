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

export const savedViewsChanged = "squash:saved-views-changed";

export default function SavedWorkQueries({ api, endpoint, view, storageKey, filters, onApply, activeEntry }) {
  const formId = useId();
  const [entries, setEntries] = useState(() => readSaved(storageKey));
  const [selected, setSelected] = useState(() => activeEntry ? "server:" + activeEntry.id : "");
  const [recent, setRecent] = useState(activeEntry);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const query = writeWorkQuery(filters);
  const [remote, setRemote] = useState(undefined);
  const [offset, setOffset] = useState(0);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api(endpoint + "?" + new URLSearchParams({ view, offset }), { signal: controller.signal })
      .then(page => {
        if (!controller.signal.aborted) {
          setRemote(Array.isArray(page?.entries) ? page : null);
          setMessage(previous => previous === "Saved queries could not be loaded." ? "" : previous);
        }
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        setRemote(error.status === 404 ? null : false);
        if (error.status !== 404) setMessage("Saved queries could not be loaded.");
      });
    return () => controller.abort();
  }, [api, endpoint, view, offset, reload]);

  const remoteEntries = remote?.entries || [];
  const available = recent && !remoteEntries.some(entry => entry.id === recent.id) ? [recent, ...remoteEntries] : remoteEntries;
  const choices = [...entries.map(entry => ({ ...entry, key: "local:" + entry.name })),
    ...available.map(entry => ({ ...entry, key: "server:" + entry.id }))];

  function refresh() {
    setOffset(0);
    setReload(value => value + 1);
  }

  async function saveRemote(label, value) {
    setBusy(true);
    setMessage("");
    try {
      const created = await api(endpoint, { method: "POST", body: { view, name: label, query: value } });
      if (created?.id) {
        setRecent(created);
        setSelected("server:" + created.id);
      }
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
    if (!label || !query || busy || remote === undefined || remote === false) return;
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
        if (recent?.id === saved.id) setRecent(null);
        if (activeEntry?.id === saved.id) onApply(readWorkQuery(saved.query));
        refresh();
        window.dispatchEvent(new Event(savedViewsChanged));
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

  async function togglePin() {
    setBusy(true);
    setMessage("");
    try {
      await api(endpoint + "/" + saved.id, { method: "PATCH", body: { pinned: !saved.pinned } });
      if (recent?.id === saved.id) setRecent({ ...recent, pinned: !saved.pinned });
      setRemote(previous => previous && {
        ...previous, entries: previous.entries.map(entry => entry.id === saved.id ? { ...entry, pinned: !saved.pinned } : entry),
      });
      window.dispatchEvent(new Event(savedViewsChanged));
      setMessage(saved.pinned ? "View removed from the explorer." : "View pinned in the explorer.");
    } catch (error) {
      setMessage(error.message || "Explorer pin could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="wm-saved-queries">
    <select aria-label="Saved queries" value={selected} onChange={choose}>
      <option value="">Saved queries</option>
      {choices.map(entry => <option key={entry.key} value={entry.key}>{entry.name}{remote && !entry.id ? " (this browser)" : ""}</option>)}
    </select>
    <button type="button" disabled={!query || busy || remote === undefined || remote === false || (remote === null && entries.length >= limit)} aria-controls={formId} aria-expanded={showForm}
      onClick={() => { setShowForm(!showForm); setMessage(""); }}>Save query</button>
    {saved && <>
      <button type="button" onClick={() => onApply(readWorkQuery(saved.query))}>Apply query</button>
      {saved.id && typeof saved.pinned === "boolean" && <button type="button" disabled={busy} onClick={togglePin}>
        {saved.pinned ? "Unpin from explorer" : "Pin to explorer"}
      </button>}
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
    {remote === undefined && <span role="status">Loading saved queries?</span>}
    {remote === false && <button type="button" onClick={refresh}>Retry saved queries</button>}
    {message && <span role="status">{message}</span>}
  </div>;
}
