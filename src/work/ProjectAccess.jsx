import { useEffect, useState } from "react";
import { Select } from "./WorkEditor.jsx";

const roles = { worker: "Worker", qa: "QA reviewer", viewer: "Viewer" };

export function ProjectMembers({ api, root, onChanged }) {
  const [members, setMembers] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api(root, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) {
        setMembers(result);
        setLoaded(true);
      }
    }, failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [api, root]);

  async function change(path, method, body) {
    setBusy(true);
    setError("");
    try {
      await api(root + path, { method, body });
      setMembers(await api(root));
      onChanged();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="wm-form wm-form--single">
    {error && <p className="wm-error" role="alert">{error}</p>}
    {!loaded && !error && <p role="status">Loading members</p>}
    <ul className="wm-access-members">
      {members.map(member => <li key={member.id} className="wm-actions">
        <span>{member.name}</span>
        {member.role === "owner" ? <strong>Owner</strong> : <>
          <Select options={roles} value={member.role} disabled={busy} aria-label={"Role for " + member.name}
            onChange={event => change("/" + member.id, "PATCH", { role: event.target.value })} />
          <button type="button" disabled={busy} aria-label={"Revoke access for " + member.name}
            onClick={() => {
              if (window.confirm("Revoke project access for " + member.name + "?")) change("/" + member.id, "DELETE");
            }}>Revoke access</button>
        </>}
      </li>)}
    </ul>
    <form className="wm-form wm-form--single" onSubmit={event => {
      event.preventDefault();
      change("", "POST", Object.fromEntries(new FormData(event.currentTarget)));
    }}>
      <label>Crossworld account email<input type="email" name="email" required /></label>
      <label>Project role<Select name="role" options={roles} defaultValue="worker" /></label>
      <button type="submit" disabled={busy}>Add member</button>
    </form>
  </div>;
}

export function ProjectVisibility({ api, project, onChanged }) {
  const [visibility, setVisibility] = useState(project.visibility || "private");
  const [summary, setSummary] = useState(project.publicSummary || "");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api("/squash/projects/" + project._id + "/visibility", {
        method: "PATCH", body: { visibility, publicSummary: summary, confirmed },
      });
      onChanged(result);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return <form className="wm-form wm-form--single" onSubmit={submit}>
    {error && <p className="wm-error" role="alert">{error}</p>}
    <label>Project visibility
      <Select options={{ private: "Private", public: "Public" }} value={visibility} onChange={event => {
        setVisibility(event.target.value);
        setConfirmed(false);
      }} />
    </label>
    {visibility === "public" && <>
      <p>Anyone with the public link can read the project name and the public summary. Work, defects, membership, discussions and attachments stay restricted.</p>
      <label>Public summary<textarea maxLength={1000} value={summary} onChange={event => setSummary(event.target.value)} /></label>
      <label className="wm-check"><input type="checkbox" checked={confirmed}
        onChange={event => setConfirmed(event.target.checked)} />I confirm that the project name and public summary may be published.</label>
    </>}
    {project.visibility === "public" && <a href={"/public/project/" + project._id}>Open public project page</a>}
    <button type="submit" disabled={busy || (visibility === "public" && !confirmed)}>Save visibility</button>
  </form>;
}

const verificationOptions = { self_permitted: "Self-verification permitted", independent: "Independent QA required" };
const acceptanceOptions = { automatic: "Automatic acceptance", owner: "Explicit owner acceptance" };

export function ProjectVerificationPolicy({ api, project, onChanged }) {
  const [policy, setPolicy] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const path = "/squash/projects/" + project._id + "/verification-policy";
  useEffect(() => {
    const controller = new AbortController();
    api(path, { signal: controller.signal }).then(result => setPolicy(result.policy), failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [api, path]);
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setPolicy(await api(path, { method: "PATCH", body: policy }));
      setNotice("Verification policy saved.");
      onChanged();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return <form className="wm-form wm-form--single" onSubmit={save}>
    {error && <p className="wm-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {policy && <>
      {policy.revision === 0 && <p>This project uses its existing workflow. Save a policy to enable recorded work verification.</p>}
      <label>Preset<Select placeholder="Choose a preset" value="" disabled={busy}
        options={{ autonomous: "Solo / Autonomous Development", collaborative: "Collaborative Development", strict: "Strict Independent QA" }}
        onChange={event => setPolicy({
          ...policy,
          verification: event.target.value === "strict" ? "independent" : "self_permitted",
          acceptance: event.target.value === "autonomous" ? "automatic" : "owner",
        })} /></label>
      <label>Verification requirement<Select options={verificationOptions} value={policy.verification} disabled={busy}
        onChange={event => setPolicy({ ...policy, verification: event.target.value })} /></label>
      <p>{policy.verification === "independent"
        ? "A project owner or QA reviewer who did not implement the work must verify it."
        : "Owners and assigned workers can verify their own work. A distinct QA reviewer can also verify it."}</p>
      <label>Acceptance requirement<Select options={acceptanceOptions} value={policy.acceptance} disabled={busy}
        onChange={event => setPolicy({ ...policy, acceptance: event.target.value })} /></label>
      <p>{policy.acceptance === "automatic"
        ? "Passing work closes once prerequisites and defect checks pass. Authorized agents can continue as dependencies clear."
        : "The project owner accepts work after verification, including work performed by authorized agents."}</p>
      <p>After a policy change, work in Review requires verification under the saved policy.</p>
      <button type="submit" disabled={busy}>Save verification policy</button>
    </>}
  </form>;
}

export function ProjectWorkflowTemplates({ api, root, people }) {
  const [templates, setTemplates] = useState({});
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api(root + "/templates", { signal: controller.signal }).then(setTemplates, failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [api, root]);

  async function save(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = data.get("key");
    const body = Object.fromEntries(["engineering", "qa"].map(stage => [stage, {
      title: data.get(stage + "-title"), description: data.get(stage + "-description"),
      assigneeId: data.get(stage + "-assignee"), priority: data.get(stage + "-priority"),
    }]));
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await api(root + "/templates/" + encodeURIComponent(name), { method: "PUT", body });
      setTemplates(previous => ({ ...previous, [name]: saved }));
      setKey(name);
      setNotice("Workflow template saved.");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <form className="wm-form wm-form--single" onSubmit={save} key={key}>
    {error && <p role="alert" className="wm-error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <label>Saved workflow<Select value={key} placeholder="New workflow" disabled={busy}
      options={Object.fromEntries(Object.keys(templates).map(name => [name, name]))}
      onChange={event => { setKey(event.target.value); setError(""); setNotice(""); }} /></label>
    <label>Workflow name<input name="key" pattern="[a-z][a-z0-9\-]{0,39}" defaultValue={key} readOnly={Boolean(key)} required /></label>
    {[["engineering", "Engineering"], ["qa", "QA"]].map(([stage, title]) => (
      <fieldset key={stage}>
        <legend>{title}</legend>
        <label>Assignment title<input name={stage + "-title"} maxLength={120} defaultValue={templates[key]?.[stage].title} required /></label>
        <label>Instructions<textarea name={stage + "-description"} maxLength={6000} defaultValue={templates[key]?.[stage].description} /></label>
        <label>Assignee<Select name={stage + "-assignee"} defaultValue={templates[key]?.[stage].assigneeId || ""}
          placeholder="Choose assignee" options={Object.fromEntries(people.map(person => [person.id, person.name]))} required /></label>
        <label>Priority<Select name={stage + "-priority"} defaultValue={templates[key]?.[stage].priority || "medium"}
          options={{ critical: "Critical", high: "High", medium: "Medium", low: "Low" }} /></label>
      </fieldset>
    ))}
    <button type="submit" disabled={busy}>Save workflow template</button>
  </form>;
}

export function ProjectLifecycle({ api, project, onChanged, onRemoved }) {
  const [confirmName, setConfirmName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const path = "/squash/projects/" + project._id;
  async function act(method, endpoint, body) {
    setBusy(true);
    setError("");
    try {
      const project = await api(path + endpoint, { method, body });
      if (method === "DELETE") onRemoved();
      else onChanged(project);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return <div className="wm-form wm-form--single">
    {error && <p className="wm-error" role="alert">{error}</p>}
    <p>{project.archivedAt
      ? "Archived project. Members can read work and evidence. Restore the project to resume changes."
      : "Archiving makes the project read-only and removes its public listing until restored."}</p>
    <button type="button" disabled={busy}
      onClick={() => act("PATCH", "/archive", { archived: !project.archivedAt })}>
      {project.archivedAt ? "Restore project" : "Archive project"}
    </button>
    {project.archivedAt && <form className="wm-form wm-form--single" onSubmit={event => {
      event.preventDefault();
      act("DELETE", "", { confirmName });
    }}>
      <p>Permanent deletion is available for empty private projects without work or member history.</p>
      <label>Type project name to confirm<input value={confirmName} onChange={event => setConfirmName(event.target.value)} /></label>
      <button type="submit" disabled={busy || confirmName !== project.name}>Permanently delete empty project</button>
    </form>}
  </div>;
}
