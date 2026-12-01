export const statuses = {
  backlog: "Backlog", ready: "Ready", in_progress: "In Progress",
  review: "Review", blocked: "Blocked", done: "Done",
};
export const types = {
  milestone: "Milestone", release: "Release", epic: "Epic", story: "Story",
  task: "Task", subtask: "Subtask", bug: "Bug", sprint: "Sprint",
};
export const priorities = { low: "Low", medium: "Medium", high: "High", critical: "Critical" };
export const parentTypes = {
  milestone: [], release: ["milestone"], epic: ["milestone", "release"],
  story: ["milestone", "release", "epic"], task: ["milestone", "release", "epic", "story"],
  bug: ["milestone", "release", "epic", "story"], subtask: ["story", "task", "bug"], sprint: [],
};
export const planningTypes = new Set(["sprint", "release", "milestone", "epic"]);
export const itemLabel = item => "#" + item.number + " " + item.title;

export function draftFor({ id, version, ...item } = {}) {
  return {
    ...(id ? { version } : {}),
    title: item.title || "", description: item.description || "",
    type: item.type || "task", status: item.status || "backlog", priority: item.priority || "medium",
    parentId: item.parentId || null, sprintId: item.sprintId || null,
    assigneeId: item.assigneeId || null, qaBugId: item.qaBugId || null,
    labels: item.labels || [], criteria: item.criteria || [], prerequisiteIds: item.prerequisiteIds || [],
    startDate: item.startDate || null, dueDate: item.dueDate || null, estimate: item.estimate ?? null,
  };
}

export const optionMap = (items, name = itemLabel) =>
   Object.fromEntries(items.map(item => [item.id, name(item)]));
