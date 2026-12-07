import React, { useId, useState } from "react";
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

export default function SavedWorkQueries({ storageKey, filters, onApply }) {
  const formId = useId();
  const [entries, setEntries] = useState(() => readSaved(storageKey));
  const [selected, setSelected] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const query = writeWorkQuery(filters);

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

  function save(event) {
    event.preventDefault();
    const label = name.trim();
    if (!label || !query) return;
    if (entries.some(entry => entry.name.toLowerCase() === label.toLowerCase())) {
      setMessage("Use a different query name.");
      return;
    }
    if (entries.length >= limit || !persist([...entries, { name: label, query }])) return;
    setSelected(label);
    setName("");
    setShowForm(false);
    setMessage("Query saved in this browser.");
  }

  function choose(event) {
    const label = event.target.value;
    setSelected(label);
    setMessage("");
    const entry = entries.find(item => item.name === label);
    if (entry) onApply(readWorkQuery(entry.query));
  }

  const saved = entries.find(entry => entry.name === selected);

  function remove() {
    if (!persist(entries.filter(entry => entry.name !== selected))) return;
    setSelected("");
    setMessage("Saved query removed.");
  }

  return <div className="wm-saved-queries">
    <select aria-label="Saved queries" value={selected} onChange={choose}>
      <option value="">Saved queries</option>
      {entries.map(entry => <option key={entry.name} value={entry.name}>{entry.name}</option>)}
    </select>
    <button type="button" disabled={!query || entries.length >= limit} aria-controls={formId} aria-expanded={showForm}
      onClick={() => { setShowForm(!showForm); setMessage(""); }}>Save query</button>
    {saved && <>
      <button type="button" onClick={() => onApply(readWorkQuery(saved.query))}>Apply query</button>
      <button type="button" aria-label={`Remove saved query ${selected}`} onClick={remove}>Remove</button>
    </>}
    <form id={formId} hidden={!showForm} onSubmit={save}>
      <label>Query name <input required maxLength={60} value={name} onChange={event => setName(event.target.value)} /></label>
      <button type="submit">Save</button>
    </form>
    {message && <span role="status">{message}</span>}
  </div>;
}
