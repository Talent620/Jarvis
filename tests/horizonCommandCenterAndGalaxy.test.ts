import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  buildGalaxyGraph,
  filterGalaxyGraph,
  hitTestGalaxyNode,
  projectNode3D,
} from "../src/lib/neuralGalaxy";
import { allCenterIds, CENTER_GOALS, duplicateCenterIds } from "../src/lib/centerModel";
import { resolveScreen } from "../src/lib/navIntent";
import { t } from "../src/lib/i18n";
import { featureChecks } from "../src/lib/healthCheck";
import { store } from "../src/lib/store";
import type { AppData } from "../src/types";

function makeEmptyAppData(): AppData {
  return {
    tasks: [],
    notes: [],
    reminders: [],
    shopping: [],
    calendar: [],
    memory: [],
    scenes: [],
    audit: [],
    projects: [],
    projectFiles: [],
    tally: [],
    journal: [],
    leads: [],
    flashcards: [],
    bargainWatch: [],
    sentMail: [],
    contentPosts: [],
    financeProjects: [],
    world: { entities: [], relations: [] },
  };
}

describe("JARVIS Horizon OS — 3D Neural Galaxy Engine", () => {
  it("dla nowego użytkownika (puste AppData) generuje 7-węzłowy Starter Blueprint z poprawnymi krawędziami", () => {
    const graph = buildGalaxyGraph(makeEmptyAppData());
    expect(graph.isBlueprint).toBe(true);
    expect(graph.nodes.length).toBe(7);
    expect(graph.edges.length).toBeGreaterThanOrEqual(6);
    expect(graph.nodes[0].id).toBe("core");
    expect(graph.nodes.every((n) => Boolean(n.askPrompt && n.targetScreen))).toBe(true);
  });

  it("przekształca realne dane (zadania, projekty, leady, finanse, pamięć, world) w połączony graf 3D", () => {
    const d = makeEmptyAppData();
    const now = Date.parse("2026-12-01T12:00:00Z");
    d.projects.push({ id: "p1", name: "Sklep Solar", instructions: "Nowy sklep fotowoltaika", createdAt: now, updatedAt: now });
    d.tasks.push({ id: "t1", title: "Wdrożyć stronę Solar", done: false, projectId: "p1", due: "2026-11-30", createdAt: now });
    d.leads.push({ id: "l1", company: "SolarTech", status: "offer", value: 12000, createdAt: now, updatedAt: now });
    d.financeProjects!.push({ id: "f1", name: "SolarTech WWW", leadId: "l1", status: "oczekuje_platnosci", amount: 12000, cost: 2000, createdAt: now, updatedAt: now });
    d.memory.push({ id: "m1", key: "Cel Q4", value: "Rozwinąć ofertę Solar", pinned: true, projectId: "p1", createdAt: now });
    d.world!.entities.push({ id: "e1", name: "Marek", kind: "person", confidence: 0.9, mentions: 3, firstSeen: now, lastSeen: now });
    d.world!.entities.push({ id: "e2", name: "SolarTech", kind: "org", confidence: 0.95, mentions: 4, firstSeen: now, lastSeen: now });
    d.world!.relations.push({ id: "r1", from: "e1", to: "e2", type: "pracuje_w", confidence: 0.9, mentions: 2, lastSeen: now });

    const graph = buildGalaxyGraph(d, now);
    expect(graph.isBlueprint).toBe(false);
    expect(graph.stats.byDomain.tasks).toBe(1);
    expect(graph.stats.byDomain.projects).toBe(1);
    expect(graph.stats.byDomain.clients).toBe(1);
    expect(graph.stats.byDomain.finance).toBe(1);
    expect(graph.stats.byDomain.memory).toBe(1);
    expect(graph.stats.byDomain.world).toBe(2);

    // Zaległe zadanie i nieopłacony projekt finansowy są oznaczone jako urgent
    expect(graph.nodes.find((n) => n.id === "task:t1")?.priority).toBe("urgent");
    expect(graph.nodes.find((n) => n.id === "fin:f1")?.priority).toBe("urgent");

    // Krawędzie projekt ↔ zadanie, lead ↔ finanse oraz world relation istnieją
    expect(graph.edges.some((e) => e.from === "proj:p1" && e.to === "task:t1" && e.kind === "project")).toBe(true);
    expect(graph.edges.some((e) => e.from === "lead:l1" && e.to === "fin:f1" && e.kind === "relation")).toBe(true);
    expect(graph.edges.some((e) => e.from === "ent:e1" && e.to === "ent:e2" && e.kind === "relation")).toBe(true);
  });

  it("projectNode3D i hitTestGalaxyNode poprawnie rzutują punkty 3D oraz wybierają bliższy węzeł w osi Z", () => {
    const cam = { yaw: 0, pitch: 0, zoom: 1, width: 600, height: 400 };
    const back = projectNode3D(
      { id: "back", domain: "memory", title: "Tył", subtitle: "", detail: "", x: 0, y: 0, z: -0.6, radius: 10, priority: "normal", targetScreen: "memory", askPrompt: "" },
      cam,
    );
    const front = projectNode3D(
      { id: "front", domain: "tasks", title: "Przód", subtitle: "", detail: "", x: 0, y: 0, z: 0.6, radius: 10, priority: "high", targetScreen: "tasks", askPrompt: "" },
      cam,
    );
    expect(front.zDepth).toBeGreaterThan(back.zDepth);
    expect(front.scale).toBeGreaterThan(back.scale);
    const hit = hitTestGalaxyNode([back, front], 300, 200);
    expect(hit?.node.id).toBe("front");
  });

  it("filterGalaxyGraph filtruje po domenie i wyszukiwaniu bez względu na polskie znaki", () => {
    const graph = buildGalaxyGraph(makeEmptyAppData());
    const onlyTasks = filterGalaxyGraph(graph, { domain: "tasks" });
    expect(onlyTasks.nodes.some((n) => n.domain === "tasks")).toBe(true);
    expect(onlyTasks.nodes.some((n) => n.domain === "finance")).toBe(false);

    const searchRes = filterGalaxyGraph(graph, { query: "pamiec" });
    expect(searchRes.nodes.some((n) => n.id === "bp-memory")).toBe(true);
  });
});

describe("JARVIS Horizon OS — regresje audytu Chrome (UX, i18n, Centrum, S9/Chrome 79)", () => {
  it("naprawia podwójną ikonę klucza 🔑🔑 (empty.addKey nie zawiera już prefiksu 🔑)", () => {
    expect(t("empty.addKey", "pl")).not.toContain("🔑");
    expect(t("empty.addKey", "en")).not.toContain("🔑");
    expect(t("empty.startColab", "pl")).toMatch(/Colab/);
    expect(t("empty.startColab", "en")).toMatch(/Colab/);
    expect(t("empty.starter.galaxy", "pl")).toMatch(/Galaktykę 3D/);
    expect(t("empty.starter.galaxy", "en")).toMatch(/3D Neural Galaxy/);
  });

  it("Galaktyka 3D jest zarejestrowana w centerModel (bez duplikatów, 6 celów bez zmian) i w navIntent", () => {
    expect(CENTER_GOALS.map((g) => g.label)).toEqual(["Dziś", "Klienci", "Praca", "Marketing", "Finanse", "JARVIS"]);
    expect(duplicateCenterIds()).toEqual([]);
    expect(allCenterIds()).toContain("galaxy");
    expect(resolveScreen("otwórz galaktykę 3D")?.id).toBe("galaxy");
  });

  it("healthCheck nie wyświetla alarmującego warn dla wyłączonego słowa-klucza na desktopie", () => {
    const prevWake = store.settings.wakeWord;
    const prevBg = store.settings.backgroundWake;
    store.setSettings({ wakeWord: false, backgroundWake: false });
    const wakeItem = featureChecks().find((i) => i.id === "wake");
    expect(wakeItem?.status).toBe("info");
    store.setSettings({ wakeWord: prevWake, backgroundWake: prevBg });
  });

  it("wszystkie nowe pliki Horizon OS są zgodne z Chrome 79 / S9 (brak lookbehind, \\p{...} i CSS :has/:where)", () => {
    const files = [
      "src/lib/neuralGalaxy.ts",
      "src/components/NeuralGalaxy.tsx",
      "src/components/CommandRail.tsx",
      "src/components/SplitWorkspace.tsx",
    ];
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      expect(src).not.toMatch(/\(\?<[=!]/);
      expect(src).not.toMatch(/\\p\{/);
    }
    const css = readFileSync("src/styles/index.css", "utf8");
    const horizonBlock = css
      .slice(css.indexOf(".topbar-desktop-only"))
      .replace(/\/\*[\s\S]*?\*\//g, "");
    expect(horizonBlock.length).toBeGreaterThan(200);
    expect(horizonBlock).not.toMatch(/:has\(|:where\(/);
  });
});
