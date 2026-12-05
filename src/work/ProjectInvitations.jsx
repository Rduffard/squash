import React, { useEffect, useState } from "react";
import { Select } from "./WorkEditor.jsx";
import "./work.css";

export default function ProjectInvitations({ api, project, projectUrlOrigin }) {
  const root = "/squash/projects/" + project._id + "/invitations";
  const [entries, setEntries] = useState([]);
  const [link, setLink] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api(root, { signal: controller.signal }).then(setEntries, failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [api, root]);

  async function issue(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError("");
    setLink("");
    setNotice("");
    try {
      const result = await api(root, { method: "POST", body: fields });
      setEntries(previous => [result.invitation, ...previous]);
      setLink(new URL("/invite#" + result.token, projectUrlOrigin).href);
      form.reset();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id) {
    setBusy(true);
    setError("");
    try {
      const changed = await api(root + "/" + id, { method: "DELETE" });
      setEntries(previous => previous.map(entry => entry.id === id ? changed : entry));
      setLink("");
      setNotice("Invitation cancelled.");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="wm-form wm-form--single">
    <p>Send the invitation link to the invited email address. Invitations expire after seven days.</p>
    {error && <p className="wm-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <form onSubmit={issue} className="wm-form wm-form--single">
      <label>Invitee email<input type="email" name="email" maxLength={254} required /></label>
      <label>Invitation role<Select name="role" options={{ worker: "Worker", qa: "QA reviewer", viewer: "Viewer" }} /></label>
      <button type="submit" disabled={busy}>Create invitation</button>
    </form>
    {link && <>
      <label>Invitation link<input value={link} onFocus={event => event.currentTarget.select()} readOnly /></label>
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(link); setNotice("Invitation link copied."); }
        catch { setNotice("Select the invitation link to copy it."); }
      }}>Copy invitation link</button>
    </>}
    <ul className="wm-access-members">
      {entries.map(entry => <li className="wm-actions" key={entry.id}>
        <span>{entry.email} &middot; {entry.role} &middot; {entry.state}</span>
        {entry.state === "pending" && <button type="button" disabled={busy} onClick={() => cancel(entry.id)}>Cancel invitation</button>}
      </li>)}
    </ul>
  </div>;
}
