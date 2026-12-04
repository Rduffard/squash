import { Link } from "react-router-dom";
import "./BugCard.css";
import StatusBadge from "../StatusBadge/StatusBadge.jsx";
import PriorityTag from "../PriorityTag/PriorityTag.jsx";

export default function BugCard({
  bug,
  project,
  to,
  className = "",
  showProject = true,
  showUpdatedAt = true,
}) {
  if (!bug) return null;

  const updatedAt =
    bug.updatedAt &&
    new Date(bug.updatedAt).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });

  return (
    <Link className={"bug-card " + className} to={to}>
      <div className="bug-card__top-row">
        <div className="bug-card__id-title">
          <span className="bug-card__title">{bug.title}</span>
        </div>
        <div className="bug-card__badges">
          <StatusBadge status={bug.status} />
          <PriorityTag severity={bug.severity} />
        </div>
      </div>

      {(showProject || (showUpdatedAt && updatedAt)) && (
        <div className="bug-card__meta">
          {showProject && (
            <span className="bug-card__project">
              {project?.name || "Project unavailable"}
            </span>
          )}
          {showUpdatedAt && updatedAt && (
            <span className="bug-card__updated">Updated {updatedAt}</span>
          )}
        </div>
      )}
    </Link>
  );
}
