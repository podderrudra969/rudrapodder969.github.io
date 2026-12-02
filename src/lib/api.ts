const DEFAULT_BACKEND_ORIGIN =
  "https://ais-pre-lmqf25f4p4pqh6zcxnst3y-982800240732.asia-southeast1.run.app";

declare global {
  interface Window {
    __RUDRA_INLINE_ASSETS__?: Record<string, string>;
  }
}

export function getApiBaseOrigin(): string {
  const configured = (import.meta.env.VITE_BACKEND_ORIGIN as string | undefined)?.trim();
  if (configured) {
    return configured.replace(/\/$/, "");
  }
  if (typeof window === "undefined") {
    return "";
  }
  const host = window.location.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.endsWith(".run.app")
  ) {
    return "";
  }
  return DEFAULT_BACKEND_ORIGIN;
}

export function apiUrl(path: string): string {
  const base = getApiBaseOrigin();
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalized}`;
}

export function getFallbackBackendOrigin(): string | null {
  if (typeof window === "undefined") return null;
  const origin = window.location.origin.toLowerCase();
  if (origin === DEFAULT_BACKEND_ORIGIN.toLowerCase()) {
    return null;
  }
  return DEFAULT_BACKEND_ORIGIN;
}

export function wsUrl(path = "/ws"): string {
  const base = getApiBaseOrigin();
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (base) {
    return `${base.replace(/^http/i, "ws")}${normalized}`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}${normalized}`;
}

export function staticUrl(path: string): string {
  const clean = path.replace(/^\/+/, "");
  if (typeof window !== "undefined") {
    const inline = window.__RUDRA_INLINE_ASSETS__?.[clean];
    if (inline) {
      return inline;
    }
  }
  const base = import.meta.env.BASE_URL || "/";
  if (base === "/" && typeof window !== "undefined") {
    const isGitHubSubpath =
      window.location.hostname.toLowerCase().endsWith(".github.io") &&
      window.location.pathname.split("/").filter(Boolean).length > 0;
    if (
      isGitHubSubpath ||
      (typeof document !== "undefined" &&
        Boolean(document.querySelector('script[src^="./"]')))
    ) {
      return `./${clean}`;
    }
  }
  return `${base}${clean}`;
}

export function mediaUrl(url: string | undefined): string {
  if (!url) return "";
  if (url.startsWith("/api/")) {
    return apiUrl(url);
  }
  if (url.startsWith("/assets/") || url.startsWith("/src/assets/")) {
    return staticUrl(url);
  }
  return url;
}
