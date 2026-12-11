"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export function usePolled<T>(url: string, intervalMs: number): { data: T | null; refresh: () => void } {
  const [data, setData] = useState<T | null>(null);
  const controller = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (document.hidden) return;
    controller.current?.abort();
    const current = (controller.current = new AbortController());
    try {
      const res = await fetch(url, { cache: "no-store", signal: current.signal });
      if (res.ok) setData((await res.json()) as T);
    } catch {}
  }, [url]);

  useEffect(() => {
    void refresh();
    const id = setInterval(refresh, intervalMs);
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      controller.current?.abort();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, intervalMs]);

  return { data, refresh: () => void refresh() };
}
