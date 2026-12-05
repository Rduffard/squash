import { useState } from "react";
import { Plus, Search, Settings2 } from "lucide-react";
import { Link } from "react-router-dom";
import ProjectCard from "../../components/squash/ProjectCard/ProjectCard.jsx";
import { projectPath } from "../../work/workspaceViews.js";
import "./Projects.css";

export default function Projects({ projects, loadError, onCreateProject, onRetry }) {
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const query = search.trim().toLowerCase();
  const visible = (projects || []).filter(project =>
    Boolean(project.archivedAt) === archived &&
    [project.name, project.description, project.slug].some(value => value?.toLowerCase().includes(query)));

  return <section className="projects-page">
    <header className="projects-page__header">
      <h1 className="projects-page__title">Projects</h1>
      <button className="projects-page__create" type="button" onClick={onCreateProject}>
        <Plus size={16} aria-hidden="true" />New project
      </button>
    </header>
    {loadError && <p className="projects-page__error" role="alert">{loadError} <button type="button" onClick={onRetry}>Retry</button></p>}
    {projects === null && !loadError && <p className="projects-page__empty" role="status">Loading projects…</p>}
    {projects?.length === 0 && <p className="projects-page__empty">Create a project to start organizing your work.</p>}
    {projects?.length > 0 && <>
      <div className="projects-page__filters">
        <label className="projects-page__search">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label="Find a project" placeholder="Find a project…" value={search}
            onChange={event => setSearch(event.target.value)} />
        </label>
        <div className="projects-page__scope" role="group" aria-label="Project status">
          <button type="button" aria-pressed={!archived} onClick={() => setArchived(false)}>Active</button>
          <button type="button" aria-pressed={archived} onClick={() => setArchived(true)}>Archived</button>
        </div>
      </div>
      {!visible.length && <p className="projects-page__empty" role="status">
        {query ? "No projects match your search." : archived ? "No archived projects." : "No active projects."}
      </p>}
    </>}
    {!!visible.length && <ul className="projects-page__list">
      {visible.map(project => <li key={project._id} className="projects-page__item">
        <ProjectCard project={project} to={projectPath(project)} />
        {project.role === "owner" && <Link className="projects-page__manage" to={projectPath(project, "settings")}
          aria-label={"Manage " + project.name} title="Project settings"><Settings2 size={17} aria-hidden="true" /></Link>}
      </li>)}
    </ul>}
  </section>;
}
