import { useState } from "react";
import { useBugTemplate } from "./bugTemplate.js";

export function BugField({ field, value, onChange, submit }) {
  const required = submit && field.required;
  const maxLength = field.id === "expected" || field.id === "actual" ? 4000 : 6000;
  const expectedType = field.type === "number" || field.type === "boolean" ? field.type : "string";
  const historical = value != null && (typeof value !== expectedType ||
    (field.type === "text" && typeof value === "string" && /[\r\n]/.test(value)));
  const current = historical ? null : value;
  return <label className="wm-field-wide">
    {field.label}{field.required && " (required when moved to Ready)"}
    {field.type === "multiline" ? <textarea rows={3} required={required} maxLength={maxLength}
      value={current ?? ""} onChange={event => onChange(event.target.value || null)} /> :
      field.type === "boolean" ? <select value={current ?? ""} required={required}
        onChange={event => onChange(event.target.value === "" ? null : event.target.value === "true")}>
        <option value="">Unspecified</option><option value="true">Yes</option><option value="false">No</option>
      </select> :
      field.type === "number" ? <input type="number" step="any" required={required} value={current ?? ""}
        onChange={event => onChange(Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : null)} /> :
      <input required={required} maxLength={maxLength} value={current ?? ""}
        onChange={event => onChange(event.target.value || null)} />}
    {historical && <small>Previously saved value: {String(value)}</small>}
  </label>;
}

export default function BugTemplateSettings({ api, project }) {
  const path = "/squash/projects/" + project._id;
  const { template, error } = useBugTemplate(api, path);
  if (error) return <p role="alert">{error}</p>;
  if (!template) return <p role="status">Loading bug template…</p>;
  return <TemplateForm template={template} api={api} path={path} />;
}

function TemplateForm({ template, api, path }) {
  const [saved, setSaved] = useState(template);
  const [fields, setFields] = useState(template.fields);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  function edit(index, changes) {
    setFields(fields.map((field, position) => position === index ? { ...field, ...changes } : field));
  }
  function move(index, offset) {
    const next = [...fields];
    const target = index + offset;
    [next[index], next[target]] = [next[target], next[index]];
    setFields(next);
  }
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const result = await api(path + "/bug-template", { method: "PUT", body: { version: saved.version, fields } });
      setSaved(result);
      setFields(result.fields);
      setMessage({ text: "Bug template saved." });
    } catch (error) {
      setMessage({ error: true, text: error.message });
    } finally {
      setBusy(false);
    }
  }
  return <form className="wm-form wm-form--single" onSubmit={save} inert={busy}>
    <h2>Bug template</h2>
    {fields.map((field, index) => <fieldset key={field.id}>
      <legend>{field.label || "New field"}</legend>
      <div className="wm-form">
        <label>Field name<input value={field.label} required maxLength={80}
          onChange={event => edit(index, { label: event.target.value })} /></label>
        <label>Field type<select value={field.type} onChange={event => edit(index, { type: event.target.value })}>
          <option value="text">Single-line text</option><option value="multiline">Multiline text</option>
          <option value="number">Number</option><option value="boolean">Yes or no</option>
        </select></label>
        <label className="wm-check"><input type="checkbox" checked={field.visible}
          onChange={event => edit(index, { visible: event.target.checked })} />Visible</label>
        <label className="wm-check"><input type="checkbox" checked={field.required}
          onChange={event => edit(index, { required: event.target.checked })} />Required</label>
        <div className="wm-field-wide wm-actions">
          <button type="button" disabled={index === 0} onClick={() => move(index, -1)}>Move up</button>
          <button type="button" disabled={index === fields.length - 1} onClick={() => move(index, 1)}>Move down</button>
          <button type="button" onClick={() => setFields(fields.filter(item => item.id !== field.id))}>Remove</button>
        </div>
      </div>
    </fieldset>)}
    <div className="wm-actions">
      <button type="button" disabled={fields.length >= 30} onClick={() => setFields([...fields,
        { id: crypto.randomUUID(), label: "", type: "multiline", visible: true, required: false }])}>Add field</button>
      <button type="submit" disabled={busy || fields === saved.fields}>Save template</button>
    </div>
    {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
  </form>;
}
