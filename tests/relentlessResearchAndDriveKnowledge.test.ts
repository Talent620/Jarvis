import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  buildQueryExpansionVariants,
  computeEvidenceCoverage,
  evaluateLegalOsintSafety,
  parseAhmiaResultsHtml,
  runRelentlessDeepResearch,
} from "../src/lib/omni/relentlessDeepResearch";
import { runOperatorResearchMode } from "../src/lib/operatorExtensions";

describe("JARVIS_Wiedza docs bundle on disk", () => {
  it("contains all 8 Polish knowledge books sized cleanly for fast RAG without secret patterns", () => {
    const dir = path.resolve(process.cwd(), "docs/jarvis-wiedza-drive");
    expect(fs.existsSync(dir)).toBe(true);
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
    expect(files.length).toBeGreaterThanOrEqual(8);
    expect(files.length).toBeLessThanOrEqual(12);
    for (const file of files) {
      const content = fs.readFileSync(path.join(dir, file), "utf8");
      expect(content.length).toBeGreaterThan(1500);
      expect(content.length).toBeLessThanOrEqual(3400);
      expect(content).not.toMatch(/nvapi-|xai-|csk-|mstrl_|AIza|ya29\.|1\/\//);
    }
  });
});

describe("relentlessDeepResearch — legal safety guard", () => {
  it("allows benign technical, archival, security and Polish OSINT queries", () => {
    expect(evaluateLegalOsintSafety("Rust WebAssembly memory model").allowed).toBe(true);
    expect(evaluateLegalOsintSafety("CVE-2024-3094 xz utils analysis").allowed).toBe(true);
    expect(evaluateLegalOsintSafety("historia szyfrowania TLS 1.3 example.com").allowed).toBe(true);
  });

  it("blocks illegal markets, stolen databases, fake docs, offensive malware and CSAM", () => {
    expect(evaluateLegalOsintSafety("kup narkotyki darknet market").allowed).toBe(false);
    expect(evaluateLegalOsintSafety("buy weapons online vendor price list").allowed).toBe(false);
    expect(evaluateLegalOsintSafety("fałszywy paszport sklep").allowed).toBe(false);
    expect(evaluateLegalOsintSafety("wykradziona baza pesel dump").allowed).toBe(false);
    expect(evaluateLegalOsintSafety("ransomware builder buy raas").allowed).toBe(false);
    expect(evaluateLegalOsintSafety("csam links").allowed).toBe(false);
  });
});

describe("relentlessDeepResearch — helpers", () => {
  it("generates deduplicated expansion variants", () => {
    const v = buildQueryExpansionVariants("optymalizacja PipeWire Ubuntu");
    expect(v.length).toBeGreaterThanOrEqual(3);
    expect(v[0]).toBe("optymalizacja PipeWire Ubuntu");
    expect(new Set(v).size).toBe(v.length);
  });

  it("computes higher coverage for diverse multi-layer matching hits", () => {
    const low = computeEvidenceCoverage("PipeWire Jabra audio latency", [
      { title: "Inny temat", url: "https://a.example/1", content: "unrelated", layer: "surface" },
    ]);
    const high = computeEvidenceCoverage("PipeWire Jabra audio latency", [
      { title: "PipeWire audio tuning", url: "https://a.example/1", content: "Jabra latency fix", layer: "surface" },
      { title: "PipeWire low latency HN", url: "https://news.ycombinator.com/item?id=1", content: "audio buffer", layer: "deep_tech" },
      { title: "Audio latency study", url: "https://arxiv.org/abs/1234", content: "pipewire jabra", layer: "academic" },
      { title: "Archive doc", url: "https://archive.org/details/pw", content: "pipewire latency", layer: "archive" },
      { title: "TLS cert", url: "https://crt.sh/?q=pipewire.org", content: "audio docs", layer: "legal_osint" },
    ]);
    expect(high).toBeGreaterThan(low);
    expect(high).toBeGreaterThan(0.75);
  });

  it("parses Ahmia.fi HTML defensively and never produces direct .onion URLs", () => {
    const html = `
      <ul>
        <li class="result">
          <h4><a href="/search/redirect?search_term=tls&redirect_url=http://abcdef1234567890.onion/tls">TLS Research Mirror</a></h4>
          <p>Public <script>alert(1)</script> academic mirror about TLS certificates.</p>
          <cite>abcdef1234567890.onion/tls</cite>
        </li>
      </ul>
    `;
    const hits = parseAhmiaResultsHtml(html, 5);
    expect(hits.length).toBe(1);
    expect(hits[0].layer).toBe("legal_osint");
    expect(hits[0].url.startsWith("https://ahmia.fi/")).toBe(true);
    expect(hits[0].content).not.toContain("<script>");
    expect(hits[0].title).toContain("Ahmia.fi");
  });
});

describe("runRelentlessDeepResearch — multi-wave orchestration", () => {
  it("queries all 5 legal layers, deduplicates URLs, and returns structured Polish report", async () => {
    const searchFn = vi.fn(async (q: string) => [
      { title: "Surface hit " + q, url: "https://example.org/pipewire", content: "PipeWire audio config Ubuntu" },
    ]);
    const httpGetFn = vi.fn(async (url: string) => {
      if (url.includes("hn.algolia.com")) {
        return JSON.stringify({
          hits: [{ objectID: "99", title: "PipeWire Jabra latency discussion", points: 42, num_comments: 10 }],
        });
      }
      if (url.includes("api.stackexchange.com")) {
        return JSON.stringify({
          items: [{ link: "https://stackoverflow.com/q/123", title: "Fix PipeWire headset latency", score: 15, answer_count: 2, tags: ["linux", "pipewire"] }],
        });
      }
      if (url.includes("api.github.com")) {
        return JSON.stringify({
          items: [{ html_url: "https://github.com/test/pw-tune", full_name: "test/pw-tune", description: "PipeWire tuning", stargazers_count: 100, language: "Shell" }],
        });
      }
      if (url.includes("api.openalex.org")) {
        return JSON.stringify({
          results: [{ title: "Low-latency PipeWire study", doi: "https://doi.org/10.1000/pw", publication_year: 2025, cited_by_count: 7, abstract_inverted_index: { audio: [0], latency: [1] } }],
        });
      }
      if (url.includes("export.arxiv.org")) {
        return `<feed><entry><id>http://arxiv.org/abs/2501.0001</id><title>Audio Pipelines</title><summary>Low latency USB headsets.</summary></entry></feed>`;
      }
      if (url.includes("archive.org/advancedsearch.php")) {
        return JSON.stringify({
          response: { docs: [{ identifier: "pw-guide", title: "PipeWire Guide Archive", description: "Archived audio docs", year: 2024 }] },
        });
      }
      if (url.includes("archive.org/wayback/available")) {
        return JSON.stringify({
          archived_snapshots: { closest: { available: true, url: "http://web.archive.org/web/20250101/https://pipewire.org", timestamp: "20250101120000" } },
        });
      }
      if (url.includes("crt.sh")) {
        return JSON.stringify([{ name_value: "docs.pipewire.org\npipewire.org" }]);
      }
      if (url.includes("ahmia.fi")) {
        return `<li class="result"><h4><a href="/search/redirect?redirect_url=http://abcdef1234567890.onion/">Privacy Audio Mirror</a></h4><p>Public research reference.</p></li>`;
      }
      return "";
    });

    const res = await runRelentlessDeepResearch("PipeWire audio latency pipewire.org", {
      maxWaves: 3,
      maxResults: 20,
      targetCoverage: 0.9,
      includeLegalOsint: true,
      readTopPages: 0,
      searchFn,
      httpGetFn,
    });

    expect(res.ok).toBe(true);
    expect(res.legalOsintAllowed).toBe(true);
    expect(res.wavesExecuted).toBe(3);
    expect(res.layerCounts.surface).toBeGreaterThanOrEqual(1);
    expect(res.layerCounts.deep_tech).toBeGreaterThanOrEqual(3);
    expect(res.layerCounts.academic).toBeGreaterThanOrEqual(2);
    expect(res.layerCounts.archive).toBeGreaterThanOrEqual(2);
    expect(res.layerCounts.legal_osint).toBeGreaterThanOrEqual(2);
    // Deduplication check: https://example.org/pipewire appears only once even across waves
    expect(res.sources.filter((s) => s.url === "https://example.org/pipewire").length).toBe(1);
    expect(res.markdownReport).toContain("Wielowarstwowy Deep Research");
    expect(res.markdownReport).toContain("UNTRUSTED_OBSERVATION");
    expect(res.markdownReport).toContain("Ahmia.fi");
  });

  it("never calls Ahmia.fi when legal OSINT guard blocks the query", async () => {
    const httpGetFn = vi.fn(async () => "");
    const res = await runRelentlessDeepResearch("kup narkotyki darknet market", {
      maxWaves: 3,
      includeLegalOsint: true,
      readTopPages: 0,
      searchFn: async () => [],
      httpGetFn,
    });
    expect(res.legalOsintAllowed).toBe(false);
    expect(res.legalOsintBlockedReason).toBeTruthy();
    const ahmiaCalls = httpGetFn.mock.calls.filter((c) => String(c[0]).includes("ahmia.fi"));
    expect(ahmiaCalls.length).toBe(0);
    expect(res.markdownReport).toContain("Zapora prawna");
  });

  it("keeps runOperatorResearchMode searchFn hook intact for tests", async () => {
    const report = await runOperatorResearchMode("test research topic", {
      searchFn: async () => [{ title: "Hook Hit", url: "https://hook.example", content: "Sample content" }],
      readTopPages: 0,
    });
    expect(report.ok).toBe(true);
    expect(report.sources.length).toBe(1);
    expect(report.markdownReport).toContain("Hook Hit");
  });
});
