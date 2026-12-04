import { ArrowUpRight, Folder } from "lucide-react";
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
    <ArrowUpRight className="project-card__arrow" size={16} aria-hidden="true" />
  </Link>;
}
