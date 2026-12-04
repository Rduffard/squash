import { ArrowRight, Folder } from "lucide-react";
import { Link } from "react-router-dom";
import "./ProjectCard.css";

export default function ProjectCard({ name, description, status, to }) {
  return <Link to={to} className="project-card">
    <span className="project-card__icon"><Folder size={19} aria-hidden="true" /></span>
    <span className="project-card__identity">
      <strong>{name}</strong>
      {description && <span className="project-card__description">{description}</span>}
    </span>
    <span className="project-card__status">{status}</span>
    <span className="project-card__action">Open workspace <ArrowRight size={16} aria-hidden="true" /></span>
  </Link>;
}
