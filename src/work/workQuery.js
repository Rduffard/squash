import { bugStatuses, disciplines, hasUnmetPrerequisites, isBlocked, isReadyToStart, priorities, severity, types } from "./workModel.js";

export const workSorts = { priority: "Priority", number: "Ticket number", newest: "Newest ticket first", title: "Title" };
const validName = value => Boolean(value) && value.length <= 40 && !/\p{Cc}/u.test(value);
const selectors = {
  priority: value => Object.hasOwn(priorities, value),
  assignee: value => value === "unassigned" || /^[a-f0-9]{24}$/.test(value),
  readiness: value => value === "ready" || value === "waiting",
  itemType: value => Object.hasOwn(types, value),
  discipline: value => Object.hasOwn(disciplines, value),
  creativeDiscipline: validName,
  tag: validName,
  sort: value => Object.hasOwn(workSorts, value),
  severity: value => Object.hasOwn(severity, value),
  status: value => Object.hasOwn(bugStatuses, value),
  queue: value => ["triage", "development", "handoff", "all", "validation", "review", "in_qa", "done"].includes(value),
};

export function readWorkQuery(search = "") {
  const params = new URLSearchParams(search);
  const filters = { search: (params.get("q") || "").slice(0, 200), showArchived: params.get("archived") === "1" };
  for (const [key, valid] of Object.entries(selectors)) {
    const value = params.get(key) || "";
    filters[key] = valid(value) ? value : "";
  }
  return filters;
}

export function writeWorkQuery(filters, search = "") {
  const params = new URLSearchParams(search);
  for (const key of ["q", ...Object.keys(selectors), "archived"]) params.delete(key);
  if (filters.search) params.set("q", filters.search.slice(0, 200));
  for (const [key, valid] of Object.entries(selectors)) {
    if (filters[key] && valid(filters[key])) params.set(key, filters[key]);
  }
  if (filters.showArchived) params.set("archived", "1");
  return params.toString();
}

export function matchesWorkQuery(item, search, additionalFields = []) {
  const number = /^#([1-9]\d*)$/.exec(search);
  if (number) return String(item.number) === number[1];
  return [item.title, item.description, "#" + item.number, ...(item.labels || []), ...additionalFields]
    .some(value => typeof value === "string" && value.toLowerCase().includes(search));
}

export function matchesWorkFilters(item, filters, options = {}) {
  const search = filters.search?.trim().toLowerCase();
  const blocked = isBlocked(item) || hasUnmetPrerequisites(item);
  const ready = options.ready ? options.ready(item) : isReadyToStart(item);
  return (filters.showArchived || !item.archivedAt) &&
    (!search || matchesWorkQuery(item, search, options.searchFields)) &&
    (!filters.priority || item.priority === filters.priority) &&
    (!filters.assignee || (item.assigneeId || "unassigned") === filters.assignee) &&
    (!filters.readiness || (filters.readiness === "ready" ? ready : blocked)) &&
    (!filters.discipline || (item.discipline || "engineering") === filters.discipline) &&
    (!filters.itemType || item.type === filters.itemType) &&
    (!filters.creativeDiscipline || item.creativeDiscipline === filters.creativeDiscipline) &&
    (!filters.tag || item.labels?.includes(filters.tag));
}

const priorityOrder = Object.keys(priorities);

export function compareWorkTickets(a, b) {
  return a.number - b.number || String(a.id).localeCompare(String(b.id));
}

export function compareWorkPriority(a, b) {
  return priorityOrder.indexOf(b.priority) - priorityOrder.indexOf(a.priority) || compareWorkTickets(a, b);
}

const titleOrder = new Intl.Collator("en", { sensitivity: "base", numeric: true });
const comparators = {
  priority: compareWorkPriority,
  number: compareWorkTickets,
  newest: (a, b) => b.number - a.number || compareWorkTickets(a, b),
  title: (a, b) => titleOrder.compare(a.title, b.title) || compareWorkTickets(a, b),
};

export function workComparator(sort) {
  return Object.hasOwn(comparators, sort) ? comparators[sort] : compareWorkPriority;
}

export function classificationOptions(configured = [], recorded = [], selected) {
  const names = [...new Set([...configured, ...recorded, selected].filter(Boolean))].sort(titleOrder.compare);
  return Object.fromEntries(names.map(name => [name, name]));
}

export function filtersForView(filters, view) {
  const { queue, severity: defectSeverity, status, itemType, ...common } = filters;
  if (view === "bugs" || view === "qa-bugs") {
    return {
      ...common, itemType: "", severity: defectSeverity,
      queue: (view === "bugs" ? ["triage", "development", "handoff", "all"] : ["validation", "review", "in_qa", "done"]).includes(queue) ? queue : "",
      status: view === "bugs" ? status : "",
    };
  }
  return { ...common, itemType: view === "backlog" && ["release", "milestone", "objective"].includes(itemType) ? "" : itemType };
}
