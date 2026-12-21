/**
 * JARVIS Tri-Hemisphere OS 2.0 — Silnik Zaufania Epistemicznego (Trust Engine) i Shadow Proof.
 *
 * - Śledzi wiedzę negatywną (`NegativeKnowledgeStore`) z twardą blokadą pętli tej samej hipotezy
 *   po 2 nieudanych próbach (`same_hypothesis_max_attempts = 2`).
 * - Egzekwuje bezpieczne sondy bez skutków ubocznych (`ShadowProofRunner`, maks. 2 równolegle).
 * - Buduje czysty `TaskContract` dla Krytyka (ZERO historii czatu, pełna redakcja sekretów).
 * - Prowadzi turniej `runDeepTournament` (Architekt vs Krytyk z innej rodziny modeli + Sędzia Dowodowy)
 *   z niepodważalną zasadą `ground_truth_wins: true`.
 * - Publikuje stany epistemiczne (`emerald` / `crimson` / `amber`) do AETHER HUD (Node + przeglądarka).
 *
 * 100% ES2019.
 */

import { redactSecretsBeforeCloud, TRI_HEMISPHERE_CONFIG } from "../triHemisphereRouter";

/** Stan epistemiczny twierdzenia lub planu. */
export type EpistemicState = "verified" | "falsified" | "unverified";

/** Kolor sygnalizacji epistemicznej dla interfejsu AETHER HUD. */
export type EpistemicColor = "emerald" | "crimson" | "amber";

/** Dozwolone tryby izolacji sondy Shadow Proof. */
export type ProbeMode = "read_only" | "git_worktree" | "dry_run";

/** Mapowanie stanów epistemicznych na barwy AETHER HUD. */
export const EPISTEMIC_COLORS: Record<EpistemicState, EpistemicColor> = {
  verified: "emerald",
  falsified: "crimson",
  unverified: "amber",
};

/** Migawka stanu epistemicznego publikowana do AETHER HUD. */
export interface EpistemicHudSnapshot {
  state: EpistemicState;
  color: EpistemicColor;
  detail: string;
  updatedAt: number;
}

/** Wpis w bazie wiedzy negatywnej (udowodnione porażki hipotez w danym środowisku). */
export interface NegativeKnowledgeEntry {
  id: string;
  envFingerprint: string;
  hypothesis: string;
  hypothesisHash: string;
  action: string;
  evidence: string;
  revalidationCondition: string | null;
  attemptCount: number;
  attempt_count: number;
  createdAt: number;
  updatedAt: number;
}

/** Izolowany kontrakt zadania przekazywany Krytykowi (bez historii rozmowy i bez sekretów). */
export interface TaskContract {
  id: string;
  goal: string;
  constraints: string[];
  passCriteria: string[];
  planOrDiff: string;
  logs: string;
  negKnowledgeHits: NegativeKnowledgeEntry[];
  redactionHits: string[];
  criticReceivesTaskContractOnly: true;
  createdAt: number;
}

/** Żądanie wykonania bezpiecznej sondy weryfikacyjnej Shadow Proof. */
export interface ShadowProbeRequest {
  id?: string;
  mode: ProbeMode;
  command: string;
  envFingerprint?: string;
  hypothesis?: string;
  revalidationCondition?: string;
  timeoutMs?: number;
}

/** Wynik wykonania sondy Shadow Proof wraz z werdyktem epistemicznym. */
export interface ShadowProbeResult {
  probeId: string;
  mode: ProbeMode;
  command: string;
  allowed: boolean;
  ok: boolean;
  definitive: boolean;
  epistemicState: EpistemicState;
  epistemicColor: EpistemicColor;
  evidence: string;
  blockedReason?: string;
  negativeKnowledgeEntry: NegativeKnowledgeEntry | null;
  durationMs: number;
}

/** Odpowiedź Architekta w turnieju DEEP_TOURNAMENT. */
export interface ArchitectProposal {
  planOrDiff: string;
  hypothesis?: string;
  claimedApproved?: boolean;
  probeRequest?: ShadowProbeRequest;
  modelId?: string;
}

/** Werdykt Krytyka oceniającego wyłącznie czysty `TaskContract`. */
export interface CriticEvaluation {
  approved: boolean;
  critique: string;
  issues?: string[];
  modelId?: string;
}

/** Końcowy wynik turnieju DEEP_TOURNAMENT z priorytetem prawdy empirycznej (`ground_truth_wins`). */
export interface DeepTournamentResult {
  approved: boolean;
  epistemicState: EpistemicState;
  epistemicColor: EpistemicColor;
  groundTruthWins: true;
  ground_truth_wins: true;
  groundTruthOverrodeLlm: boolean;
  winner:
    | "shadow_proof"
    | "architect_critic_consensus_unverified"
    | "critic_rejected_unverified";
  architectModel: string;
  criticModel: string;
  differentModelFamilies: boolean;
  taskContract: TaskContract;
  contract: TaskContract;
  architectProposal: ArchitectProposal;
  criticEvaluation: CriticEvaluation;
  probeResult: ShadowProbeResult | null;
}

// --- Globalny pub/sub dla AETHER HUD (bezpieczny w Node oraz w przeglądarce) ---

type EpistemicSubscriber = (snapshot: EpistemicHudSnapshot) => void;

let currentEpistemicSnapshot: EpistemicHudSnapshot = {
  state: "unverified",
  color: EPISTEMIC_COLORS.unverified,
  detail: "Stan początkowy silnika zaufania",
  updatedAt: Date.now(),
};

const epistemicSubscribers: EpistemicSubscriber[] = [];

/** Publikuje nowy stan epistemiczny do subskrybentów AETHER HUD oraz (w przeglądarce) jako CustomEvent. */
export function publishEpistemicState(
  state: EpistemicState,
  detail?: string,
): EpistemicHudSnapshot {
  const validState: EpistemicState =
    state === "verified" || state === "falsified" || state === "unverified"
      ? state
      : "unverified";
  const snapshot: EpistemicHudSnapshot = {
    state: validState,
    color: EPISTEMIC_COLORS[validState],
    detail: detail !== undefined ? String(detail) : "",
    updatedAt: Date.now(),
  };
  currentEpistemicSnapshot = snapshot;

  const copy = epistemicSubscribers.slice();
  for (let i = 0; i < copy.length; i++) {
    try {
      copy[i](snapshot);
    } catch {
      /* Błąd pojedynczego obserwatora nie może przerwać pętli powiadomień */
    }
  }

  if (
    typeof window !== "undefined" &&
    typeof window.dispatchEvent === "function" &&
    typeof CustomEvent === "function"
  ) {
    try {
      window.dispatchEvent(new CustomEvent("jarvis:aether-epistemic", { detail: snapshot }));
    } catch {
      /* Środowisko bez pełnej obsługi DOM Events */
    }
  }

  return snapshot;
}

/** Zwraca ostatnią opublikowaną migawkę stanu epistemicznego dla AETHER HUD. */
export function getEpistemicSnapshot(): EpistemicHudSnapshot {
  return {
    state: currentEpistemicSnapshot.state,
    color: currentEpistemicSnapshot.color,
    detail: currentEpistemicSnapshot.detail,
    updatedAt: currentEpistemicSnapshot.updatedAt,
  };
}

/** Subskrybuje zmiany stanu epistemicznego; zwraca funkcję anulującą subskrypcję. */
export function subscribeEpistemicState(cb: EpistemicSubscriber): () => void {
  if (typeof cb === "function" && epistemicSubscribers.indexOf(cb) === -1) {
    epistemicSubscribers.push(cb);
  }
  return () => {
    const idx = epistemicSubscribers.indexOf(cb);
    if (idx !== -1) {
      epistemicSubscribers.splice(idx, 1);
    }
  };
}

// --- Normalizacja polskich znaków i synchroniczny hash FNV-1a 64-bit (2x32-bit) ES2019 ---

const PL_DIACRITIC_MAP: Record<string, string> = {
  "ą": "a",
  "ć": "c",
  "ę": "e",
  "ł": "l",
  "ń": "n",
  "ó": "o",
  "ś": "s",
  "ź": "z",
  "ż": "z",
};

function normalizeTextForHash(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (ch) => PL_DIACRITIC_MAP[ch] || ch)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s._/-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Oblicza deterministyczny, synchroniczny hash hipotezy (podwójny FNV-1a 32-bit -> 16 znaków hex)
 * po normalizacji małych liter, białych znaków oraz polskich znaków diakrytycznych.
 */
export function computeHypothesisHash(text: string): string {
  const norm = normalizeTextForHash(text);
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;

  for (let i = 0; i < norm.length; i++) {
    const code = norm.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code ^ ((i & 0xff) << 1);
    h2 = Math.imul(h2, 0x01000193);
  }

  const hex1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const hex2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return "hyp_" + hex1 + hex2;
}

let localIdSeq = 1;
function nextLocalId(prefix: string): string {
  const ts = Date.now().toString(36);
  const seq = (localIdSeq++).toString(36);
  return prefix + "_" + ts + "_" + seq;
}

/**
 * Magazyn wiedzy negatywnej (Negative Knowledge Store).
 * Blokuje jałowe pętle powtarzania tej samej hipotezy po 2 próbach (`maxAttempts = 2`)
 * i wymusza jawne uzasadnienie przy zmianie hipotezy w tym samym środowisku po wcześniejszej blokadzie.
 */
export class NegativeKnowledgeStore {
  readonly maxAttempts: number;
  private readonly entriesByKey: Record<string, NegativeKnowledgeEntry> = {};
  private readonly checkedAttemptsByKey: Record<string, number> = {};
  private readonly envHashesByEnv: Record<string, string[]> = {};

  constructor(opts?: { maxAttempts?: number }) {
    const cfgMax = TRI_HEMISPHERE_CONFIG.trust_engine_and_shadow_proof.same_hypothesis_max_attempts;
    this.maxAttempts =
      opts && typeof opts.maxAttempts === "number" && opts.maxAttempts > 0
        ? opts.maxAttempts
        : cfgMax || 2;
  }

  private registerEnvHash(envKey: string, hypHash: string): void {
    if (!Object.prototype.hasOwnProperty.call(this.envHashesByEnv, envKey)) {
      this.envHashesByEnv[envKey] = [];
    }
    if (this.envHashesByEnv[envKey].indexOf(hypHash) === -1) {
      this.envHashesByEnv[envKey].push(hypHash);
    }
  }

  private getEffectiveAttemptCount(compositeKey: string): number {
    const entry = this.entriesByKey[compositeKey];
    const failureCount = entry ? entry.attemptCount : 0;
    const checkedCount = this.checkedAttemptsByKey[compositeKey] || 0;
    return Math.max(failureCount, checkedCount);
  }

  private cloneEntry(entry: NegativeKnowledgeEntry): NegativeKnowledgeEntry {
    return {
      id: entry.id,
      envFingerprint: entry.envFingerprint,
      hypothesis: entry.hypothesis,
      hypothesisHash: entry.hypothesisHash,
      action: entry.action,
      evidence: entry.evidence,
      revalidationCondition: entry.revalidationCondition,
      attemptCount: entry.attemptCount,
      attempt_count: entry.attempt_count,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    };
  }

  /**
   * Zapisuje udowodnioną porażkę hipotezy w danym środowisku.
   * Dla istniejącej pary `envFingerprint + hypothesisHash` zwiększa `attempt_count`.
   */
  recordFailure(input: {
    envFingerprint: string;
    hypothesis: string;
    action: string;
    evidence: string;
    revalidationCondition?: string;
  }): NegativeKnowledgeEntry {
    const env = String(input.envFingerprint || "default").trim() || "default";
    const hyp = String(input.hypothesis || "").trim();
    const hypHash = computeHypothesisHash(hyp);
    const compositeKey = env + "::" + hypHash;
    const now = Date.now();

    this.registerEnvHash(env, hypHash);

    if (Object.prototype.hasOwnProperty.call(this.entriesByKey, compositeKey)) {
      const existing = this.entriesByKey[compositeKey];
      const nextCount = existing.attemptCount + 1;
      existing.attemptCount = nextCount;
      existing.attempt_count = nextCount;
      existing.action = String(input.action || existing.action);
      existing.evidence = String(input.evidence || existing.evidence);
      if (input.revalidationCondition !== undefined) {
        existing.revalidationCondition = input.revalidationCondition;
      }
      existing.updatedAt = now;
      return this.cloneEntry(existing);
    }

    const created: NegativeKnowledgeEntry = {
      id: nextLocalId("neg"),
      envFingerprint: env,
      hypothesis: hyp,
      hypothesisHash: hypHash,
      action: String(input.action || ""),
      evidence: String(input.evidence || ""),
      revalidationCondition:
        input.revalidationCondition !== undefined ? input.revalidationCondition : null,
      attemptCount: 1,
      attempt_count: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.entriesByKey[compositeKey] = created;
    return this.cloneEntry(created);
  }

  /**
   * Weryfikuje i rejestruje próbę użycia hipotezy przed wykonaniem akcji:
   * - próby 1..2 dla tej samej hipotezy są dozwolone,
   * - próba 3 jest blokowana (`HYPOTHESIS_LOOP_BLOCKED`, `requiresNewHypothesis: true`),
   * - nowa hipoteza w tym samym `envFingerprint` po wyczerpaniu limitu przez wcześniejszą hipotezę
   *   wymaga niepustego `justificationForNewHypothesis` (`NEW_HYPOTHESIS_JUSTIFICATION_REQUIRED`).
   */
  checkAndRecordHypothesisAttempt(input: {
    envFingerprint: string;
    hypothesis: string;
    action: string;
    justificationForNewHypothesis?: string;
  }): {
    allowed: boolean;
    attemptCount: number;
    reason: string;
    requiresNewHypothesis: boolean;
  } {
    const env = String(input.envFingerprint || "default").trim() || "default";
    const hyp = String(input.hypothesis || input.action || "").trim();
    const hypHash = computeHypothesisHash(hyp);
    const compositeKey = env + "::" + hypHash;

    const usedSoFar = this.getEffectiveAttemptCount(compositeKey);

    if (usedSoFar >= this.maxAttempts) {
      return {
        allowed: false,
        attemptCount: usedSoFar + 1,
        reason: "HYPOTHESIS_LOOP_BLOCKED",
        requiresNewHypothesis: true,
      };
    }

    if (usedSoFar === 0) {
      const siblingHashes = this.envHashesByEnv[env] || [];
      let envHasExhaustedHypothesis = false;
      for (let i = 0; i < siblingHashes.length; i++) {
        const otherHash = siblingHashes[i];
        if (otherHash === hypHash) {
          continue;
        }
        if (this.getEffectiveAttemptCount(env + "::" + otherHash) >= this.maxAttempts) {
          envHasExhaustedHypothesis = true;
          break;
        }
      }

      if (envHasExhaustedHypothesis) {
        const justification = String(input.justificationForNewHypothesis || "").trim();
        if (!justification) {
          return {
            allowed: false,
            attemptCount: 0,
            reason: "NEW_HYPOTHESIS_JUSTIFICATION_REQUIRED",
            requiresNewHypothesis: true,
          };
        }
      }
    }

    this.registerEnvHash(env, hypHash);
    const nextAttempt = usedSoFar + 1;
    this.checkedAttemptsByKey[compositeKey] = nextAttempt;

    return {
      allowed: true,
      attemptCount: nextAttempt,
      reason: "ATTEMPT_ALLOWED",
      requiresNewHypothesis: false,
    };
  }

  /** Wyszukuje wpisy wiedzy negatywnej pasujące do zapytania i opcjonalnego odcisku środowiska. */
  lookup(query: string, envFingerprint?: string): NegativeKnowledgeEntry[] {
    const envFilter = envFingerprint ? String(envFingerprint).trim() : "";
    const normQ = normalizeTextForHash(query);
    const qHash = normQ ? computeHypothesisHash(query) : "";
    const tokens = normQ ? normQ.split(" ").filter((t) => t.length >= 2) : [];

    const keys = Object.keys(this.entriesByKey);
    const scored: Array<{ entry: NegativeKnowledgeEntry; score: number }> = [];

    for (let i = 0; i < keys.length; i++) {
      const entry = this.entriesByKey[keys[i]];
      if (envFilter && entry.envFingerprint !== envFilter) {
        continue;
      }

      if (!normQ) {
        scored.push({ entry, score: 1 });
        continue;
      }

      let score = 0;
      if (entry.hypothesisHash === qHash) {
        score += 10;
      }
      const haystack = normalizeTextForHash(
        entry.hypothesis + " " + entry.action + " " + entry.evidence,
      );
      if (haystack.indexOf(normQ) !== -1) {
        score += 5;
      }
      for (let j = 0; j < tokens.length; j++) {
        if (haystack.indexOf(tokens[j]) !== -1) {
          score += 1;
        }
      }

      if (score > 0) {
        scored.push({ entry, score });
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return b.entry.updatedAt - a.entry.updatedAt;
    });

    return scored.map((s) => this.cloneEntry(s.entry));
  }

  /** Zwraca wszystkie wpisy zgromadzone w magazynie wiedzy negatywnej. */
  listAll(): NegativeKnowledgeEntry[] {
    const keys = Object.keys(this.entriesByKey);
    const all: NegativeKnowledgeEntry[] = [];
    for (let i = 0; i < keys.length; i++) {
      all.push(this.cloneEntry(this.entriesByKey[keys[i]]));
    }
    all.sort((a, b) => b.updatedAt - a.updatedAt);
    return all;
  }
}

const ALLOWED_PROBE_MODES: ProbeMode[] = ["read_only", "git_worktree", "dry_run"];

const MUTATING_COMMAND_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: "rm ", re: /(?:^|[;&|()\s])rm\s+/i },
  { label: "del ", re: /(?:^|[;&|()\s])del\s+/i },
  { label: "git checkout", re: /\bgit\s+checkout\b/i },
  { label: "git reset", re: /\bgit\s+reset\b/i },
  { label: "systemctl restart", re: /\bsystemctl\s+restart\b/i },
  { label: "apt install", re: /\bapt(?:-get)?\s+install\b/i },
  { label: "npm install", re: /\bnpm\s+install\b/i },
  { label: "chmod ", re: /(?:^|[;&|()\s])chmod\s+/i },
  { label: "mv ", re: /(?:^|[;&|()\s])mv\s+/i },
  { label: "write_file", re: /\bwrite_file\b/i },
  { label: "shell_write", re: /\bshell_write\b/i },
  { label: "file_delete", re: /\bfile_delete\b/i },
  { label: "service_restart", re: /\bservice_restart\b/i },
  { label: "package_install", re: /\bpackage_install\b/i },
];

function detectMutatingCommand(command: string): string | null {
  const raw = String(command || "");
  for (let i = 0; i < MUTATING_COMMAND_PATTERNS.length; i++) {
    const rule = MUTATING_COMMAND_PATTERNS[i];
    if (rule.re.test(raw)) {
      return rule.label;
    }
  }
  return null;
}

/**
 * Wykonawca izolowanych sond dowodowych Shadow Proof.
 * Egzekwuje limit maks. 2 równoległych sond, blokuje komendy mutujące i automatycznie
 * zasila `NegativeKnowledgeStore` przy definitywnej falsyfikacji hipotezy.
 */
export class ShadowProofRunner {
  readonly maxParallelProbes: number;
  readonly negativeKnowledgeStore: NegativeKnowledgeStore;
  private activeProbesCount = 0;
  private readonly waitQueue: Array<() => void> = [];
  private readonly rejectWhenBusy: boolean;

  constructor(opts?: {
    negativeKnowledgeStore?: NegativeKnowledgeStore;
    maxParallelProbes?: number;
    rejectWhenBusy?: boolean;
  }) {
    const cfgMax = TRI_HEMISPHERE_CONFIG.trust_engine_and_shadow_proof.max_parallel_probes;
    this.maxParallelProbes =
      opts && typeof opts.maxParallelProbes === "number" && opts.maxParallelProbes > 0
        ? opts.maxParallelProbes
        : cfgMax || 2;
    this.negativeKnowledgeStore =
      opts && opts.negativeKnowledgeStore
        ? opts.negativeKnowledgeStore
        : new NegativeKnowledgeStore();
    this.rejectWhenBusy = Boolean(opts && opts.rejectWhenBusy);
  }

  /** Bieżąca liczba aktywnie wykonywanych sond równoległych. */
  get activeCount(): number {
    return this.activeProbesCount;
  }

  private acquireSlot(): Promise<boolean> {
    if (this.activeProbesCount < this.maxParallelProbes) {
      this.activeProbesCount += 1;
      return Promise.resolve(true);
    }
    if (this.rejectWhenBusy) {
      return Promise.resolve(false);
    }
    return new Promise<boolean>((resolve) => {
      this.waitQueue.push(() => {
        this.activeProbesCount += 1;
        resolve(true);
      });
    });
  }

  private releaseSlot(): void {
    this.activeProbesCount = Math.max(0, this.activeProbesCount - 1);
    if (this.waitQueue.length > 0 && this.activeProbesCount < this.maxParallelProbes) {
      const next = this.waitQueue.shift();
      if (next) {
        next();
      }
    }
  }

  /**
   * Uruchamia sondę weryfikacyjną z gwarancją izolacji, limitem współbieżności (2)
   * i publikacją stanu epistemicznego do AETHER HUD.
   */
  async runProbe(
    req: ShadowProbeRequest,
    executor: (
      req: ShadowProbeRequest,
    ) => Promise<{ ok: boolean; evidence: string; definitive: boolean }>,
  ): Promise<ShadowProbeResult> {
    const t0 = Date.now();
    const probeId = req.id || nextLocalId("probe");
    const command = String(req.command || "");

    if (ALLOWED_PROBE_MODES.indexOf(req.mode) === -1) {
      const evidence = "Odrzucono niedozwolony tryb sondy Shadow Proof: " + String(req.mode);
      const res: ShadowProbeResult = {
        probeId,
        mode: req.mode,
        command,
        allowed: false,
        ok: false,
        definitive: false,
        epistemicState: "unverified",
        epistemicColor: EPISTEMIC_COLORS.unverified,
        evidence,
        blockedReason: "INVALID_PROBE_MODE",
        negativeKnowledgeEntry: null,
        durationMs: Math.max(0, Date.now() - t0),
      };
      publishEpistemicState(res.epistemicState, res.evidence);
      return res;
    }

    const mutatingHit = detectMutatingCommand(command);
    if (mutatingHit !== null) {
      const evidence =
        "Zablokowano mutującą komendę w sondzie Shadow Proof (" + mutatingHit.trim() + ").";
      const res: ShadowProbeResult = {
        probeId,
        mode: req.mode,
        command,
        allowed: false,
        ok: false,
        definitive: false,
        epistemicState: "unverified",
        epistemicColor: EPISTEMIC_COLORS.unverified,
        evidence,
        blockedReason: "MUTATING_COMMAND_BLOCKED:" + mutatingHit.trim(),
        negativeKnowledgeEntry: null,
        durationMs: Math.max(0, Date.now() - t0),
      };
      publishEpistemicState(res.epistemicState, res.evidence);
      return res;
    }

    const acquired = await this.acquireSlot();
    if (!acquired) {
      const evidence =
        "Odrzucono sondę: osiągnięto limit równoległych sond (" +
        String(this.maxParallelProbes) +
        ").";
      const res: ShadowProbeResult = {
        probeId,
        mode: req.mode,
        command,
        allowed: false,
        ok: false,
        definitive: false,
        epistemicState: "unverified",
        epistemicColor: EPISTEMIC_COLORS.unverified,
        evidence,
        blockedReason: "MAX_PARALLEL_PROBES_REACHED",
        negativeKnowledgeEntry: null,
        durationMs: Math.max(0, Date.now() - t0),
      };
      publishEpistemicState(res.epistemicState, res.evidence);
      return res;
    }

    try {
      let execResult: { ok: boolean; evidence: string; definitive: boolean };
      try {
        execResult = await executor(req);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const failRes: ShadowProbeResult = {
          probeId,
          mode: req.mode,
          command,
          allowed: true,
          ok: false,
          definitive: false,
          epistemicState: "unverified",
          epistemicColor: EPISTEMIC_COLORS.unverified,
          evidence: "Wyjątek wykonawcy sondy Shadow Proof: " + msg,
          negativeKnowledgeEntry: null,
          durationMs: Math.max(0, Date.now() - t0),
        };
        publishEpistemicState(failRes.epistemicState, failRes.evidence);
        return failRes;
      }

      const ok = Boolean(execResult && execResult.ok);
      const definitive = Boolean(execResult && execResult.definitive);
      const evidence = String((execResult && execResult.evidence) || "");

      let epistemicState: EpistemicState = "unverified";
      let negativeEntry: NegativeKnowledgeEntry | null = null;

      if (definitive && ok) {
        epistemicState = "verified";
      } else if (definitive && !ok) {
        epistemicState = "falsified";
        negativeEntry = this.negativeKnowledgeStore.recordFailure({
          envFingerprint: req.envFingerprint || "default",
          hypothesis: req.hypothesis || command,
          action: command,
          evidence: evidence || "Sonda Shadow Proof sfalsyfikowała hipotezę.",
          revalidationCondition: req.revalidationCondition,
        });
      }

      const result: ShadowProbeResult = {
        probeId,
        mode: req.mode,
        command,
        allowed: true,
        ok,
        definitive,
        epistemicState,
        epistemicColor: EPISTEMIC_COLORS[epistemicState],
        evidence,
        negativeKnowledgeEntry: negativeEntry,
        durationMs: Math.max(0, Date.now() - t0),
      };

      publishEpistemicState(result.epistemicState, result.evidence);
      return result;
    } finally {
      this.releaseSlot();
    }
  }
}

function pushUniqueRedactionHits(target: string[], incoming: string[]): void {
  for (let i = 0; i < incoming.length; i++) {
    if (target.indexOf(incoming[i]) === -1) {
      target.push(incoming[i]);
    }
  }
}

/**
 * Buduje czysty `TaskContract` dla Krytyka.
 * NIGDY nie przyjmuje ani nie przenosi historii czatu oraz redaguje sekrety
 * przez `redactSecretsBeforeCloud` w każdym polu tekstowym.
 */
export function buildCriticTaskContract(input: {
  goal: string;
  constraints: string[];
  passCriteria: string[];
  planOrDiff: string;
  logs: string;
  negKnowledgeHits?: NegativeKnowledgeEntry[];
}): TaskContract {
  const allHits: string[] = [];

  const goalRed = redactSecretsBeforeCloud(String(input.goal || ""));
  pushUniqueRedactionHits(allHits, goalRed.hits);

  const rawConstraints = Array.isArray(input.constraints) ? input.constraints : [];
  const constraints: string[] = [];
  for (let i = 0; i < rawConstraints.length; i++) {
    const r = redactSecretsBeforeCloud(String(rawConstraints[i] || ""));
    pushUniqueRedactionHits(allHits, r.hits);
    constraints.push(r.redacted);
  }

  const rawCriteria = Array.isArray(input.passCriteria) ? input.passCriteria : [];
  const passCriteria: string[] = [];
  for (let i = 0; i < rawCriteria.length; i++) {
    const r = redactSecretsBeforeCloud(String(rawCriteria[i] || ""));
    pushUniqueRedactionHits(allHits, r.hits);
    passCriteria.push(r.redacted);
  }

  const planRed = redactSecretsBeforeCloud(String(input.planOrDiff || ""));
  pushUniqueRedactionHits(allHits, planRed.hits);

  const logsRed = redactSecretsBeforeCloud(String(input.logs || ""));
  pushUniqueRedactionHits(allHits, logsRed.hits);

  const rawNegHits = Array.isArray(input.negKnowledgeHits) ? input.negKnowledgeHits : [];
  const sanitizedNegHits: NegativeKnowledgeEntry[] = [];
  for (let i = 0; i < rawNegHits.length; i++) {
    const item = rawNegHits[i];
    const hypR = redactSecretsBeforeCloud(String(item.hypothesis || ""));
    const actR = redactSecretsBeforeCloud(String(item.action || ""));
    const evR = redactSecretsBeforeCloud(String(item.evidence || ""));
    const revR =
      item.revalidationCondition !== null && item.revalidationCondition !== undefined
        ? redactSecretsBeforeCloud(String(item.revalidationCondition))
        : null;
    pushUniqueRedactionHits(allHits, hypR.hits);
    pushUniqueRedactionHits(allHits, actR.hits);
    pushUniqueRedactionHits(allHits, evR.hits);
    if (revR) pushUniqueRedactionHits(allHits, revR.hits);

    sanitizedNegHits.push({
      id: item.id,
      envFingerprint: item.envFingerprint,
      hypothesis: hypR.redacted,
      hypothesisHash: item.hypothesisHash,
      action: actR.redacted,
      evidence: evR.redacted,
      revalidationCondition: revR ? revR.redacted : null,
      attemptCount: item.attemptCount,
      attempt_count: item.attempt_count,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    });
  }

  return {
    id: nextLocalId("contract"),
    goal: goalRed.redacted,
    constraints,
    passCriteria,
    planOrDiff: planRed.redacted,
    logs: logsRed.redacted,
    negKnowledgeHits: sanitizedNegHits,
    redactionHits: allHits,
    criticReceivesTaskContractOnly: true,
    createdAt: Date.now(),
  };
}

function inferModelFamily(modelRef: string): string {
  const lower = String(modelRef || "").toLowerCase();
  if (lower.indexOf("gemini") !== -1 || lower.indexOf("google_ai_studio") !== -1) return "gemini";
  if (lower.indexOf("gpt-oss") !== -1 || lower.indexOf("critic_primary") !== -1) return "gpt-oss";
  if (lower.indexOf("qwen") !== -1) return "qwen";
  if (lower.indexOf("nemotron") !== -1 || lower.indexOf("nvidia_nim") !== -1) return "nemotron";
  if (lower.indexOf("gemma") !== -1) return "gemma";
  if (lower.indexOf("command") !== -1 || lower.indexOf("cohere") !== -1) return "command";
  if (lower.indexOf("bielik") !== -1) return "bielik";
  if (lower.indexOf("glm") !== -1) return "glm";
  return lower || "unknown";
}

/**
 * Uruchamia pełny turniej `DEEP_TOURNAMENT`:
 * 1) Architekt proponuje plan/diff (z uwzględnieniem trafień z `NegativeKnowledgeStore`).
 * 2) Budowany jest czysty `TaskContract` (zero historii czatu, zredagowane sekrety).
 * 3) Krytyk z innej rodziny modeli ocenia wyłącznie `TaskContract`.
 * 4) `ShadowProofRunner` przeprowadza empiryczną sondę dowodową.
 * 5) Wymuszana jest zasada `ground_truth_wins: true` — werdykt `verified` lub `falsified`
 *    z sondy ZAWSZE wygrywa z opinią tekstową modeli LLM.
 */
export async function runDeepTournament(opts: {
  goal: string;
  constraints?: string[];
  passCriteria?: string[];
  logs?: string;
  envFingerprint?: string;
  architectModel?: string;
  criticModel?: string;
  negativeKnowledgeStore?: NegativeKnowledgeStore;
  shadowRunner?: ShadowProofRunner;
  probeRequest?: ShadowProbeRequest;
  architect: (ctx: {
    goal: string;
    constraints: string[];
    passCriteria: string[];
    negKnowledgeHits: NegativeKnowledgeEntry[];
  }) => Promise<ArchitectProposal | string>;
  critic: (contract: TaskContract) => Promise<CriticEvaluation>;
  probeExecutor?: (
    req: ShadowProbeRequest,
  ) => Promise<{ ok: boolean; evidence: string; definitive: boolean }>;
}): Promise<DeepTournamentResult> {
  const dtCfg = TRI_HEMISPHERE_CONFIG.routing_2_0.DEEP_TOURNAMENT;
  const negStore =
    opts.negativeKnowledgeStore ||
    (opts.shadowRunner ? opts.shadowRunner.negativeKnowledgeStore : new NegativeKnowledgeStore());
  const shadowRunner =
    opts.shadowRunner || new ShadowProofRunner({ negativeKnowledgeStore: negStore });

  const constraints = Array.isArray(opts.constraints) ? opts.constraints.slice() : [];
  const passCriteria = Array.isArray(opts.passCriteria) ? opts.passCriteria.slice() : [];
  const negHits = negStore.lookup(opts.goal, opts.envFingerprint);

  const rawArchOut = await opts.architect({
    goal: opts.goal,
    constraints,
    passCriteria,
    negKnowledgeHits: negHits,
  });

  const architectProposal: ArchitectProposal =
    typeof rawArchOut === "string" ? { planOrDiff: rawArchOut } : rawArchOut;

  const architectModel =
    architectProposal.modelId || opts.architectModel || dtCfg.architect;
  let criticModel = opts.criticModel || dtCfg.critic;

  const archFamily = inferModelFamily(architectModel);
  let criticFamily = inferModelFamily(criticModel);
  if (archFamily === criticFamily) {
    // Wymuszenie innej rodziny modelu dla Krytyka niż dla Architekta
    criticModel = archFamily === "gpt-oss" ? dtCfg.architect : dtCfg.critic;
    criticFamily = inferModelFamily(criticModel);
  }

  const taskContract = buildCriticTaskContract({
    goal: opts.goal,
    constraints,
    passCriteria,
    planOrDiff: architectProposal.planOrDiff,
    logs: opts.logs || "",
    negKnowledgeHits: negHits,
  });

  const criticEvaluation = await opts.critic(taskContract);
  if (criticEvaluation.modelId) {
    criticFamily = inferModelFamily(criticEvaluation.modelId);
  }

  const effectiveProbeReq: ShadowProbeRequest | undefined =
    opts.probeRequest ||
    architectProposal.probeRequest ||
    (typeof opts.probeExecutor === "function"
      ? {
          mode: "read_only",
          command: "shadow_probe_verify",
          envFingerprint: opts.envFingerprint || "default",
          hypothesis: architectProposal.hypothesis || opts.goal,
        }
      : undefined);
  let probeResult: ShadowProbeResult | null = null;
  if (effectiveProbeReq && typeof opts.probeExecutor === "function") {
    const reqWithEnv: ShadowProbeRequest = {
      id: effectiveProbeReq.id,
      mode: effectiveProbeReq.mode,
      command: effectiveProbeReq.command,
      envFingerprint: effectiveProbeReq.envFingerprint || opts.envFingerprint || "default",
      hypothesis: effectiveProbeReq.hypothesis || architectProposal.hypothesis || opts.goal,
      revalidationCondition: effectiveProbeReq.revalidationCondition,
      timeoutMs: effectiveProbeReq.timeoutMs,
    };
    probeResult = await shadowRunner.runProbe(reqWithEnv, opts.probeExecutor);
  }

  let epistemicState: EpistemicState = "unverified";
  let approved: boolean;
  let groundTruthOverrodeLlm = false;
  let winner: DeepTournamentResult["winner"];

  if (probeResult && probeResult.epistemicState === "verified") {
    // ground_truth_wins: empiryczna weryfikacja przebija nawet negatywną opinię tekstową LLM
    epistemicState = "verified";
    approved = true;
    groundTruthOverrodeLlm = criticEvaluation.approved === false;
    winner = "shadow_proof";
  } else if (probeResult && probeResult.epistemicState === "falsified") {
    // ground_truth_wins: empiryczna falsyfikacja przebija nawet jednomyślną zgodę Architekta i Krytyka
    epistemicState = "falsified";
    approved = false;
    groundTruthOverrodeLlm =
      criticEvaluation.approved === true || architectProposal.claimedApproved === true;
    winner = "shadow_proof";
  } else {
    epistemicState = "unverified";
    approved = Boolean(criticEvaluation.approved);
    groundTruthOverrodeLlm = false;
    winner = approved
      ? "architect_critic_consensus_unverified"
      : "critic_rejected_unverified";
  }

  const hudDetail = probeResult
    ? probeResult.evidence
    : criticEvaluation.critique || "Turniej zakończony bez rozstrzygającej sondy empirycznej.";
  publishEpistemicState(epistemicState, hudDetail);

  return {
    approved,
    epistemicState,
    epistemicColor: EPISTEMIC_COLORS[epistemicState],
    groundTruthWins: true,
    ground_truth_wins: true,
    groundTruthOverrodeLlm,
    winner,
    architectModel,
    criticModel: criticEvaluation.modelId || criticModel,
    differentModelFamilies: archFamily !== criticFamily,
    taskContract,
    contract: taskContract,
    architectProposal,
    criticEvaluation,
    probeResult,
  };
}
