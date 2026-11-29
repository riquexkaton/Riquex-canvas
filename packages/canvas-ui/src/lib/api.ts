function getSidecarToken(): string | null {
  return new URLSearchParams(window.location.search).get("token");
}

/**
 * Resolve paths relative to the current document base URL so the app works
 * identically whether served at http://127.0.0.1:<port>/ or through an
 * Antigravity gateway subpath proxy.
 */
export function apiUrl(relPath: string): string {
  const clean = relPath.replace(/^\/+/, "");
  const u = new URL(clean, window.location.href);
  const token = getSidecarToken();
  if (token && !u.searchParams.has("token")) {
    u.searchParams.set("token", token);
  }
  return u.toString();
}

export function apiFetch(relPath: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  const token = getSidecarToken();
  if (token) {
    headers.set("X-Sidecar-Token", token);
  }
  return fetch(apiUrl(relPath), { cache: "no-store", ...init, headers });
}

export function wsUrl(relPath = "ws"): string {
  const u = new URL(relPath.replace(/^\/+/, ""), window.location.href);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  const token = getSidecarToken();
  if (token && !u.searchParams.has("token")) {
    u.searchParams.set("token", token);
  }
  return u.toString();
}
