import React, { useId } from "react";
import { ChevronDown, ChevronRight, Folder, Settings2 } from "lucide-react";
import { Link } from "react-router-dom";
import { explorerGroups, isScheduleView } from "./workspaceViews.js";
import { useWorkspacePreference } from "../hooks/useWorkspacePreference.js";
import ProjectIcon from "./ProjectIcon.jsx";

function ExplorerFolder({ name, icon, open, current, onToggle, children, project = false }) {
  const id = useId();
  const Caret = open ? ChevronDown : ChevronRight;
  return <div className={project ? "sq-folder sq-project-folder" : "sq-folder"} role="group" aria-label={name}>
    <button type="button" className="sq-folder-toggle" aria-expanded={open} aria-controls={id}
      data-current={current} onClick={onToggle} title={project ? name : undefined}>
      <Caret size={13} aria-hidden="true" />{icon}<span>{name}</span>
    </button>
    <div className="sq-folder-links" id={id} hidden={!open}>{children}</div>
  </div>;
}

function ExplorerLink({ label, icon: Icon, active, href, onClick }) {
  const props = { className: "sq-nav-link", "aria-current": active ? "page" : undefined, onClick };
  const content = <>{React.createElement(Icon, { size: 15, "aria-hidden": true })}<span>{label}</span></>;
  return href
    ? <Link to={href} {...props}>{content}</Link>
    : <button type="button" {...props}>{content}</button>;
}

function ProjectViews({ view, folders, onToggle, onNavigate, hrefFor, canManage, openSettings, portfolio, publicSnapshot }) {
  const [[project, entries], ...disciplines] = explorerGroups;
  const projectLinks = entries.filter(([key]) =>
    (key !== "management" || canManage && !publicSnapshot) && (!publicSnapshot || !isScheduleView(key)));
  function links(entries) {
    return entries.map(([key, label, Icon]) =>
      <ExplorerLink key={key} label={label} icon={Icon} active={view === key}
        href={hrefFor?.(key)} onClick={() => onNavigate(key)} />);
  }
  function folder([group, entries]) {
    const open = folders?.[group] ?? true;
    return <ExplorerFolder key={group} name={group} icon={<Folder size={15} aria-hidden="true" />}
      open={open} current={!open && entries.some(([key]) => view === key)} onToggle={() => onToggle(group, !open)}>
      {links(entries)}
    </ExplorerFolder>;
  }
  return <>
    {portfolio ? links(projectLinks) : folder([project, projectLinks])}
    {disciplines.map(folder)}
    {canManage && <ExplorerLink label="Project Settings" icon={Settings2} active={view === "settings"}
      href={hrefFor?.("settings")} onClick={openSettings} />}
  </>;
}

export function PortfolioExplorer({ projects, activeProjectId, view, hrefFor, onNavigate, onOpenSettings,
  canManage = project => project.role === "owner", preferenceScope }) {
  const [preferences, setPreferences] = useWorkspacePreference("portfolio-folders", {}, preferenceScope);
  if (activeProjectId && preferences[activeProjectId]?.open === undefined) {
    setPreferences(previous => ({
      ...previous,
      [activeProjectId]: { ...previous[activeProjectId], open: true },
    }));
  }

  function toggle(projectId, key, value) {
    setPreferences(previous => ({
      ...previous,
      [projectId]: { ...previous[projectId], [key]: value },
    }));
  }

  return <div className="sq-portfolio-tree">
    {projects?.filter(project => !project.archivedAt).map(project => {
      const id = project._id;
      const active = id === activeProjectId;
      const open = preferences[id]?.open ?? active;
      return <ExplorerFolder key={id} name={project.name} icon={<ProjectIcon project={project} />} project
        open={open} current={active} onToggle={() => toggle(id, "open", !open)}>
        <ProjectViews portfolio view={active ? view : undefined} folders={preferences[id]}
          onToggle={(group, value) => toggle(id, group, value)} canManage={canManage(project)}
          hrefFor={hrefFor && (next => hrefFor(project, next))}
          onNavigate={next => onNavigate(project, next)}
          openSettings={() => onOpenSettings ? onOpenSettings(project) : onNavigate(project, "settings")} />
      </ExplorerFolder>;
    })}
  </div>;
}

export default function ProjectExplorer({ view, setView, onNavigate, preferenceScope, publicSnapshot }) {
  const [closed, setClosed] = useWorkspacePreference("folders", {}, preferenceScope);
  const folders = Object.fromEntries(Object.entries(closed).map(([group, value]) => [group, !value]));
  return <nav aria-label="Project navigation" className="sq-project-nav">
    <ProjectViews view={view} folders={folders} publicSnapshot={publicSnapshot} onToggle={(group, open) =>
      setClosed(previous => ({ ...previous, [group]: !open }))}
      onNavigate={key => { setView(key); onNavigate(); }} />
  </nav>;
}
