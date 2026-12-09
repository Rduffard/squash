import { useEffect, useState } from "react";

const legacy = {
  fields: [
    { id: "reproduction", label: "Steps to Reproduce" },
    { id: "expected", label: "Expected Result" },
    { id: "actual", label: "Observed Result" },
  ].map(field => ({ ...field, type: "multiline", visible: true })),
};

export function useBugTemplate(api, projectPath, enabled = true, compatible = false) {
  const [result, setResult] = useState({ path: null });
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    api(projectPath + "/bug-template", { signal: controller.signal }).then(template => {
      if (!controller.signal.aborted) setResult({ path: projectPath, template });
    }).catch(error => {
      if (controller.signal.aborted) return;
      setResult(compatible && error.status === 404
        ? { path: projectPath, template: legacy }
        : { path: projectPath, error: error.message });
    });
    return () => controller.abort();
  }, [api, compatible, enabled, projectPath]);
  return result.path === projectPath ? result : {};
}

export function bugValue(item, id) {
  return Object.hasOwn(item.bugValues || {}, id) ? item.bugValues[id] : item[id];
}
