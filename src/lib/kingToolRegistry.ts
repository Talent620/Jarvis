// === ETAP 4/5/6: Jeden Rejestr Narzedzi + Uczenie z Odmow CRM + Prawda ze Zrodlem + Weryfikacja Efektu ===
// 100% ES2019 safe (Chrome 79 / S9). Zero lookbehind, zero Unicode property escapes.

import { isClassified, riskOf } from "./permissions";

export type SmartConsentRule = "auto_read" | "auto_draft" | "always_confirm" | "ask_unknown";

export interface UnifiedToolRecord {
  name: string;
  classified: boolean;
  risk: string;
  smartConsentRule: SmartConsentRule;
  usedCount: number;
  okCount: number;
  errorCount: number;
  deniedCount: number;
  reviewSuggested: boolean;
}

export interface AuditToolAggregate {
  tool: string;
  total: number;
  ok: number;
  error: number;
  denied: number;
}

export interface ConsentRuleProposal {
  id: string;
  tool: string;
  deniedCount: number;
  totalCount: number;
  refusalRatePct: number;
  proposalPl: string;
  requiresOwnerApproval: true;
  estimatedRefusalDropPct: number;
}

const DRAFT_TOOLS = new Set(["crm_save_draft", "remember_fact"]);
const ALWAYS_CONFIRM_RE = /(?:^mail_send|^send_|^social_publish|^social_plan_post|^delete_|^rm_|^shell|^terminal|^system_action)/i;

export function classifySmartConsentRule(toolName: string): SmartConsentRule {
  const name = String(toolName || "").trim();
  if (!name) return "ask_unknown";
  if (DRAFT_TOOLS.has(name)) return "auto_draft";
  if (!isClassified(name)) return "ask_unknown";
  const r = riskOf(name);
  if (r === "read") return "auto_read";
  if (ALWAYS_CONFIRM_RE.test(name) || r === "outbound") return "always_confirm";
  return "always_confirm";
}

export function buildUnifiedToolCatalog(
  toolNames: string[],
  auditStats: AuditToolAggregate[] = [],
): UnifiedToolRecord[] {
  const statMap: Record<string, AuditToolAggregate> = {};
  for (let i = 0; i < auditStats.length; i += 1) {
    statMap[auditStats[i].tool] = auditStats[i];
  }
  const seen: Record<string, boolean> = {};
  const out: UnifiedToolRecord[] = [];
  for (let i = 0; i < toolNames.length; i += 1) {
    const name = String(toolNames[i] || "").trim();
    if (!name || seen[name]) continue;
    seen[name] = true;
    const st = statMap[name];
    const usedCount = st ? st.total : 0;
    out.push({
      name,
      classified: isClassified(name),
      risk: isClassified(name) ? riskOf(name) : "unknown",
      smartConsentRule: classifySmartConsentRule(name),
      usedCount,
      okCount: st ? st.ok : 0,
      errorCount: st ? st.error : 0,
      deniedCount: st ? st.denied : 0,
      reviewSuggested: usedCount === 0,
    });
  }
  return out;
}

export function proposeRulesFromRefusals(
  auditStats: AuditToolAggregate[],
  minDenied = 5,
): ConsentRuleProposal[] {
  const proposals: ConsentRuleProposal[] = [];
  for (let i = 0; i < auditStats.length; i += 1) {
    const s = auditStats[i];
    if (!s || s.total <= 0 || s.denied < minDenied) continue;
    const rate = Math.round((s.denied / s.total) * 1000) / 10;
    let proposalPl = `Narzędzie „${s.tool}” odrzucono ${s.denied}/${s.total} razy (${rate}%). Dodać filtr przed propozycją do akceptacji?`;
    let estimatedDrop = 40;
    if (s.tool === "crm_task") {
      proposalPl = `Odrzuciłeś „crm_task” ${s.denied} na ${s.total} razy (${rate}%). Proponuję regułę: nie proponuj automatycznych zadań CRM dla zamkniętych lub niedawno kontaktowanych wątków.`;
      estimatedDrop = 60;
    } else if (s.tool === "social_plan_post") {
      proposalPl = `Odrzuciłeś „social_plan_post” ${s.denied} na ${s.total} razy (${rate}%). Proponuję regułę: pokazuj wyłącznie 1 szkic posta tygodniowo zamiast automatycznych serii.`;
      estimatedDrop = 55;
    } else if (s.tool === "crm_save_draft") {
      proposalPl = `Szkice „crm_save_draft” przeszły ${s.ok}/${s.total} razy. Proponuję regułę: zapisuj szkice automatycznie (wysyłkę nadal zawsze potwierdzaj).`;
      estimatedDrop = 75;
    }
    proposals.push({
      id: `rule_prop_${s.tool}`,
      tool: s.tool,
      deniedCount: s.denied,
      totalCount: s.total,
      refusalRatePct: rate,
      proposalPl,
      requiresOwnerApproval: true,
      estimatedRefusalDropPct: estimatedDrop,
    });
  }
  return proposals.sort((a, b) => b.deniedCount - a.deniedCount);
}

export function formatGroundedTruthAnswerPl({
  claim,
  source,
  verifiedAt,
  certainty,
}: {
  claim?: string;
  source?: string;
  verifiedAt?: string;
  certainty: "Pewne" | "Szacowane" | "Nie wiem";
}): string {
  const safeClaim = String(claim || "").trim();
  const safeSrc = String(source || "").trim();
  if (!safeClaim || !safeSrc || certainty === "Nie wiem") {
    return "Nie wiem — brak potwierdzonego źródła.";
  }
  const datePart = verifiedAt ? ` · stan: ${verifiedAt}` : "";
  return `${safeClaim} [Źródło: ${safeSrc}${datePart} · pewność: ${certainty}]`;
}

export function verifyEffectAfterAttempt({
  toolName,
  attemptedOk,
  effectConfirmed,
  detailPl = "",
}: {
  toolName: string;
  attemptedOk: boolean;
  effectConfirmed: boolean;
  detailPl?: string;
}): {
  status: "CONFIRMED" | "UNVERIFIED_EFFECT" | "FAILED";
  messagePl: string;
} {
  if (!attemptedOk) {
    return {
      status: "FAILED",
      messagePl: `Akcja „${toolName}” nie powiodła się.${detailPl ? ` ${detailPl}` : ""}`,
    };
  }
  if (!effectConfirmed) {
    return {
      status: "UNVERIFIED_EFFECT",
      messagePl: `Wywołano „${toolName}”, ale brak potwierdzenia efektu na ekranie (nie uznaję za sukces).`,
    };
  }
  return {
    status: "CONFIRMED",
    messagePl: `Akcja „${toolName}” wykonana i potwierdzona.${detailPl ? ` ${detailPl}` : ""}`,
  };
}
