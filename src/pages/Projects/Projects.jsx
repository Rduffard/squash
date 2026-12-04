import { useState } from "react";
import { Plus, Search } from "lucide-react";
import ProjectCard from "../../components/squash/ProjectCard/ProjectCard.jsx";
import ProjectDialog from "../../work/ProjectDialog.jsx";
import "./Projects.css";

export default function Projects({ api, projects, loadError, onCreated, onRetry }) {
  const [createOpen, setCreateOpen] = useState(false);
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const visible = (projects || []).filter(project =>
    [project.name, project.description].some(value => value?.toLowerCase().includes(query)));

  return <section className="projects-page">
    <header className="projects-page__header">
      <div>
        <h1 className="projects-page__title">Projects</h1>
        <p className="projects-page__subtitle">Find and manage the projects you can access.</p>
      </div>
      <button className="projects-page__create" type="button" onClick={() => setCreateOpen(true)}>
        <Plus size={16} aria-hidden="true" />New project
      </button>
    </header>
    {loadError && <p className="projects-page__error" role="alert">{loadError} <button type="button" onClick={onRetry}>Retry</button></p>}
    {projects === null && !loadError && <p className="projects-page__empty" role="status">Loading projects…</p>}
    {projects?.length === 0 && <p className="projects-page__empty">Create a project to start organizing your work.</p>}
    {projects?.length > 0 && <label className="projects-page__search">
      <Search size={16} aria-hidden="true" />
      <input type="search" aria-label="Find a project" placeholder="Find a project…" value={search}
        onChange={event => setSearch(event.target.value)} />
    </label>}
    {projects?.length > 0 && !visible.length && <p className="projects-page__empty" role="status">No projects match your search.</p>}
    {!!visible.length && <ul className="projects-page__list">
      {visible.map(project => <li key={project._id} className="projects-page__item">
        <ProjectCard name={project.name} description={project.description}
          status={project.archivedAt ? "Archived" : project.role === "owner" ? "Owned" : "Shared"}
          to={"/dashboard/work/" + project._id + "?view=overview"} />
      </li>)}
    </ul>}
    {createOpen && <div className="wm projects-page__dialog"><ProjectDialog api={api} onCreated={onCreated} onClose={() => setCreateOpen(false)} /></div>}
  </section>;
}
