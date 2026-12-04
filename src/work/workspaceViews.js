import { Bug, ClipboardCheck, Columns3, GitBranch, LayoutDashboard, ListFilter, Waypoints } from "lucide-react";

export const explorerGroups = [
  ["Project", [
    ["overview", "Overview", LayoutDashboard],
    ["backlog", "Backlog", ListFilter],
    ["tree", "Work Tree", GitBranch],
    ["releases", "Releases and Milestones", Waypoints],
  ]],
  ["Engineering", [
    ["engineering-work", "Engineering work", Columns3],
    ["bugs", "Bugs", Bug],
  ]],
  ["QA", [
    ["qa-work", "QA work", Columns3],
    ["qa-bugs", "Bug Validations", ClipboardCheck],
  ]],
];

export const labels = Object.fromEntries(explorerGroups.flatMap(([group, links]) => links.map(([key, label]) => [key, { group, label }])));

export function workspaceView(key) {
  return Object.hasOwn(labels, key) ? key : "engineering-work";
}
