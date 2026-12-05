import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import ProjectIcon from "../../../work/ProjectIcon.jsx";
import "./ProjectCard.css";

export default function ProjectCard({ project, to }) {
  return <Link to={to} className="project-card">
    <span className="project-card__icon"><ProjectIcon project={project} size={19} /></span>
    <span className="project-card__identity">
      <strong>{project.name}</strong>
      {project.description && <span className="project-card__description">{project.description}</span>}
    </span>
    <span className="project-card__status">
      {project.archivedAt ? "Archived" : project.role === "owner" ? "Owned" : "Shared"}
      <small>{project.visibility === "public" ? "Public" : "Private"}</small>
    </span>
    <span className="project-card__action">Open workspace <ArrowRight size={16} aria-hidden="true" /></span>
  </Link>;
}
