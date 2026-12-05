import React, { useEffect, useState } from "react";
import { Select, WorkDialog } from "./WorkEditor.jsx";

const roles = { worker: "Worker", qa: "QA reviewer", viewer: "Viewer" };

export function ProjectMembers({ api, root, onChanged }) {
  const [members, setMembers] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api(root, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) {
        setMembers(result);
        setLoaded(true);
      }
    }, failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [api, root]);

  async function change(path, method, body) {
    setBusy(true);
    setError("");
    try {
      await api(root + path, { method, body });
      setMembers(await api(root));
      onChanged?.();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="wm-form wm-form--single">
    {error && <p className="wm-error" role="alert">{error}</p>}
    {!loaded && !error && <p role="status">Loading members</p>}
    <ul className="wm-access-members">
      {members.map(member => <li key={member.id} className="wm-actions">
        <span>{member.name}</span>
        {member.role === "owner" ? <strong>Owner</strong> : <>
          <Select options={roles} value={member.role} disabled={busy} aria-label={"Role for " + member.name}
            onChange={event => change("/" + member.id, "PATCH", { role: event.target.value })} />
          <button type="button" disabled={busy} aria-label={"Revoke access for " + member.name}
            onClick={() => {
              if (window.confirm("Revoke project access for " + member.name + "?")) change("/" + member.id, "DELETE");
            }}>Revoke access</button>
        </>}
      </li>)}
    </ul>
    <form className="wm-form wm-form--single" onSubmit={event => {
      event.preventDefault();
      change("", "POST", Object.fromEntries(new FormData(event.currentTarget)));
    }}>
      <label>Crossworld account email<input type="email" name="email" required /></label>
      <label>Project role<Select name="role" options={roles} defaultValue="worker" /></label>
      <button type="submit" disabled={busy}>Add member</button>
    </form>
  </div>;
}

export function ProjectVisibility({ api, project, onChanged, projectUrlOrigin }) {
  const [visibility, setVisibility] = useState(project.visibility || "private");
  const [summary, setSummary] = useState(project.publicSummary || "");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api("/squash/projects/" + project._id + "/visibility", {
        method: "PATCH", body: { visibility, publicSummary: summary, confirmed },
      });
      onChanged(result);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return <form className="wm-form wm-form--single" onSubmit={submit}>
    {error && <p className="wm-error" role="alert">{error}</p>}
    <label>Project visibility
      <Select aria-label="Project visibility" options={{ private: "Private", public: "Public" }} value={visibility} onChange={event => {
        setVisibility(event.target.value);
        setConfirmed(false);
      }} />
    </label>
    {visibility === "public" && <>
      <p>Anyone with the public link can read the project name and the public summary. Work, defects, membership, discussions and attachments stay restricted.</p>
      <label>Public summary<textarea maxLength={1000} value={summary} onChange={event => setSummary(event.target.value)} /></label>
      <label className="wm-check"><input type="checkbox" checked={confirmed}
        onChange={event => setConfirmed(event.target.checked)} />I confirm that the project name and public summary may be published.</label>
    </>}
    {project.visibility === "public" && <a href={projectUrlOrigin + "/public/project/" + project._id}>Open public project page</a>}
    <button type="submit" disabled={busy || (visibility === "public" && !confirmed)}>Save visibility</button>
  </form>;
}


export function ProjectLifecycle({ api, project, onChanged }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function toggleArchive() {
    setBusy(true);
    setError("");
    try {
      const updated = await api("/squash/projects/" + project._id + "/archive", {
        method: "PATCH", body: { archived: !project.archivedAt },
      });
      onChanged(updated);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return <div className="wm-form wm-form--single">
    {error && <p className="wm-error" role="alert">{error}</p>}
    <p>{project.archivedAt
      ? "Archived project. Members can read work and evidence. Restore the project to resume changes."
      : "Archiving makes the project read-only and removes its public listing until restored."}</p>
    <button type="button" disabled={busy} onClick={toggleArchive}>
      {project.archivedAt ? "Restore project" : "Archive project"}
    </button>
  </div>;
}

export function ProjectDangerZone({ api, project, onRemoved }) {
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const confirmed = confirmation === "DELETE";

  function close() {
    if (busy) return;
    setOpen(false);
    setConfirmation("");
    setError("");
  }

  async function submit(event) {
    event.preventDefault();
    if (!confirmed || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/squash/projects/" + project._id, { method: "DELETE", body: { confirmation } });
      onRemoved();
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }

  return <section className="sq-project-danger" aria-label="Danger Zone">
    <h2>Danger Zone</h2>
    <p>Permanently delete this project and its data.</p>
    <button className="sq-danger-button" type="button" onClick={() => setOpen(true)}>Delete Project</button>
    {open && <WorkDialog title="Delete Project" onClose={close} busy={busy}>
      <form className="wm-form wm-form--single" onSubmit={submit}>
        <p><strong>{project.name}</strong> and its tickets, comments, attachments, memberships, invitations and
          published demo will be permanently deleted. This action cannot be undone.</p>
        <label>Type DELETE to confirm
          <input value={confirmation} autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={busy}
            onPaste={event => event.preventDefault()} onDrop={event => event.preventDefault()}
            onChange={event => setConfirmation(event.target.value)} />
        </label>
        {error && <p className="wm-error" role="alert">{error}</p>}
        <footer className="wm-actions">
          <button type="button" autoFocus disabled={busy} onClick={close}>Cancel</button>
          <button className="sq-danger-button" type="submit" disabled={!confirmed || busy}>
            {busy ? "Deleting project…" : "Permanently delete project"}
          </button>
        </footer>
      </form>
    </WorkDialog>}
  </section>;
}
