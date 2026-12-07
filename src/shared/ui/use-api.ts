"use client";

import { useEffect, useState } from "react";

type State<T> = { key: string | null; data?: T; error: string };

/**
 * GET a JSON endpoint and keep the latest result. Change `url` or bump `version` to refetch;
 * pass `null` to skip. While a new request is in flight the previous data stays visible
 * (`loading` is true), so lists do not flash empty. Stale responses are discarded.
 */
export function useApi<T>(url: string | null, version = 0) {
  const key = url === null ? null : `${url}#${version}`;
  const [state, setState] = useState<State<T>>({ key: null, error: "" });
  useEffect(() => {
    if (key === null || url === null) return;
    const controller = new AbortController();
    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const body = await response.json().catch(() => ({})) as T & { error?: string };
        if (!response.ok) throw new Error(body?.error || `HTTP ${response.status}`);
        setState({ key, data: body, error: "" });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState(previous => ({ key, data: previous.data, error: error instanceof Error ? error.message : "读取失败" }));
      });
    return () => controller.abort();
  }, [key, url]);
  const current = state.key === key;
  return { data: state.data, error: current ? state.error : "", loading: key !== null && !current };
}

/** Send JSON and return the parsed body; throws with the server's `error` message. */
export async function sendJson<T = unknown>(url: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
  return data;
}
