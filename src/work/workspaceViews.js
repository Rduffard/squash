import { Bug, ClipboardCheck, Columns3, GitBranch, LayoutDashboard, ListFilter, Waypoints } from "lucide-react";

export const explorerGroups = [
  ["Project", [
    ["overview", "Overview", LayoutDashboard],
    ["backlog", "Backlog", ListFilter],
    ["releases", "Releases and Milestones", Waypoints],
  ]],
  ["Engineering", [
    ["engineering-work", "Work", Columns3],
    ["tree", "Work Tree", GitBranch],
    ["bugs", "Bugs", Bug],
  ]],
  ["QA", [
    ["qa-work", "Work", Columns3],
    ["qa-bugs", "Bug Validations", ClipboardCheck],
  ]],
];

export const labels = Object.fromEntries(explorerGroups.flatMap(([group, links]) => links.map(([key, label]) => [key, { group, label }])).concat([
  ["reports", { group: "Project", label: "Reports" }],
]));

export function workspaceView(key) {
  if (key === "engineering-board" || key === "tasks") return "engineering-work";
  if (key === "qa-board" || key === "qa-tasks") return "qa-work";
  return Object.hasOwn(labels, key) ? key : "engineering-work";
}
