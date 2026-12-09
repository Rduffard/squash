import { disciplines, hasUnmetPrerequisites, isBlocked, isReadyToStart, priorities, types } from "./workModel.js";

const selectors = {
  priority: value => Object.hasOwn(priorities, value),
  assignee: value => value === "unassigned" || /^[a-f0-9]{24}$/.test(value),
  readiness: value => value === "ready" || value === "waiting",
  itemType: value => Object.hasOwn(types, value),
  discipline: value => Object.hasOwn(disciplines, value),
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
    (!filters.tag || item.labels?.includes(filters.tag));
}

const priorityOrder = Object.keys(priorities);

export function compareWorkTickets(a, b) {
  return a.number - b.number || String(a.id).localeCompare(String(b.id));
}

export function compareWorkPriority(a, b) {
  return priorityOrder.indexOf(b.priority) - priorityOrder.indexOf(a.priority) || compareWorkTickets(a, b);
}
