export const workflowOrder = ["backlog", "ready", "in_progress", "blocked", "review", "in_qa", "done"];
const previousDefault = ["backlog", "ready", "in_progress", "review", "blocked", "done", "in_qa"];

export function moveColumn(order, source, target, after = false) {
  if (source === target || !order.includes(source) || !order.includes(target)) return order;
  const result = order.filter(status => status !== source);
  result.splice(result.indexOf(target) + Number(after), 0, source);
  return result;
}

export function boardColumnOrder(preferences) {
  const saved = Array.isArray(preferences.order) ? preferences.order : [];
  let order = [...new Set(saved.filter(status => workflowOrder.includes(status)))];
  const legacy = preferences.orderVersion !== 1;
  const oldDefault = [previousDefault, previousDefault.slice(0, -1)].some(candidate =>
    candidate.length === order.length && candidate.every((status, index) => status === order[index]));
  if (!order.length || (legacy && oldDefault)) return workflowOrder;

  // The old default appended In QA after Done. Repair that pair in legacy layouts and keep other choices.
  if (legacy && order.includes("done") && order.indexOf("in_qa") > order.indexOf("done")) {
    order = moveColumn(order, "in_qa", "done");
  }
  for (const [index, status] of workflowOrder.entries()) {
    if (order.includes(status)) continue;
    const successor = workflowOrder.slice(index + 1).find(candidate => order.includes(candidate));
    order.splice(successor ? order.indexOf(successor) : order.length, 0, status);
  }
  return order;
}
