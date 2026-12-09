import { useCallback, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import useVisibleRefresh from "../hooks/useVisibleRefresh.js";
import { accessDenied, itemLabel, projectAccessLost, types } from "./workModel.js";
import "./projectSchedule.css";

const emptyPlan = { sprints: [], assignments: {} };
const closedSprintForm = { open: false, sprint: null, revision: null, reviewRequired: false };
const unscheduledId = "unscheduled";
const sprintTicketTypes = new Set(["task", "subtask", "bug"]);
const dayLabel = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const monthLabel = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
const weekdayLabel = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
const dateKey = date => date.toISOString().slice(0, 10);
const readDate = value => new Date(value + "T00:00:00Z");
const todayKey = () => {
  const today = new Date();
  return dateKey(new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())));
};
const isDate = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(readDate(value).getTime()) && dateKey(readDate(value)) === value;

function DateText({ date }) {
  return <time dateTime={date}>{shortDate.format(readDate(date))}</time>;
}

function TicketButton({ item, open }) {
  return <button type="button" className="wm-schedule-ticket" onClick={() => open(item)}>{itemLabel(item)}</button>;
}

function SprintForm({ sprint, busy, save, close }) {
  const [startDate, setStartDate] = useState(sprint?.startDate || "");
  return <form className="wm-schedule-form" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void save({ name: data.get("name").trim(), goal: data.get("goal").trim() || null, startDate: data.get("startDate"), endDate: data.get("endDate") });
  }}>
    <h3>{sprint ? "Edit sprint" : "Add sprint"}</h3>
    <label>Sprint name<input name="name" defaultValue={sprint?.name} required minLength={2} maxLength={120} /></label>
    <label>Sprint goal<textarea name="goal" defaultValue={sprint?.goal || ""} maxLength={500} rows={2} /></label>
    <label>Start date<input name="startDate" type="date" required value={startDate}
      onChange={event => setStartDate(event.target.value)} /></label>
    <label>End date<input name="endDate" type="date" required defaultValue={sprint?.endDate} min={startDate || undefined} /></label>
    <div className="wm-actions">
      <button type="submit" className="wm-primary" disabled={busy}>Save sprint</button>
      <button type="button" onClick={close} disabled={busy}>Cancel</button>
    </div>
  </form>;
}


function SprintTickets({ members, destinations, edit, busy, open, startDrag, endDrag, assign, revision }) {
  if (!members.length) return null;
  return <ul className="wm-schedule-tickets">{members.map(item => <li key={item.id}
    draggable={edit && !busy && destinations.length > 0} onDragStart={event => startDrag(event, item)} onDragEnd={endDrag}>
    <TicketButton {...{ item, open }} />
    {edit && destinations.length > 0 && <SprintMove {...{ item, destinations, busy, assign, revision }} />}
  </li>)}</ul>;
}

function SprintMove({ item, destinations, busy, assign, revision }) {
  const [draftRevision, setDraftRevision] = useState(revision);
  return <form className="wm-sprint-move" onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const target = new FormData(form).get("destination");
    if (!destinations.some(option => option.id === target)) return;
    const result = await assign(item.id, target === unscheduledId ? null : target, draftRevision);
    if (!result.ok) form.reset();
  }}>
    <select name="destination" aria-label={"Destination for " + itemLabel(item)} required defaultValue="choose"
      disabled={busy} onChange={() => setDraftRevision(revision)}>
      <option value="choose" disabled>Move to?</option>
      {destinations.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select>
    <button type="submit" disabled={busy} aria-label={"Move " + itemLabel(item)}>Move</button>
  </form>;
}

function Sprints({ plan, tickets, edit, busy, mutate, open }) {
  const [form, setForm] = useState(closedSprintForm);
  const [drag, setDrag] = useState(null);
  const today = todayKey();
  const active = plan.sprints.filter(sprint => sprint.startDate <= today && sprint.endDate >= today);
  const upcoming = plan.sprints.filter(sprint => sprint.startDate > today);
  const completed = plan.sprints.filter(sprint => sprint.endDate < today).reverse();
  const unscheduled = tickets.filter(item => !plan.assignments[item.id]);
  const unscheduledOption = { id: unscheduledId, name: "Unscheduled work" };

  function destinationsFor(source) {
    const future = [...active, ...upcoming].filter(sprint => sprint.id !== source?.id);
    return source?.endDate < today
      ? future.filter(sprint => sprint.startDate > source.endDate)
      : source ? [unscheduledOption, ...future] : future;
  }

  function assign(id, target, revision) {
    return mutate("/assignments/" + id, "PUT", { sprintId: target }, revision);
  }

  function startDrag(event, item) {
    event.dataTransfer.setData("text/plain", itemLabel(item));
    event.dataTransfer.effectAllowed = "move";
    setDrag({ id: item.id, revision: plan.revision });
  }

  function dropTarget(target) {
    const source = plan.sprints.find(sprint => sprint.id === plan.assignments[drag?.id]);
    const valid = edit && !busy && drag && destinationsFor(source).some(option => option.id === target);
    if (!valid) return {};
    return {
      className: "wm-schedule-panel wm-sprint-drop-target",
      onDragOver(event) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      },
      onDrop(event) {
        event.preventDefault();
        setDrag(null);
        void assign(drag.id, target === unscheduledId ? null : target, drag.revision);
      },
    };
  }

  async function saveSprint(values) {
    const saved = await mutate(form.sprint ? "/" + form.sprint.id : "", form.sprint ? "PATCH" : "POST",
      values, form.revision);
    if (!saved.ok) {
      if (saved.conflict) setForm({ ...form, reviewRequired: true });
      return;
    }
    setForm(closedSprintForm);
  }

  function renderSprint(sprint, ended) {
    const members = tickets.filter(ticket => plan.assignments[ticket.id] === sprint.id);
    const done = members.filter(ticket => ticket.complete);
    const unfinished = members.filter(ticket => !ticket.complete);
    const destinations = destinationsFor(sprint);
    return <article key={sprint.id} className="wm-schedule-panel" aria-label={sprint.name} {...dropTarget(sprint.id)}>
      <div className="wm-actions">
        <h3>{sprint.name}</h3>
        {edit && <button type="button" disabled={busy} aria-label={"Edit " + sprint.name}
          onClick={() => setForm({ open: true, sprint, revision: plan.revision })}>Edit sprint</button>}
      </div>
      {edit && form.open && form.sprint?.id === sprint.id && renderForm()}
      <p><DateText date={sprint.startDate} /> to <DateText date={sprint.endDate} /></p>
      {sprint.goal && <p className="wm-sprint-goal">{sprint.goal}</p>}
      {members.length ? <>
        <div className="wm-sprint-progress">
          <span>{done.length} of {members.length} tickets complete</span>
          <progress aria-label={sprint.name + " completion"} value={done.length} max={members.length} />
        </div>
        {ended && unfinished.length > 0 && <p>{unfinished.length} unfinished after sprint end.</p>}
        <SprintTickets members={ended ? unfinished : members} {...{ destinations, busy, edit, open, startDrag, assign }}
          endDrag={() => setDrag(null)} revision={plan.revision} />
        {ended && done.length > 0 && <SprintTickets members={done} edit={false} open={open} />}
      </> : <p>No tickets are assigned to this sprint.</p>}
    </article>;
  }

  function renderForm() {
    return form.reviewRequired ? <div className="wm-actions">
      <p role="status">Review the refreshed sprint plan before editing again.</p>
      <button type="button" onClick={() => setForm(closedSprintForm)}>Dismiss</button>
    </div> : <SprintForm key={form.sprint?.id || "new"} sprint={form.sprint}
      busy={busy} save={saveSprint} close={() => setForm(closedSprintForm)} />;
  }

  return <div className="wm-schedule">
    {edit && <div className="wm-actions"><button type="button" className="wm-primary" disabled={busy}
      onClick={() => setForm({ ...closedSprintForm, open: true, revision: plan.revision })}>Add sprint</button></div>}
    {edit && form.open && !form.sprint && renderForm()}
    {[
      ["Active sprints", active, "No sprints are active today."],
      ["Upcoming sprints", upcoming, "No upcoming sprints."],
      ["Completed sprints", completed, "No sprints have ended."],
    ].map(([label, sprints, empty]) => <section className="wm-sprint-group" key={label} aria-label={label}>
      <h2>{label}</h2>
      {sprints.length ? sprints.map(sprint => renderSprint(sprint, sprint.endDate < today)) : <p>{empty}</p>}
    </section>)}
    <section className="wm-schedule-panel" aria-label="Unscheduled work" {...dropTarget(unscheduledId)}>
      <h2>Unscheduled work</h2>
      {unscheduled.length ? <SprintTickets members={unscheduled} destinations={destinationsFor(null)}
        {...{ busy, edit, open, startDrag, assign }} endDrag={() => setDrag(null)} revision={plan.revision} />
        : <p>No unscheduled tickets.</p>}
    </section>
  </div>;
}

function calendarEvents(items, plan, tickets) {
  return [
    ...items.flatMap(item => [
      [item.startDate, types[item.type] + " starts", "start"],
      [item.dueDate, ["milestone", "release"].includes(item.type) ? types[item.type] + " due" : "Deadline", "due"],
      [item.releaseDelivery?.at?.slice(0, 10), "Release delivered", "delivered"],
    ].filter(([date]) => isDate(date)).map(([date, label, kind]) =>
      ({ id: item.id + ":" + kind, start: date, end: date, label, item }))),
    ...plan.sprints.map(sprint => ({
      id: sprint.id, start: sprint.startDate, end: sprint.endDate, label: "Sprint", sprint,
      tickets: tickets.filter(item => plan.assignments[item.id] === sprint.id),
    })),
  ].sort((a, b) => a.start.localeCompare(b.start) || a.label.localeCompare(b.label));
}

function Calendar({ items, plan, tickets, open }) {
  const today = todayKey();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState(null);
  const monthStart = readDate(month + "-01");
  const nextStart = new Date(monthStart);
  nextStart.setUTCMonth(nextStart.getUTCMonth() + 1);
  const nextMonth = dateKey(nextStart);
  const dates = new Date(nextStart.getTime() - 86_400_000).getUTCDate();
  const offset = (monthStart.getUTCDay() + 6) % 7;
  const events = calendarEvents(items, plan, tickets)
    .filter(event => event.end >= month + "-01" && event.start < nextMonth);
  const onDate = (event, date) => event.start <= date && event.end >= date;
  const agenda = day ? events.filter(event => onDate(event, day)) : events;
  function changeMonth(step) {
    monthStart.setUTCMonth(monthStart.getUTCMonth() + step);
    setMonth(dateKey(monthStart).slice(0, 7));
    setDay(null);
  }
  return <div className="wm-schedule">
    <div className="wm-schedule-month">
      <button type="button" aria-label="Previous month" onClick={() => changeMonth(-1)}><ChevronLeft size={18} aria-hidden="true" /></button>
      <h2 aria-live="polite">{monthLabel.format(monthStart)}</h2>
      <button type="button" aria-label="Next month" onClick={() => changeMonth(1)}><ChevronRight size={18} aria-hidden="true" /></button>
      <button type="button" onClick={() => { setMonth(today.slice(0, 7)); setDay(today); }}>Today</button>
    </div>
    <div className="wm-schedule-grid" role="group" aria-label="Calendar days">
      {Array.from({ length: 7 }, (_, index) => <span key={"weekday-" + index} className="wm-schedule-weekday">
        {weekdayLabel.format(readDate("2024-01-0" + (index + 1)))}
      </span>)}
      {Array.from({ length: offset }, (_, index) => <span key={"offset-" + index} aria-hidden="true" />)}
      {Array.from({ length: dates }, (_, index) => {
        const date = month + "-" + String(index + 1).padStart(2, "0");
        const count = events.filter(event => onDate(event, date)).length;
        return <button key={date} type="button" aria-pressed={day === date} aria-current={date === today ? "date" : undefined}
          aria-label={dayLabel.format(readDate(date)) + (count ? ", " + count + (count === 1 ? " event" : " events") : "")}
          onClick={() => setDay(day === date ? null : date)}>
          {index + 1}{count > 0 && <span className="wm-schedule-count" aria-hidden="true">{count}</span>}
        </button>;
      })}
    </div>
    <section className="wm-schedule-panel" aria-label="Calendar agenda">
      <div className="wm-actions">
        <h3>{day ? "Agenda for " + dayLabel.format(readDate(day)) : "Month agenda"}</h3>
        {day && <button type="button" onClick={() => setDay(null)}>Show full month</button>}
      </div>
      {agenda.length ? <ul className="wm-schedule-agenda">{agenda.map(event => <li key={event.id}>
        <div className="wm-schedule-date"><DateText date={event.start} />
          {event.end !== event.start && <> to <DateText date={event.end} /></>}</div>
        <div>
          <small>{event.label}</small>
          {event.item ? <TicketButton item={event.item} open={open} /> : <>
            <strong>{event.sprint.name}</strong>
            {event.tickets.length > 0 && <ul>{event.tickets.map(item => <li key={item.id}><TicketButton {...{ item, open }} /></li>)}</ul>}
          </>}
        </div>
      </li>)}</ul> : <p>No scheduled events {day ? "for this day." : "in this month."}</p>}
    </section>
  </div>;
}

export default function ProjectSchedule({ api, project, model, view, refresh, open, onUnavailable, onChanged }) {
  const enabled = model.supportsSprintPlanning === true;
  const endpoint = "/squash/projects/" + project._id + "/sprints";
  const [plan, setPlan] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async signal => {
    try {
      const result = await api(endpoint, { signal });
      if (signal.aborted) return;
      setPlan(previous => !previous || result.revision >= previous.revision ? result : previous);
      setLoadError("");
    } catch (failure) {
      if (signal.aborted) return;
      if (accessDenied(failure)) onUnavailable();
      else setLoadError(failure.message);
    }
  }, [api, endpoint, onUnavailable]);
  useVisibleRefresh(load, 15_000, enabled, refresh);

  async function mutate(path, method, body, revision = plan.revision) {
    setBusy(true);
    setSaveError("");
    try {
      const value = await api(endpoint + path, { method, body: { ...body, revision } });
      return { ok: true, value };
    } catch (failure) {
      if (projectAccessLost(failure)) onUnavailable();
      else setSaveError(failure.message);
      return { ok: false, conflict: failure.status === 409 };
    } finally {
      await load(new AbortController().signal);
      onChanged();
      setBusy(false);
    }
  }

  const items = model.items.filter(item => !item.archivedAt);
  const tickets = items.filter(item => sprintTicketTypes.has(item.type)).sort((a, b) => a.number - b.number);
  if (view === "sprints" && !enabled) return <p className="wm-empty" role="status">Sprint planning is unavailable.</p>;
  return <>
    {loadError && <p className="wm-error" role="alert">{loadError}</p>}
    {saveError && <p className="wm-error" role="alert">{saveError}</p>}
    {enabled && !plan && !loadError && <p className="wm-empty" role="status">Loading sprint plan…</p>}
    {view === "calendar" ? <Calendar {...{ items, tickets, open }} plan={enabled ? plan || emptyPlan : emptyPlan} /> :
      plan && <Sprints {...{ plan, tickets, open, mutate, busy }} edit={model.role === "owner" && !project.archivedAt && !loadError} />}
  </>;
}
