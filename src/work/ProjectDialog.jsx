import React, { useState } from "react";
import { WorkDialog } from "./WorkEditor.jsx";
import { ProjectMembers, ProjectVisibility, ProjectLifecycle } from "./ProjectAccess.jsx";
import ProjectDemo from "./ProjectDemo.jsx";
import ProjectInvitations from "./ProjectInvitations.jsx";

export default function ProjectDialog({ api, onClose, onCreated, onChanged, project, root, work, onRemoved }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState(project ? (project.archivedAt ? "lifecycle" : "member") : "project");
  const member = mode === "member";
  const visibility = mode === "visibility";
  const lifecycle = mode === "lifecycle";
  const invitations = mode === "invitations";
  const demo = mode === "demo";
  const managed = Boolean(project?.role);

  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    if (body.name) body.name = body.name.trim();
    if (body.description) body.description = body.description.trim();
    setBusy(true);
    setError("");
    try {
      const result = await api(member ? root + "/members" : "/squash/projects" + (project && mode === "edit" ? "/" + project._id : ""), {
        method: mode === "edit" ? "PATCH" : "POST", body,
      });
      if (member) onChanged();
      else onCreated(result);
      onClose();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <WorkDialog title={project ? "Project settings" : "Create project"} onClose={onClose}>
    {project && <nav className="wm-tabs wm-dialog-tabs" aria-label="Project settings">
      <button type="button" disabled={Boolean(project.archivedAt)} aria-pressed={member} onClick={() => { setMode("member"); setError(""); }}>Members</button>
      <button type="button" disabled={Boolean(project.archivedAt)} aria-pressed={mode === "edit"} onClick={() => { setMode("edit"); setError(""); }}>Project details</button>
      {managed && <button type="button" disabled={Boolean(project.archivedAt)} aria-pressed={visibility} onClick={() => { setMode("visibility"); setError(""); }}>Visibility</button>}
      {managed && <button type="button" disabled={Boolean(project.archivedAt)} aria-pressed={invitations}
        onClick={() => { setMode("invitations"); setError(""); }}>Invitations</button>}
      {managed && <button type="button" disabled={Boolean(project.archivedAt)} aria-pressed={demo}
        onClick={() => { setMode("demo"); setError(""); }}>Public demo</button>}
      {managed && <button type="button" aria-pressed={lifecycle} onClick={() => { setMode("lifecycle"); setError(""); }}>Lifecycle</button>}
    </nav>}
    {error && <p className="wm-error" role="alert">{error}</p>}
    {demo ? <ProjectDemo api={api} project={project} items={work} onChanged={result => { onCreated(result); onChanged(); }} /> :
      invitations ? <ProjectInvitations api={api} project={project} /> :
      lifecycle ? <ProjectLifecycle api={api} project={project} onChanged={result => { onCreated(result); onChanged(); }} onRemoved={onRemoved} /> :
      managed && member ? <ProjectMembers api={api} root={"/squash/projects/" + project._id + "/members"} onChanged={onChanged} /> :
      visibility ? <ProjectVisibility api={api} project={project} onChanged={result => { onCreated(result); onChanged(); }} /> :
    <form key={mode} className="wm-form wm-form--single" onSubmit={submit}>
      {member ? <label>Crossworld account email<input type="email" name="email" required autoFocus /></label> :
        <>
          <label>Name<input name="name" minLength={2} maxLength={80} defaultValue={project?.name} required autoFocus /></label>
          <label>Description<textarea name="description" rows={3} maxLength={1000} defaultValue={project?.description} /></label>
          {project && <label>GitHub repository<input name="repoFullName" defaultValue={project.repoFullName || ""} placeholder="owner/repository" /></label>}
        </>}
      <footer className="wm-actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button className="wm-primary" disabled={busy}>{member ? "Add member" : mode === "edit" ? "Save project" : "Create project"}</button>
      </footer>
    </form>}
  </WorkDialog>;
}
