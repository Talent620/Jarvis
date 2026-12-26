/**
 * Wspólne typy, stałe i mapowania statusów dla JARVIS Forge — Sovereign Matrix Workbench.
 * 100% ES2019 safe.
 */
import type { ForgeHarnessId, ForgeHarnessMode, RepoPrivacyPolicy } from "../../lib/forgeClient";

export type ForgeNavSection =
  | "overview"
  | "backlog"
  | "projects"
  | "missions"
  | "fleet"
  | "review"
  | "evidence"
  | "evolution"
  | "providers";

export type ForgeWorkspacePreset = "focus" | "engineering" | "monitoring";
export type ForgeUiScale = "100" | "110" | "125";
export type ForgeInspectorMode = "mission" | "agent" | "file" | "trace" | "provider" | "memory";
export type ForgeDockTab = "terminal" | "tests" | "logs" | "trace" | "json" | "diagnostics";

export interface ForgeNotificationItem {
  id: string;
  severity: "info" | "ok" | "warn" | "error";
  title: string;
  detail: string;
  at: string;
}

export interface ForgeConfirmRequest {
  id: string;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
}

export type CanonicalMissionStatus =
  | "QUEUED"
  | "RUNNING"
  | "WAITING FOR APPROVAL"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export function normalizeMissionStatus(rawStatus?: string): {
  code: CanonicalMissionStatus;
  labelPl: string;
  badgeClass: string;
} {
  const s = String(rawStatus || "").toLowerCase();
  if (s === "queued") {
    return { code: "QUEUED", labelPl: "W kolejce", badgeClass: "fmf-badge is-cyan" };
  }
  if (
    s === "scouting" ||
    s === "planning" ||
    s === "executing" ||
    s === "verifying" ||
    s === "debugging" ||
    s === "reviewing"
  ) {
    return { code: "RUNNING", labelPl: "W toku", badgeClass: "fmf-badge is-warn" };
  }
  if (s === "waiting_approval") {
    return { code: "WAITING FOR APPROVAL", labelPl: "Czeka na zgodę", badgeClass: "fmf-badge is-warn" };
  }
  if (s === "completed") {
    return { code: "COMPLETED", labelPl: "Ukończono", badgeClass: "fmf-badge is-ok" };
  }
  if (s === "paused" || s === "cancelled") {
    return { code: "CANCELLED", labelPl: s === "paused" ? "Wstrzymano" : "Anulowano", badgeClass: "fmf-badge is-cyan" };
  }
  return { code: "FAILED", labelPl: s === "blocked" ? "Zablokowano" : "Błąd", badgeClass: "fmf-badge is-danger" };
}

export const PHASE_LABEL: Record<string, string> = {
  queued: "W kolejce",
  scouting: "Analiza repozytorium",
  planning: "Planowanie etapów",
  executing: "Pisanie kodu",
  verifying: "Uruchamianie testów",
  debugging: "Naprawa błędów i zmiana strategii",
  reviewing: "Niezależna recenzja kodu",
  waiting_approval: "Wymagana Twoja decyzja",
  completed: "Zakończono sukcesem (PASS)",
  paused: "Wstrzymano (zapisany checkpoint)",
  blocked: "Zablokowano (BLOCKED)",
  failed: "Błąd wykonania (FAIL)",
};

export const TIER_LABEL: Record<string, string> = {
  local_free: "Tier 1 · Lokalny (0 USD)",
  api_free: "Tier 2 · Darmowe API (0 USD)",
  promo_credits: "Tier 3 · Kredyty promocyjne (limit)",
};

export const TEAM_LABEL: Record<string, string> = {
  lean_2_agent: "Lekki zespół (2–3 role)",
  disciplined_4_role: "Zespół 4-rolny (Plan → Kod → Test → Recenzja)",
  specialist_squad: "Zespół specjalistyczny (z eskalacją)",
  competitive_dual_worktree: "Tryb konkurencyjny (2 worktree)",
};

export const DIFFICULTY_LABEL: Record<string, string> = {
  simple: "Proste",
  medium: "Średnie",
  hard: "Trudne",
};

export const STEP_ICON: Record<string, string> = {
  pending: "○",
  active: "⏳",
  done: "✅",
  failed: "⚠",
};

export const LADDER_STAGES = [
  { id: "zakres", label: "Zakres", filterStep: "" },
  { id: "worktree", label: "Worktree", filterStep: "worktree" },
  { id: "diff", label: "Diff", filterStep: "diff" },
  { id: "typecheck", label: "Typecheck", filterStep: "typecheck" },
  { id: "testy", label: "Testy", filterStep: "test" },
  { id: "werdykt", label: "Werdykt", filterStep: "verify" },
] as const;

export const EXAMPLES = [
  "Napraw wykryte błędy w testach i dodaj brakujący test regresyjny",
  "Dodaj walidację danych wejściowych w module API i sprawdź testami",
  "Zbuduj nowy moduł pomocniczy z kompletem testów jednostkowych",
];

export const PROVIDER_STATUS_PL: Record<string, string> = {
  ready: "Gotowy (0 PLN)",
  offline: "Wyłączony",
  untested: "Brak modeli",
  not_configured: "Niepodłączony",
  auth_error: "Błąd klucza",
  billing_quarantine: "Brak środków",
  blocked_by_policy: "Zablokowany",
  blocked_by_privacy: "Tylko lokalnie",
  disabled: "Wyłączony",
  retired: "Wycofany (07.2026)",
  cooldown: "Chwilowy limit (429)",
};

export const PRIVACY_POLICY_PL: Record<RepoPrivacyPolicy, string> = {
  eea_safe_free: "EOG Safe Free (domyślny)",
  public_sandbox: "Public Sandbox (pełna darmowa pula)",
  private_client_repo: "Private Client Repo (tylko lokalna Ollama)",
};

export const DAEMON_STATUS_PL: Record<string, string> = {
  QUEUED: "QUEUED · W kolejce",
  RUNNING: "RUNNING · W worktree",
  READY_TO_APPLY: "Gotowe do zastosowania",
  NO_CHANGES: "Bez zmian",
  QUARANTINED_SAFE: "Kwarantanna (wykryto błąd)",
  APPLIED: "Zastosowane",
  DISCARDED: "Odrzucone",
  FAILED: "FAILED · Zabezpieczono repo",
};

export interface EngineCardDef {
  id: ForgeHarnessId;
  icon: string;
  name: string;
  desc: string;
  cost: string;
  proto: string;
  defaultMode: ForgeHarnessMode;
  ultra?: boolean;
}

export const ENGINE_CARDS: EngineCardDef[] = [
  {
    id: "forge_free_mesh",
    icon: "⚡",
    name: "Free Autopilot (0.00 PLN)",
    desc: "Główny darmowy autopilot 4-rolny (Plan → Kod → Test → Recenzja). Korzysta z NVIDIA NIM ×2, Nemotron-3 Ultra 550B i Cohere Command-A w izolowanym Git worktree.",
    cost: "0.00 PLN",
    proto: "WORKTREE",
    defaultMode: "write",
  },
  {
    id: "antigravity",
    icon: "🛸",
    name: "Antigravity CLI (agy)",
    desc: "Najmocniejszy agent z Twojego pakietu Google AI Ultra (Gemini 4 Neon / Hydrogen / Orchestrator) — idealny do trudnej architektury i dużych zmian.",
    cost: "ULTRA",
    proto: "ACP+JSONL",
    defaultMode: "read_only",
    ultra: true,
  },
  {
    id: "claude_ultra",
    icon: "👑",
    name: "Claude Opus 5.5 (Ultra)",
    desc: "Natywny Claude Opus 5.5 / Sonnet 5.5 uruchamiany z Twojej sesji Google AI Ultra — najwyższa jakość rozumowania i recenzji kodu.",
    cost: "ULTRA",
    proto: "ACP+JSONL",
    defaultMode: "read_only",
    ultra: true,
  },
  {
    id: "codex",
    icon: "🧠",
    name: "OpenAI Codex CLI",
    desc: "Agent z Twojej subskrypcji ChatGPT — świetny do trybu Code Review (codex review) i wychwytywania subtelnych błędów w diffie.",
    cost: "CHATGPT SUB",
    proto: "JSONL",
    defaultMode: "read_only",
  },
  {
    id: "gemini_cli",
    icon: "♊",
    name: "Gemini CLI / Ultra Bridge",
    desc: "Używa GEMINI_API_KEY (darmowa kwota EOG) lub automatycznie przekazuje zadanie przez mostek Google AI Ultra (`agy`).",
    cost: "0.00 PLN",
    proto: "STREAM-JSON",
    defaultMode: "read_only",
  },
  {
    id: "opencode",
    icon: "🟢",
    name: "OpenCode Free Agent",
    desc: "Szybki, w 100% darmowy agent terminalowy podpięty pod NVIDIA NIM (`qwen/qwen4-35b-a3b`). Klucz przekazywany tylko w pamięci RAM.",
    cost: "0.00 PLN",
    proto: "ACP+JSON",
    defaultMode: "read_only",
  },
  {
    id: "qwen_code",
    icon: "🐉",
    name: "Qwen Code Free (0.00 PLN)",
    desc: "Darmowy agent `@qwen-code/qwen-code` zasilany pulą NVIDIA NIM ×2 w RAM — dobry do refaktoryzacji i pisania testów.",
    cost: "0.00 PLN",
    proto: "STREAM-JSON",
    defaultMode: "read_only",
  },
  {
    id: "claude_code",
    icon: "🟣",
    name: "Claude Code (OAuth)",
    desc: "Opcjonalne bezpośrednie CLI Anthropic — sprawdza sesję OAuth i pozwala zalogować się 1 kliknięciem w przeglądarce Chrome.",
    cost: "CLAUDE OAUTH",
    proto: "STREAM-JSON",
    defaultMode: "read_only",
  },
  {
    id: "arena",
    icon: "⚔️",
    name: "Arena Multi-Agent",
    desc: "Uruchamia jednocześnie do 3 gotowych silników w bezpiecznym trybie tylko do odczytu, żebyś łatwo porównał ich pomysły.",
    cost: "PORÓWNANIE",
    proto: "PARALLEL",
    defaultMode: "read_only",
  },
];

export const FREE_CREATION_PRESETS: Array<{ label: string; engine: ForgeHarnessId; mode: ForgeHarnessMode; prompt: string }> = [
  {
    label: "✨ Stwórz moduł / komponent",
    engine: "forge_free_mesh",
    mode: "write",
    prompt: "Stwórz nowy, czysty i w pełni przetestowany moduł pomocniczy zgodny z ES2019 wraz z testami jednostkowymi.",
  },
  {
    label: "🐛 Napraw błąd + dopisz test",
    engine: "forge_free_mesh",
    mode: "write",
    prompt: "Zdiagnozuj wykryte błędy w repozytorium, napraw przyczynę źródłową i dopisz test regresyjny.",
  },
  {
    label: "🔍 Code Review zmian (Codex)",
    engine: "codex",
    mode: "review",
    prompt: "Przeprowadź rzetelny przegląd ostatnich zmian Git pod kątem błędów logicznych, bezpieczeństwa i czytelności.",
  },
  {
    label: "🧹 Zrefaktoryzuj na czysty kod",
    engine: "opencode",
    mode: "read_only",
    prompt: "Wskaż 3 najważniejsze miejsca do uproszczenia i zaproponuj konkretny, bezpieczny plan refaktoryzacji.",
  },
  {
    label: "🛡 Audyt bezpieczeństwa",
    engine: "antigravity",
    mode: "read_only",
    prompt: "Sprawdź bieżące repozytorium pod kątem wycieków sekretów, bezpiecznych środowisk podprocesów i potencjalnych podatności.",
  },
  {
    label: "⚔️ Porównaj w Arenie 3 modeli",
    engine: "arena",
    mode: "read_only",
    prompt: "Zaproponuj architekturę lekkiego modułu cache z limitem rozmiaru i TTL — porównaj podejścia i podaj wady/zalety.",
  },
];

export function isRunActive(status?: string): boolean {
  return status === "queued" || status === "scouting" || status === "planning"
    || status === "executing" || status === "verifying" || status === "debugging" || status === "reviewing";
}

export function formatDurationLimit(ms?: number): string {
  if (!ms || ms <= 0) return "domyślny";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  return `${Math.round(sec / 60)} min`;
}
