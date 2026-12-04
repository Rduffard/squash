export const statuses = {
  backlog: "Backlog", ready: "Ready", in_progress: "In Progress",
  review: "Review", blocked: "Blocked", done: "Done",
};
export const bugStatuses = {
  backlog: "Open / Triage", ready: "Ready for Dev", in_progress: "In Development",
  review: "Ready for QA", in_qa: "In QA", done: "Closed", deferred: "Deferred", rejected: "Rejected",
};
const bugTransitions = {
  backlog: ["ready", "deferred", "rejected"], ready: ["backlog", "in_progress", "deferred", "rejected"],
  in_progress: ["ready", "review", "deferred"], review: ["in_qa", "ready", "deferred"],
  in_qa: ["review", "ready"], done: ["ready"], deferred: ["backlog", "ready", "rejected"], rejected: ["backlog"],
};
export const severity = { minor: "Minor", moderate: "Moderate", major: "Major", critical: "Critical" };
export const disciplines = { engineering: "Engineering", qa: "QA" };
export const bugsForQA = new Set(["review", "in_qa"]);
export function ticketStatuses(type, status, role) {
  if (type !== "bug") return statuses;
  const allowed = [status || "backlog", ...(bugTransitions[status] || [])];
  const forbidden = role === "qa" ? ["in_progress", "review"] : role === "worker" ? ["in_qa"] : [];
  return Object.fromEntries(Object.entries(bugStatuses).filter(([key]) =>
    allowed.includes(key) && (key === status || !forbidden.includes(key))));
}
export const types = {
  milestone: "Milestone", release: "Release", epic: "Objective", story: "Task",
  task: "Task", subtask: "Subtask", bug: "Bug", sprint: "Sprint",
};
// Story remains a wire type because it can parent Tasks and Bugs.
export const typeOptions = { ...types, story: "Task (legacy Story hierarchy)" };
export const typeFilterOptions = Object.fromEntries(Object.entries(types).filter(([type]) => type !== "story"));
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
    assigneeId: item.assigneeId || null, discipline: item.discipline || "engineering",
    ...(item.type === "bug" && {
      reproduction: item.reproduction || "", expected: item.expected || "", actual: item.actual || "",
      testingTaskId: item.testingTaskId || null, ...(item.severity && { severity: item.severity }),
    }),
    labels: item.labels || [], criteria: item.criteria || [], prerequisiteIds: item.prerequisiteIds || [],
    startDate: item.startDate || null, dueDate: item.dueDate || null, estimate: item.estimate ?? null,
  };
}

export const optionMap = (items, name = itemLabel) =>
   Object.fromEntries(items.map(item => [item.id, name(item)]));

export function canEditTicket(model, item) {
  return model.role === "owner" || (model.role === "qa" && item.type === "bug") ||
    (item.assigneeId === model.actorId && !planningTypes.has(item.type) &&
      (model.role === "worker" || model.role === "qa" && item.discipline === "qa"));
}

export function canRecoverDraft(model, snapshot) {
  if (!model?.actorId || model.actorId !== snapshot.actorId) return false;
  if (model.role === "owner") return true;
  if (!["worker", "qa"].includes(model.role)) return false;
  if (!snapshot.id) return model.role === "worker" || snapshot.draft.type === "bug" || snapshot.draft.discipline === "qa";
  const item = model.items.find(item => item.id === snapshot.id);
  return Boolean(item && canEditTicket(model, item));
}

export function accessDenied(error) {
  return [401, 403, 404].includes(error.status);
}

export function projectAccessLost(error) {
  return error.status === 401 || (error.status === 404 && error.message === "Project not found");
}
