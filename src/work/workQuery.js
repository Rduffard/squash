import { disciplines, priorities, types } from "./workModel.js";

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

export function matchesWorkQuery(item, search) {
  const number = /^#([1-9]\d*)$/.exec(search);
  if (number) return String(item.number) === number[1];
  return [item.title, item.description, "#" + item.number, ...(item.labels || [])]
    .some(value => typeof value === "string" && value.toLowerCase().includes(search));
}
