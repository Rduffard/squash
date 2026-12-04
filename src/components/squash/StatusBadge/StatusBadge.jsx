import "./StatusBadge.css";

import { bugStatuses } from "../../../work/workModel.js";

export default function StatusBadge({ status }) {
  if (!status) return null;

  const normalized = String(status).toLowerCase();
  const label = bugStatuses[normalized] || status;

  return (
    <span className={`status-badge status-badge--${normalized}`}>{label}</span>
  );
}
