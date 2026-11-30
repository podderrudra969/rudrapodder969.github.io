import { mediaUrl } from "./api";

export function buildDownloadUrl(url: string, filename: string): string {
  const resolved = mediaUrl(url);
  if (!resolved || resolved.startsWith("data:") || resolved.startsWith("blob:")) {
    return resolved;
  }

  if (resolved.includes("/api/assets/") && resolved.includes("/stream")) {
    const separator = resolved.includes("?") ? "&" : "?";
    return `${resolved}${separator}download=1&filename=${encodeURIComponent(filename)}`;
  }

  return resolved;
}

export function downloadStudioMedia(url: string, filename: string): void {
  if (typeof document === "undefined") return;
  const href = buildDownloadUrl(url, filename);
  if (!href) return;

  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename || "rudra-studio-media";
  anchor.rel = "noopener noreferrer";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}
