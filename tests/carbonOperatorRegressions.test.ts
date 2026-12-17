import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import {
  parseVoiceConsent,
  parseStrictActionVoiceConsent,
  createPendingActionApproval,
  evaluateVoiceApprovalAttempt,
  invalidateApprovalIfChanged,
  consumeVerifiedApproval,
} from "../src/lib/voiceConsent";
import { parseOmniVoiceCommand } from "../src/lib/omniReflex";

const require = createRequire(import.meta.url);
const { createDesktopPilot } = require("../electron/desktop-pilot.cjs");

describe("Carbon Desktop Operator v2 — testy regresji", () => {
  it("odrzuca niejednoznaczne krótkie potwierdzenia ('tak', 'okej') dla akcji wysokiego ryzyka i akceptuje tylko pełną formułę", () => {
    expect(parseVoiceConsent("tak")).toBe("yes"); // podstawowy dialog lokalny zachowany

    for (const shortAck of ["tak", "okej", "ok", "dobrze", "jasne"]) {
      const r = parseStrictActionVoiceConsent(shortAck, { confidence: 0.95 });
      expect(r.decision).toBe("unclear");
      expect(r.reason).toBe("ambiguous_short_ack");
    }

    const lowConf = parseStrictActionVoiceConsent("Zatwierdzam publikację komentarza na 127.0.0.1", {
      confidence: 0.45,
      requiredKeywords: ["127.0.0.1"],
    });
    expect(lowConf.decision).toBe("unclear");
    expect(lowConf.reason).toBe("low_stt_confidence");

    const ok = parseStrictActionVoiceConsent("Zatwierdzam publikację tego komentarza na 127.0.0.1", {
      confidence: 0.94,
      requiredKeywords: ["127.0.0.1"],
    });
    expect(ok.decision).toBe("yes");
    expect(ok.reason).toBe("explicit_action_approval");
  });

  it("egzekwuje jednorazowość zgody, TTL oraz unieważnienie po edycji treści/konta/domeny", () => {
    const descV1 = {
      actionType: "publish_comment" as const,
      domain: "127.0.0.1",
      target: "/thread/1",
      account: "Operator Carbon",
      content: "Wersja 1 komentarza",
    };
    const pending = createPendingActionApproval(descV1, { ttlMs: 30_000, now: 1000 });
    const ev = evaluateVoiceApprovalAttempt(pending.approvalId, {
      transcript: "Zatwierdzam publikację komentarza na 127.0.0.1",
      confidence: 0.95,
      now: 2000,
    });
    expect(ev.approved).toBe(true);

    // Edycja treści musi unieważnić zgodę
    const descV2 = { ...descV1, content: "Wersja 2 po edycji" };
    const inv = invalidateApprovalIfChanged(pending.approvalId, descV2);
    expect(inv.invalidated).toBe(true);
    const blocked = consumeVerifiedApproval(pending.approvalId, descV2, 3000);
    expect(blocked.ok).toBe(false);
    expect(blocked.code).toBe("APPROVAL_INVALIDATED");

    // Jednorazowe zużycie zgody dla niezmienionej treści
    const pending2 = createPendingActionApproval(descV2, { ttlMs: 30_000, now: 5000 });
    evaluateVoiceApprovalAttempt(pending2.approvalId, {
      transcript: "Zatwierdzam publikację komentarza na 127.0.0.1",
      confidence: 0.95,
      now: 5500,
    });
    const firstConsume = consumeVerifiedApproval(pending2.approvalId, descV2, 6000);
    expect(firstConsume.ok).toBe(true);
    const replay = consumeVerifiedApproval(pending2.approvalId, descV2, 6100);
    expect(replay.ok).toBe(false);
    expect(replay.code).toBe("APPROVAL_ALREADY_CONSUMED");
  });

  it("desktop-pilot listWindows używa wmctrl -lx (wmClass), by znaleźć okno po klasie gdy tytuł to 'Bez tytułu'", async () => {
    const run = async (cmd: string, args: string[]) => {
      if (cmd === "wmctrl" && args[0] === "-lx") {
        return {
          ok: true,
          code: 0,
          stdout: "0x04400006 0 featherpad.featherpad host Bez tytułu\n",
          stderr: "",
        };
      }
      return { ok: true, code: 0, stdout: "", stderr: "" };
    };
    const pilot = createDesktopPilot({
      platform: "linux",
      env: { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" },
      run,
      sleep: async () => {},
    });
    const focused = await pilot.focusWindow("featherpad");
    expect(focused.ok).toBe(true);
    expect(focused.window?.id).toBe("0x04400006");
  });

  it("omniReflex rozpoznaje naturalne polskie komendy głosowe z T31 ('otwórz przeglądarkę', 'pokaż listę okien', 'wróć', 'zatrzymaj')", () => {
    expect(parseOmniVoiceCommand("otwórz przeglądarkę")).toEqual({ kind: "launch", app: "przeglądarkę" });
    expect(parseOmniVoiceCommand("pokaż listę okien")).toEqual({ kind: "windows_list" });
    expect(parseOmniVoiceCommand("wróć")).toEqual({ kind: "hotkey", combo: "alt+left", label: "Wróć (Alt+Left)" });
    expect(parseOmniVoiceCommand("zatrzymaj")).toEqual({ kind: "abort" });
  });
});
