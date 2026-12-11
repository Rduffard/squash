import { BugField } from "./BugTemplate.jsx";
import { bugValue, useBugTemplate } from "./bugTemplate.js";
import TicketGitHubEvidence from "./TicketGitHubEvidence.jsx";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, Clipboard, Link2, X } from "lucide-react";
import { accessDenied, canRecoverDraft, draftFor, hasUnmetPrerequisites, isBlocked, isReadyToStart, isRecordedAudit, itemLabel, optionMap, parentTypes, planningTypes, priorities, projectAccessLost, bugStatuses, bugTriageDispositions, disciplines, severity, statuses, ticketStatuses, types } from "./workModel.js";
import "./ticketEditor.css";

import { classificationOptions } from "./workQuery.js";
import { releaseStates, targetComplete } from "./workModel.js";

export function Select({ options, placeholder, disabledOption, ...props }) {
  return <select {...props}>
    {placeholder && <option value="">{placeholder}</option>}
    {disabledOption && <option value={disabledOption.id} disabled>{disabledOption.label}</option>}
    {Object.entries(options).map(([id, title]) => <option value={id} key={id}>{title}</option>)}
  </select>;
}

export function WorkDialog({ title, subtitle, onClose, children, wide = false, drawer = false, busy = false }) {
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
  return <dialog className={"wm-dialog" + (wide ? " wm-dialog--wide" : "") + (drawer ? " wm-ticket-drawer" : "")} ref={ref}
    aria-labelledby={heading} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header>
      <div><h2 id={heading}>{title}</h2>{subtitle && <p className="wm-ticket-heading">{subtitle}</p>}</div>
      <button type="button" onClick={onClose} aria-label="Close dialog" disabled={busy}>
        <X size={18} aria-hidden="true" />
      </button>
    </header>
    {children}
  </dialog>;
}

function DetailsGroup({ title, count, open, children }) {
  return <details className="wm-ticket-group wm-field-wide" open={open}>
    <summary><ChevronDown size={16} aria-hidden="true" />{title}{count != null && <small>{count}</small>}</summary>
    <div className="wm-ticket-group-body">{children}</div>
  </details>;
}

function formatDate(value) {
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

const emptyVerification = { testedRevision: "", outcome: "pass", evidence: "" };

function WorkHistory({ detail, people, items }) {
  const titles = { ...statuses, ...(detail.type === "bug" && bugStatuses), ...types, ...priorities, ...severity };
  function display(value) {
    if (value == null || value === "") return "None";
    if (Array.isArray(value)) return value.map(display).join(", ") || "None";
    if (typeof value === "object") return value.text + (value.done ? " ✓" : "");
    return people[value] || items.find(item => item.id === value)?.title || titles[value] || String(value);
  }
  const fields = {
    title: "Title", description: "Description", type: "Type", status: "Status",
    priority: "Priority", severity: "Severity", assigneeId: "Assignee", parentId: "Parent",
    prerequisiteIds: "Prerequisites", labels: "Labels", criteria: "Acceptance criteria",
    estimate: "Estimate", actualMinutes: "Time spent", startDate: "Start date", dueDate: "Due date", sprintId: "Sprint",
  };
  return <ol className="wm-history">
    {[...detail.activity].reverse().map((entry, index) =>
      <li key={entry.at + index}>
        <strong>{people[entry.actorId] || entry.actorId || "System"}</strong>
        {" "}{({ created: "created this item", updated: "edited this item",
          commented: "added a comment", attached: "added an attachment",
          backlog_ranked: "moved this ticket from position " + entry.from + " to " + entry.to + " in its priority group",
          release_delivered: "recorded delivery of " + entry.version,
          release_reviewed: entry.outcome === "accepted" ? "accepted the release" : "requested release changes",
          sprint_assignment_changed: "changed this ticket’s sprint",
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
        {entry.type === "release_delivered" && <>
          <p>{entry.evidence}</p>
          <details><summary>Scope recorded at delivery</summary><ul>{(entry.scope || []).map(item =>
            <li key={item.id}>#{item.number} {item.title}{item.criteria?.length > 0 &&
              <ul>{item.criteria.map((criterion, index) => <li key={index}>{criterion.text}</li>)}</ul>}</li>)}</ul></details>
        </>}
        {entry.type === "verification_recorded" && <>
          <p>{entry.outcome === "pass" ? "Passed" : "Failed"} · {entry.testedRevision}</p>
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

function ReleaseQAEvidence({ api, path, people, items }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    api(path, { signal: controller.signal }).then(detail => {
      if (!controller.signal.aborted) setResult({ detail });
    }, failure => {
      if (!controller.signal.aborted) setResult({ error: failure.message });
    });
    return () => controller.abort();
  }, [api, path]);
  if (!result) return <p role="status">Loading QA evidence…</p>;
  if (result.error) return <p role="alert">{result.error}</p>;
  const activity = result.detail.activity.filter(entry =>
    ["verification_recorded", "verification_invalidated", "implementation_recorded"].includes(entry.type));
  return activity.length ? <WorkHistory detail={{ ...result.detail, activity }} people={people} items={items} />
    : <p>No verification recorded.</p>;
}

function ReleaseEvidenceTicket({ item, root, api, people, items, relatedLink }) {
  const [opened, setOpened] = useState(false);
  return <li>
    {relatedLink(item)}
    <details onToggle={event => setOpened(event.currentTarget.open)}>
      <summary>Verification history</summary>
      {opened && <ReleaseQAEvidence key={item.version} api={api} path={root + "/" + item.id} people={people} items={items} />}
    </details>
  </li>;
}

function ReleaseDetails({ release, detail, detailError, items, people, relatedLink, api, root, deliveryForm, reviewForm, linkDelivery }) {
  const children = new Map();
  for (const item of items) {
    if (item.archivedAt || item.removedAt) continue;
    if (!children.has(item.parentId)) children.set(item.parentId, []);
    children.get(item.parentId).push(item);
  }
  const scope = [release];
  const seen = new Set([release.id]);
  for (const parent of scope) {
    for (const child of children.get(parent.id) || []) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      scope.push(child);
    }
  }
  const criteria = scope.filter(item => item === release || item.type === "milestone")
    .flatMap(item => (item.criteria || []).filter(criterion => !criterion.done).map(criterion => ({ item, criterion })));
  const work = scope.filter(item => !planningTypes.has(item.type));
  const blocked = scope.filter(isBlocked);
  const waiting = scope.filter(item => !isBlocked(item) && item.waitingOn?.length);
  const revalidation = scope.filter(item => item.revalidationIds?.length);
  const handoffs = work.filter(item => !item.complete && !isBlocked(item) && !hasUnmetPrerequisites(item) &&
    item.discipline !== "qa" &&
    (item.status === "review" || item.status === "in_qa"));
  const outstanding = work.filter(item => !item.complete && !item.automaticCompletion &&
    !isBlocked(item) && !hasUnmetPrerequisites(item) && !handoffs.includes(item));
  const ready = release.releaseVersion ? release.releaseReady : release.complete && !criteria.length;
  const deliveryEvents = detail?.activity.filter(entry => entry.type === "release_delivered") || [];
  const milestones = scope.filter(item => item.type === "milestone");
  const receipt = release.releaseDelivery;
  const deliveryText = receipt?.evidence || deliveryEvents.at(-1)?.evidence || "";
  const links = [...new Set((deliveryText.match(/https?:\/\/[^\s<>"]+/g) || [])
    .map(link => link.replace(/[.,;:)\]]+$/, "")))];
  const nextAction = {
    planned: "Begin implementation when this release is scheduled to start.",
    in_development: "Complete the outstanding work below.",
    verification_pending: "Resolve the outstanding verification and criteria below.",
    delivery_pending: release.releaseDeliveryWorkId
      ? "Squash records delivery from the linked Engineering ticket when its verified delivery is complete."
      : "Record the verified deployment or package delivery.",
    awaiting_acceptance: "Review the delivery and record the owner’s decision.",
    changes_requested: "Address the owner’s feedback and record a new delivery for review.",
    accepted: "The owner accepted this release.",
  }[release.releaseState];
  const evidence = work.filter(item => item.discipline === "qa" || item.type === "bug");
  const deliveryOptions = work.filter(item => item.discipline === "engineering" && !item.automaticCompletion &&
    (item.candidateQaTaskId || item.candidateDelivery || item.id === release.releaseDeliveryWorkId));
  const deliveryTicket = items.find(item => item.id === release.releaseDeliveryWorkId);

  function gateList(title, entries) {
    return entries.length > 0 && <div><h4>{title} ({entries.length})</h4><ul>
      {entries.map(item => <li key={item.id}>{item === release ? itemLabel(item) : relatedLink(item)}</li>)}
    </ul></div>;
  }

  return <>
    <section className="wm-ticket-copy">
      <h3>{release.releaseState ? release.title : "Verified readiness"}</h3>
      <p>{release.progress?.done ?? 0} of {release.progress?.total ?? 0} work units verified</p>
      {release.releaseState ? <>
        <p><strong>{releaseStates[release.releaseState]}</strong></p>
        <p>{milestones.filter(targetComplete).length} of {milestones.length} milestones complete</p>
        <p>{nextAction}</p>
        {release.releaseDecision?.reason && <p>{release.releaseDecision.reason}</p>}
        {links.length > 0 && <ul aria-label="Delivery links">{links.map(link =>
          <li key={link}><a href={link} target="_blank" rel="noopener noreferrer">{link}</a></li>)}</ul>}
        {reviewForm}
      </> : <p>{ready ? (release.releaseVersion ? "Ready to deliver" : "Scope verified") : "Readiness pending"}</p>}
      <h3>Open gates</h3>
      {!release.progress?.total && <p>No tracked work in release scope.</p>}
      {ready && ![blocked, waiting, revalidation, handoffs, outstanding, criteria].some(entries => entries.length) &&
        <p>No open gates.</p>}
      {gateList("Blocked tickets", blocked)}
      {gateList("Waiting on prerequisites", waiting)}
      {gateList("Revalidation required", revalidation)}
      {gateList("Awaiting independent QA", handoffs)}
      {gateList("Outstanding work", outstanding)}
      {criteria.length > 0 && <div><h4>Required criteria ({criteria.length})</h4><ul>
        {criteria.map(({ item, criterion }, index) => <li key={index}>
          {item === release ? "Release" : relatedLink(item)} · {criterion.text}
        </li>)}
      </ul></div>}
    </section>
    <section className="wm-ticket-copy">
      <h3>QA evidence</h3>
      {evidence.length ? <ul>{evidence.map(item => <ReleaseEvidenceTicket key={item.id}
        {...{ item, root, api, people, items, relatedLink }} />)}</ul> : <p>No QA tickets or defects in release scope.</p>}
    </section>
    <section className="wm-ticket-copy">
      <h3>Release delivery</h3>
      {release.releaseVersion ? <p>{release.releaseVersion}{release.releaseCodename && ` · ${release.releaseCodename}`} · {
        release.releaseMode === "scheduled" ? "Scheduled" : "On scope completion"}</p>
        : <p>This release has no versioned delivery plan.</p>}
      {!release.releaseDelivery && !deliveryEvents.length && <p>Delivery not recorded</p>}
      {deliveryEvents.length > 0 && <WorkHistory detail={{ ...detail, activity: deliveryEvents }} {...{ people, items }} />}
      {release.releaseDelivery && !deliveryEvents.length && <p>Delivered {release.releaseDelivery.version} · {
        people[release.releaseDelivery.actorId] || release.releaseDelivery.actorId} · <time dateTime={release.releaseDelivery.at}>{
        formatDate(release.releaseDelivery.at)}</time></p>}
      {!detail && !detailError && <p role="status">Loading delivery history…</p>}
      {receipt?.integratedRevision && <p>Delivered revision <code>{receipt.integratedRevision}</code></p>}
      {deliveryTicket && <p>Linked delivery ticket {relatedLink(deliveryTicket)}</p>}
      {linkDelivery && <form key={release.version} className="wm-form wm-form--single" onSubmit={event => {
        event.preventDefault();
        const selection = new FormData(event.currentTarget).get("sourceWorkId");
        if ((selection || null) !== (release.releaseDeliveryWorkId || null)) linkDelivery(selection || null);
      }}>
        <label>Engineering delivery ticket<select name="sourceWorkId" defaultValue={release.releaseDeliveryWorkId || ""}>
          <option value="">Record delivery manually</option>
          {deliveryOptions.map(item => <option key={item.id} value={item.id}>{itemLabel(item)}</option>)}
        </select></label>
        <button type="submit">Save delivery ticket</button>
      </form>}
      {deliveryForm}
    </section>
  </>;
}

function BugFieldSummary({ bugFields, displayed }) {
  return bugFields.map(field => {
    const value = bugValue(displayed, field.id);
    return value != null && value !== "" && <section className="wm-ticket-copy" key={field.id}>
      <h3>{field.label}</h3><p>{typeof value === "boolean" ? (value ? "Yes" : "No") : value}</p>
    </section>;
  });
}

export default function WorkEditor({ selection, model, api, root, ticketHref, recovered, taxonomy, projectArchived, onDraft, onUnavailable, onRecoveryDenied, onReportBug, onOpenRelated, onClose, onDismiss = onClose, onChanged }) {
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
  const [section, setSection] = useState(recovered?.section || selection.section ||
    (selection.releaseState ? "release" : "details"));
  const editingSection = useRef(recovered?.editingSection || section);
  const [labels, setLabels] = useState(() => recovered?.labels ?? (selection.labels || []).join(", "));
  const [comment, setComment] = useState(recovered?.comment || "");
  const [deliveryEvidence, setDeliveryEvidence] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [verification, setVerification] = useState(recovered?.verification || emptyVerification);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const formId = React.useId();
  const file = useRef(null);
  const body = useRef(null);
  const saving = useRef(false);
  const requests = useRef(null);
  const editedDetails = JSON.stringify(draft) !== JSON.stringify(baseline.current.draft) ||
    labels !== baseline.current.labels;
  const editedActivity = Boolean(comment || verification.testedRevision || verification.evidence) ||
    verification.outcome !== emptyVerification.outcome;
  const dirty = editedDetails || editedActivity;
  const retainedDraft = dirty || validatingRecovered;
  useLayoutEffect(() => {
    const controller = new AbortController();
    requests.current = controller;
    return () => controller.abort();
  }, [api, root, id]);

  useLayoutEffect(() => {
    if (!onDraft || !model.actorId) return;
    onDraft(retainedDraft ? { actorId: model.actorId, id, draft, labels, comment, section, editingSection: editingSection.current, verification } : null, id || "new");
  }, [comment, draft, id, labels, model.actorId, onDraft, retainedDraft, section, verification]);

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
  const current = model.items.find(item => item.id === id);
  const assignees = optionMap(model.people.filter(person => model.role === "owner"
    ? planningTypes.has(draft.type) || person.canTakeAssignments !== false
    : person.id === model.actorId), person => person.name);
  const unavailableAssignee = draft.assigneeId && !Object.hasOwn(assignees, draft.assigneeId);
  const assignedPerson = model.people.find(person => person.id === draft.assigneeId);
  const assignmentLabel = assignedPerson
    ? assignedPerson.name + (!planningTypes.has(draft.type) && assignedPerson.canTakeAssignments === false ? " (ineligible)" : "")
    : "Former or unavailable member";
  const allowedParentTypes = parentTypes[draft.type];
  const parents = others.filter(item => !item.archivedAt && allowedParentTypes.includes(item.type));
  const historicalParent = draft.type === "release" && current?.type === "release"
    ? others.find(item => item.id === current.parentId && item.type === "milestone") : null;
  const parentOptions = historicalParent ? [historicalParent] : parents;
  const archivedAt = Object.hasOwn(detail || {}, "archivedAt") ? detail.archivedAt : current?.archivedAt;
  const readOnly = Boolean(projectArchived || archivedAt || selection.editable === false);
  const scope = section === "scope";
  const scopeParents = parents.filter(item => planningTypes.has(item.type));
  const otherScopeParent = others.find(item => item.id === draft.parentId && !scopeParents.includes(item));
  const plan = section === "plan" || (model.role !== "owner" && planningTypes.has(draft.type));
  const bug = draft.type === "bug";
  const { template: bugTemplate, error: bugTemplateError } = useBugTemplate(api, root.slice(0, -5), bug, true);
  const bugFields = bugTemplate?.fields.filter(field => field.visible) || [];
  const typeOptions = id ? types : selection.creationTypes || types;
  const linkedBugs = id ? others.filter(item => item.testingTaskId === id) : [];
  const dependents = id ? others.filter(item => item.prerequisiteIds.includes(id)) : [];
  const qaBug = bug && id && model.role === "qa";
  const implementation = detail?.activity.findLast(entry => entry.type === "implementation_recorded");
  const canVerify = detail && !projectArchived && !archivedAt && ["owner", "qa"].includes(model.role) &&
    (detail.type === "bug" ? (detail.status === "in_qa" && implementation) : detail.discipline === "qa" &&
      (model.role === "owner" || detail.assigneeId === model.actorId));
  const canContribute = !projectArchived && !archivedAt && model.role !== "viewer";
  const ticketLink = id && ticketHref(selection.number);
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

  function relatedLink(item) {
    return <a href={ticketHref(item.number)}
      target={onOpenRelated ? undefined : "_blank"} rel="noopener"
      onClick={event => {
        if (!onOpenRelated || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openRelated(() => onOpenRelated(item));
      }}>{itemLabel(item)}</a>;
  }

  function openRelated(open) {
    if (saving.current) return;
    if (retainedDraft) {
      setError("Save or discard your changes before opening another ticket.");
      body.current.scrollTop = 0;
      return;
    }
    open();
  }

  function dismiss() {
    if (saving.current) return;
    if (dirty && !onDraft) {
      setError("Submit or discard your unsaved changes before closing this ticket.");
      body.current.scrollTop = 0;
      return;
    }
    onDismiss();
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
      if (body.current) body.current.scrollTop = 0;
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
      if (taxonomy) payload.creativeDiscipline = draft.creativeDiscipline || null;
      delete payload.actualMinutes;
      const canRecordTime = model.supportsTimeCapture && id &&
        (model.role === "owner" || selection.assigneeId === model.actorId);
      if (canRecordTime && draft.actualMinutes !== undefined &&
          (selection.actualMinutes ?? null) !== draft.actualMinutes) payload.actualMinutes = draft.actualMinutes;
      if (id && model.role !== "owner") delete payload.prerequisiteIds;
      if (!model.supportsReleasePlanning || draft.type !== "release") {
        for (const key of ["releaseVersion", "releaseCodename", "releaseMode"]) delete payload[key];
      } else if (draft.releaseVersion || current?.releaseVersion || draft.releaseCodename) {
        payload.releaseVersion = draft.releaseVersion?.trim() || null;
        payload.releaseCodename = draft.releaseCodename?.trim() || null;
        payload.releaseMode = payload.releaseVersion ? draft.releaseMode || "completion" : null;
      }
      if (!bug) {
        for (const key of ["severity", "reproduction", "expected", "actual", "testingTaskId", "reason", "implementationRevision", "implementationEvidence"]) delete payload[key];
      }
      if (bug && section !== "triage" && !scope && !plan) {
        if (!bugTemplate) throw new Error(bugTemplateError || "The bug template is loading.");
        for (const key of ["reproduction", "expected", "actual", "bugValues"]) delete payload[key];
        const entries = bugFields.filter(field => Object.hasOwn(draft.bugValues || {}, field.id))
          .map(field => [field.id, draft.bugValues[field.id]]);
        if (bugTemplate.version === undefined) {
          for (const [key, value] of entries) payload[key] = value ?? "";
        } else if (entries.length) payload.bugValues = Object.fromEntries(entries);
      }
      if (bug && !(current?.status === "in_progress" && draft.status === "review")) {
        delete payload.implementationRevision;
        delete payload.implementationEvidence;
      }
      if (qaBug) {
        if (draft.status === selection.status) delete payload.status;
        for (const key of Object.keys(payload)) {
          if (!["version", "status", "title", "description", "priority", "severity", "reproduction", "expected", "actual", "testingTaskId", "reason", "actualMinutes", "creativeDiscipline", "bugValues"].includes(key)) delete payload[key];
        }
      }
      if (!planningTypes.has(draft.type) || model.canPlanRoadmap !== true) delete payload.roadmapOrder;
      if (section === "triage") {
        const fields = ["status", "priority", "severity", "assigneeId", "parentId"];
        for (const key of Object.keys(payload)) {
          if (key !== "version" && key !== "reason" &&
            (!fields.includes(key) || payload[key] === baseline.current.draft[key])) delete payload[key];
        }
        if (!["deferred", "rejected"].includes(payload.status)) delete payload.reason;
      } else if (scope) {
        for (const key of Object.keys(payload)) {
          if (key !== "parentId" && key !== "version") delete payload[key];
        }
      } else if (plan) {
        const fields = ["version", "title", "description", "status", "criteria", "parentId",
          "startDate", "dueDate", "roadmapOrder", "releaseVersion", "releaseCodename", "releaseMode"];
        if (!id) fields.push("type");
        for (const key of Object.keys(payload)) {
          if (!fields.includes(key)) delete payload[key];
        }
      }
      if (!id) {
        const operation = { id: crypto.randomUUID(), startedAt: Date.now(), payload };
        remember(operation);
        await sendCreation(operation, true);
        return;
      }
      let updated;
      try {
        updated = await request(root + "/" + id, { method: "PATCH", body: payload });
      } catch (failure) {
        if (failure.status === 409) {
          if (failure.message.startsWith("Outstanding prerequisites")) field("status", current?.status || selection.status);
          onChanged();
        }
        throw failure;
      }
      onChanged();
      if (editedActivity) {
        const latest = draftFor(updated);
        const latestLabels = updated.labels.join(", ");
        baseline.current = { draft: latest, labels: latestLabels };
        setDraft(latest);
        setLabels(latestLabels);
        setValidatingRecovered(false);
      } else onClose();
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

  const triage = section === "triage";
  const triageEditable = detail && !["review", "in_qa"].includes(detail.status) && !selection.scopeOnly;
  const showsForm = (scope || section === "plan" || (triage && triageEditable) ||
    (section === "details" && !selection.scopeOnly)) && !pending && !readOnly;
  const displayed = current || selection;
  const scheduledRelease = model.supportsReleasePlanning && draft.type === "release" && draft.releaseMode === "scheduled";
  const outcome = displayed.type === "bug" ? bugStatuses : statuses;
  const parent = model.items.find(item => item.id === displayed.parentId);
  const sourceTask = model.items.find(item => item.id === displayed.testingTaskId);
  const triageOptions = Object.fromEntries(Object.entries(ticketStatuses("bug", detail?.status, model.role))
    .filter(([status]) => status === detail?.status || bugTriageDispositions.includes(status)));
  const prerequisites = (displayed.prerequisiteIds || []).map(key => others.find(item => item.id === key)).filter(Boolean);

  const unmet = [...new Set([...(displayed.waitingOn || []), ...(displayed.revalidationIds || [])])];
  const dependencyStatus = isBlocked(displayed) ? "Blocked" : displayed.revalidationIds?.length ? "Revalidation required"
    : displayed.waitingOn?.length ? "Waiting on prerequisites" : isReadyToStart(displayed) ? "Ready to start" : null;
  const canEditDependencies = !plan && !selection.scopeOnly && !readOnly && (!id || model.role === "owner");
  const prerequisiteOptions = others.filter(item => !item.archivedAt || draft.prerequisiteIds.includes(item.id));

  return <WorkDialog title={id ? (bug ? "Bug #" : "Work item #") + selection.number : bug ? "Report bug" : "Create work item"} subtitle={id ? displayed.title : undefined}
    onClose={dismiss} busy={busy} drawer>
    {id && <nav className="wm-tabs wm-dialog-tabs" aria-label="Item sections">
      {[...(selection.section === "triage" ? [["triage", "Triage"]] : []), ["details", "Details"],
        ...(!readOnly && planningTypes.has(displayed.type) ? [["plan", "Plan"]] : []),
        ...(displayed.type === "release" ? [["release", "Release details"]] : []),
        ...(selection.section === "scope" ? [["scope", "Planning scope"]] : []),
        ["discussion", "Discussion"], ...(selection.type === "bug" || selection.discipline === "qa" ? [["verification", "Verification"]] : []), ["history", "History"]].map(([key, name]) =>
        <button type="button" key={key} aria-pressed={section === key} onClick={() => {
          const edits = ["details", "scope", "plan", "triage"].includes(key);
          if (edits && key !== editingSection.current && editedDetails) {
            setError("Save or discard your edits before changing the editing section.");
          } else {
            if (edits) editingSection.current = key;
            setSection(key);
          }
          body.current.scrollTop = 0;
        }}>{name}</button>)}
    </nav>}
    <div className="wm-ticket-body" ref={body}>
      {error && <p className="wm-error" role="alert">{error}</p>}
      {detailError && <p className="wm-error" role="alert">{detailError} <button type="button"
        onClick={() => setDetailRequest(value => value + 1)}>Retry loading ticket</button></p>}
      {triage && <>
        <dl className="wm-ticket-facts">
          <div><dt>Status</dt><dd>{bugStatuses[displayed.status]}</dd></div>
          <div><dt>Severity</dt><dd>{severity[displayed.severity] || "Unspecified"}</dd></div>
          <div><dt>Priority</dt><dd>{priorities[displayed.priority]}</dd></div>
          <div><dt>Assignee</dt><dd>{displayed.assigneeId ? people[displayed.assigneeId] || "Former or unavailable member" : "Unassigned"}</dd></div>
          {parent && <div><dt>Parent</dt><dd>{relatedLink(parent)}</dd></div>}
          {sourceTask && <div><dt>Found in</dt><dd>{relatedLink(sourceTask)}</dd></div>}
        </dl>
        {displayed.description && <section className="wm-ticket-copy"><h3>Description</h3><p>{displayed.description}</p></section>}
        <BugFieldSummary {...{ bugFields, displayed }} />
        {detail?.attachments.length > 0 && <section className="wm-ticket-copy"><h3>Evidence attachments</h3>
          {detail.attachments.map(attachment => <div className="wm-attachment" key={attachment.id}>
            <button type="button" disabled={busy} onClick={() => download(attachment)}>{attachment.name}</button>
          </div>)}
        </section>}
        {showsForm && <form id={formId} className="wm-form wm-ticket-form" onSubmit={save} inert={busy}>
          <label>Disposition<Select options={triageOptions} value={draft.status}
            onChange={event => field("status", event.target.value)} /></label>
          <label>Priority<Select options={priorities} value={draft.priority}
            onChange={event => field("priority", event.target.value)} /></label>
          <label>Severity<Select options={severity} placeholder={!draft.severity ? "Unspecified" : undefined}
            value={draft.severity || ""} onChange={event => field("severity", event.target.value)} /></label>
          {model.role === "owner" && <label>Assignee<Select placeholder="Unassigned" options={assignees}
            disabledOption={unavailableAssignee ? { id: draft.assigneeId, label: assignmentLabel } : null}
            value={draft.assigneeId || ""} onChange={event => field("assigneeId", event.target.value || null)} /></label>}
          {model.role === "owner" && <label>Route to parent<Select placeholder="No parent" options={optionMap(parents)}
            disabledOption={parent && !parents.includes(parent) ? { id: parent.id, label: itemLabel(parent) } : null}
            value={draft.parentId || ""} onChange={event => field("parentId", event.target.value || null)} /></label>}
          {["rejected", "deferred"].includes(draft.status) && detail.status !== draft.status &&
            <label className="wm-field-wide">Reason<textarea required maxLength={2000}
              value={draft.reason || ""} onChange={event => field("reason", event.target.value)} /></label>}
        </form>}
        {!detail && !detailError && <p role="status">Loading triage evidence…</p>}
      </>}
      {section === "details" && !selection.scopeOnly && current && !current.releaseVersion && (current.complete || current.status === "done") && <div className="wm-actions wm-ticket-state">
        <span>{current.complete ? "Verified complete" : isRecordedAudit(current)
          ? "Recorded audit · No delivery scope" : "Historical Done"}</span>
        {!!current.revalidationIds?.length && <>
          <span>Revalidation required ({[...new Set([...current.revalidationIds, ...current.waitingOn])]
            .map(key => others.find(item => item.id === key)?.title || key).join(", ")})</span>
          <button type="button" disabled={busy || current.waitingOn.length > 0} onClick={() => run(async () => {
            await api(root + "/" + id, { method: "PATCH", body: { version: current.version, revalidate: true } });
            onChanged();
            onDismiss();
          })}>Revalidate</button>
        </>}
      </div>}
      {section === "details" && id && (dependencyStatus || prerequisites.length > 0 || dependents.length > 0) && <section className="wm-ticket-copy">
        <h3>Dependency readiness</h3>
        {dependencyStatus && <p>{dependencyStatus}</p>}
        {hasUnmetPrerequisites(displayed) && <ul aria-label="Outstanding prerequisites">
          {unmet.map(key => {
            const dependency = others.find(item => item.id === key);
            return <li key={key}>{dependency ? relatedLink(dependency) : "Prerequisite unavailable"}</li>;
          })}
        </ul>}
        {prerequisites.length > 0 && <ul aria-label="Direct prerequisites">
          {prerequisites.map(item => <li key={item.id}>{relatedLink(item)}</li>)}
        </ul>}
        {dependents.length > 0 && <ul aria-label="Required by">
          {dependents.map(item => <li key={item.id}>{relatedLink(item)}</li>)}
        </ul>}
        {!canEditDependencies && <p>Your current access does not allow prerequisite changes.</p>}
      </section>}
      {validatingRecovered && <p className="wm-ticket-state" role="status">Draft recovered. Review your changes before submitting.</p>}
      {section === "release" && displayed.type === "release" && <ReleaseDetails
        release={displayed} items={model.items} {...{ detail, detailError, people, relatedLink, api, root }}
        linkDelivery={model.role === "owner" && !readOnly && !dirty && !busy && displayed.releaseState &&
          (!displayed.releaseDelivery || displayed.releaseState === "changes_requested") ? sourceWorkId => run(async () => {
            try {
              await request(root + "/" + id, {
                method: "PATCH", body: { version: displayed.version, releaseDeliveryWorkId: sourceWorkId },
              });
            } finally { onChanged(); }
          }) : null}
        reviewForm={model.role === "owner" && !readOnly && !dirty && detail?.version === displayed.version &&
          displayed.releaseState === "awaiting_acceptance" && <form className="wm-form wm-form--single" onSubmit={event => {
            event.preventDefault();
            const outcome = event.nativeEvent.submitter?.value;
            if (!outcome) return;
            void run(async () => {
              try {
                await request(root + "/" + id + "/release-review", {
                  method: "POST", body: {
                    revision: model.revision, outcome,
                    ...(outcome === "changes_requested" && { reason: changeReason.trim() }),
                  },
                });
                setChangeReason("");
              } finally { onChanged(); }
            });
          }}>
          <button type="submit" value="accepted" className="wm-primary" disabled={busy || !displayed.releaseReady}>Accept Release</button>
          <label>Requested changes<textarea rows={2} maxLength={2000} value={changeReason}
            onChange={event => setChangeReason(event.target.value)} /></label>
          <button type="submit" value="changes_requested" disabled={busy || !changeReason.trim()}>Request Changes</button>
        </form>}
        deliveryForm={model.role === "owner" && !readOnly && !dirty && detail?.version === displayed.version &&
          displayed.releaseVersion && displayed.releaseReady && !displayed.releaseDeliveryWorkId &&
          (!displayed.releaseDelivery || displayed.releaseState === "changes_requested") && <form className="wm-form wm-form--single"
          onSubmit={event => {
            event.preventDefault();
            void run(async () => {
              try {
                await request(root + "/" + id + "/release-delivery", {
                  method: "POST", body: { revision: model.revision, evidence: deliveryEvidence.trim() },
                });
                setDeliveryEvidence("");
              } finally { onChanged(); }
            });
          }}>
          <label>Delivery evidence<textarea rows={2} required maxLength={2000} value={deliveryEvidence}
            onChange={event => setDeliveryEvidence(event.target.value)} /></label>
          <button type="submit" disabled={busy || !deliveryEvidence.trim()}>Record delivery</button>
        </form>} />}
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
      {showsForm && !triage && <form id={formId} className="wm-form wm-ticket-form" onSubmit={save} inert={busy}
        onInvalidCapture={event => {
          const group = event.target.closest("details");
          if (group) group.open = true;
        }}>
        {scope ? <label className="wm-field-wide">Planning parent
          <Select options={optionMap(scopeParents)} placeholder="No parent" value={draft.parentId || ""}
            disabledOption={otherScopeParent ? { id: otherScopeParent.id, label: itemLabel(otherScopeParent) } : null}
            onChange={event => field("parentId", event.target.value || null)} />
        </label> : <>
        <label className="wm-field-wide">Title
          <input value={draft.title} onChange={event => field("title", event.target.value)}
            autoFocus minLength={2} maxLength={140} required />
        </label>
        <label className="wm-field-wide">Description<textarea rows={3} maxLength={6000} value={draft.description}
          onChange={event => field("description", event.target.value)} /></label>
        <label>Status<Select aria-label="Status" options={ticketStatuses(draft.type, id ? current?.status : null, model.role)}
          disabled={current?.automaticCompletion && current.complete}
          value={current?.automaticCompletion && current.complete ? "done" : draft.status} onChange={event => field("status", event.target.value)} /></label>
        {plan && !id && <label>Type<Select aria-label="Type" options={{ [draft.type]: types[draft.type] }}
          value={draft.type} disabled /></label>}
        {!plan && <><label>Assignee<Select disabled={Boolean(id && model.role !== "owner")} placeholder="Unassigned" options={assignees}
          disabledOption={unavailableAssignee ? { id: draft.assigneeId, label: assignmentLabel } : null} value={draft.assigneeId || ""}
          onChange={event => field("assigneeId", event.target.value || null)} /></label>
        <label>Type
          <Select aria-label="Type" options={typeOptions} disabled={Boolean(id && (bug || qaBug || current?.releaseVersion)) || Object.keys(typeOptions).length === 1} value={draft.type} onChange={event => {
            const type = event.target.value;
            setDraft(previous => ({
              ...previous, type, status: type === "bug" ? "backlog" : previous.status,
              roadmapOrder: planningTypes.has(type) ? previous.roadmapOrder : undefined,
              parentId: parentTypes[type].includes(others.find(item => item.id === previous.parentId)?.type)
                ? previous.parentId : null,
            }));
          }} />
        </label>
        {taxonomy && !scope && !plan && <label>Creative discipline<Select placeholder="No creative discipline"
          options={classificationOptions(taxonomy.disciplines, [], draft.creativeDiscipline)}
          value={draft.creativeDiscipline || ""} onChange={event => field("creativeDiscipline", event.target.value || null)} /></label>}
        {!bug && <label>Discipline<Select disabled={Boolean(id && model.role !== "owner")} options={disciplines} value={draft.discipline} onChange={event => field("discipline", event.target.value)} /></label>}
        <label>Priority<Select options={priorities} value={draft.priority} onChange={event => field("priority", event.target.value)} /></label>
        </>}
        {model.canPlanRoadmap === true && planningTypes.has(draft.type) && <label>Roadmap order
          <input type="number" min="1" max="2147483647" step="1" placeholder="Unranked" value={draft.roadmapOrder ?? ""}
            onChange={event => field("roadmapOrder", event.target.value === "" ? null : event.target.valueAsNumber)} />
          <small>Within the same parent, lower numbers appear first. Unranked items follow.</small>
        </label>}
        {(allowedParentTypes.length > 0 || historicalParent) && <label>Parent
          <Select aria-label="Parent" placeholder="No parent" options={optionMap(parentOptions)} required={draft.type === "subtask"}
            value={draft.parentId || ""} onChange={event => field("parentId", event.target.value || null)} />
        </label>}
        {bug && <>
          {current?.status === "in_progress" && draft.status === "review" && <>
            <label className="wm-field-wide">Implementation revision<input required maxLength={300} value={draft.implementationRevision || ""} onChange={event => field("implementationRevision", event.target.value)} /></label>
            <label className="wm-field-wide">Implementation evidence<textarea required maxLength={4000} value={draft.implementationEvidence || ""} onChange={event => field("implementationEvidence", event.target.value)} /></label>
          </>}
          {["rejected", "deferred"].includes(draft.status) && current?.status !== draft.status &&
            <label className="wm-field-wide">Reason<textarea required maxLength={2000} value={draft.reason || ""} onChange={event => field("reason", event.target.value)} /></label>}
          {bugTemplateError && <p className="wm-field-wide" role="alert">{bugTemplateError}</p>}
          {bugFields.map(field => <BugField key={field.id} field={field}
            value={Object.hasOwn(draft.bugValues || {}, field.id) ? draft.bugValues[field.id] : bugValue(displayed, field.id)}
            submit={current?.status === "backlog" && draft.status === "ready"}
            onChange={value => setDraft(previous => ({ ...previous, bugValues: { ...previous.bugValues, [field.id]: value } }))} />)}
          <DetailsGroup title="Defect details" open={!id || undefined}>
            <label>Severity<Select options={severity} placeholder="Unspecified" value={draft.severity || ""} onChange={event => field("severity", event.target.value || undefined)} /></label>
            <label>Found in testing task<Select options={optionMap(others.filter(item => item.discipline === "qa" && item.type !== "bug" && !item.archivedAt))}
              placeholder="No linked testing task" value={draft.testingTaskId || ""} onChange={event => field("testingTaskId", event.target.value || null)} /></label>
          </DetailsGroup>
        </>}
        {model.supportsReleasePlanning && draft.type === "release" && <DetailsGroup title="Release plan" open>
          <div className="wm-form">
            <label>Release version<input value={draft.releaseVersion || ""} placeholder="1.2.0" maxLength={80}
              readOnly={Boolean(displayed.releaseDelivery)} onChange={event => field("releaseVersion", event.target.value || null)} /></label>
            <label>Codename<input value={draft.releaseCodename || ""} maxLength={80}
              readOnly={Boolean(displayed.releaseDelivery)} onChange={event => field("releaseCodename", event.target.value || null)} /></label>
            <label>Release mode<select value={draft.releaseMode || "completion"} disabled={Boolean(displayed.releaseDelivery)}
              onChange={event => field("releaseMode", event.target.value)}>
              <option value="completion">On scope completion</option>
              <option value="scheduled">Scheduled</option>
            </select></label>
            {scheduledRelease && <label>Due date<input type="date" min={draft.startDate || undefined}
              required={Boolean(draft.releaseVersion)} readOnly={Boolean(displayed.releaseDelivery)}
              value={draft.dueDate || ""} onChange={event => field("dueDate", event.target.value || null)} /></label>}
          </div>
        </DetailsGroup>}
        <DetailsGroup title={plan ? "Target dates" : "Scheduling and labels"} open={plan || Boolean(recovered?.labels) || undefined}>
          <label>Start date<input type="date" value={draft.startDate || ""} readOnly={Boolean(displayed.releaseDelivery)}
            onChange={event => field("startDate", event.target.value || null)} /></label>
          {!scheduledRelease && <label>Due date<input type="date" min={draft.startDate || undefined}
            value={draft.dueDate || ""} readOnly={Boolean(displayed.releaseDelivery)}
            onChange={event => field("dueDate", event.target.value || null)} /></label>}
          {!plan && <><label>Estimate (points)<input type="number" min="0" max="10000" step="0.5" value={draft.estimate ?? ""}
            onChange={event => field("estimate", event.target.value === "" ? null : event.target.valueAsNumber)} /></label>
          {model.supportsTimeCapture && id && !planningTypes.has(draft.type) &&
            (model.role === "owner" || selection.assigneeId === model.actorId) &&
            <label>Time spent (minutes)<input type="number" min="1" max="1000000" step="1"
              value={(draft.actualMinutes === undefined ? selection.actualMinutes : draft.actualMinutes) ?? ""}
              onChange={event => field("actualMinutes", event.target.value === "" ? null : event.target.valueAsNumber)} /></label>}
          <label>Labels<input value={labels} placeholder="Separate with commas" onChange={event => setLabels(event.target.value)} /></label>
          {taxonomy?.tags?.length > 0 && <label>Project tags<Select options={classificationOptions(taxonomy.tags)}
            placeholder="Add a project tag" value="" onChange={event => {
              const tag = event.target.value;
              if (tag) setLabels([...new Set([...labels.split(",").map(value => value.trim()).filter(Boolean), tag])].join(", "));
            }} /></label>}</>}
        </DetailsGroup>
        {canEditDependencies && <DetailsGroup title="Dependencies" open={isBlocked(displayed) || hasUnmetPrerequisites(displayed) || undefined} count={draft.prerequisiteIds.length + dependents.length || undefined}>
          <fieldset className="wm-field-wide wm-fieldset">
            <legend>Prerequisites</legend>
          <p className="wm-muted">Save to apply link changes. Squash checks target validity, cycles, and readiness before saving.</p>
          {prerequisiteOptions.length ? <div className="wm-checklist">
            {prerequisiteOptions.map(item => <label key={item.id} className="wm-check">
              <input type="checkbox" checked={draft.prerequisiteIds.includes(item.id)} onChange={event =>
                field("prerequisiteIds", event.target.checked ? [...draft.prerequisiteIds, item.id]
                  : draft.prerequisiteIds.filter(entry => entry !== item.id))} />
              <span>{itemLabel(item)}</span><small>{item.complete ? "Verified complete" : item.status === "done" ? "Historical Done" : statuses[item.status]}</small>
            </label>)}
          </div> : <p className="wm-muted">Add another work item to set a prerequisite.</p>}
          </fieldset>
        </DetailsGroup>}
        <DetailsGroup title="Acceptance criteria" count={draft.criteria.length || undefined}>
          <div className="wm-field-wide wm-ticket-criteria">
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
          </div>
        </DetailsGroup>
        </>}
      </form>}
      {section === "details" && !plan && id && <div className="wm-form wm-form--single wm-ticket-tools">
        <div className="wm-actions wm-ticket-links">
          <a href={ticketLink} target="_blank" rel="noopener"><Link2 size={14} aria-hidden="true" />Work item link</a>
          <button type="button" disabled={busy} onClick={() => run(async () => {
            await navigator.clipboard.writeText(new URL(ticketLink, window.location.origin).href);
            setCopied(true);
          })}><Clipboard size={14} aria-hidden="true" />Copy link</button>
          {copied && <span role="status">Link copied.</span>}
        </div>
        {onReportBug && <div className="wm-actions"><button type="button" disabled={busy} onClick={() => openRelated(onReportBug)}>Report linked bug</button></div>}
        {current?.discipline === "qa" && linkedBugs.length > 0 && <div className="wm-ticket-related">
          <strong>Bugs found in this task</strong>
          <ul>{linkedBugs.map(item => <li key={item.id}>
            {relatedLink(item)} <span>{bugStatuses[item.status]}</span>
          </li>)}</ul>
        </div>}
        {(readOnly || selection.scopeOnly) && <>
          <p className="wm-ticket-state">{archivedAt ? "Archived work item" : "Read-only work item"}</p>
          <dl className="wm-ticket-facts">
            <div><dt>Status</dt><dd>{current?.complete && planningTypes.has(displayed.type)
              ? statuses.done : outcome[displayed.status]}</dd></div>
            <div><dt>Priority</dt><dd>{priorities[displayed.priority]}</dd></div>
            <div><dt>Type</dt><dd>{types[displayed.type]}</dd></div>
            <div><dt>Assignee</dt><dd>{displayed.assigneeId ? assignmentLabel : "Unassigned"}</dd></div>
            {displayed.creativeDiscipline && <div><dt>Creative discipline</dt><dd>{displayed.creativeDiscipline}</dd></div>}
            <div><dt>Discipline</dt><dd>{disciplines[displayed.discipline]}</dd></div>
            {parent && <div><dt>Parent</dt><dd>{relatedLink(parent)}</dd></div>}
            {displayed.startDate && <div><dt>Start date</dt><dd>{displayed.startDate}</dd></div>}
            {displayed.dueDate && <div><dt>Due date</dt><dd>{displayed.dueDate}</dd></div>}
            {displayed.actualMinutes != null && <div><dt>Time spent</dt><dd>{displayed.actualMinutes} minutes</dd></div>}
            {displayed.estimate != null && <div><dt>Estimate</dt><dd>{displayed.estimate} points</dd></div>}
            {displayed.labels?.length > 0 && <div><dt>Labels</dt><dd>{displayed.labels.join(", ")}</dd></div>}
            {bug && displayed.severity && <div><dt>Severity</dt><dd>{severity[displayed.severity]}</dd></div>}
          </dl>
          <section className="wm-ticket-copy"><h3>Description</h3><p>{displayed.description || "No description."}</p></section>
          {bug && <BugFieldSummary {...{ bugFields, displayed }} />}
          {displayed.criteria?.length > 0 && <section className="wm-ticket-copy"><h3>Acceptance criteria</h3>
            <ul>{displayed.criteria.map((criterion, index) => <li key={index}>
              <span className="wm-ticket-criterion-state">{criterion.done ? "Complete" : "Open"}</span> {criterion.text}
            </li>)}</ul>
          </section>}
        </>}
        {model.role === "owner" && !projectArchived && detail && <>
          <div className="wm-actions">
            <button type="button" disabled={busy} onClick={() => run(async () => {
              cloneOperation.current ||= crypto.randomUUID();
              await request(root + "/" + id + "/clone", { method: "POST", body: { operationId: cloneOperation.current } });
              onChanged();
              onDismiss();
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
      {section === "discussion" && <div className="wm-discussion">
        <h3>Comments</h3>
        {detail?.comments.map(entry => <article key={entry.id}>
          <strong>{people[entry.authorId] || "Project member"}</strong>
          <time dateTime={entry.createdAt}>{formatDate(entry.createdAt)}</time>
          <p>{entry.text}</p>
        </article>)}
        {!detail?.comments.length && <p className="wm-muted">No comments yet.</p>}
        {canContribute && <form onSubmit={postComment}>
          <textarea aria-label="Comment" placeholder="Add a comment…" rows={3} maxLength={4000} required
            value={comment} onChange={event => setComment(event.target.value)} />
          <button className="wm-primary" disabled={!canContribute || busy || !comment.trim()}>Post comment</button>
        </form>}
        {id && detail && <TicketGitHubEvidence key={id} {...{ api }} endpoint={root + "/" + id + "/github"} />}
        <h3>Attachments</h3>
        {detail?.attachments.map(attachment => <div key={attachment.id} className="wm-attachment">
          <button type="button" disabled={busy} onClick={() => download(attachment)}>{attachment.name}</button>
          <small>{Math.ceil(attachment.size / 1024)} KiB</small>
        </div>)}
        <input ref={file} hidden type="file" onChange={attach} />
        {!detail?.attachments.length && <p className="wm-muted">No attachments yet.</p>}
        {canContribute && <button type="button" disabled={busy} onClick={() => file.current.click()}>+ Attach file (up to 5 MiB)</button>}
      </div>}
      {section === "verification" && detail && <>
        {canVerify && <form className="wm-form wm-form--single" onSubmit={event => {
          event.preventDefault();
          const fields = Object.fromEntries(new FormData(event.currentTarget));
          run(async () => {
            if (validatingRecovered) await validateRecovery();
            const operation = resultOperation || { ...fields, version: detail.version, operationId: crypto.randomUUID() };
            setResultOperation(operation);
            try {
              const updated = await request(root + "/" + id + "/verification", { method: "POST", body: operation });
              setDetail(updated);
              setVerification(emptyVerification);
              if (!editedDetails) {
                const latest = draftFor(updated);
                const latestLabels = updated.labels.join(", ");
                baseline.current = { draft: latest, labels: latestLabels };
                setDraft(latest);
                setLabels(latestLabels);
                setValidatingRecovered(false);
              }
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
            value={detail.type === "bug" ? implementation?.revision || "" : verification.testedRevision}
            onChange={event => setVerification(previous => ({ ...previous, testedRevision: event.target.value }))}
            readOnly={detail.type === "bug"} /></label>
          <label>Result<Select name="outcome" aria-label="Result" options={{ pass: "Pass", fail: "Fail" }}
            value={verification.outcome} onChange={event => setVerification(previous => ({ ...previous, outcome: event.target.value }))} /></label>
          <label>QA evidence<textarea name="evidence" required maxLength={4000} rows={4}
            value={verification.evidence} onChange={event => setVerification(previous => ({ ...previous, evidence: event.target.value }))} /></label>
          <button className="wm-primary" disabled={busy}>{resultOperation ? "Retry verification" : "Record verification"}</button>
        </form>}
        <WorkHistory detail={{ ...detail, activity: detail.activity.filter(entry => ["verification_recorded", "delivered", "implementation_recorded"].includes(entry.type)) }}
          people={people} items={model.items} />
        {!detail.activity.some(entry => entry.type === "verification_recorded") && <p className="wm-muted">No verification recorded.</p>}
      </>}
      {section === "verification" && !detail && !detailError && <p className="wm-ticket-state" role="status">Loading verification…</p>}
      {section === "history" && (detail ?
        <WorkHistory detail={detail} people={people} items={model.items} /> : <p className="wm-muted">Loading history…</p>)}
    </div>
    <footer className="wm-ticket-footer">
      <div className="wm-ticket-footer-status">
        {retainedDraft && onDraft && <span>Closing keeps your draft in this tab.</span>}
        {showsForm && detail && detail.version !== draft.version && <button type="button" disabled={busy}
          onClick={() => {
            const latest = draftFor(detail);
            const latestLabels = detail.labels.join(", ");
            baseline.current = { draft: latest, labels: latestLabels };
            setDraft(latest);
            setLabels(latestLabels);
            setComment("");
            setVerification(emptyVerification);
            setValidatingRecovered(false);
            setError("");
          }}>Discard draft and load latest</button>}
      </div>
      <div className="wm-ticket-footer-actions">
        {(showsForm || retainedDraft) && <button type="button" disabled={busy} onClick={onClose}>
          {retainedDraft ? (!id || validatingRecovered ? "Discard draft" : "Discard changes") : "Cancel"}
        </button>}
        {showsForm && <button className="wm-primary" type="submit" form={formId} disabled={busy || (triage && !editedDetails)}>
          {busy ? "Saving…" : triage ? "Save triage" : id ? "Save changes" : "Create item"}
        </button>}
        {!showsForm && !retainedDraft && <button type="button" disabled={busy} onClick={dismiss}>Close</button>}
      </div>
    </footer>
  </WorkDialog>;
}
