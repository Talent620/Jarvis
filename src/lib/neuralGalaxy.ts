// === JARVIS Neural Galaxy 3D — czysty silnik grafu wiedzy i projekcji 3D (ES2019 / Chrome 79 safe) ===
// Przekształca żywe dane użytkownika (pamięć, projekty, zadania, leady, finanse, encje World Model)
// w interaktywną, przestrzenną konstelację 3D. Gdy użytkownik jest nowy (brak danych), generuje
// czytelny „Blueprint Wszechświata JARVIS", żeby nawet początkujący od pierwszej sekundy widział,
// jak wszystkie moduły łączą się w jeden żywy organizm.

import type { AppData } from "../types";

export type GalaxyDomain =
  | "core"
  | "memory"
  | "projects"
  | "tasks"
  | "clients"
  | "finance"
  | "world";

export interface GalaxyDomainMeta {
  id: GalaxyDomain;
  label: string;
  color: string;
  glow: string;
  screen: string;
}

export const GALAXY_DOMAINS: Record<GalaxyDomain, GalaxyDomainMeta> = {
  core: {
    id: "core",
    label: "Rdzeń JARVIS",
    color: "#38bdf8",
    glow: "rgba(56, 189, 248, 0.34)",
    screen: "mind",
  },
  memory: {
    id: "memory",
    label: "Pamięć",
    color: "#2dd4bf",
    glow: "rgba(45, 212, 191, 0.28)",
    screen: "memory",
  },
  projects: {
    id: "projects",
    label: "Projekty",
    color: "#60a5fa",
    glow: "rgba(96, 165, 250, 0.28)",
    screen: "projects",
  },
  tasks: {
    id: "tasks",
    label: "Zadania",
    color: "#f5b942",
    glow: "rgba(245, 185, 66, 0.30)",
    screen: "tasks",
  },
  clients: {
    id: "clients",
    label: "Klienci",
    color: "#34d399",
    glow: "rgba(52, 211, 153, 0.28)",
    screen: "sales",
  },
  finance: {
    id: "finance",
    label: "Finanse",
    color: "#fb923c",
    glow: "rgba(251, 146, 60, 0.28)",
    screen: "finance",
  },
  world: {
    id: "world",
    label: "Świat & Wiedza",
    color: "#cbd5e1",
    glow: "rgba(203, 213, 225, 0.22)",
    screen: "mind",
  },
};

export interface GalaxyNode {
  id: string;
  domain: GalaxyDomain;
  title: string;
  subtitle: string;
  detail: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  priority: "normal" | "high" | "urgent";
  targetScreen: string;
  askPrompt: string;
  isBlueprint?: boolean;
}

export interface GalaxyEdge {
  from: string;
  to: string;
  weight: number;
  kind: "orbital" | "project" | "relation" | "semantic";
  label?: string;
}

export interface GalaxyGraph {
  nodes: GalaxyNode[];
  edges: GalaxyEdge[];
  isBlueprint: boolean;
  stats: {
    totalNodes: number;
    totalEdges: number;
    byDomain: Record<GalaxyDomain, number>;
  };
}

export interface GalaxyCamera {
  yaw: number;
  pitch: number;
  zoom: number;
  width: number;
  height: number;
}

export interface ProjectedGalaxyNode {
  node: GalaxyNode;
  screenX: number;
  screenY: number;
  zDepth: number;
  scale: number;
  alpha: number;
  hitRadius: number;
}

// Kątowe sektory na sferze (deterministyczne klastry domenowe, bez nakładania).
const DOMAIN_ANCHOR: Record<GalaxyDomain, { theta: number; phi: number; shell: number }> = {
  core: { theta: 0, phi: 0, shell: 0 },
  tasks: { theta: 0.2, phi: 0.35, shell: 0.68 },
  projects: { theta: 1.35, phi: 0.25, shell: 0.78 },
  clients: { theta: 2.55, phi: -0.18, shell: 0.84 },
  finance: { theta: 3.65, phi: -0.32, shell: 0.86 },
  memory: { theta: 4.75, phi: 0.28, shell: 0.76 },
  world: { theta: 5.55, phi: -0.22, shell: 0.92 },
};

const GOLDEN_ANGLE = 2.399963229728653;

function normalizeText(s: string): string {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l");
}

function truncate(s: string, max: number): string {
  const clean = (s || "").replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(1, max - 1))}…`;
}

function extractKeywords(s: string): string[] {
  const clean = normalizeText(s);
  const parts = clean.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
  const out: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < parts.length; i++) {
    const w = parts[i];
    if (!seen.has(w)) {
      seen.add(w);
      out.push(w);
    }
    if (out.length >= 8) break;
  }
  return out;
}

function clusterPosition(domain: GalaxyDomain, idx: number, total: number): { x: number; y: number; z: number } {
  if (domain === "core") return { x: 0, y: 0, z: 0 };
  const anchor = DOMAIN_ANCHOR[domain];
  const spread = Math.min(0.42, 0.16 + Math.sqrt(Math.max(1, total)) * 0.055);
  const a = idx * GOLDEN_ANGLE;
  const rLocal = spread * Math.sqrt((idx + 0.5) / Math.max(1, total));
  const theta = anchor.theta + Math.cos(a) * rLocal * 1.45;
  const phi = Math.max(-1.15, Math.min(1.15, anchor.phi + Math.sin(a) * rLocal * 1.15));
  const shell = anchor.shell + ((idx % 3) - 1) * 0.075;
  const cosPhi = Math.cos(phi);
  return {
    x: Number((shell * cosPhi * Math.cos(theta)).toFixed(4)),
    y: Number((shell * Math.sin(phi)).toFixed(4)),
    z: Number((shell * cosPhi * Math.sin(theta)).toFixed(4)),
  };
}

function buildStarterBlueprint(): { nodes: GalaxyNode[]; edges: GalaxyEdge[] } {
  const specs: Array<{
    id: string;
    domain: GalaxyDomain;
    title: string;
    subtitle: string;
    detail: string;
    targetScreen: string;
    askPrompt: string;
    priority: "normal" | "high" | "urgent";
    radius: number;
  }> = [
    {
      id: "core",
      domain: "core",
      title: "JARVIS Horizon Core",
      subtitle: "Centrum Twojego osobistego systemu AI",
      detail: "Wszystkie zadania, projekty, pamięć, klienci i finanse tworzą jedną mapę 3D. Kliknij dowolny węzeł, aby zapytać JARVIS-a albo przejść prosto do modułu.",
      targetScreen: "mind",
      askPrompt: "Zrób krótką odprawę na start i pomóż mi ułożyć plan na dziś.",
      priority: "high",
      radius: 15,
    },
    {
      id: "bp-tasks",
      domain: "tasks",
      title: "Plan Dnia & Zadania",
      subtitle: "Priorytety GTD + Tryb Flow",
      detail: "Dodawaj zadania głosem lub w panelu obok czatu. Pilne terminy będą pulsować złotym światłem w Galaktyce.",
      targetScreen: "tasks",
      askPrompt: "Pomóż mi zaplanować 3 najważniejsze zadania na dziś i dodać je do listy.",
      priority: "high",
      radius: 10,
    },
    {
      id: "bp-projects",
      domain: "projects",
      title: "Projekty & Jarvis Forge",
      subtitle: "Dokumenty, kod i kreator stron",
      detail: "Każdy projekt zbiera instrukcje, pliki i zadania w jedną orbitę roboczą.",
      targetScreen: "projects",
      askPrompt: "Pomóż mi założyć mój pierwszy projekt w JARVIS-ie i rozbić go na kroki.",
      priority: "normal",
      radius: 10,
    },
    {
      id: "bp-clients",
      domain: "clients",
      title: "Klienci & CRM",
      subtitle: "Leady, oferty i follow-upy",
      detail: "Pulpit Sprzedaży pilnuje rozmów z klientami, ocen ICP i terminów ponagleń.",
      targetScreen: "sales",
      askPrompt: "Pokaż jak najlepiej zacząć pozyskiwać klientów z pomocą Pulpitu Sprzedaży.",
      priority: "normal",
      radius: 9.5,
    },
    {
      id: "bp-finance",
      domain: "finance",
      title: "Finanse & Marża",
      subtitle: "Przychód, koszty i cash flow",
      detail: "Śledź zyskowność zleceń i budżet projektów w jednym widoku.",
      targetScreen: "finance",
      askPrompt: "Pomóż mi szybko policzyć marżę i opłacalność mojego głównego zlecenia.",
      priority: "normal",
      radius: 9.5,
    },
    {
      id: "bp-memory",
      domain: "memory",
      title: "Pamięć Długoterminowa",
      subtitle: "JARVIS pamięta Twoje preferencje",
      detail: "Zapisuj fakty, decyzje i styl pracy — JARVIS wykorzysta je automatycznie w kolejnych rozmowach i na żywo.",
      targetScreen: "memory",
      askPrompt: "Zadaj mi 3 krótkie pytania, żebym mógł zapisać swój profil w pamięci JARVIS-a.",
      priority: "normal",
      radius: 10,
    },
    {
      id: "bp-world",
      domain: "world",
      title: "Kreator Stron & AI Studio",
      subtitle: "Witryny WWW, grafika i głos Live 3.0",
      detail: "Twórz gotowe strony WWW w Site OS, generuj obrazy na GPU i rozmawiaj bez cenzury na Google Colab lub Modal.",
      targetScreen: "web",
      askPrompt: "Zaprojektuj koncepcję nowoczesnej strony WWW dla mojej marki.",
      priority: "normal",
      radius: 9.5,
    },
  ];

  const nodes: GalaxyNode[] = specs.map((sp, i) => {
    if (sp.domain === "core") {
      return {
        id: sp.id,
        domain: sp.domain,
        title: sp.title,
        subtitle: sp.subtitle,
        detail: sp.detail,
        x: 0,
        y: 0,
        z: 0,
        radius: sp.radius,
        priority: sp.priority,
        targetScreen: sp.targetScreen,
        askPrompt: sp.askPrompt,
        isBlueprint: true,
      };
    }
    const idx = i - 1;
    const angle = idx * ((Math.PI * 2) / 6) + 0.35;
    const elev = idx % 2 === 0 ? 0.34 : -0.34;
    const r = 0.96;
    return {
      id: sp.id,
      domain: sp.domain,
      title: sp.title,
      subtitle: sp.subtitle,
      detail: sp.detail,
      x: Number((r * Math.cos(angle)).toFixed(4)),
      y: Number(elev.toFixed(4)),
      z: Number((r * Math.sin(angle)).toFixed(4)),
      radius: sp.radius,
      priority: sp.priority,
      targetScreen: sp.targetScreen,
      askPrompt: sp.askPrompt,
      isBlueprint: true,
    };
  });

  const edges: GalaxyEdge[] = [
    { from: "core", to: "bp-tasks", weight: 1, kind: "orbital" },
    { from: "core", to: "bp-projects", weight: 1, kind: "orbital" },
    { from: "core", to: "bp-clients", weight: 1, kind: "orbital" },
    { from: "core", to: "bp-finance", weight: 1, kind: "orbital" },
    { from: "core", to: "bp-memory", weight: 1, kind: "orbital" },
    { from: "core", to: "bp-world", weight: 1, kind: "orbital" },
    { from: "bp-projects", to: "bp-tasks", weight: 0.7, kind: "project", label: "realizacja" },
    { from: "bp-clients", to: "bp-finance", weight: 0.7, kind: "relation", label: "przychód" },
    { from: "bp-projects", to: "bp-world", weight: 0.6, kind: "semantic", label: "publikacja" },
    { from: "bp-memory", to: "bp-tasks", weight: 0.55, kind: "semantic", label: "kontekst" },
  ];

  return { nodes, edges };
}

/**
 * Pure: buduje kompletny graf 3D z żywych danych użytkownika (AppData).
 * Limitowane bezpiecznie do maks. ~65 węzłów dla płynnych 60 FPS na każdym urządzeniu (także S9).
 */
export function buildGalaxyGraph(data: AppData, now = Date.now()): GalaxyGraph {
  const openTasks = (data.tasks || []).filter((t) => !t.done).slice(0, 14);
  const projects = (data.projects || []).slice(0, 10);
  const leads = (data.leads || []).filter((l) => l.status !== "lost").slice(0, 12);
  const finances = (data.financeProjects || []).filter((f) => f.status !== "anulowane").slice(0, 10);
  const memories = (data.memory || []).filter((m) => !m.invalid_at).slice(0, 12);
  const notes = (data.notes || []).slice(0, 6);
  const worldEntities = (data.world?.entities || []).slice(0, 10);
  const worldRelations = data.world?.relations || [];

  const realCount =
    openTasks.length +
    projects.length +
    leads.length +
    finances.length +
    memories.length +
    notes.length +
    worldEntities.length;

  const byDomain: Record<GalaxyDomain, number> = {
    core: 1,
    memory: 0,
    projects: 0,
    tasks: 0,
    clients: 0,
    finance: 0,
    world: 0,
  };

  if (realCount === 0) {
    const bp = buildStarterBlueprint();
    for (let i = 0; i < bp.nodes.length; i++) {
      const d = bp.nodes[i].domain;
      if (d !== "core") byDomain[d] += 1;
    }
    return {
      nodes: bp.nodes,
      edges: bp.edges,
      isBlueprint: true,
      stats: {
        totalNodes: bp.nodes.length,
        totalEdges: bp.edges.length,
        byDomain,
      },
    };
  }

  const nodes: GalaxyNode[] = [
    {
      id: "core",
      domain: "core",
      title: "Rdzeń JARVIS",
      subtitle: `${realCount} aktywnych elementów w Twoim systemie`,
      detail: `Połączona mapa: ${openTasks.length} zadań, ${projects.length} projektów, ${leads.length} klientów, ${finances.length} pozycji finansowych i ${memories.length} faktów pamięci.`,
      x: 0,
      y: 0,
      z: 0,
      radius: 15,
      priority: "high",
      targetScreen: "mind",
      askPrompt: "Zrób strategiczny przegląd mojego obecnego stanu: najważniejsze zadania, projekty i klienci.",
    },
  ];
  const edges: GalaxyEdge[] = [];
  const edgeKeys = new Set<string>();
  const addEdge = (from: string, to: string, weight: number, kind: GalaxyEdge["kind"], label?: string) => {
    if (from === to) return;
    const k = from < to ? `${from}|${to}` : `${to}|${from}`;
    if (edgeKeys.has(k)) return;
    edgeKeys.add(k);
    edges.push({ from, to, weight, kind, label });
  };

  const todayIso = new Date(now).toISOString().slice(0, 10);

  // 1) Zadania
  openTasks.forEach((task, idx) => {
    const pos = clusterPosition("tasks", idx, openTasks.length);
    const overdue = Boolean(task.due && task.due.slice(0, 10) < todayIso);
    const dueToday = Boolean(task.due && task.due.slice(0, 10) === todayIso);
    const priority: GalaxyNode["priority"] = overdue ? "urgent" : task.priority || dueToday ? "high" : "normal";
    const id = `task:${task.id}`;
    nodes.push({
      id,
      domain: "tasks",
      title: truncate(task.title, 34),
      subtitle: overdue
        ? `Zaległe (${task.due?.slice(0, 10)})`
        : dueToday
          ? "Termin: dziś"
          : task.due
            ? `Termin: ${task.due.slice(0, 10)}`
            : task.priority
              ? "Priorytet"
              : "Zadanie otwarte",
      detail: task.notes ? truncate(task.notes, 180) : `Zadanie: ${task.title}${task.owner ? ` · Odpowiada: ${task.owner}` : ""}`,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      radius: priority === "urgent" ? 10.5 : priority === "high" ? 9 : 7.5,
      priority,
      targetScreen: "tasks",
      askPrompt: `Pomóż mi szybko i konkretnie wykonać zadanie: „${task.title}”.`,
    });
    byDomain.tasks += 1;
    addEdge("core", id, priority === "urgent" ? 0.95 : 0.65, "orbital");
    if (task.projectId) {
      addEdge(`proj:${task.projectId}`, id, 0.9, "project", "zadanie");
    }
  });

  // 2) Projekty
  const projIdSet = new Set<string>();
  projects.forEach((proj, idx) => {
    const pos = clusterPosition("projects", idx, projects.length);
    const id = `proj:${proj.id}`;
    projIdSet.add(id);
    nodes.push({
      id,
      domain: "projects",
      title: truncate(proj.name, 34),
      subtitle: "Aktywny projekt",
      detail: proj.instructions ? truncate(proj.instructions, 180) : "Projekt bez instrukcji — dodaj kontekst, aby JARVIS pracował precyzyjniej.",
      x: pos.x,
      y: pos.y,
      z: pos.z,
      radius: 10,
      priority: "high",
      targetScreen: "projects",
      askPrompt: `Przeanalizuj projekt „${proj.name}” i zaproponuj 3 kolejne kroki o największym wpływie.`,
    });
    byDomain.projects += 1;
    addEdge("core", id, 0.85, "orbital");
  });

  // 3) Klienci / Leady
  const leadIdSet = new Set<string>();
  leads.forEach((lead, idx) => {
    const pos = clusterPosition("clients", idx, leads.length);
    const id = `lead:${lead.id}`;
    leadIdSet.add(id);
    const score = lead.intel?.score;
    const priority: GalaxyNode["priority"] =
      lead.status === "offer" || (score != null && score >= 75) ? "high" : "normal";
    nodes.push({
      id,
      domain: "clients",
      title: truncate(lead.company, 34),
      subtitle: `${lead.status.toUpperCase()}${score != null ? ` · ICP ${score}/100` : ""}${lead.value ? ` · ${lead.value} zł` : ""}`,
      detail: lead.note || lead.intel?.analysis
        ? truncate(lead.note || lead.intel?.analysis || "", 180)
        : `Klient ${lead.company}${lead.location ? ` (${lead.location})` : ""}${lead.niche ? ` · ${lead.niche}` : ""}`,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      radius: priority === "high" ? 9.5 : 8,
      priority,
      targetScreen: "sales",
      askPrompt: `Przygotuj najlepszy następny ruch sprzedażowy i krótki follow-up dla klienta „${lead.company}”.`,
    });
    byDomain.clients += 1;
    addEdge("core", id, 0.72, "orbital");
  });

  // 4) Finanse
  finances.forEach((fin, idx) => {
    const pos = clusterPosition("finance", idx, finances.length);
    const id = `fin:${fin.id}`;
    const margin = fin.amount - (fin.cost || 0);
    const urgent = fin.status === "oczekuje_platnosci";
    nodes.push({
      id,
      domain: "finance",
      title: truncate(fin.name, 34),
      subtitle: `${fin.amount.toLocaleString("pl-PL")} zł · ${fin.status.replace(/_/g, " ")}`,
      detail: `Przychód netto: ${fin.amount} zł${fin.cost ? ` · Koszt: ${fin.cost} zł · Zysk: ${margin} zł` : ""}${fin.client ? ` · Klient: ${fin.client}` : ""}`,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      radius: urgent ? 10 : 8.5,
      priority: urgent ? "urgent" : "normal",
      targetScreen: "finance",
      askPrompt: `Przeanalizuj zlecenie finansowe „${fin.name}” (${fin.amount} zł) i oceń marżę oraz ryzyka.`,
    });
    byDomain.finance += 1;
    addEdge("core", id, 0.7, "orbital");
    if (fin.leadId && leadIdSet.has(`lead:${fin.leadId}`)) {
      addEdge(`lead:${fin.leadId}`, id, 0.9, "relation", "zlecenie");
    }
  });

  // 5) Pamięć + Notatki
  const memTotal = memories.length + notes.length;
  memories.forEach((mem, idx) => {
    const pos = clusterPosition("memory", idx, memTotal);
    const id = `mem:${mem.id}`;
    nodes.push({
      id,
      domain: "memory",
      title: truncate(mem.key, 32),
      subtitle: mem.pinned ? "Przypięty fakt" : "Pamięć długoterminowa",
      detail: truncate(mem.value, 180),
      x: pos.x,
      y: pos.y,
      z: pos.z,
      radius: mem.pinned ? 9.5 : 7.2,
      priority: mem.pinned ? "high" : "normal",
      targetScreen: "memory",
      askPrompt: `Wykorzystaj zapamiętany fakt „${mem.key}: ${truncate(mem.value, 90)}” i powiedz, jak to teraz najlepiej użyć.`,
    });
    byDomain.memory += 1;
    addEdge("core", id, mem.pinned ? 0.85 : 0.55, "orbital");
    if (mem.projectId && projIdSet.has(`proj:${mem.projectId}`)) {
      addEdge(`proj:${mem.projectId}`, id, 0.8, "project", "kontekst");
    }
  });

  notes.forEach((note, idx) => {
    const pos = clusterPosition("memory", memories.length + idx, memTotal);
    const id = `note:${note.id}`;
    nodes.push({
      id,
      domain: "memory",
      title: truncate(note.text, 32),
      subtitle: "Szybka notatka",
      detail: truncate(note.text, 180),
      x: pos.x,
      y: pos.y,
      z: pos.z,
      radius: 6.8,
      priority: "normal",
      targetScreen: "journal",
      askPrompt: `Rozwiń i zamień w konkretne kroki moją notatkę: „${truncate(note.text, 120)}”.`,
    });
    byDomain.memory += 1;
    addEdge("core", id, 0.45, "orbital");
  });

  // 6) Encje World Model
  const entityIdMap = new Map<string, string>();
  worldEntities.forEach((ent, idx) => {
    const pos = clusterPosition("world", idx, worldEntities.length);
    const id = `ent:${ent.id}`;
    entityIdMap.set(ent.id, id);
    const attrSummary = ent.attrs
      ? Object.entries(ent.attrs)
          .slice(0, 3)
          .map(([k, v]) => `${k}: ${v}`)
          .join(" · ")
      : "";
    nodes.push({
      id,
      domain: "world",
      title: truncate(ent.name, 32),
      subtitle: `Encja: ${ent.kind}${ent.mentions > 1 ? ` · ${ent.mentions}×` : ""}`,
      detail: attrSummary ? truncate(attrSummary, 180) : `Powiązany obiekt świata (${ent.kind}): ${ent.name}`,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      radius: 7.5,
      priority: "normal",
      targetScreen: "mind",
      askPrompt: `Przypomnij wszystko, co wiesz o „${ent.name}” i wskaż powiązania z moimi celami.`,
    });
    byDomain.world += 1;
    addEdge("core", id, 0.5, "orbital");
  });

  // Relacje World Model
  worldRelations.forEach((rel) => {
    const from = entityIdMap.get(rel.from);
    const to = entityIdMap.get(rel.to);
    if (from && to) addEdge(from, to, 0.8, "relation", rel.type);
  });

  // Filtruj krawędzie do istniejących węzłów (gdy zadanie wskazuje usunięty projekt)
  const validIds = new Set(nodes.map((n) => n.id));
  const cleanEdges = edges.filter((e) => validIds.has(e.from) && validIds.has(e.to));

  // Lekkie powiązania semantyczne między różnymi domenami (wspólne słowo kluczowe >= 4 znaki)
  const kwByNode = new Map<string, string[]>();
  for (let i = 1; i < nodes.length; i++) {
    kwByNode.set(nodes[i].id, extractKeywords(`${nodes[i].title} ${nodes[i].detail}`));
  }
  let semanticAdded = 0;
  for (let i = 1; i < nodes.length && semanticAdded < 18; i++) {
    const a = nodes[i];
    const kwA = kwByNode.get(a.id) || [];
    if (!kwA.length) continue;
    for (let j = i + 1; j < nodes.length && semanticAdded < 18; j++) {
      const b = nodes[j];
      if (a.domain === b.domain) continue;
      const kwB = kwByNode.get(b.id) || [];
      const shared = kwA.find((w) => kwB.indexOf(w) >= 0);
      if (shared) {
        const k = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        if (!edgeKeys.has(k)) {
          edgeKeys.add(k);
          cleanEdges.push({ from: a.id, to: b.id, weight: 0.48, kind: "semantic", label: shared });
          semanticAdded += 1;
        }
      }
    }
  }

  return {
    nodes,
    edges: cleanEdges,
    isBlueprint: false,
    stats: {
      totalNodes: nodes.length,
      totalEdges: cleanEdges.length,
      byDomain,
    },
  };
}

/** Pure: projekcja 3D → 2D z obrotem (yaw, pitch) i kamerą perspektywiczną. */
export function projectNode3D(node: GalaxyNode, cam: GalaxyCamera): ProjectedGalaxyNode {
  const cosY = Math.cos(cam.yaw);
  const sinY = Math.sin(cam.yaw);
  const cosP = Math.cos(cam.pitch);
  const sinP = Math.sin(cam.pitch);

  // Obrót wokół osi Y (poziomy)
  const x1 = node.x * cosY - node.z * sinY;
  const z1 = node.x * sinY + node.z * cosY;

  // Obrót wokół osi X (pionowy)
  const y2 = node.y * cosP - z1 * sinP;
  const z2 = node.y * sinP + z1 * cosP;

  const focal = 3.1;
  const perspective = focal / Math.max(0.65, focal - z2);
  const baseRadius = Math.min(cam.width, cam.height) * 0.37 * cam.zoom;

  const screenX = cam.width * 0.5 + x1 * baseRadius * perspective;
  const screenY = cam.height * 0.5 - y2 * baseRadius * perspective;
  const scale = Math.max(0.45, Math.min(2.1, perspective * Math.sqrt(Math.max(0.4, cam.zoom))));
  const alpha = Math.max(0.28, Math.min(1, 0.58 + (z2 + 1) * 0.24));
  const hitRadius = Math.max(12, node.radius * scale + 5);

  return {
    node,
    screenX,
    screenY,
    zDepth: z2,
    scale,
    alpha,
    hitRadius,
  };
}

/** Pure: filtrowanie grafu po domenie i frazie (ignoruje polskie znaki). Core zawsze zachowany dla orientacji. */
export function filterGalaxyGraph(
  graph: GalaxyGraph,
  opts: { domain?: GalaxyDomain | "all"; query?: string },
): { nodes: GalaxyNode[]; edges: GalaxyEdge[] } {
  const dom = opts.domain || "all";
  const q = normalizeText((opts.query || "").trim());

  const keptNodes = graph.nodes.filter((n) => {
    if (n.domain === "core") return !q || normalizeText(`${n.title} ${n.subtitle} ${n.detail}`).includes(q);
    if (dom !== "all" && n.domain !== dom) return false;
    if (q) {
      const hay = normalizeText(`${n.title} ${n.subtitle} ${n.detail} ${GALAXY_DOMAINS[n.domain].label}`);
      return hay.includes(q);
    }
    return true;
  });

  // Jeśli nic nie pasuje przy wyszukiwaniu, zwróć pustą listę (UI pokaże komunikat)
  const keptIds = new Set(keptNodes.map((n) => n.id));
  const keptEdges = graph.edges.filter((e) => keptIds.has(e.from) && keptIds.has(e.to));
  return { nodes: keptNodes, edges: keptEdges };
}

/** Pure: wykrywa najbliższy (najbardziej wysunięty w osi Z) węzeł pod kursorem/palcem. */
export function hitTestGalaxyNode(
  projected: ProjectedGalaxyNode[],
  x: number,
  y: number,
): ProjectedGalaxyNode | null {
  let winner: ProjectedGalaxyNode | null = null;
  for (let i = 0; i < projected.length; i++) {
    const p = projected[i];
    const dx = x - p.screenX;
    const dy = y - p.screenY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist <= p.hitRadius) {
      if (!winner || p.zDepth > winner.zDepth) {
        winner = p;
      }
    }
  }
  return winner;
}
