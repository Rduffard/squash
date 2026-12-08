import { Bug, CalendarDays, ClipboardCheck, Columns3, GitBranch, LayoutDashboard, ListFilter, Timer } from "lucide-react";
import { bugsForQA, planningTypes } from "./workModel.js";

export const explorerGroups = [
  ["Project", [
    ["overview", "Overview", LayoutDashboard],
    ["backlog", "Backlog", ListFilter],
    ["sprints", "Sprints", Timer],
    ["calendar", "Calendar", CalendarDays],
    ["tree", "Work Tree", GitBranch],
  ]],
  ["Engineering", [
    ["engineering-work", "Work", Columns3, "Engineering work"],
    ["bugs", "Bugs", Bug],
  ]],
  ["QA", [
    ["qa-work", "Work", Columns3, "QA work"],
    ["qa-bugs", "Bug Validations", ClipboardCheck],
  ]],
];

export const labels = Object.fromEntries(explorerGroups.flatMap(([group, links]) =>
  links.map(([key, label, , heading = label]) => [key, { group, label: heading }])));

export const isScheduleView = view => view === "sprints" || view === "calendar";

export function workspaceView(key) {
  if (key === "management") return "overview";
  return Object.hasOwn(labels, key) ? key : "engineering-work";
}

const workspacePaths = {
  overview: "",
  backlog: "/backlog",
  sprints: "/sprints",
  calendar: "/calendar",
  tree: "/tree",
  bugs: "/engineering/bugs",
  "qa-bugs": "/qa/validations",
  settings: "/settings",
};

const workPaths = { "engineering-work": "/engineering/", "qa-work": "/qa/" };

function formatPreferenceKey(view) {
  const discipline = view === "qa-work" ? "qa" : "engineering";
  return "squash:explorer:" + discipline + "-format";
}

export function preferredFormat(view) {
  try {
    return JSON.parse(localStorage.getItem(formatPreferenceKey(view))) === "list" ? "list" : "board";
  } catch {
    return "board";
  }
}

export function rememberFormat(view, format) {
  try {
    localStorage.setItem(formatPreferenceKey(view), JSON.stringify(format));
  } catch {
    // The current address still identifies the chosen presentation.
  }
}

export function projectPath(project, view = "overview", format) {
  const slug = typeof project === "string" ? project : project.slug;
  const root = "/projects/" + encodeURIComponent(slug);
  if (Object.hasOwn(workPaths, view)) return root + workPaths[view] + (format || preferredFormat(view));
  return root + (Object.hasOwn(workspacePaths, view) ? workspacePaths[view] : "");
}

export function ticketPath(project, number) {
  return projectPath(project) + "/tickets/" + encodeURIComponent(number);
}

export function ticketWorkspace(item) {
  if (!item) return "overview";
  if (planningTypes.has(item.type)) return "tree";
  if (item.type === "bug") return bugsForQA.has(item.status) ? "qa-bugs" : "bugs";
  return item.discipline === "qa" ? "qa-work" : "engineering-work";
}

export function projectDestination(pathname) {
  if (typeof pathname !== "string") return null;
  const match = /^\/projects\/([a-z0-9-]+)(.*)$/.exec(pathname.replace(/\/$/, ""));
  if (!match) return null;
  const [, slug, path] = match;
  if (path === "/management") return { slug, view: "overview" };
  const ticket = /^\/tickets\/([1-9]\d*)$/.exec(path);
  if (ticket) return { slug, view: "overview", ticketNumber: ticket[1] };
  const work = /^\/(engineering|qa)\/(board|list)$/.exec(path);
  if (work) return { slug, view: work[1] + "-work", format: work[2] };
  const view = Object.keys(workspacePaths).find(key => workspacePaths[key] === path);
  return view ? { slug, view } : null;
}

export function workspaceOrigin(state, slug) {
  const origin = projectDestination(state?.workspace);
  return origin && origin.slug === slug && !origin.ticketNumber ? state.workspace : null;
}
