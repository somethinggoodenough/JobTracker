// Keep a filter in the address bar so reloads and links restore it (client only).

export function readSearchParam(name: string): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get(name) ?? "";
}

export function writeSearchParam(name: string, value: string) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(name, value); else url.searchParams.delete(name);
  if (url.href === window.location.href) return; // the client router reacts to replaceState
  window.history.replaceState(window.history.state, "", url);
}
