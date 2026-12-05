import React, { useState } from "react";

export default function ProjectDemo({ api, project, items, onChanged, projectUrlOrigin }) {
  const [selection, setSelection] = useState(() => new Set(project.demoItemIds || []));
  const [confirmed, setConfirmed] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function publish(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await api("/squash/projects/" + project._id + "/demo", { method: "PATCH",
        body: { itemIds: [...selection], confirmed } });
      setConfirmed(false);
      setNotice(selection.size ? "Demonstration published." : "Demonstration removed from public view.");
      onChanged(saved);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  if (project.visibility !== "public") return <p className="wm-form">Publish the project in Visibility before sharing demonstration items.</p>;
  return <form className="wm-form wm-form--single" onSubmit={publish}>
    <p>Publish a snapshot of up to 30 selected items. Visitors can see their titles, status, priority and selected parent relationships.</p>
    {error && <p className="wm-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <fieldset className="wm-demo-options">
      <legend>Public demonstration work</legend>
      {items.filter(item => !item.archivedAt).map(item =>
        <label className="wm-check" key={item.id}><input type="checkbox" checked={selection.has(item.id)}
          disabled={busy || (!selection.has(item.id) && selection.size >= 30)}
          onChange={event => {
            const next = new Set(selection);
            if (event.target.checked) next.add(item.id);
            else next.delete(item.id);
            setSelection(next);
            setConfirmed(false);
          }} />#{item.number} {item.title}</label>)}
    </fieldset>
    <label className="wm-check"><input type="checkbox" checked={confirmed}
      onChange={event => setConfirmed(event.target.checked)} />I confirm the selected item information can be public.</label>
    <button type="submit" disabled={!confirmed || busy}>{selection.size ? "Publish demonstration" : "Unpublish demonstration"}</button>
    {project.demoItemIds?.length > 0 && <a href={projectUrlOrigin + "/public/project/" + project._id}>View public demonstration</a>}
  </form>;
}
