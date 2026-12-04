import { useEffect } from "react";

export default function useVisibleRefresh(load, interval, enabled = true, revision = 0) {
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    let next = 0;
    let pending = false;
    let timer;

    function schedule() {
      if (signal.aborted || document.hidden) return;
      timer = window.setTimeout(refresh, Math.max(0, next - performance.now()));
    }

    async function refresh() {
      window.clearTimeout(timer);
      if (signal.aborted || document.hidden || pending) return;
      if (performance.now() < next) {
        schedule();
        return;
      }
      pending = true;
      try {
        await load(signal);
      } finally {
        pending = false;
        next = performance.now() + interval;
        schedule();
      }
    }

    void refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, interval, load, revision]);
}
