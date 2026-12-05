import React, { useEffect, useState } from "react";
import { WorkDialog } from "./WorkEditor.jsx";
import { ProjectMembers, ProjectVisibility, ProjectLifecycle, ProjectDangerZone } from "./ProjectAccess.jsx";
import ProjectDemo from "./ProjectDemo.jsx";
import ProjectInvitations from "./ProjectInvitations.jsx";
import ProjectIcon from "./ProjectIcon.jsx";
import "./projectSettings.css";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const defaultColor = "#a4431b";
const iconChoices = {
  folder: "Folder", rocket: "Rocket", target: "Target", layers: "Layers",
  code: "Code", clipboard: "Clipboard", bug: "Bug", sparkles: "Sparkles",
};

function suggestSlug(name) {
  return name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-/, "").slice(0, 63).replace(/-$/, "");
}

function ProjectDetails({ api, project, onSaved, onClose, projectUrlOrigin }) {
  const [name, setName] = useState(project?.name || "");
  const [customSlug, setCustomSlug] = useState(project?.slug ?? null);
  const [icon, setIcon] = useState(project?.icon || "folder");
  const [color, setColor] = useState(project?.color || "");
  const [check, setCheck] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const slug = customSlug ?? (name.trim() && (suggestSlug(name) || "project"));
  const validSlug = slug.length <= 63 && slugPattern.test(slug);
  const status = !validSlug ? "invalid" : slug === project?.slug ? "available" :
    check?.slug === slug ? check.status : "checking";
  const projectId = project?._id;
  const currentSlug = project?.slug;

  useEffect(() => {
    if (!validSlug || slug === currentSlug) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ slug });
    if (projectId) query.set("projectId", projectId);
    const timer = setTimeout(async () => {
      try {
        const result = await api("/squash/projects/slug-availability?" + query, { signal: controller.signal });
        if (!controller.signal.aborted) setCheck({ slug, status: result.available ? "available" : "taken" });
      } catch {
        if (!controller.signal.aborted) setCheck({ slug, status: "unverified" });
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [api, slug, currentSlug, projectId, validSlug]);

  const slugFeedback = {
    invalid: "Use up to 63 lowercase letters, numbers and single hyphens between words.",
    available: slug === currentSlug ? "Current project slug." : "Slug is available.",
    taken: "This slug is unavailable.",
    checking: "Checking availability…",
    unverified: "Availability will be checked when you save.",
  };

  async function submit(event) {
    event.preventDefault();
    if (!["available", "unverified"].includes(status)) return;
    const body = Object.fromEntries(new FormData(event.currentTarget));
    body.name = name.trim();
    body.description = body.description.trim();
    Object.assign(body, { slug, icon, color });
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await api("/squash/projects" + (projectId ? "/" + projectId : ""), {
        method: projectId ? "PATCH" : "POST", body,
      });
      onSaved(result);
      if (projectId) setMessage("Project details saved.");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <form className="wm-form wm-form--single" onSubmit={submit}>
    {error && <p className="wm-error" role="alert">{error}</p>}
    <label>Name<input name="name" minLength={2} maxLength={80} value={name} required autoFocus={!project}
      onChange={event => setName(event.target.value)} /></label>
    <label>Description<textarea name="description" rows={3} maxLength={1000} defaultValue={project?.description} /></label>
    <label>Project slug<input name="slug" value={slug} maxLength={63} required autoCapitalize="none"
      spellCheck={false} aria-invalid={!!slug && (status === "invalid" || status === "taken")}
      onChange={event => {
        setCheck(null);
        setCustomSlug(event.target.value);
      }} /></label>
    <div className="sq-project-slug">
      <small aria-live="polite">{slugFeedback[status]}</small>
      <small>Project URL <code>{projectUrlOrigin}/projects/{slug || "your-slug"}</code></small>
      {project && slug !== currentSlug && <small>Links using the previous slug will stop working.</small>}
    </div>
    <div className="sq-project-appearance">
      <span className="sq-project-appearance-preview"><ProjectIcon project={{ icon, color }} size={24} /></span>
      <label>Project icon<select aria-label="Project icon" value={icon} onChange={event => setIcon(event.target.value)}>
        {!Object.hasOwn(iconChoices, icon) && <option value={icon}>{icon}</option>}
        {Object.entries(iconChoices).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select></label>
      <label>Project color<input type="color" value={color || defaultColor} onChange={event => setColor(event.target.value)} /></label>
      {color && <button type="button" onClick={() => setColor("")}>Reset color</button>}
    </div>
    {project && <label>GitHub repository<input name="repoFullName" defaultValue={project.repoFullName || ""} placeholder="owner/repository" /></label>}
    {message && <p role="status">{message}</p>}
    <footer className="wm-actions">
      {onClose && <button type="button" onClick={onClose}>Cancel</button>}
      <button className="wm-primary" disabled={busy || !name.trim() || !["available", "unverified"].includes(status)}>
        {project ? "Save project" : "Create project"}
      </button>
    </footer>
  </form>;
}

export default function ProjectDialog({ api, onClose, onCreated, onUpdated, onChanged, project, work = [],
  onRemoved, inline, projectUrlOrigin = window.location.origin }) {
  const [mode, setMode] = useState(project?.archivedAt ? "lifecycle" : "details");
  const title = project ? "Project settings" : "Create project";
  const activeMode = project?.archivedAt ? "lifecycle" : mode;

  function updated(result) {
    (onUpdated || onCreated)(result);
    onChanged?.();
  }

  const content = <>
    {project && <nav className={inline ? "wm-tabs" : "wm-tabs wm-dialog-tabs"} aria-label="Project settings">
      {[
        ["details", "Project details"], ["member", "Members"], ["visibility", "Visibility"],
        ["invitations", "Invitations"], ["demo", "Public demo"], ["lifecycle", "Lifecycle"],
      ].map(([value, label]) => <button key={value} type="button"
        disabled={!!project.archivedAt && value !== "lifecycle"} aria-pressed={activeMode === value}
        onClick={() => setMode(value)}>{label}</button>)}
    </nav>}
    {activeMode === "demo" ? <ProjectDemo {...{ api, project, projectUrlOrigin }} items={work} onChanged={updated} /> :
      activeMode === "invitations" ? <ProjectInvitations {...{ api, project, projectUrlOrigin }} /> :
      activeMode === "lifecycle" ? <ProjectLifecycle api={api} project={project} onChanged={updated} /> :
      activeMode === "member" ? <ProjectMembers api={api} root={"/squash/projects/" + project._id + "/members"} onChanged={onChanged} /> :
      activeMode === "visibility" ? <ProjectVisibility {...{ api, project, projectUrlOrigin }} onChanged={updated} /> :
      <ProjectDetails api={api} project={project} projectUrlOrigin={projectUrlOrigin} onClose={inline ? undefined : onClose} onSaved={result => {
        if (project) updated(result);
        else {
          onCreated(result);
          onClose();
        }
      }} />}
    {project?.role === "owner" && onRemoved && <ProjectDangerZone {...{ api, project, onRemoved }} />}
  </>;

  return inline ? <section className="sq-project-settings">
    <header><h1>{title}</h1><p>{project.name}</p></header>
    {content}
  </section> : <div className="wm sq-project-dialog"><WorkDialog title={title} onClose={onClose}>
    {content}
  </WorkDialog></div>;
}
