// === Bezpieczne potwierdzenie głosowe (half-duplex + Action-Bound Strict Consent) ===
// 1) `parseVoiceConsent` zachowuje prosty parser dla podstawowych potwierdzeń lokalnych (zgodność z testami).
// 2) `parseStrictActionVoiceConsent` + `createPendingActionApproval` / `consumeVerifiedApproval` realizują
//    rygorystyczną politykę dla akcji wysokiego ryzyka (publikacje, wysyłki, formularze, płatności):
//    - gołe „tak", „okej", „ok", „jasne", „dobrze" NIE zatwierdzają akcji wysokiego ryzyka;
//    - niska pewność STT (< 0.72) wymusza powtórzenie/potwierdzenie nazwy;
//    - zgoda jest przypisana do (actionType + domain + target + account + contentHash), ma krótki TTL
//      i jest JEDNORAZOWA; jakakolwiek edycja treści/celu/konta unieważnia poprzednią zgodę.

export type ConsentSpeech = "yes" | "no" | "unclear";

export interface StrictConsentResult {
  decision: ConsentSpeech;
  reason:
    | "explicit_action_approval"
    | "explicit_cancel"
    | "ambiguous_short_ack"
    | "missing_target_reference"
    | "low_stt_confidence"
    | "mixed_yes_no"
    | "unclear_speech";
  normalizedTranscript: string;
}

export interface ActionApprovalDescriptor {
  actionType: "publish_comment" | "submit_form" | "send_email" | "publish_post" | "external_write" | "payment";
  domain: string;
  target: string;
  account: string;
  content: string;
}

export interface ActionBoundApprovalRecord {
  approvalId: string;
  actionType: ActionApprovalDescriptor["actionType"];
  domain: string;
  target: string;
  account: string;
  contentHash: string;
  bindingHash: string;
  createdAt: number;
  expiresAt: number;
  status: "pending" | "approved" | "consumed" | "invalidated" | "rejected";
  approvedAt?: number;
  consumedAt?: number;
  invalidationReason?: string;
}

const YES = [
  "tak",
  "potwierdzam",
  "potwierdzem",
  "potwierdz",
  "potwierdź",
  "akcept",
  "akceptuj",
  "akceptuje",
  "akceptuję",
  "zaakceptuj",
  "zatwierdz",
  "zatwierdź",
  "zatwierdzam",
  "zgoda",
  "zgadzam",
  "wykonaj",
  "zezwalam",
  "zezwol",
  "zezwól",
  "dzialaj",
  "działaj",
  "wdroz",
  "wdróż",
  "pozwalam",
  "puszczaj",
  "jedziemy",
  "okej",
  "ok",
  "jasne",
  "dobrze",
];
const NO = [
  "nie",
  "odmawiam",
  "odmow",
  "odmów",
  "anuluj",
  "odwolaj",
  "odwołaj",
  "cofnij",
  "wstrzymaj",
  "stop",
  "przerwij",
  "zostaw",
  "zaniechaj",
];

const STRICT_APPROVAL_VERBS = [
  "zatwierdzam",
  "zatwierdz",
  "zatwierdź",
  "potwierdzam",
  "zaakceptuj",
  "akceptuje",
  "akceptuję",
  "zezwalam",
  "wdroz",
  "wdróż",
  "pozwalam",
  "zgadzam",
  "dzialaj",
  "działaj",
];

const STRICT_OBJECT_WORDS = [
  "publikacje",
  "publikację",
  "komentarz",
  "komentarza",
  "wyslanie",
  "wysłanie",
  "wysylke",
  "wysyłkę",
  "formularz",
  "formularza",
  "wiadomosc",
  "wiadomość",
  "mail",
  "maila",
  "email",
  "post",
  "posta",
  "opinie",
  "opinię",
  "zmiane",
  "zmianę",
  "zapis",
  "platnosc",
  "płatność",
  "operacje",
  "operację",
];

const AMBIGUOUS_SHORT_ONLY = new Set(["tak", "ok", "okej", "jasne", "dobrze", "spoko", "dobra", "no", "aha", "yhym"]);

/** Podziel na tokeny-słowa (litery PL + cyfry), małymi literami. Bez regex /u. */
function tokens(s: string): string[] {
  return (s || "")
    .toLowerCase()
    .split(/[^a-z0-9ąćęłńóśźż]+/)
    .filter(Boolean);
}

function foldAsciiLight(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/ź/g, "z")
    .replace(/ż/g, "z")
    .trim();
}

/** Prosty deterministyczny hash FNV-1a 64-bit (bez WebCrypto async, S9 safe). */
export function hashApprovalPayload(raw: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  const s = String(raw || "");
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

function computeDescriptorHashes(desc: ActionApprovalDescriptor): { contentHash: string; bindingHash: string } {
  const contentHash = hashApprovalPayload(desc.content || "");
  const bindingHash = hashApprovalPayload(
    JSON.stringify({
      actionType: desc.actionType,
      domain: (desc.domain || "").toLowerCase().trim(),
      target: (desc.target || "").trim(),
      account: (desc.account || "").trim(),
      contentHash,
    }),
  );
  return { contentHash, bindingHash };
}

/**
 * Pure: zinterpretuj wypowiedź jako zgodę/odmowę/niejasne (podstawowy parser dla prostych akcji lokalnych).
 */
export function parseVoiceConsent(transcript: string): ConsentSpeech {
  const t = tokens(transcript);
  const hasYes = t.some((w) => YES.includes(w));
  const hasNo = t.some((w) => NO.includes(w));
  if (hasYes && hasNo) return "unclear";
  if (hasYes) return "yes";
  if (hasNo) return "no";
  return "unclear";
}

/**
 * Pure (Carbon High-Risk): wymaga jednoznacznego zatwierdzenia konkretnej czynności i wysokiej pewności STT.
 * Zwykłe „tak", „okej", „dobra" NIGDY nie zatwierdza publikacji, wysyłki ani płatności.
 */
export function parseStrictActionVoiceConsent(
  transcript: string,
  opts: { confidence?: number; minConfidence?: number; requiredKeywords?: string[] } = {},
): StrictConsentResult {
  const raw = String(transcript || "").trim();
  const normalizedTranscript = foldAsciiLight(raw);
  const minConf = typeof opts.minConfidence === "number" ? opts.minConfidence : 0.72;
  const tokRaw = tokens(raw);
  const tokFold = tokens(normalizedTranscript);

  if (tokRaw.some((w) => NO.includes(w))) {
    if (tokRaw.some((w) => STRICT_APPROVAL_VERBS.includes(w) || YES.includes(w))) {
      return { decision: "unclear", reason: "mixed_yes_no", normalizedTranscript };
    }
    return { decision: "no", reason: "explicit_cancel", normalizedTranscript };
  }

  if (typeof opts.confidence === "number" && opts.confidence < minConf) {
    return { decision: "unclear", reason: "low_stt_confidence", normalizedTranscript };
  }

  if (!tokRaw.length || tokRaw.every((w) => AMBIGUOUS_SHORT_ONLY.has(w))) {
    return { decision: "unclear", reason: "ambiguous_short_ack", normalizedTranscript };
  }

  const hasVerb = tokRaw.some((w) => STRICT_APPROVAL_VERBS.includes(w)) || tokFold.some((w) => STRICT_APPROVAL_VERBS.includes(w));
  const hasObj = tokRaw.some((w) => STRICT_OBJECT_WORDS.includes(w)) || tokFold.some((w) => STRICT_OBJECT_WORDS.includes(w));
  if (!hasVerb || !hasObj) {
    // Samo „tak” lub nieprecyzyjne „potwierdzam” bez wskazania czynności -> odrzuć (dopytaj!)
    return {
      decision: "unclear",
      reason: tokRaw.some((w) => YES.includes(w)) ? "ambiguous_short_ack" : "unclear_speech",
      normalizedTranscript,
    };
  }

  if (Array.isArray(opts.requiredKeywords) && opts.requiredKeywords.length > 0) {
    const anyMatch = opts.requiredKeywords.some((kw) => {
      const k = foldAsciiLight(kw);
      return k.length >= 3 && normalizedTranscript.indexOf(k) >= 0;
    });
    if (!anyMatch) {
      return { decision: "unclear", reason: "missing_target_reference", normalizedTranscript };
    }
  }

  return { decision: "yes", reason: "explicit_action_approval", normalizedTranscript };
}

const approvalStore = new Map<string, ActionBoundApprovalRecord>();

export function buildApprovalReadbackSummary(desc: ActionApprovalDescriptor): string {
  const actLabel: Record<ActionApprovalDescriptor["actionType"], string> = {
    publish_comment: "opublikować komentarz",
    submit_form: "wysłać formularz",
    send_email: "wysłać wiadomość",
    publish_post: "opublikować post",
    external_write: "zmienić dane zewnętrzne",
    payment: "wykonać operację finansową",
  };
  const label = actLabel[desc.actionType] || "wykonać akcję";
  return `Mam ${label} na domenie ${desc.domain}, w miejscu ${desc.target}, na koncie ${desc.account}. Treść: ${desc.content}`;
}

export function createPendingActionApproval(
  desc: ActionApprovalDescriptor,
  opts: { ttlMs?: number; now?: number } = {},
): ActionBoundApprovalRecord {
  const now = typeof opts.now === "number" ? opts.now : Date.now();
  const ttlMs = Math.max(5_000, Math.min(120_000, Number(opts.ttlMs) || 45_000));
  const { contentHash, bindingHash } = computeDescriptorHashes(desc);
  const approvalId = `apr_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const rec: ActionBoundApprovalRecord = {
    approvalId,
    actionType: desc.actionType,
    domain: desc.domain,
    target: desc.target,
    account: desc.account,
    contentHash,
    bindingHash,
    createdAt: now,
    expiresAt: now + ttlMs,
    status: "pending",
  };
  approvalStore.set(approvalId, rec);
  return { ...rec };
}

export function evaluateVoiceApprovalAttempt(
  approvalId: string,
  speech: { transcript: string; confidence?: number; now?: number },
): { approved: boolean; record: ActionBoundApprovalRecord | null; verdict: StrictConsentResult } {
  const now = typeof speech.now === "number" ? speech.now : Date.now();
  const rec = approvalStore.get(approvalId) || null;
  if (!rec) {
    return {
      approved: false,
      record: null,
      verdict: { decision: "unclear", reason: "unclear_speech", normalizedTranscript: "" },
    };
  }
  if (rec.status !== "pending") {
    return {
      approved: false,
      record: { ...rec },
      verdict: { decision: "no", reason: "explicit_cancel", normalizedTranscript: "" },
    };
  }
  if (now > rec.expiresAt) {
    rec.status = "invalidated";
    rec.invalidationReason = "expired_ttl";
    return {
      approved: false,
      record: { ...rec },
      verdict: { decision: "unclear", reason: "unclear_speech", normalizedTranscript: "" },
    };
  }

  const verdict = parseStrictActionVoiceConsent(speech.transcript, {
    confidence: speech.confidence,
    requiredKeywords: [rec.domain],
  });
  if (verdict.decision === "yes") {
    rec.status = "approved";
    rec.approvedAt = now;
    return { approved: true, record: { ...rec }, verdict };
  }
  if (verdict.decision === "no") {
    rec.status = "rejected";
    rec.invalidationReason = "user_cancelled";
  }
  return { approved: false, record: { ...rec }, verdict };
}

export function invalidateApprovalIfChanged(
  approvalId: string,
  current: ActionApprovalDescriptor,
): { changed: boolean; invalidated: boolean; record: ActionBoundApprovalRecord | null } {
  const rec = approvalStore.get(approvalId) || null;
  if (!rec) return { changed: false, invalidated: false, record: null };
  const { bindingHash } = computeDescriptorHashes(current);
  if (bindingHash !== rec.bindingHash) {
    rec.status = "invalidated";
    rec.invalidationReason = "payload_or_target_modified";
    return { changed: true, invalidated: true, record: { ...rec } };
  }
  return { changed: false, invalidated: false, record: { ...rec } };
}

export function consumeVerifiedApproval(
  approvalId: string,
  current: ActionApprovalDescriptor,
  now = Date.now(),
): { ok: boolean; code: string; reason: string; record: ActionBoundApprovalRecord | null } {
  const rec = approvalStore.get(approvalId) || null;
  if (!rec) return { ok: false, code: "APPROVAL_NOT_FOUND", reason: "Brak rekordu zgody.", record: null };
  if (rec.status === "consumed") {
    return { ok: false, code: "APPROVAL_ALREADY_CONSUMED", reason: "Zgoda była jednorazowa i została już zużyta.", record: { ...rec } };
  }
  if (rec.status === "invalidated") {
    return { ok: false, code: "APPROVAL_INVALIDATED", reason: `Zgoda została unieważniona (${rec.invalidationReason || "zmiana treści"}).`, record: { ...rec } };
  }
  if (rec.status !== "approved") {
    return { ok: false, code: "APPROVAL_NOT_GRANTED", reason: `Brak jednoznacznego zatwierdzenia (status: ${rec.status}).`, record: { ...rec } };
  }
  if (now > rec.expiresAt) {
    rec.status = "invalidated";
    rec.invalidationReason = "expired_ttl";
    return { ok: false, code: "APPROVAL_EXPIRED", reason: "Zgoda wygasła (przekroczono TTL).", record: { ...rec } };
  }
  const { bindingHash } = computeDescriptorHashes(current);
  if (bindingHash !== rec.bindingHash) {
    rec.status = "invalidated";
    rec.invalidationReason = "binding_mismatch";
    return { ok: false, code: "APPROVAL_MISMATCH", reason: "Treść, strona, konto lub wątek uległy zmianie — wymagana nowa zgoda.", record: { ...rec } };
  }
  rec.status = "consumed";
  rec.consumedAt = now;
  return { ok: true, code: "APPROVED_AND_CONSUMED", reason: "Jednorazowa zgoda zweryfikowana.", record: { ...rec } };
}

export interface VoiceAutonomyGrantResult {
  action: "grant_session" | "revoke_session" | "status" | "none";
  spokenFeedback: string;
}

/**
 * Pure (ES2019 safe): rozpoznaje głosową komendę nadania lub cofnięcia rozszerzonych uprawnień sesji.
 * Twarde bariery bezpieczeństwa (hasła, 2FA/CAPTCHA, 112, sekrety .env, płatności > 0 PLN) zawsze pozostają aktywne.
 */
export function parseVoiceAutonomyGrant(transcript: string): VoiceAutonomyGrantResult {
  const f = foldAsciiLight(transcript).replace(/[!?.,;:]+/g, " ").replace(/\s+/g, " ").trim();
  if (!f) return { action: "none", spokenFeedback: "" };

  if (/(?:status\s+uprawnien|jakie\s+masz\s+uprawnienia|czy\s+masz\s+pelna\s+autonomie|tryb\s+autonomii)/.test(f)) {
    return { action: "status", spokenFeedback: "Sprawdzam aktywny tryb uprawnień i twarde zabezpieczenia." };
  }
  if (/(?:tryb\s+bezpieczny|wylacz\s+pelna\s+autonomie|cofnij\s+uprawnienia|pytaj\s+przed\s+akcjami|ogranicz\s+uprawnienia)/.test(f)) {
    return {
      action: "revoke_session",
      spokenFeedback: "Wróciłem do trybu bezpiecznego — przed ważnymi zmianami zapytam o potwierdzenie.",
    };
  }
  if (/(?:wlacz\s+pelna\s+autonomie|daj\s+pelne\s+uprawnienia|odblokuj\s+pelne\s+uprawnienia|masz\s+pelna\s+zgode|tryb\s+pelnej\s+autonomii|pelna\s+autonomia\s+na\s+sesje)/.test(f)) {
    return {
      action: "grant_session",
      spokenFeedback: "Rozszerzone uprawnienia sesji aktywne — akcje robocze wykonuję płynnie, a bariery haseł, 2FA, sekretów i płatności pozostają nienaruszone.",
    };
  }
  return { action: "none", spokenFeedback: "" };
}
