/** Shared-origin endpoints used by the optional private Tailscale Serve proxy. */
export function isJarvisTailnetOrigin(): boolean {
  if (typeof window === "undefined") return false;
  return window.location.protocol === "https:" && window.location.hostname.toLowerCase().endsWith(".ts.net");
}

export function isJarvisQuickTunnelOrigin(): boolean {
  if (typeof window === "undefined") return false;
  return window.location.protocol === "https:" && window.location.hostname.toLowerCase().endsWith(".trycloudflare.com");
}

export function privateJarvisEndpoint(path: "/api/forge" | "/api/live"): string | null {
  return isJarvisTailnetOrigin() || isJarvisQuickTunnelOrigin() ? `${window.location.origin}${path}` : null;
}
