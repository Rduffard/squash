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

export function canRecoverDraft(model, snapshot) {
  if (!model?.actorId || model.actorId !== snapshot.actorId) return false;
  if (model.role === "owner") return true;
  if (model.role !== "worker") return false;
  if (!snapshot.id) return true;
  const item = model.items.find(item => item.id === snapshot.id);
  return Boolean(item && item.assigneeId === model.actorId && !planningTypes.has(item.type));
}

export function accessDenied(error) {
  return [401, 403, 404].includes(error.status);
}

export function projectAccessLost(error) {
  return error.status === 401 || (error.status === 404 && error.message === "Project not found");
}
