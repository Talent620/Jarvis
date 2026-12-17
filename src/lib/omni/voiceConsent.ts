/**
 * JARVIS Omni-Owner Edition — Dwuetapowa Bramka Zgody Głosowej (Voice Consent Gate) (Etap P4).
 *
 * Dla akcji podwyższonego ryzyka odrzuca przypadkowe „tak” / „zgoda”, generuje krótki jednorazowy
 * kod wyzwania z TTL i blokuje ponowne użycie tego samego wyzwania (anti-replay). 100% ES2019.
 */

export type ConsentRiskTier = "READ" | "LOCAL_REVERSIBLE" | "SYSTEM" | "EXTERNAL" | "FINANCIAL" | "DESTRUCTIVE";

export interface VoiceConsentChallenge {
  challengeId: string;
  action: string;
  riskLevel: ConsentRiskTier;
  code: string;
  promptPl: string;
  createdAt: number;
  expiresAt: number;
  consumed: boolean;
}

export interface VoiceConsentVerification {
  approved: boolean;
  reason: string;
}

const HIGH_RISK_LEVELS = new Set<ConsentRiskTier>(["SYSTEM", "EXTERNAL", "FINANCIAL", "DESTRUCTIVE"]);
const GENERIC_YES_RE = /^(?:tak|ok|dobrze|zgoda|potwierdzam|yes|sure|dawaj)[.!?\s]*$/i;

export class VoiceConsentGate {
  private seq = 0;
  private challenges = new Map<string, VoiceConsentChallenge>();

  /** Tworzy jednorazowe wyzwanie zgody głosowej z określonym TTL (domyślnie 30 s). */
  createChallenge(input: {
    action: string;
    riskLevel: ConsentRiskTier;
    ttlMs?: number;
    now?: number;
    fixedCode?: string;
  }): VoiceConsentChallenge {
    const now = typeof input.now === "number" ? input.now : Date.now();
    const ttl = Math.max(5000, Math.min(180000, input.ttlMs ?? 30000));
    this.seq += 1;
    const rawNum = ((now + this.seq * 7919) % 9000) + 1000;
    const code = (input.fixedCode || String(rawNum)).toUpperCase();
    const challengeId = "vconsent-" + this.seq + "-" + now;
    const challenge: VoiceConsentChallenge = {
      challengeId,
      action: input.action,
      riskLevel: input.riskLevel,
      code,
      promptPl:
        "Potwierdź akcję wysokiego ryzyka („" +
        input.action +
        "”, poziom " +
        input.riskLevel +
        ") wypowiadając kod: " +
        code +
        ".",
      createdAt: now,
      expiresAt: now + ttl,
      consumed: false,
    };
    this.challenges.set(challengeId, challenge);
    return challenge;
  }

  /** Weryfikuje odpowiedź głosową właściciela wobec wyzwania z ochroną TTL i anti-replay. */
  verify(input: { challengeId: string; spokenText: string; now?: number }): VoiceConsentVerification {
    const ch = this.challenges.get(input.challengeId);
    if (!ch) {
      return { approved: false, reason: "Wyzwanie zgody nie istnieje." };
    }
    if (ch.consumed) {
      return { approved: false, reason: "Kod zgody został już wcześniej wykorzystany (anti-replay)." };
    }
    const now = typeof input.now === "number" ? input.now : Date.now();
    if (now > ch.expiresAt) {
      ch.consumed = true;
      return { approved: false, reason: "Wyzwanie zgody wygasło (przekroczono TTL)." };
    }

    const spoken = String(input.spokenText || "").trim();
    if (!spoken) {
      return { approved: false, reason: "Brak wypowiedzi potwierdzającej." };
    }

    if (HIGH_RISK_LEVELS.has(ch.riskLevel)) {
      if (GENERIC_YES_RE.test(spoken)) {
        return {
          approved: false,
          reason: "Samo słowo „tak”/„zgoda” nie wystarcza dla poziomu " + ch.riskLevel + " — wymagany jest kod " + ch.code + ".",
        };
      }
      const normSpoken = spoken.toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (normSpoken.indexOf(ch.code) < 0) {
        return {
          approved: false,
          reason: "Nieprawidłowy kod potwierdzenia dla akcji wysokiego ryzyka.",
        };
      }
    } else if (GENERIC_YES_RE.test(spoken) === false && spoken.toUpperCase().indexOf(ch.code) < 0) {
      return { approved: false, reason: "Brak wyraźnego potwierdzenia akcji." };
    }

    ch.consumed = true;
    return { approved: true, reason: "Zgoda zweryfikowana pomyślnie." };
  }
}
