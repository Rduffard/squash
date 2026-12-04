import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth.js";
import { workApi } from "../../work/api.js";

const stateNames = {
  triage: "Triage", accepted: "Accepted", assigned: "Assigned", correction: "In correction",
  retest: "Ready for retest", verified: "Verified", closed: "Closed", reopened: "Reopened",
  deferred: "Deferred", rejected: "Rejected",
};
const labelFor = state => stateNames[state] || state;
const needsEvidence = new Set(["verified", "reopened", "deferred", "rejected"]);

export default function DefectQuality({ bug, updateBug }) {
  const { token } = useAuth();
  const api = useMemo(() => workApi(import.meta.env.VITE_API_BASE_URL || "http://localhost:3001", token), [token]);
  const path = "/squash/bugs/" + bug._id + "/quality";
  const projectPath = "/squash/projects/" + bug.projectId + "/work";
  const workLink = "/dashboard/work/" + bug.projectId;
  const [quality, setQuality] = useState(null);
  const [project, setProject] = useState(null);
  const [transition, setTransition] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [request, setRequest] = useState(0);
  const assignedWorker = project?.role === "worker" && project?.actorId === bug.assignee;
  const canReview = ["owner", "qa"].includes(project?.role);
  const canChange = quality && !bug.workflowQaId && (canReview || assignedWorker);
  const allowed = (quality?.allowed || []).filter(state => canReview ||
    ["correction", "retest", "verified", "reopened", "closed"].includes(state));
  const chosen = allowed.includes(transition) ? transition : "";
  const people = Object.fromEntries((project?.people || []).map(person => [person.id, person.name]));

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([api(path, { signal: controller.signal }), api(projectPath, { signal: controller.signal })])
      .then(([current, graph]) => {
        if (controller.signal.aborted) return;
        setQuality(current);
        setProject(graph);
      }, failure => {
        if (controller.signal.aborted) return;
        if ([401, 403, 404].includes(failure.status)) {
          setQuality(null);
          setProject(null);
        }
        setError(failure.message);
      });
    return () => controller.abort();
  }, [api, path, projectPath, request]);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const assignee = fields.get("assignee");
    const body = {
      state: chosen || quality.state, revision: quality.revision, severity: fields.get("severity"),
      priority: fields.get("priority"), reason: fields.get("reason"),
    };
    if (assignee != null && assignee !== String(bug.assignee || "")) body.assignee = assignee || null;
    if (chosen === "verified") body.testedRevision = fields.get("revision");
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = await api(path, { method: "PATCH", body });
      setQuality(next);
      updateBug?.(bug._id, {
        status: next.status, priority: next.priority,
        ...(body.assignee !== undefined ? { assignee: body.assignee, assigneeName: people[body.assignee] || null } : {}),
      });
      form.reset();
      setTransition("");
      setNotice("QA workflow updated.");
    } catch (failure) {
      if (failure.status === 409) {
        setError(failure.message + " The latest QA state is loading. Review it before retrying.");
        setRequest(value => value + 1);
      } else {
        if ([401, 403, 404].includes(failure.status)) setRequest(value => value + 1);
        setError(failure.message);
      }
    } finally {
      setBusy(false);
    }
  }

  return <section className="bug__activity bug__tab-panel">
    <h2 className="bug__activity-title">QA activity</h2>
    {bug.workflowQaId && <p>This defect is managed by its Engineering and QA assignments. <Link to={workLink + "?item=" + bug.workflowQaId}>Open QA assignment</Link>.</p>}
    {error && <p role="alert">{error} <button type="button" onClick={() => {
      setError("");
      setRequest(value => value + 1);
    }}>Reload QA state</button></p>}
    {notice && <p role="status">{notice}</p>}
    {!quality && !error && <p role="status">Loading QA activity</p>}
    {quality && <>
      <p>QA state <strong>{labelFor(quality.state)}</strong></p>
      {project?.items.filter(item => item.qaBugId === bug._id).map(item =>
        <p key={item.id}><Link to={workLink + "?item=" + item.id}>#{item.number} {item.title}</Link> tracks delivery acceptance.</p>)}
      {canChange && <form className="bug__quality-form" onSubmit={submit}>
        <label>QA transition<select value={chosen} onChange={event => setTransition(event.target.value)}>
          <option value="">Keep current state</option>
          {allowed.map(state => <option value={state} key={state}>{labelFor(state)}</option>)}
        </select></label>
        <label>Severity<select name="severity" defaultValue={quality.severity || "moderate"} required>
          {["minor", "moderate", "major", "critical"].map(value => <option key={value}>{value}</option>)}
        </select></label>
        <label>Priority<select name="priority" defaultValue={quality.priority} required>
          {["low", "medium", "high", "critical"].map(value => <option key={value}>{value}</option>)}
        </select></label>
        {canReview && <label>Defect assignee<select name="assignee" defaultValue={bug.assignee || ""}>
          <option value="">Unassigned</option>
          {Object.entries(people).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
        </select></label>}
        {chosen === "verified" && <label>Tested revision<input name="revision" maxLength={300} required /></label>}
        <label>QA evidence or reason<textarea name="reason" maxLength={2000}
          required={needsEvidence.has(chosen)} /></label>
        <button type="submit" disabled={busy}>Save QA decision</button>
      </form>}
      <ol className="bug__quality-history" aria-label="Quality history">
        {[...quality.history].reverse().map((entry, index) => <li key={entry.at + "-" + index}>
          <p><strong>{labelFor(entry.to)}</strong> by {people[entry.actor] || entry.actor}</p>
          <time dateTime={entry.at}>{new Date(entry.at).toLocaleString()}</time>
          {entry.method && <p>{entry.method === "self_verification" ? "Self-verification" : "Independent QA"}</p>}
          {entry.testedRevision && <p>Tested revision {entry.testedRevision}</p>}
          {entry.reason && <p>{entry.reason}</p>}
        </li>)}
      </ol>
    </>}
  </section>;
}
