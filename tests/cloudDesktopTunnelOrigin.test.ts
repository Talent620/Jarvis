import { afterEach, describe, expect, it, vi } from "vitest";
import { isJarvisQuickTunnelOrigin, isJarvisTailnetOrigin, privateJarvisEndpoint } from "../src/lib/cloudDesktopOrigin";

function setLocation(protocol: string, hostname: string, origin: string) {
  vi.stubGlobal("window", { location: { protocol, hostname, origin } });
}

afterEach(() => vi.unstubAllGlobals());

describe("Cloud Desktop private endpoints", () => {
  it("uses the same-origin proxy for an authenticated Cloudflare Quick Tunnel", () => {
    setLocation("https:", "quiet-otter.trycloudflare.com", "https://quiet-otter.trycloudflare.com");

    expect(isJarvisQuickTunnelOrigin()).toBe(true);
    expect(isJarvisTailnetOrigin()).toBe(false);
    expect(privateJarvisEndpoint("/api/forge")).toBe("https://quiet-otter.trycloudflare.com/api/forge");
    expect(privateJarvisEndpoint("/api/live")).toBe("https://quiet-otter.trycloudflare.com/api/live");
  });

  it("keeps existing Tailscale Serve routing", () => {
    setLocation("https:", "jarvis.ts.net", "https://jarvis.ts.net");

    expect(isJarvisTailnetOrigin()).toBe(true);
    expect(privateJarvisEndpoint("/api/forge")).toBe("https://jarvis.ts.net/api/forge");
  });

  it("does not trust an unrelated public domain or an insecure quick-tunnel origin", () => {
    setLocation("https:", "jarvis.example.com", "https://jarvis.example.com");
    expect(privateJarvisEndpoint("/api/forge")).toBeNull();

    setLocation("http:", "jarvis.trycloudflare.com", "http://jarvis.trycloudflare.com");
    expect(isJarvisQuickTunnelOrigin()).toBe(false);
    expect(privateJarvisEndpoint("/api/forge")).toBeNull();
  });
});
