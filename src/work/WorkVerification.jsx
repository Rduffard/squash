import { useEffect, useRef, useState } from "react";

const resultOptions = <>
  <option value="">Choose result</option>
  <option value="pass">Pass</option>
  <option value="fail">Fail</option>
</>;

function ApplyWorkflowTemplate({ api, root, version, submit, busy }) {
  const [templates, setTemplates] = useState({});
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api(root + "/templates", { signal: controller.signal }).then(setTemplates, failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [api, root]);
  if (error) return <p className="wm-error" role="alert">{error}</p>;
  if (!Object.keys(templates).length) return null;
  return <form className="wm-form wm-form--single" onSubmit={event => {
    event.preventDefault();
    const template = new FormData(event.currentTarget).get("template");
    submit("template", { template, version });
  }}>
    <label>Workflow template<select name="template" required defaultValue="">
      <option value="">Choose a workflow</option>
      {Object.keys(templates).map(key => <option key={key}>{key}</option>)}
    </select></label>
    <button type="submit" disabled={busy}>Create Engineering and QA assignments</button>
  </form>;
}

function getStoredClaim(key, expiresAt) {
  if (!expiresAt || expiresAt <= Date.now()) return null;
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export default function WorkVerification({ detail, role, actorId, busy, submit, api, root, items }) {
  const operation = useRef(null);
  const claimOperation = useRef(null);
  const { policy, verification, status, criteria, version, blocker, workflow } = detail;
  const key = "squash:assignment:" + actorId + ":" + root + ":" + detail.id;
  const [claimId, setClaimId] = useState(() => getStoredClaim(key, detail.claim?.expiresAt));
  const [failedChecks, setFailedChecks] = useState(false);
  const qa = workflow?.kind === "qa";
  const engineering = ["engineering", "correction"].includes(workflow?.kind);
  const active = claimId && detail.assigneeId === actorId && detail.claim?.expiresAt > Date.now();
  if (!policy?.revision) return null;
  const mayVerify = status === "review" && !detail.automaticCompletion && (qa ? active :
    (role === "owner" || role === "qa" ||
      (policy.verification === "self_permitted" && role === "worker" && detail.assigneeId === actorId)));

  function remember(value) {
    setClaimId(value);
    try {
      if (value) sessionStorage.setItem(key, value);
      else sessionStorage.removeItem(key);
    } catch {
      // The open assignment can continue when browser storage is disabled.
    }
  }

  function record(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body = {
      version, testedRevision: data.get("revision"), evidence: data.get("evidence"),
      automatedEvidence: data.get("automated"), functionalResult: data.get("functional"),
      results: criteria.map((_, index) => ({
        result: data.get("result" + index), evidence: data.get("evidence" + index),
      })),
    };
    if (qa) {
      body.claimId = claimId;
      if (failedChecks) body.defect = { title: data.get("defect-title"), reproduction: data.get("reproduction") };
    }
    const fingerprint = JSON.stringify(body);
    if (operation.current?.fingerprint !== fingerprint) {
      operation.current = { fingerprint, id: crypto.randomUUID() };
    }
    submit("verification", { ...body, operationId: operation.current.id }, () => remember(null));
  }

  return <section className="wm-verification">
    <p>{policy.verification === "independent" ? "Independent QA required" : "Self-verification permitted"} · {policy.acceptance === "owner"
      ? "Explicit owner acceptance" : "Automatic acceptance"}</p>
    {role === "owner" && !workflow && status !== "done" && !detail.automaticCompletion &&
      ["story", "task", "bug"].includes(detail.type) &&
      <ApplyWorkflowTemplate {...{ api, root, version, submit, busy }} />}
    {workflow?.kind === "feature" && <ul>
      {items.filter(item => item.workflow?.featureId === detail.id).map(item =>
        <li key={item.id}>#{item.number} {item.title} · {item.status.replaceAll("_", " ")}</li>)}
    </ul>}
    {(qa || engineering) && status !== "done" && <>
      <p>{qa ? "QA assignment" : workflow.kind === "correction" ? "Engineering correction" : "Engineering assignment"}</p>
      {!active && detail.assignmentProblem && <p role="status">{detail.assignmentProblem}</p>}
      {!active && !detail.assignmentProblem && <button type="button" disabled={busy} onClick={() => {
        claimOperation.current ||= crypto.randomUUID();
        submit("claim", { claimId: claimOperation.current }, result => remember(result.claim.id));
      }}>Claim assignment</button>}
    </>}
    {engineering && active && <form className="wm-form wm-form--single" onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      submit("delivery", { claimId, version, testedRevision: form.get("revision"), evidence: form.get("evidence") },
        () => remember(null));
    }}>
      <label>Delivered revision<input name="revision" maxLength={300} required /></label>
      <label>Implementation and developer test evidence<textarea name="evidence" maxLength={4000} required /></label>
      <button type="submit" disabled={busy}>Deliver Engineering work</button>
    </form>}
    {verification && <p>{verification.method === "independent_qa" ? "Independent QA" : "Self-verification"} · {verification.outcome} · {verification.testedRevision}</p>}
    {blocker && !engineering && status === "review" && <p role="status">{blocker}</p>}
    {!blocker && status === "review" && policy.acceptance === "owner" && verification?.outcome === "pass" &&
      <p role="status">Awaiting project owner acceptance.</p>}
    {role === "owner" && status === "review" && policy.acceptance === "owner" && verification?.outcome === "pass" && !blocker &&
      <button type="button" disabled={busy} onClick={() => submit("acceptance", { version })}>Accept verified work</button>}
    {mayVerify && !engineering && workflow?.kind !== "feature" && <form className="wm-form wm-form--single" onSubmit={record}
      onChange={event => {
        if (qa) setFailedChecks([...new FormData(event.currentTarget)].some(([name, value]) =>
          (name === "functional" || name.startsWith("result")) && value === "fail"));
      }}>
      <label>Tested revision<input name="revision" maxLength={300} required /></label>
      <label>Functional result<select name="functional" required>{resultOptions}</select></label>
      <label>Functional evidence<textarea name="evidence" maxLength={4000} required /></label>
      <label>Automated test evidence<textarea name="automated" maxLength={4000} /></label>
      {criteria.map(({ text }, index) => <fieldset key={index}>
        <legend>{text}</legend>
        <label>Result<select name={"result" + index} required>{resultOptions}</select></label>
        <label>Evidence<textarea name={"evidence" + index} maxLength={1000} required /></label>
      </fieldset>)}
      {qa && failedChecks && <fieldset>
        <legend>Blocking defect</legend>
        <label>Defect title<input name="defect-title" minLength={2} maxLength={120} required /></label>
        <label>Steps to reproduce<textarea name="reproduction" maxLength={5000} required /></label>
      </fieldset>}
      <button type="submit" disabled={busy}>Record verification</button>
    </form>}
  </section>;
}
