import React, { useRef, useState } from "react";
import { itemLabel, optionMap, planningTypes, priorities, projectAccessLost } from "./workModel.js";

function failureOutcome(error, retrying) {
  if (error.status === 409) return {
    label: "Conflict",
    message: retrying ? "The ticket version changed. The original attempt remains unconfirmed." : error.message,
  };
  if (error.status === 403) return { label: "Denied", message: error.message };
  if (error.status === 404) return { label: "Unavailable", message: error.message };
  if (!error.status || error.status >= 500 || [408, 429].includes(error.status)) {
    return { label: "Unconfirmed", message: "The request outcome is unknown. Retry checks the original ticket version.", retryable: true };
  }
  return { label: "Rejected", message: error.message };
}

export default function BulkWorkActions({ rows, model, patchTicket, refreshData, onUnavailable, busy }) {
  const [results, setResults] = useState(null);
  const running = useRef(false);
  const [pending, setPending] = useState(false);
  const owner = model.role === "owner";
  const hasActionable = rows.some(item => !planningTypes.has(item.type));
  const assignees = optionMap(model.people.filter(person => !hasActionable || person.canTakeAssignments !== false), person => person.name);

  async function apply(operation, targets) {
    if (running.current || busy) return;
    running.current = true;
    setPending(true);
    setResults({ operation, targets });
    try {
      for (const target of targets) {
        if (target.outcome && !target.outcome.retryable) continue;
        const { item } = target;
        let outcome;
        try {
          const updated = await patchTicket(item, { [operation.field]: operation.value }, AbortSignal.timeout(30000));
          outcome = updated.version === item.version ? { label: "Already set" } : { label: "Updated" };
        } catch (error) {
          if (projectAccessLost(error)) {
            onUnavailable();
            return;
          }
          outcome = failureOutcome(error, target.outcome?.retryable);
        }
        setResults(previous => ({
          ...previous,
          targets: previous.targets.map(entry => entry.item.id === item.id ? { item, outcome } : entry),
        }));
      }
    } finally {
      refreshData();
      running.current = false;
      setPending(false);
    }
  }

  return <div className="wm-bulk-work">
    {rows.length > 0 && <form onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const choice = new FormData(form).get("change");
      if (!choice) return;
      const [field, rawValue] = choice.split(":");
      const value = rawValue || null;
      const label = field === "priority" ? "Set priority to " + priorities[value] :
        value ? "Assign to " + assignees[value] : "Unassign";
      apply({ field, value, label }, rows.map(item => ({ item })));
      form.reset();
    }}>
      <label>Bulk change <select name="change" defaultValue="" required disabled={pending || busy}>
        <option value="" disabled>Choose a change</option>
        {owner && <optgroup label="Assignment">
          <option value="assigneeId:">Unassign</option>
          {Object.entries(assignees).map(([id, name]) => <option key={id} value={"assigneeId:" + id}>{name}</option>)}
        </optgroup>}
        <optgroup label="Priority">
          {Object.entries(priorities).map(([priority, label]) => <option key={priority} value={"priority:" + priority}>{label}</option>)}
        </optgroup>
      </select></label>
      <button type="submit" disabled={pending || busy}>Apply to {rows.length} selected</button>
    </form>}
    {results && <section aria-label="Bulk change results" aria-busy={pending}>
      <p role="status">{results.operation.label} · {results.targets.filter(entry => entry.outcome).length} of {results.targets.length} processed</p>
      <ul>{results.targets.map(({ item, outcome }) => <li key={item.id}>
        {itemLabel(item)} · {outcome?.label || "Pending"}{outcome?.message && " · " + outcome.message}
      </li>)}</ul>
      {results.targets.some(entry => entry.outcome?.retryable) && <button type="button" disabled={pending || busy}
        onClick={() => apply(results.operation, results.targets)}>Retry unconfirmed items</button>}
      {results.targets.some(entry => entry.outcome?.label === "Conflict") &&
        <p>Review the refreshed tickets before applying the change again.</p>}
      <button type="button" disabled={pending} onClick={() => setResults(null)}>Dismiss results</button>
    </section>}
  </div>;
}
