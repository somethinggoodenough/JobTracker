"use client";

import { useCallback, useSyncExternalStore } from "react";

const LOCAL_EVENT = "job-radar:local-storage";

function read(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

/**
 * A localStorage value that stays in sync across components and tabs. `null` on the
 * server, when unset, or when storage is unavailable (private mode, blocked site data).
 */
export function useLocalStorage(key: string): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(
    onChange => {
      const onStorage = (event: Event) => {
        if (event instanceof StorageEvent ? event.key === key || event.key === null : (event as CustomEvent<string>).detail === key) onChange();
      };
      window.addEventListener("storage", onStorage);
      window.addEventListener(LOCAL_EVENT, onStorage);
      return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(LOCAL_EVENT, onStorage); };
    },
    () => read(key),
    () => null,
  );
  const write = useCallback((next: string | null) => {
    try {
      if (next === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, next);
    } catch { /* storage unavailable: the value just is not remembered */ }
    window.dispatchEvent(new CustomEvent(LOCAL_EVENT, { detail: key }));
  }, [key]);
  return [value, write];
}
