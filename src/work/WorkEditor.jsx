import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { accessDenied, canRecoverDraft, draftFor, itemLabel, optionMap, parentTypes, priorities, projectAccessLost, bugStatuses, disciplines, severity, statuses, ticketStatuses, types } from "./workModel.js";

export function Select({ options, placeholder, ...props }) {
  return <select {...props}>
    {placeholder && <option value="">{placeholder}</option>}
    {Object.entries(options).map(([id, title]) => <option value={id} key={id}>{title}</option>)}
  </select>;
}

export function WorkDialog({ title, onClose, children, wide = false }) {
  const ref = useRef(null);
  const heading = React.useId();
  useEffect(() => {
    const dialog = ref.current;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);
  return <dialog className={"wm-dialog" + (wide ? " wm-dialog--wide" : "")} ref={ref}
    aria-labelledby={heading} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header>
      <h2 id={heading}>{title}</h2>
      <button type="button" onClick={onClose} aria-label="Close dialog">×</button>
    </header>
    {children}
  </dialog>;
}

function formatDate(value) {
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function WorkHistory({ detail, people, items }) {
  const titles = { ...statuses, ...(detail.type === "bug" && bugStatuses), ...types, ...priorities };
  function display(value) {
    if (value == null || value === "") return "None";
    if (Array.isArray(value)) return value.map(display).join(", ") || "None";
    if (typeof value === "object") return value.text + (value.done ? " ✓" : "");
    return people[value] || items.find(item => item.id === value)?.title || titles[value] || String(value);
  }
  const fields = {
    title: "Title", description: "Description", type: "Type", status: "Status",
    priority: "Priority", assigneeId: "Assignee", parentId: "Parent", sprintId: "Sprint",
    qaBugId: "QA defect", prerequisiteIds: "Prerequisites", labels: "Labels", criteria: "Acceptance criteria",
    estimate: "Estimate", startDate: "Start date", dueDate: "Due date",
  };
  return <ol className="wm-history">
    {[...detail.activity].reverse().map((entry, index) =>
      <li key={entry.at + index}>
        <strong>{people[entry.actorId] || entry.actorId || "System"}</strong>
        {" "}{({ created: "created this item", updated: "edited this item",
          commented: "added a comment", attached: "added an attachment",
          revalidation_required: "flagged revalidation for " + display(entry.prerequisiteIds),
          cloned: "cloned a work item", archived: "archived this item", restored: "restored this item",
          workflow_qa_passed: "recorded a passing QA assignment",
          workflow_applied: "applied a workflow template",
          claimed: "claimed this assignment",
          delivered: "delivered Engineering work",
          correction_requested: "requested a correction",
          verification_recorded: ({ independent_qa: "recorded independent QA", self_verification: "recorded self-verification", qa_review: "recorded QA evidence" })[entry.method],
          verification_invalidated: "invalidated current verification",
          accepted: entry.method === "automatic" ? "triggered automatic acceptance" : "accepted this work as owner",
          implementation_recorded: "recorded implementation evidence", bug_closed: "closed this bug",
          bug_reopened: "returned this bug to Ready for Dev", architecture_migrated: "migrated this ticket to ordinary work",
          revalidated: "revalidated this item" })[entry.type]}
        <time dateTime={entry.at}>{formatDate(entry.at)}</time>
        {["delivered", "implementation_recorded"].includes(entry.type) && <p>{entry.testedRevision || entry.revision} &middot; {entry.evidence}</p>}
        {entry.reason && <p>{entry.reason}</p>}
        {entry.type === "verification_recorded" && <>
          <p>{entry.outcome === "pass" ? "Passed" : "Failed"} ? {entry.testedRevision}</p>
          <p>{entry.evidence}</p>
          {entry.automatedEvidence && <p>Automated test evidence ? {entry.automatedEvidence}</p>}
          <ul>{entry.criteria?.map((criterion, index) => <li key={index}>
            {criterion.text} ? {criterion.result} ? {criterion.evidence}
          </li>)}</ul>
        </>}
        {entry.changes && <ul>{Object.entries(entry.changes).map(([key, change]) =>
          <li key={key}>{fields[key] || key} · {display(change.from)} → {display(change.to)}</li>)}</ul>}
      </li>)}
  </ol>;
}

export default function WorkEditor({ selection, model, api, root, recovered, projectArchived, onDraft, onUnavailable, onRecoveryDenied, onReportBug, onClose, onDismiss = onClose, onChanged }) {
  const { id } = selection;
  const baseline = useRef({ draft: draftFor(selection), labels: (selection.labels || []).join(", ") });
  const [draft, setDraft] = useState(() => recovered?.draft || draftFor(selection));
  const [validatingRecovered, setValidatingRecovered] = useState(Boolean(recovered));
  const [detail, setDetail] = useState(null);
  const [confirmNumber, setConfirmNumber] = useState("");
  const [resultOperation, setResultOperation] = useState(null);
  const [copied, setCopied] = useState(false);
  const cloneOperation = useRef(null);
  const [detailError, setDetailError] = useState("");
  const [detailRequest, setDetailRequest] = useState(0);
  const [section, setSection] = useState(recovered?.section || "details");
  const [labels, setLabels] = useState(() => recovered?.labels ?? (selection.labels || []).join(", "));
  const [comment, setComment] = useState(recovered?.comment || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef(null);
  const saving = useRef(false);
  const requests = useRef(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    requests.current = controller;
    return () => controller.abort();
  }, [api, root, id]);

  useLayoutEffect(() => {
    if (!onDraft || !model.actorId) return;
    const changed = JSON.stringify(draft) !== JSON.stringify(baseline.current.draft) ||
      labels !== baseline.current.labels || Boolean(comment);
    onDraft(changed || recovered ? { actorId: model.actorId, id, draft, labels, comment, section } : null);
  }, [comment, draft, id, labels, model.actorId, onDraft, recovered, section]);

  async function request(path, options = {}) {
    const { signal } = requests.current;
    const result = await api(path, { ...options, signal });
    signal.throwIfAborted();
    return result;
  }

  async function validateRecovery() {
    if (!recovered) return;
    let fresh;
    try {
      fresh = await request(root);
    } catch (failure) {
      if (accessDenied(failure)) onUnavailable();
      throw failure;
    }
    if (!canRecoverDraft(fresh, recovered)) {
      onRecoveryDenied(fresh);
      throw new Error("Your current permissions do not allow submitting this draft.");
    }
    if (id && fresh.items.find(item => item.id === id)?.version !== draft.version) {
      onChanged();
      throw new Error("This item changed while the draft was retained. Copy any edits you want to keep, then discard the draft and load the latest item.");
    }
  }
  const storageKey = model.actorId ? "squash:pending:" + model.actorId + ":" + root : null;
  const [pending, setPending] = useState(() => {
    if (id || !storageKey) return null;
    try {
      return JSON.parse(sessionStorage.getItem(storageKey));
    } catch {
      return null;
    }
  });

  function remember(operation) {
    setPending(operation);
    if (!storageKey) return;
    try {
      if (operation) sessionStorage.setItem(storageKey, JSON.stringify(operation));
      else sessionStorage.removeItem(storageKey);
    } catch {
      // The currently open editor can still retry if browser storage is disabled.
    }
  }

  async function sendCreation(operation, firstAttempt = false) {
    if (Date.now() - operation.startedAt >= 168 * 60 * 60 * 1000) {
      throw new Error("The retry window has elapsed. Check the project for this item before starting a new creation.");
    }
    try {
      const result = await request(root, { method: "POST", body: operation.payload, operationId: operation.id });
      if (!result?.id) throw new Error("Creation could not be confirmed. Retry this submission.");
    } catch (failure) {
      if (firstAttempt && [400, 401, 403, 404, 409].includes(failure.status)) remember(null);
      throw failure;
    }
    remember(null);
    onChanged();
    onClose();
  }
  const people = optionMap(model.people, person => person.name);
  const others = model.items.filter(item => item.id !== id);
  const parents = others.filter(item => !item.archivedAt && parentTypes[draft.type].includes(item.type));
  const current = model.items.find(item => item.id === id);
  const archivedAt = Object.hasOwn(detail || {}, "archivedAt") ? detail.archivedAt : current?.archivedAt;
  const readOnly = Boolean(projectArchived || archivedAt || (model.role !== "owner" && selection.editable === false));
  const bug = draft.type === "bug";
  const qaBug = bug && id && model.role === "qa";
  const implementation = detail?.activity.findLast(entry => entry.type === "implementation_recorded");
  const canVerify = detail && !projectArchived && !archivedAt && ["owner", "qa"].includes(model.role) &&
    (detail.type === "bug" ? (detail.status === "in_qa" && implementation) : detail.discipline === "qa" &&
      (model.role === "owner" || detail.assigneeId === model.actorId));
  const canContribute = !projectArchived && !archivedAt && model.role !== "viewer";
  const ticketLink = id && "/dashboard/work/" + root.split("/")[3] + "?item=" + encodeURIComponent(id);
  const graphRevision = model.revision;
  const accessRevision = model.accessRevision;

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    api(root + "/" + id, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      setDetail(data);
      setDetailError("");
    }, failure => {
      if (controller.signal.aborted) return;
      if (projectAccessLost(failure)) onUnavailable();
      else setDetailError(failure.message);
    });
    return () => controller.abort();
  }, [id, api, root, graphRevision, accessRevision, detailRequest, onUnavailable]);

  function field(key, value) {
    setDraft(previous => ({ ...previous, [key]: value }));
  }

  async function run(operation) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (failure) {
      if (projectAccessLost(failure)) onUnavailable();
      else if (failure.status === 404 || failure.status === 403) onChanged();
      setError(failure.message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const save = event => {
    event.preventDefault();
    run(async () => {
      if (validatingRecovered) await validateRecovery();
      const payload = { ...draft, labels: [...new Set(labels.split(",").map(s => s.trim()).filter(Boolean))] };
      if (!bug) {
        for (const key of ["severity", "reproduction", "expected", "actual", "testingTaskId", "reason", "implementationRevision", "implementationEvidence"]) delete payload[key];
      }
      if (bug && !(current?.status === "in_progress" && draft.status === "review")) {
        delete payload.implementationRevision;
        delete payload.implementationEvidence;
      }
      if (qaBug) {
        if (draft.status === selection.status) delete payload.status;
        for (const key of Object.keys(payload)) {
          if (!["version", "status", "title", "description", "priority", "severity", "reproduction", "expected", "actual", "testingTaskId", "reason"].includes(key)) delete payload[key];
        }
      }
      if (!id) {
        const operation = { id: crypto.randomUUID(), startedAt: Date.now(), payload };
        remember(operation);
        await sendCreation(operation, true);
        return;
      }
      try {
        await request(root + "/" + id, { method: "PATCH", body: payload });
      } catch (failure) {
        if (failure.status === 409) {
          if (failure.message.startsWith("Outstanding prerequisites")) field("status", current?.status || selection.status);
          onChanged();
        }
        throw failure;
      }
      onChanged();
      onClose();
    });
  };

  function postComment(event) {
    event.preventDefault();
    run(async () => {
      if (validatingRecovered) await validateRecovery();
      await request(root + "/" + id + "/comments", { method: "POST", body: { text: comment } });
      setComment("");
      onChanged();
    });
  }

  function attach(event) {
    const chosen = event.target.files[0];
    if (!chosen) return;
    run(async () => {
      const data = new FormData();
      data.append("file", chosen);
      await request(root + "/" + id + "/attachments", { method: "POST", body: data });
      onChanged();
    });
    event.target.value = "";
  }

  function download(attachment) {
    run(async () => {
      const blob = await request(root + "/" + id + "/attachments/" + attachment.id, { download: true });
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = attachment.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    });
  }

  return <WorkDialog title={id ? "Work item #" + selection.number : "Create work item"} onClose={() => { if (!saving.current) onDismiss(); }} wide>
    {id && <nav className="wm-tabs wm-dialog-tabs" aria-label="Item sections">
      {[["details", "Details"], ["discussion", "Discussion"], ...(selection.type === "bug" || selection.discipline === "qa" ? [["verification", "Verification"]] : []), ["history", "History"]].map(([key, name]) =>
        <button type="button" key={key} aria-pressed={section === key} onClick={() => setSection(key)}>{name}</button>)}
    </nav>}
    {error && <p className="wm-error" role="alert">{error}</p>}
    {detailError && <p className="wm-error" role="alert">{detailError} <button type="button"
      onClick={() => setDetailRequest(value => value + 1)}>Retry loading ticket</button></p>}
    {section === "details" && current && (current.complete || current.status === "done") && <div className="wm-actions">
      <span>{current.complete ? "Verified complete" : "Historical Done"}</span>
      {!!current.revalidationIds?.length && <>
        <span>Revalidation required ({[...new Set([...current.revalidationIds, ...current.waitingOn])]
          .map(key => others.find(item => item.id === key)?.title || key).join(", ")})</span>
        <button type="button" disabled={busy || current.waitingOn.length > 0} onClick={() => run(async () => {
          await api(root + "/" + id, { method: "PATCH", body: { version: current.version, revalidate: true } });
          onChanged();
          onClose();
        })}>Revalidate</button>
      </>}
    </div>}
    {recovered && <p role="status">Draft recovered. Review your changes before submitting.</p>}
    {pending && <div className="wm-form wm-form--single">
      <p>{busy ? "Submitting" : "Creation has not been confirmed"} · {pending.payload.title}</p>
      {!busy && <>
        <button type="button" className="wm-primary" onClick={() => run(async () => {
          if (validatingRecovered) await validateRecovery();
          await sendCreation(pending);
        })}>Retry submission</button>
        <p>Check the project for this ticket before discarding the submission.</p>
        <button type="button" onClick={() => remember(null)}>Discard pending submission</button>
      </>}
    </div>}
    {section === "details" && id && <div className="wm-form wm-form--single">
      <div className="wm-actions">
        <a href={ticketLink}>Work item link</a>
        <button type="button" disabled={busy} onClick={() => run(async () => {
          await navigator.clipboard.writeText(new URL(ticketLink, window.location.origin).href);
          setCopied(true);
        })}>Copy link</button>
        {copied && <span role="status">Link copied.</span>}
      </div>
      {onReportBug && <div className="wm-actions"><button type="button" onClick={onReportBug}>Report linked bug</button></div>}
      {id && current?.discipline === "qa" && others.some(item => item.testingTaskId === id) && <div>
        <strong>Bugs found in this task</strong>
        <ul>{others.filter(item => item.testingTaskId === id).map(item => <li key={item.id}>
          <a href={ticketLink.split("?")[0] + "?item=" + item.id}>{itemLabel(item)}</a> ? {bugStatuses[item.status]}
        </li>)}</ul>
      </div>}
      {readOnly && <>
        <strong>{current?.title || selection.title}</strong>
        <p>{archivedAt ? "Archived work item" : "Read-only work item"}</p>
        <p>{current?.description || selection.description}</p>
        {bug && <dl>
          <dt>Status</dt><dd>{bugStatuses[current?.status || draft.status]}</dd>
          {draft.severity && <><dt>Severity</dt><dd>{severity[draft.severity]}</dd></>}
          {draft.reproduction && <><dt>Reproduction steps</dt><dd>{draft.reproduction}</dd></>}
          {draft.expected && <><dt>Expected result</dt><dd>{draft.expected}</dd></>}
          {draft.actual && <><dt>Actual result</dt><dd>{draft.actual}</dd></>}
        </dl>}
      </>}
      {model.role === "owner" && !projectArchived && detail && <>
        <div className="wm-actions">
          <button type="button" disabled={busy} onClick={() => run(async () => {
            cloneOperation.current ||= crypto.randomUUID();
            await request(root + "/" + id + "/clone", { method: "POST", body: { operationId: cloneOperation.current } });
            onChanged();
            onClose();
          })}>Clone ticket</button>
          {<button type="button" disabled={busy} onClick={() => run(async () => {
            const updated = await request(root + "/" + id + "/archive", { method: "PATCH", body: {
              version: detail.version, archived: !detail.archivedAt,
            } });
            setDetail(previous => ({ ...previous, ...updated }));
            onChanged();
          })}>{detail.archivedAt ? "Restore ticket" : "Archive ticket"}</button>}
        </div>
        {detail.archivedAt && <form className="wm-form wm-form--single" onSubmit={event => {
          event.preventDefault();
          run(async () => {
            await request(root + "/" + id, { method: "DELETE", body: { version: detail.version, confirmNumber: Number(confirmNumber) } });
            onChanged();
            onClose();
          });
        }}>
          <label>Type ticket number to confirm permanent deletion<input value={confirmNumber} onChange={event => setConfirmNumber(event.target.value)} /></label>
          <button type="submit" disabled={busy || confirmNumber !== String(detail.number)}>Permanently delete draft ticket</button>
        </form>}
      </>}
    </div>}
    {section === "details" && !pending && !readOnly && <form className="wm-form" onSubmit={save}>
      <label className="wm-field-wide">Title
        <input value={draft.title} onChange={event => field("title", event.target.value)}
          autoFocus minLength={2} maxLength={140} required />
      </label>
      <label>Type
        <Select options={types} disabled={Boolean(id && (bug || qaBug))} value={draft.type} onChange={event => {
          const type = event.target.value;
          setDraft(previous => ({
            ...previous, type, status: type === "bug" ? "backlog" : previous.status, sprintId: type === "sprint" ? null : previous.sprintId,
            parentId: parentTypes[type].includes(others.find(item => item.id === previous.parentId)?.type)
              ? previous.parentId : null,
          }));
        }} />
      </label>
      <label>Status<Select aria-label="Status" options={ticketStatuses(draft.type, id ? current?.status : null, model.role)}
        disabled={current?.automaticCompletion && current.complete}
        value={current?.automaticCompletion && current.complete ? "done" : draft.status} onChange={event => field("status", event.target.value)} /></label>
      {!bug && <label>Discipline<Select disabled={Boolean(id && model.role !== "owner")} options={disciplines} value={draft.discipline} onChange={event => field("discipline", event.target.value)} /></label>}
      <label>Priority<Select options={priorities} value={draft.priority} onChange={event => field("priority", event.target.value)} /></label>
      <label>Assignee<Select disabled={Boolean(id && model.role !== "owner")} placeholder="Unassigned" options={people} value={draft.assigneeId || ""}
        onChange={event => field("assigneeId", event.target.value || null)} /></label>
      {parentTypes[draft.type].length > 0 && <label>Parent
        <Select aria-label="Parent" placeholder="No parent" options={optionMap(parents)} required={draft.type === "subtask"}
          value={draft.parentId || ""} onChange={event => field("parentId", event.target.value || null)} />
      </label>}
      {draft.type !== "sprint" && <label>Sprint
        <Select placeholder="No sprint" options={optionMap(others.filter(item => item.type === "sprint"))}
          value={draft.sprintId || ""} onChange={event => field("sprintId", event.target.value || null)} />
      </label>}
      <label>Start date<input type="date" value={draft.startDate || ""} onChange={event => field("startDate", event.target.value || null)} /></label>
      <label>Due date<input type="date" min={draft.startDate || undefined}
        value={draft.dueDate || ""} onChange={event => field("dueDate", event.target.value || null)} /></label>
      <label>Estimate (points)<input type="number" min="0" max="10000" step="0.5" value={draft.estimate ?? ""}
        onChange={event => field("estimate", event.target.value === "" ? null : event.target.valueAsNumber)} /></label>
      <label>Labels<input value={labels} placeholder="Separate with commas" onChange={event => setLabels(event.target.value)} /></label>
      {bug && <>
        <label>Severity<Select options={severity} placeholder="Unspecified" value={draft.severity || ""} onChange={event => field("severity", event.target.value || undefined)} /></label>
        <label>Found in testing task<Select options={optionMap(others.filter(item => item.discipline === "qa" && item.type !== "bug" && !item.archivedAt))}
          placeholder="No linked testing task" value={draft.testingTaskId || ""} onChange={event => field("testingTaskId", event.target.value || null)} /></label>
        {[["reproduction", "Reproduction steps", 6000], ["expected", "Expected result", 4000], ["actual", "Actual result", 4000]].map(([key, title, max]) =>
          <label className="wm-field-wide" key={key}>{title}<textarea rows={2} maxLength={max} value={draft[key] || ""} onChange={event => field(key, event.target.value)} /></label>)}
        {current?.status === "in_progress" && draft.status === "review" && <>
          <label>Implementation revision<input required maxLength={300} value={draft.implementationRevision || ""} onChange={event => field("implementationRevision", event.target.value)} /></label>
          <label className="wm-field-wide">Implementation evidence<textarea required maxLength={4000} value={draft.implementationEvidence || ""} onChange={event => field("implementationEvidence", event.target.value)} /></label>
        </>}
        {["rejected", "deferred"].includes(draft.status) && current?.status !== draft.status &&
          <label className="wm-field-wide">Reason<textarea required maxLength={2000} value={draft.reason || ""} onChange={event => field("reason", event.target.value)} /></label>}
      </>}
      <label className="wm-field-wide">Description<textarea rows={3} maxLength={6000} value={draft.description}
        onChange={event => field("description", event.target.value)} /></label>
      <fieldset className="wm-field-wide wm-fieldset">
        <legend>Prerequisites</legend>
        {others.length ? <div className="wm-checklist">
          {others.map(item => <label key={item.id} className="wm-check">
            <input type="checkbox" checked={draft.prerequisiteIds.includes(item.id)} onChange={event =>
              field("prerequisiteIds", event.target.checked ? [...draft.prerequisiteIds, item.id]
                : draft.prerequisiteIds.filter(entry => entry !== item.id))} />
            <span>{itemLabel(item)}</span><small>{item.complete ? "Verified complete" : item.status === "done" ? "Historical Done" : statuses[item.status]}</small>
          </label>)}
        </div> : <p className="wm-muted">Add another work item to set a prerequisite.</p>}
      </fieldset>
      {id && others.some(item => item.prerequisiteIds.includes(id)) && <div className="wm-field-wide">
         <strong>Required by</strong>
         <ul className="wm-dependents">{others.filter(item => item.prerequisiteIds.includes(id))
           .map(item => <li key={item.id}>{itemLabel(item)}</li>)}</ul>
       </div>}
       <fieldset className="wm-field-wide wm-fieldset">
         <legend>Acceptance criteria</legend>
        {draft.criteria.map((criterion, index) => <div className="wm-criterion" key={index}>
          <input type="checkbox" aria-label={"Complete criterion " + (index + 1)} checked={criterion.done}
            onChange={event => field("criteria", draft.criteria.map((entry, i) =>
              i === index ? { ...entry, done: event.target.checked } : entry))} />
          <input aria-label={"Criterion " + (index + 1)} value={criterion.text} required maxLength={500}
            onChange={event => field("criteria", draft.criteria.map((entry, i) =>
              i === index ? { ...entry, text: event.target.value } : entry))} />
          <button type="button" aria-label={"Remove criterion " + (index + 1)} onClick={() =>
            field("criteria", draft.criteria.filter((_, i) => i !== index))}>×</button>
        </div>)}
        <button type="button" disabled={draft.criteria.length >= 40} onClick={() =>
          field("criteria", [...draft.criteria, { text: "", done: false }])}>+ Add criterion</button>
      </fieldset>
      <footer className="wm-field-wide wm-actions">
        {detail && detail.version !== draft.version && <button type="button"
          onClick={() => { setDraft(draftFor(detail)); setLabels(detail.labels.join(", ")); setValidatingRecovered(false); setError(""); }}>Discard draft and load latest</button>}
        <button type="button" onClick={onClose}>{recovered ? "Discard draft" : "Cancel"}</button>
        <button className="wm-primary" type="submit" disabled={busy}>{busy ? "Saving…" : id ? "Save changes" : "Create item"}</button>
      </footer>
    </form>}
    {section === "discussion" && <div className="wm-discussion">
      <h3>Comments</h3>
      {detail?.comments.map(entry => <article key={entry.id}>
        <strong>{people[entry.authorId] || "Project member"}</strong>
        <time dateTime={entry.createdAt}>{formatDate(entry.createdAt)}</time>
        <p>{entry.text}</p>
      </article>)}
      <form onSubmit={postComment}>
        <textarea aria-label="Comment" placeholder="Add a comment…" rows={3} maxLength={4000} required
          value={comment} onChange={event => setComment(event.target.value)} />
        <button className="wm-primary" disabled={!canContribute || busy || !comment.trim()}>Post comment</button>
      </form>
      <h3>Attachments</h3>
      {detail?.attachments.map(attachment => <div key={attachment.id} className="wm-attachment">
        <button type="button" disabled={busy} onClick={() => download(attachment)}>{attachment.name}</button>
        <small>{Math.ceil(attachment.size / 1024)} KiB</small>
      </div>)}
      <input ref={file} hidden type="file" onChange={attach} />
      <button type="button" disabled={!canContribute || busy} onClick={() => file.current.click()}>+ Attach file (up to 5 MiB)</button>
    </div>}
    {section === "verification" && detail && <>
      {canVerify && <form className="wm-form wm-form--single" onSubmit={event => {
        event.preventDefault();
        const fields = Object.fromEntries(new FormData(event.currentTarget));
        run(async () => {
          const operation = resultOperation || { ...fields, version: detail.version, operationId: crypto.randomUUID() };
          setResultOperation(operation);
          try {
            const updated = await request(root + "/" + id + "/verification", { method: "POST", body: operation });
            setDetail(updated);
            setDraft(draftFor(updated));
            setResultOperation(null);
            setDetailRequest(value => value + 1);
            onChanged();
          } catch (failure) {
            if ([400, 403, 404, 409].includes(failure.status)) setResultOperation(null);
            throw failure;
          }
        });
      }}>
        <label>Tested revision<input name="testedRevision" maxLength={300} required
          defaultValue={implementation?.revision || ""} readOnly={detail.type === "bug"} /></label>
        <label>Result<Select name="outcome" aria-label="Result" options={{ pass: "Pass", fail: "Fail" }} /></label>
        <label>QA evidence<textarea name="evidence" required maxLength={4000} /></label>
        <button className="wm-primary" disabled={busy}>{resultOperation ? "Retry verification" : "Record verification"}</button>
      </form>}
      <WorkHistory detail={{ ...detail, activity: detail.activity.filter(entry => ["verification_recorded", "delivered", "implementation_recorded"].includes(entry.type)) }}
        people={people} items={model.items} />
      {!detail.activity.some(entry => entry.type === "verification_recorded") && <p className="wm-muted">No verification recorded.</p>}
    </>}
    {section === "history" && (detail ?
      <WorkHistory detail={detail} people={people} items={model.items} /> : <p className="wm-muted">Loading history…</p>)}
  </WorkDialog>;
}
