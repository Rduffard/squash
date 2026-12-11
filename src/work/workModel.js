export const statuses = {
  backlog: "Backlog", ready: "Ready", in_progress: "In Progress",
  review: "Ready for QA", ready_for_delivery: "Ready for Delivery", blocked: "Blocked", done: "Done",
};
export const bugStatuses = {
  backlog: "Open / Triage", ready: "Ready for Dev", in_progress: "In Development",
  review: "Ready for QA", in_qa: "In QA", ready_for_delivery: "Ready for Delivery", done: "Closed", deferred: "Deferred", rejected: "Rejected",
};
const bugTransitions = {
  backlog: ["ready", "deferred", "rejected"], ready: ["backlog", "in_progress", "deferred", "rejected"],
  in_progress: ["ready", "review", "deferred"], review: ["in_qa", "ready", "deferred"],
  in_qa: ["review", "ready"], ready_for_delivery: ["ready"], done: ["ready"], deferred: ["backlog", "ready", "rejected"], rejected: ["backlog"],
};
export const severity = { minor: "Minor", moderate: "Moderate", major: "Major", critical: "Critical" };
export const disciplines = { engineering: "Engineering", qa: "QA" };
export const bugsForQA = new Set(["review", "in_qa"]);
export const bugTriageStages = ["backlog", "ready", "deferred"];
export const bugTriageDispositions = ["backlog", "ready", "deferred", "rejected"];
export function ticketStatuses(type, status, role) {
  if (type !== "bug") return Object.fromEntries(Object.entries(statuses).filter(([key]) =>
    status === "ready_for_delivery" ? key === status || key === "ready" : key !== "ready_for_delivery"));
  const allowed = [status || "backlog", ...(bugTransitions[status] || [])];
  const forbidden = role === "qa" ? ["in_progress", "review"] : role === "worker" ? ["in_qa"] : [];
  return Object.fromEntries(Object.entries(bugStatuses).filter(([key]) =>
    allowed.includes(key) && (key === status || !forbidden.includes(key))));
}
export const types = {
  milestone: "Milestone", release: "Release", objective: "Objective",
  task: "Task", subtask: "Subtask", bug: "Bug",
};
export const priorities = { p5: "P5 Consideration", p4: "P4 Deferred", low: "Low", medium: "Medium", high: "High", critical: "Critical" };
export const parentTypes = {
  milestone: ["release"], release: [], objective: ["milestone", "release"],
  task: ["milestone", "release", "objective", "task"], bug: ["milestone", "release", "objective", "task"],
  subtask: ["task", "bug"],
};
export const planningTypes = new Set(["release", "milestone", "objective"]);
export const canPlanRoadmap = model => model.role === "owner" || model.canPlanRoadmap === true;

export function workTreeGroups(items) {
  const ids = new Set(items.map(item => item.id));
  const groups = new Map();
  for (const item of items) {
    const parent = ids.has(item.parentId) ? item.parentId : null;
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent).push(item);
  }
  const order = item => planningTypes.has(item.type) ? item.roadmapOrder ?? Infinity : Infinity;
  for (const siblings of groups.values()) {
    siblings.sort((a, b) => order(a) - order(b) || a.number - b.number);
  }
  return groups;
}

export const itemLabel = item => "#" + item.number + " " + item.title;

export function hasOpenMilestoneCriteria(item) {
  return item.type === "milestone" && item.criteria?.some(criterion => !criterion.done);
}

export const releaseStates = {
  planned: "Planned",
  in_development: "In development",
  verification_pending: "Verification outstanding",
  delivery_pending: "Delivery pending",
  awaiting_acceptance: "Awaiting owner acceptance",
  changes_requested: "Changes requested",
  accepted: "Accepted",
};

export function targetComplete(item) {
  if (item.type === "release") {
    if (item.releaseState) return item.releaseState === "accepted";
    return item.releaseVersion ? Boolean(item.releaseDelivery) : item.status === "done";
  }
  return item.milestoneComplete ?? Boolean(item.complete && !hasOpenMilestoneCriteria(item));
}

export function isRecordedAudit(item) {
  return item.type === "milestone" && item.status === "done" && item.progress?.total === 0 &&
    item.labels?.includes("phase-1-baseline-audit");
}

export function isBacklogItem(item) {
  return !item.complete && Object.hasOwn(types, item.type) && !planningTypes.has(item.type) &&
    !(item.type === "bug" && item.status === "rejected");
}

export function isBlocked(item) {
  return Boolean(!item.complete && item.status === "blocked");
}

export function hasUnmetPrerequisites(item) {
  return Boolean(!item.complete && (item.waitingOn?.length || item.revalidationIds?.length));
}

export function isReadyToStart(item) {
  return Boolean(!item.archivedAt && !item.complete && item.readyToStart && !isBlocked(item) && !hasUnmetPrerequisites(item));
}

export function draftFor({ id, version, ...item } = {}) {
  return {
    ...(id ? { version } : {}),
    title: item.title || "", description: item.description || "",
    type: item.type || "task", status: item.status || "backlog", priority: item.priority || "medium",
    parentId: item.parentId || null,
    ...(planningTypes.has(item.type) && { roadmapOrder: item.roadmapOrder ?? null }),
    assigneeId: item.assigneeId || null, discipline: item.discipline || "engineering",
    ...(item.creativeDiscipline && { creativeDiscipline: item.creativeDiscipline }),
    ...(item.type === "bug" && {
      reproduction: item.reproduction || "", expected: item.expected || "", actual: item.actual || "",
      testingTaskId: item.testingTaskId || null, ...(item.severity && { severity: item.severity }),
    }),
    labels: item.labels || [], criteria: item.criteria || [], prerequisiteIds: item.prerequisiteIds || [],
    startDate: item.startDate || null, dueDate: item.dueDate || null, estimate: item.estimate ?? null,
    ...(item.type === "release" && item.releaseVersion && {
      releaseVersion: item.releaseVersion, releaseCodename: item.releaseCodename ?? null, releaseMode: item.releaseMode,
    }),
  };
}

export const optionMap = (items, name = itemLabel) =>
   Object.fromEntries(items.map(item => [item.id, name(item)]));

export function canEditTicket(model, item) {
  return model.role === "owner" || (canPlanRoadmap(model) && planningTypes.has(item.type)) || (model.role === "qa" && item.type === "bug") ||
    (item.assigneeId === model.actorId && !planningTypes.has(item.type) &&
      (model.role === "worker" || model.role === "qa" && item.discipline === "qa"));
}

export function canRecoverDraft(model, snapshot) {
  if (!model?.actorId || model.actorId !== snapshot.actorId) return false;
  if (model.role === "owner") return true;
  if (!["worker", "qa"].includes(model.role)) return false;
  if (!snapshot.id && planningTypes.has(snapshot.draft.type)) return canPlanRoadmap(model);
  if (!snapshot.id) return model.role === "worker" || snapshot.draft.type === "bug" || snapshot.draft.discipline === "qa";
  const item = model.items.find(item => item.id === snapshot.id);
  return Boolean(item && (canEditTicket(model, item) ||
    ((snapshot.editingSection || snapshot.section) === "scope" && canPlanRoadmap(model) && ["task", "bug"].includes(item.type))));
}

export function accessDenied(error) {
  return [401, 403, 404].includes(error.status);
}

export function projectAccessLost(error) {
  return error.status === 401 || (error.status === 404 && error.message === "Project not found");
}
