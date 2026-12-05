import { Bug, ClipboardCheck, Columns3, GitBranch, LayoutDashboard, ListFilter } from "lucide-react";

export const explorerGroups = [
  ["Project", [
    ["overview", "Overview", LayoutDashboard],
    ["backlog", "Backlog", ListFilter],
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

export function workspaceView(key) {
  return Object.hasOwn(labels, key) ? key : "engineering-work";
}
