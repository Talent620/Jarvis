/**
 * JARVIS OMNI-OWNER v3.2 — Capability Gap & Expectation Engine (Faza 3).
 *
 * Moduł samouczenia braków i oczekiwań właściciela (0 tokenów na warstwie detekcji):
 * 1. Synaptic Pruning: surowe logi rozmów dostają TTL i po ekstrakcji preferencji
 *    do `owner_expectation_genome` wygasają z aktywnego okna kontekstowego.
 * 2. 4 deterministyczne detektory luk:
 *    - TUTORIAL_FALLBACK
 *    - HUMAN_TAKEOVER (zapis delty między propozycją Jarvisa a działaniem właściciela)
 *    - BLIND_SPOT (brak narzędzia / nieindeksowany zasób w WorldGraph)
 *    - RECURRING_SCAR (nawracający błąd z experienceMemory)
 * 3. Kwarantanna Shadow Mode: nowa umiejętność wymaga dokładnie 5 zatwierdzeń
 *    właściciela (bez żadnego odrzucenia), zanim awansuje do `INSTANT_REFLEX`.
 */

import crypto from "node:crypto";

export const SHADOW_PROMOTION_THRESHOLD = 5;

export const DETECTOR_TYPES = new Set([
  "TUTORIAL_FALLBACK",
  "HUMAN_TAKEOVER",
  "BLIND_SPOT",
  "RECURRING_SCAR",
]);

const DEFAULT_GENOME_RULES = [
  {
    key: "action_over_theory",
    ruleText: "Zawsze dostarczaj gotową automatyzację (narzędzie lub 1 komendę) i dowód wykonania zamiast teoretycznych porad.",
    confidence: 0.9,
  },
  {
    key: "zero_cost_strict",
    ruleText: "Utrzymuj twardą blokadę kosztów 0.00 PLN (wyłącznie modele free i lokalna Ollama).",
    confidence: 0.95,
  },
];

const PREFERENCE_PATTERNS = [
  {
    key: "prefer_concise_pl",
    re: /\b(?:krótko|konkret|bez\s+gadania|bez\s+teorii|sama\s+akcja|wprost)\b/i,
    ruleText: "Odpowiadaj zwięźle i konkretnie po polsku, pokazując od razu wynik lub twardy dowód.",
  },
  {
    key: "prefer_one_command",
    re: /\b(?:jedną\s+komendą|1\s+komenda|automatycznie|zrób\s+to\s+sam|nie\s+tłumacz\s+tylko\s+zrób)\b/i,
    ruleText: "Preferuj wykonanie automatyczne lub pojedynczą komendę zamiast wieloetapowej instrukcji ręcznej.",
  },
  {
    key: "prefer_proof_first",
    re: /\b(?:dowód|exitcode|logi|testy|zweryfikuj|udowodnij)\b/i,
    ruleText: "Każdą zmianę potwierdzaj mierzalnym dowodem (exitCode, wynik testu, diff).",
  },
];

function stableGapKey(detector, domain, summary) {
  const digest = crypto
    .createHash("sha256")
    .update(`${detector}|${domain}|${String(summary || "").toLowerCase().trim()}`)
    .digest("hex")
    .slice(0, 16);
  return `gap_${detector.toLowerCase()}_${digest}`;
}

function safeJsonParse(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function createCapabilityGapEngine({ db, graph = null, scars = null, backlogStore = null } = {}) {
  if (!db) {
    throw new Error("createCapabilityGapEngine wymaga bazy danych db (World Brain SQLite).");
  }

  let initialized = false;

  async function init() {
    if (initialized) return;
    await db.exec(`
      CREATE TABLE IF NOT EXISTS ephemeral_dialogue_logs (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        extracted INTEGER NOT NULL DEFAULT 0,
        ttl_expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS owner_expectation_genome (
        key TEXT PRIMARY KEY,
        rule_text TEXT NOT NULL,
        confidence REAL NOT NULL DEFAULT 0.7,
        source_count INTEGER NOT NULL DEFAULT 1,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS capability_gaps (
        gap_key TEXT PRIMARY KEY,
        detector TEXT NOT NULL,
        domain TEXT NOT NULL,
        summary TEXT NOT NULL,
        evidence_json TEXT NOT NULL,
        frequency INTEGER NOT NULL DEFAULT 1,
        friction_score REAL NOT NULL DEFAULT 1.0,
        status TEXT NOT NULL DEFAULT 'OPEN',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS shadow_capabilities (
        id TEXT PRIMARY KEY,
        gap_key TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        code_artifact TEXT,
        test_artifact TEXT,
        worktree_branch TEXT,
        status TEXT NOT NULL DEFAULT 'SHADOW',
        approvals INTEGER NOT NULL DEFAULT 0,
        rejections INTEGER NOT NULL DEFAULT 0,
        promoted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_ephemeral_ttl ON ephemeral_dialogue_logs (ttl_expires_at);
      CREATE INDEX IF NOT EXISTS idx_gaps_score ON capability_gaps (status, frequency, friction_score);
      CREATE INDEX IF NOT EXISTS idx_shadow_status ON shadow_capabilities (status);
    `);

    const existingRules = await db.get("SELECT COUNT(*) AS cnt FROM owner_expectation_genome");
    if (!existingRules || Number(existingRules.cnt || 0) === 0) {
      const now = Date.now();
      for (const rule of DEFAULT_GENOME_RULES) {
        await db.run(
          `INSERT OR IGNORE INTO owner_expectation_genome (key, rule_text, confidence, source_count, updated_at)
           VALUES (?, ?, ?, 1, ?)`,
          rule.key,
          rule.ruleText,
          rule.confidence,
          now
        );
      }
    }
    initialized = true;
  }

  async function upsertGenomeRule(key, ruleText, confidenceDelta = 0.08, now = Date.now()) {
    await init();
    const row = await db.get("SELECT * FROM owner_expectation_genome WHERE key = ?", key);
    if (!row) {
      const conf = Math.max(0.5, Math.min(1.0, 0.7 + confidenceDelta));
      await db.run(
        `INSERT INTO owner_expectation_genome (key, rule_text, confidence, source_count, updated_at)
         VALUES (?, ?, ?, 1, ?)`,
        key,
        ruleText,
        conf,
        now
      );
      return { key, ruleText, confidence: conf, sourceCount: 1 };
    }
    const nextConf = Math.max(0.5, Math.min(1.0, Number(row.confidence) + confidenceDelta));
    const nextCount = Number(row.source_count || 1) + 1;
    await db.run(
      `UPDATE owner_expectation_genome
       SET rule_text = ?, confidence = ?, source_count = ?, updated_at = ?
       WHERE key = ?`,
      ruleText || row.rule_text,
      nextConf,
      nextCount,
      now,
      key
    );
    return { key, ruleText: ruleText || row.rule_text, confidence: nextConf, sourceCount: nextCount };
  }

  function extractPreferencesFromText(text) {
    const clean = String(text || "");
    const matched = [];
    for (const pat of PREFERENCE_PATTERNS) {
      if (pat.re.test(clean)) {
        matched.push({ key: pat.key, ruleText: pat.ruleText });
      }
    }
    return matched;
  }

  /** Zapisuje surowy wpis dialogowy z TTL do przyszłego Synaptic Pruning. */
  async function recordEphemeralDialogue({ sessionId = "default", role = "user", content = "", ttlMs = 3600000, now = Date.now() } = {}) {
    await init();
    const id = `dlg_${crypto.randomBytes(6).toString("hex")}`;
    const expiresAt = Number(now) + Math.max(1, Number(ttlMs) || 3600000);
    await db.run(
      `INSERT INTO ephemeral_dialogue_logs (id, session_id, role, content, extracted, ttl_expires_at, created_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`,
      id,
      String(sessionId),
      String(role),
      String(content),
      expiresAt,
      Number(now)
    );
    return { id, sessionId, role, ttlExpiresAt: expiresAt };
  }

  /**
   * Synaptic Pruning: wyodrębnia preferencje z surowych wpisów przed wygaszeniem
   * i usuwa wygasłe logi z `ephemeral_dialogue_logs`.
   */
  async function pruneExpiredLogs({ now = Date.now() } = {}) {
    await init();
    const ts = Number(now);
    const unextracted = await db.all(
      "SELECT id, role, content FROM ephemeral_dialogue_logs WHERE extracted = 0"
    );

    const extractedRules = [];
    for (const row of unextracted) {
      const prefs = extractPreferencesFromText(row.content);
      for (const p of prefs) {
        const saved = await upsertGenomeRule(p.key, p.ruleText, 0.05, ts);
        extractedRules.push(saved);
      }
      await db.run("UPDATE ephemeral_dialogue_logs SET extracted = 1 WHERE id = ?", row.id);
    }

    const res = await db.run("DELETE FROM ephemeral_dialogue_logs WHERE ttl_expires_at <= ?", ts);
    const remainingRow = await db.get("SELECT COUNT(*) AS cnt FROM ephemeral_dialogue_logs");
    return {
      prunedCount: Number(res?.changes || 0),
      remainingCount: Number(remainingRow?.cnt || 0),
      extractedRules,
    };
  }

  /** Zapisuje lub inkrementuje lukę kompetencyjną. */
  async function recordGap({ detector, domain = "general", summary, evidence = {}, frictionScore = 1.0, now = Date.now() }) {
    await init();
    if (!DETECTOR_TYPES.has(detector)) {
      throw new Error(`Nieznany detektor Capability Gap: ${detector}`);
    }
    const cleanSummary = String(summary || "").trim();
    if (!cleanSummary) {
      throw new Error("Opis luki (summary) nie może być pusty.");
    }
    const gapKey = stableGapKey(detector, domain, cleanSummary);
    const existing = await db.get("SELECT * FROM capability_gaps WHERE gap_key = ?", gapKey);
    const ts = Number(now);

    if (!existing) {
      await db.run(
        `INSERT INTO capability_gaps
         (gap_key, detector, domain, summary, evidence_json, frequency, friction_score, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, 'OPEN', ?, ?)`,
        gapKey,
        detector,
        String(domain),
        cleanSummary,
        JSON.stringify(evidence || {}),
        Number(frictionScore) || 1.0,
        ts,
        ts
      );
      return getGap(gapKey);
    }

    const prevEvidence = safeJsonParse(existing.evidence_json, {});
    const mergedEvidence = {
      ...prevEvidence,
      ...(evidence || {}),
      lastUpdatedAt: ts,
    };
    const nextFreq = Number(existing.frequency || 1) + 1;
    const nextFriction = Math.max(Number(existing.friction_score || 1), Number(frictionScore) || 1);
    await db.run(
      `UPDATE capability_gaps
       SET frequency = ?, friction_score = ?, evidence_json = ?, updated_at = ?
       WHERE gap_key = ?`,
      nextFreq,
      nextFriction,
      JSON.stringify(mergedEvidence),
      ts,
      gapKey
    );
    return getGap(gapKey);
  }

  /** Detektor 1: TUTORIAL_FALLBACK (odpowiedź zrzuca ręczne kroki na właściciela). */
  async function detectTutorialFallback({ draft, domain = "automation", toolHint = null, now = Date.now() } = {}) {
    const text = String(draft || "").trim();
    const looksManual = /(?:otwórz\s+terminal|wpisz\s+w\s+terminalu|wykonaj\s+ręcznie|zainstaluj\s+ręcznie|krok\s*1\s*[:.)]|musisz\s+samodzielnie)/i.test(text);
    if (!looksManual) {
      return { detected: false, gap: null };
    }
    const gap = await recordGap({
      detector: "TUTORIAL_FALLBACK",
      domain,
      summary: `Instrukcja ręczna zamiast gotowego narzędzia (${toolHint || domain})`,
      evidence: { sampleDraft: text.slice(0, 240), toolHint },
      frictionScore: 2.0,
      now,
    });
    return { detected: true, gap };
  }

  /** Detektor 2: HUMAN_TAKEOVER (barge-in / korekta na czacie / ręczna naprawa przez właściciela). */
  async function detectHumanTakeover({
    jarvisProposal = "",
    ownerAction = "",
    bargeIn = false,
    domain = "workflow",
    now = Date.now(),
  } = {}) {
    const prop = String(jarvisProposal || "").trim();
    const act = String(ownerAction || "").trim();
    if (!bargeIn && (!act || act === prop)) {
      return { detected: false, gap: null };
    }
    const delta = `Jarvis: "${prop.slice(0, 120)}" -> Właściciel: "${act.slice(0, 120)}"`;
    const gap = await recordGap({
      detector: "HUMAN_TAKEOVER",
      domain,
      summary: `Przejęcie sterowania przez właściciela w domenie ${domain}`,
      evidence: { bargeIn: Boolean(bargeIn), jarvisProposal: prop, ownerAction: act, delta },
      frictionScore: 2.5,
      now,
    });
    if (act) {
      const prefs = extractPreferencesFromText(act);
      for (const p of prefs) {
        await upsertGenomeRule(p.key, p.ruleText, 0.08, now);
      }
      await upsertGenomeRule(
        `takeover_${domain}`,
        `W domenie ${domain} preferuj wzorzec właściciela: ${act.slice(0, 140)}`,
        0.06,
        now
      );
    }
    return { detected: true, delta, gap };
  }

  /** Detektor 3: BLIND_SPOT (brak narzędzia `MISSING_TOOL` lub nieindeksowany zasób w `WorldGraph`). */
  async function detectBlindSpot({ missingTool = null, resourceUri = null, domain = "tooling", now = Date.now() } = {}) {
    let unindexedInGraph = false;
    if (resourceUri && graph && typeof graph.query === "function") {
      const hits = await graph.query({ subject: String(resourceUri), limit: 1 });
      unindexedInGraph = !Array.isArray(hits) || hits.length === 0;
    } else if (resourceUri && !missingTool) {
      unindexedInGraph = true;
    }

    if (!missingTool && !unindexedInGraph) {
      return { detected: false, gap: null };
    }

    const label = missingTool ? `Brak narzędzia: ${missingTool}` : `Nieindeksowany zasób WorldGraph: ${resourceUri}`;
    const gap = await recordGap({
      detector: "BLIND_SPOT",
      domain,
      summary: label,
      evidence: { missingTool, resourceUri, unindexedInGraph },
      frictionScore: 2.2,
      now,
    });
    return { detected: true, gap };
  }

  /** Detektor 4: RECURRING_SCAR (nawracający błąd w Pamięci Blizn `experienceMemory`). */
  async function detectRecurringScar({ symptom = "", errorCode = "", occurrences = 0, domain = "reliability", now = Date.now() } = {}) {
    let matchedScar = null;
    let totalOccurrences = Number(occurrences || 0);
    if (scars && typeof scars.findScars === "function" && symptom) {
      const matches = await scars.findScars(symptom, { limit: 3 });
      if (Array.isArray(matches) && matches.length > 0) {
        matchedScar = matches[0];
        totalOccurrences = Math.max(totalOccurrences, Number(matchedScar.failureCount || 0) + 1);
      }
    }
    if (totalOccurrences < 2 && !matchedScar) {
      return { detected: false, gap: null };
    }
    const gap = await recordGap({
      detector: "RECURRING_SCAR",
      domain,
      summary: `Nawracająca blizna: ${(symptom || errorCode).slice(0, 120)}`,
      evidence: {
        symptom,
        errorCode,
        occurrences: totalOccurrences,
        scarId: matchedScar ? matchedScar.id : null,
      },
      frictionScore: 3.0,
      now,
    });
    if (backlogStore && typeof backlogStore.addFixItem === "function" && totalOccurrences >= 3) {
      await backlogStore.addFixItem({
        description: `[AUTO RECURRING_SCAR] ${symptom || errorCode}`,
        moduleId: domain,
      }).catch(() => {});
    }
    return { detected: true, gap };
  }

  /** Uniwersalny punkt wejścia dla IPC `gaps.record`. */
  async function detectAndRecord(params = {}) {
    const detector = String(params.detector || "");
    if (detector === "TUTORIAL_FALLBACK") return detectTutorialFallback(params);
    if (detector === "HUMAN_TAKEOVER") return detectHumanTakeover(params);
    if (detector === "BLIND_SPOT") return detectBlindSpot(params);
    if (detector === "RECURRING_SCAR") return detectRecurringScar(params);
    throw new Error(`Nieobsługiwany typ detektora: ${detector}`);
  }

  async function getGap(gapKey) {
    await init();
    const r = await db.get("SELECT * FROM capability_gaps WHERE gap_key = ?", gapKey);
    if (!r) return null;
    const priorityScore = Number(r.frequency || 1) * Number(r.friction_score || 1);
    return {
      gapKey: r.gap_key,
      detector: r.detector,
      domain: r.domain,
      summary: r.summary,
      evidence: safeJsonParse(r.evidence_json, {}),
      frequency: Number(r.frequency || 1),
      frictionScore: Number(r.friction_score || 1),
      priorityScore,
      status: r.status,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  async function listGaps({ status = null, limit = 50 } = {}) {
    await init();
    const cap = Math.max(1, Math.min(200, Number(limit) || 50));
    const rows = status
      ? await db.all(
          `SELECT * FROM capability_gaps WHERE status = ?
           ORDER BY (frequency * friction_score) DESC, updated_at DESC LIMIT ?`,
          String(status),
          cap
        )
      : await db.all(
          `SELECT * FROM capability_gaps
           ORDER BY (frequency * friction_score) DESC, updated_at DESC LIMIT ?`,
          cap
        );
    return rows.map((r) => ({
      gapKey: r.gap_key,
      detector: r.detector,
      domain: r.domain,
      summary: r.summary,
      evidence: safeJsonParse(r.evidence_json, {}),
      frequency: Number(r.frequency || 1),
      frictionScore: Number(r.friction_score || 1),
      priorityScore: Number(r.frequency || 1) * Number(r.friction_score || 1),
      status: r.status,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }));
  }

  async function listGenome({ limit = 50 } = {}) {
    await init();
    const cap = Math.max(1, Math.min(200, Number(limit) || 50));
    const rows = await db.all(
      "SELECT * FROM owner_expectation_genome ORDER BY confidence DESC, source_count DESC LIMIT ?",
      cap
    );
    return rows.map((r) => ({
      key: r.key,
      ruleText: r.rule_text,
      confidence: Number(r.confidence),
      sourceCount: Number(r.source_count),
      updatedAt: Number(r.updated_at),
    }));
  }

  /** Umieszcza skrystalizowaną umiejętność w kwarantannie `SHADOW` (próg: 5 zatwierdzeń bez odrzuceń). */
  async function crystallizeGapToShadow({
    gapKey = "manual_crystal",
    title,
    description = "",
    codeArtifact = "",
    testArtifact = "",
    worktreeBranch = null,
    now = Date.now(),
  } = {}) {
    await init();
    if (!title || !String(title).trim()) {
      throw new Error("Tytuł umiejętności Shadow Mode jest wymagany.");
    }
    const id = `shadow_${crypto.randomBytes(5).toString("hex")}`;
    const ts = Number(now);
    await db.run(
      `INSERT INTO shadow_capabilities
       (id, gap_key, title, description, code_artifact, test_artifact, worktree_branch, status, approvals, rejections, promoted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'SHADOW', 0, 0, NULL, ?, ?)`,
      id,
      String(gapKey),
      String(title).trim(),
      String(description || "").trim(),
      codeArtifact ? String(codeArtifact) : null,
      testArtifact ? String(testArtifact) : null,
      worktreeBranch ? String(worktreeBranch) : null,
      ts,
      ts
    );
    await db.run("UPDATE capability_gaps SET status = 'SHADOW', updated_at = ? WHERE gap_key = ?", ts, String(gapKey));
    return getShadowCapability(id);
  }

  async function getShadowCapability(id) {
    await init();
    const r = await db.get("SELECT * FROM shadow_capabilities WHERE id = ?", String(id));
    if (!r) return null;
    return {
      id: r.id,
      gapKey: r.gap_key,
      title: r.title,
      description: r.description,
      codeArtifact: r.code_artifact,
      testArtifact: r.test_artifact,
      worktreeBranch: r.worktree_branch,
      status: r.status,
      approvals: Number(r.approvals || 0),
      rejections: Number(r.rejections || 0),
      threshold: SHADOW_PROMOTION_THRESHOLD,
      promotedAt: r.promoted_at ? Number(r.promoted_at) : null,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  /**
   * Bramka 5 zatwierdzeń właściciela (bez odrzuceń) zanim umiejętność trafi do `INSTANT_REFLEX`.
   */
  async function recordOwnerFeedback(shadowId, { approved, now = Date.now() } = {}) {
    await init();
    const row = await db.get("SELECT * FROM shadow_capabilities WHERE id = ?", String(shadowId));
    if (!row) {
      throw new Error(`Nie znaleziono umiejętności Shadow Mode: ${shadowId}`);
    }
    const ts = Number(now);
    let approvals = Number(row.approvals || 0);
    let rejections = Number(row.rejections || 0);
    let status = row.status;
    let promotedAt = row.promoted_at ? Number(row.promoted_at) : null;

    if (approved === true) {
      approvals += 1;
      if (approvals >= SHADOW_PROMOTION_THRESHOLD && rejections === 0) {
        status = "INSTANT_REFLEX";
        promotedAt = promotedAt || ts;
        await db.run(
          "UPDATE capability_gaps SET status = 'CRYSTALLIZED', updated_at = ? WHERE gap_key = ?",
          ts,
          row.gap_key
        );
      }
    } else {
      rejections += 1;
      status = "REJECTED_QUARANTINED";
      promotedAt = null;
    }

    await db.run(
      `UPDATE shadow_capabilities
       SET approvals = ?, rejections = ?, status = ?, promoted_at = ?, updated_at = ?
       WHERE id = ?`,
      approvals,
      rejections,
      status,
      promotedAt,
      ts,
      String(shadowId)
    );

    return getShadowCapability(shadowId);
  }

  async function listShadowCapabilities({ status = null, limit = 50 } = {}) {
    await init();
    const cap = Math.max(1, Math.min(200, Number(limit) || 50));
    const rows = status
      ? await db.all(
          "SELECT * FROM shadow_capabilities WHERE status = ? ORDER BY updated_at DESC LIMIT ?",
          String(status),
          cap
        )
      : await db.all("SELECT * FROM shadow_capabilities ORDER BY updated_at DESC LIMIT ?", cap);
    return rows.map((r) => ({
      id: r.id,
      gapKey: r.gap_key,
      title: r.title,
      description: r.description,
      codeArtifact: r.code_artifact,
      testArtifact: r.test_artifact,
      worktreeBranch: r.worktree_branch,
      status: r.status,
      approvals: Number(r.approvals || 0),
      rejections: Number(r.rejections || 0),
      threshold: SHADOW_PROMOTION_THRESHOLD,
      promotedAt: r.promoted_at ? Number(r.promoted_at) : null,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }));
  }

  return {
    init,
    recordEphemeralDialogue,
    pruneExpiredLogs,
    recordGap,
    detectTutorialFallback,
    detectHumanTakeover,
    detectBlindSpot,
    detectRecurringScar,
    detectAndRecord,
    getGap,
    listGaps,
    listGenome,
    crystallizeGapToShadow,
    getShadowCapability,
    recordOwnerFeedback,
    listShadowCapabilities,
  };
}
