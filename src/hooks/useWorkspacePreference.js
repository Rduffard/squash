import { useEffect, useState } from "react";

export function useWorkspacePreference(name, fallback) {
  const key = "squash:explorer:" + name;
  const [value, setValue] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Preferences still work for the current tab.
    }
  }, [key, value]);
  return [value, setValue];
}
