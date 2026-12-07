/**
 * Autonomiczny Agent Samonaprawy i Konfiguracji Platform (Android APK + Ubuntu + Google Colab).
 *
 * 3 poziomy autonomii:
 * 1) Szybka Auto-Naprawa Runtime (APK + Ubuntu, 0 zł): ustawienia, bezpieczniki dostawców,
 *    wygasły tunel Colab / przekroczony limit CU, lokalna Ollama, przypięty polski głos.
 * 2) Audyt i Naprawa Usług Platformy:
 *    - Ubuntu Desktop: diagnostyka pakietów OMNI-PILOT, auto-start Ollama / JARVIS Live (:3230) / Forge (:3210).
 *    - Android APK: status mikrofonu/TTS, Usługa Dostępności (sterowanie apkami), deep-link Colab, zapasowy mózg.
 * 3) Autonomiczna Samonaprawa Kodu JARVIS-a (Forge Autopilot na Ubuntu):
 *    - Zbiera ostatnie błędy z errorLog, tworzy diagnozę i uruchamia bezpieczną misję Forge z checkpointem,
 *      testami i możliwością natychmiastowego rollbacku (bez omijania bramek zgody!).
 *
 * ES2019 / Chrome 79 (Samsung S9) safe.
 */
import { Capacitor } from "@capacitor/core";
import { store } from "./store";
import { runAndFix } from "./selfHeal";
import { resetHealth } from "./autocore/health";
import { checkPinnedVoice, isSpeechSupported } from "./voice";
import { desktop, desktopDiagnostics, isDesktop, isLinuxDesktop } from "./desktop";
import { saIsEnabled, systemActionsAvailable } from "./systemActions";
import { checkActiveColabHealth, disconnectColab, isColabConfigured } from "./colabConnect";
import { getColabUsageSummary, setColabBudgetConfig } from "./colabTelemetry";
import { getEvents } from "./errorLog";
import { diagnoseError } from "./errorDoctor";
import { probeJarvisLiveHealth } from "./jarvisLiveClient";
import { getPreferredLiveBridgeUrl } from "./hostBridgeResolver";

export type QuickSetupProfileId = "colab_ultra" | "android_apk" | "ubuntu_full";

export interface PlatformAuditResult {
  platform: "android_apk" | "ubuntu_desktop" | "desktop" | "web";
  checks: { id: string; label: string; ok: boolean; detail: string; fixHint?: string }[];
  summary: string;
}

export interface SelfRepairReport {
  ok: boolean;
  level: "quick" | "full" | "code_fix";
  steps: string[];
  platformAudit?: PlatformAuditResult;
  forgeRunId?: string;
  summary: string;
}

/**
 * 1-klikowe profile szybkiej konfiguracji: zamiast przeklikiwać 20 przełączników,
 * ustawia cały zestaw sprawdzonych parametrów pod wybrany scenariusz pracy.
 */
export function applyQuickSetupProfile(profile: QuickSetupProfileId): { ok: boolean; title: string; changes: string[]; summary: string } {
  const cur = store.settings;
  if (profile === "colab_ultra") {
    store.setSettings({
      speak: true,
      voiceSystemPl: true,
      liveVoicePersona: cur.liveVoicePersona || "natural",
      liveVoiceMode: "auto",
      guardianProactive: true,
      guardianAutopilot: true,
      proactiveOnOpen: true,
    });
    setColabBudgetConfig({
      autoDisconnectOnLimit: true,
      sessionLimitCu: Math.max(25, getColabUsageSummary().config.sessionLimitCu || 50),
    });
    const changes = [
      "Włączony polski głos + progresywny tryb rozmowy Live (Auto)",
      "Aktywna ochrona limitu CU Google Colab (auto-odłączenie + failover na zapas)",
      "Aktywny Strażnik i proaktywny start sesji",
    ];
    return {
      ok: true,
      title: "Profil: Google Colab Ultra (wysoka moc + ochrona kredytów)",
      changes,
      summary: `✅ Ustawiono profil Colab Ultra: ${changes.join(" · ")}.`,
    };
  }

  if (profile === "android_apk") {
    store.setSettings({
      speak: true,
      voiceSystemPl: true,
      voiceModeProtocol: true,
      liveVoiceMode: "fast",
      proactiveOnOpen: true,
      guardianProactive: true,
      guardianAutopilot: true,
      tips: true,
    });
    const changes = [
      "Tryb mówionej polszczyzny (zwięzły głos TTS na telefonie)",
      "Szybki tryb rozmowy Live (FAST) z progresywnym czytaniem zdanie po zdaniu",
      "Auto-naprawa i Strażnik w tle włączone",
    ];
    return {
      ok: true,
      title: "Profil: Android APK (autonomia w terenie)",
      changes,
      summary: `✅ Ustawiono profil Android APK: ${changes.join(" · ")}.`,
    };
  }

  // ubuntu_full
  store.setSettings({
    ollamaUrl: cur.ollamaUrl?.trim() || "http://127.0.0.1:11434",
    liveVoiceUrl: cur.liveVoiceUrl?.trim() || "http://127.0.0.1:3230",
    speak: true,
    voiceSystemPl: true,
    liveVoiceMode: "auto",
    guardianProactive: true,
    guardianAutopilot: true,
    clipboardWatch: true,
    confidenceGate: true,
  });
  const changes = [
    "Lokalne usługi Ubuntu: Ollama (:11434) + JARVIS Live (:3230)",
    "Aktywny Strażnik, Brama Pewności (refleks lokalny → kora/GPU) i obserwator schowka",
    "Pełna gotowość pod OMNI-PILOT i Jarvis Forge Autopilot",
  ];
  return {
    ok: true,
    title: "Profil: Ubuntu Desktop (pełna autonomia PC + LAN dla APK)",
    changes,
    summary: `✅ Ustawiono profil Ubuntu Desktop: ${changes.join(" · ")}.`,
  };
}

/** Audyt gotowości platformy (Android APK lub Ubuntu Desktop) + automatyczne budzenie lokalnych usług na Ubuntu. */
export async function auditAndWakePlatform(opts: { wakeServices?: boolean } = {}): Promise<PlatformAuditResult> {
  const checks: PlatformAuditResult["checks"] = [];
  const isNativeAndroid = Capacitor.getPlatform?.() === "android";
  const isUbuntu = isLinuxDesktop();
  const isDesk = isDesktop();

  if (isNativeAndroid) {
    const accOn = systemActionsAvailable() ? await saIsEnabled() : false;
    checks.push({
      id: "android-accessibility",
      label: "Sterowanie aplikacjami telefonu (Accessibility)",
      ok: accOn,
      detail: accOn
        ? "Aktywne — JARVIS może bezpiecznie czytać ekran i wykonywać akcje Check-then-Act."
        : "Wyłączone (lub wariant Play-Protect-safe bez Accessibility) — działają połączenia, SMS, nawigacja, intenty i deep-linki.",
      fixHint: accOn ? undefined : "W wersji pełnej włącz w Ustawienia Androida → Dostępność → JARVIS.",
    });
    const sttOk = isSpeechSupported();
    checks.push({
      id: "android-voice",
      label: "Głos (STT / TTS)",
      ok: sttOk || Boolean(store.settings.keys?.groq?.trim()),
      detail: sttOk
        ? "Rozpoznawanie mowy i polski głos TTS gotowe."
        : "Brak natywnego WebSpeech — dodaj darmowy klucz Groq dla Whisper STT.",
    });
    const colabCfg = isColabConfigured();
    const colabSt = colabCfg ? await checkActiveColabHealth(3500) : null;
    checks.push({
      id: "android-colab",
      label: "Google Colab GPU (1-klik deep-link)",
      ok: !colabCfg || colabSt?.state === "online",
      detail: colabCfg
        ? colabSt?.state === "online"
          ? `Połączono: ${colabSt.gpu || "GPU"} · ${colabSt.model || "Model"} (${colabSt.latencyMs} ms)`
          : `Skonfigurowany tunel nie odpowiada (${colabSt?.error || "sesja wygasła"})`
        : "Gotowy do parowania 1 kliknięciem (jarvis-colab:// lub schowek).",
    });
    const okCount = checks.filter((c) => c.ok).length;
    return {
      platform: "android_apk",
      checks,
      summary: `📱 Audyt Android APK: ${okCount}/${checks.length} sprawne.`,
    };
  }

  if (isDesk) {
    const d = desktop();
    // Spróbuj bezpiecznie obudzić usługi lokalne na Ubuntu/Desktop, jeśli poproszono
    if (opts.wakeServices && d) {
      if (d.ensureLocalOllama && store.settings.ollamaUrl?.trim()) {
        await d.ensureLocalOllama(store.settings.ollamaUrl).catch(() => {});
      }
      const liveUrl = getPreferredLiveBridgeUrl() || "http://127.0.0.1:3230";
      if (d.ensureLocalLive) {
        await d.ensureLocalLive(liveUrl).catch(() => {});
      }
      if (d.ensureLocalForge) {
        await d.ensureLocalForge().catch(() => {});
      }
    }

    const sysDiag = await desktopDiagnostics();
    if (sysDiag?.items?.length) {
      for (const item of sysDiag.items.slice(0, 6)) {
        checks.push({
          id: `sys-${item.id}`,
          label: item.label,
          ok: item.status === "available",
          detail: item.detail,
          fixHint: item.fixHint,
        });
      }
    }
    const preferredLive = getPreferredLiveBridgeUrl();
    const liveProbe = preferredLive
      ? await probeJarvisLiveHealth(preferredLive, 1200, store.settings.liveVoiceToken || "")
      : { ok: false, data: null };
    checks.push({
      id: "ubuntu-live",
      label: "Serwer JARVIS Live (:3230)",
      ok: liveProbe.ok,
      detail: liveProbe.ok
        ? `Działa (${liveProbe.data?.hardware?.gpu?.name || "CPU"}${liveProbe.data?.allowLan ? " · LAN/APK gotowe" : ""})`
        : "Nie uruchomiony — uruchom `./scripts/start-jarvis-live.sh --lan` (albo `./scripts/jarvis-ubuntu-doctor.sh --fix`).",
      fixHint: liveProbe.ok ? undefined : "./scripts/start-jarvis-live.sh --lan",
    });

    const okCount = checks.filter((c) => c.ok).length;
    return {
      platform: isUbuntu ? "ubuntu_desktop" : "desktop",
      checks,
      summary: `🐧 Audyt ${isUbuntu ? "Ubuntu Desktop" : "Desktop"}: ${okCount}/${checks.length} sprawne.`,
    };
  }

  // Tryb przeglądarkowy
  const colabCfg = isColabConfigured();
  const colabSt = colabCfg ? await checkActiveColabHealth(3500) : null;
  checks.push({
    id: "web-colab",
    label: "Google Colab GPU",
    ok: !colabCfg || colabSt?.state === "online",
    detail: colabCfg
      ? colabSt?.state === "online"
        ? `Aktywny: ${colabSt.gpu || "GPU"} · ${colabSt.model}`
        : `Tunel nie odpowiada (${colabSt?.error || "wygasły"})`
      : "Niepołączony (możesz podłączyć 1 kliknięciem ze schowka).",
  });
  return {
    platform: "web",
    checks,
    summary: `🌐 Audyt Web: ${checks.filter((c) => c.ok).length}/${checks.length} sprawne.`,
  };
}

/**
 * Główny silnik wielopoziomowej samonaprawy JARVIS-a:
 * - `quick`: natychmiastowa naprawa runtime + reset cooldownów + kontrola limitu CU Colab + głos + mózg.
 * - `full`: wszystko z `quick` + audyt i budzenie usług Android APK / Ubuntu Desktop.
 * - `code_fix`: analiza ostatnich błędów z dziennika i uruchomienie bezpiecznej misji naprawy kodu w Jarvis Forge (Ubuntu).
 */
export async function runAutonomousSelfRepair(opts: {
  level?: "quick" | "full" | "code_fix";
  problemDescription?: string;
  onStep?: (msg: string) => void;
} = {}): Promise<SelfRepairReport> {
  const level = opts.level || "full";
  const steps: string[] = [];
  const note = (m: string) => {
    steps.push(m);
    opts.onStep?.(m);
  };

  // Poziom 1: reset zablokowanych bezpieczników AutoCore + kontrola limitu CU Google Colab + runAndFix + głos
  note("Resetuję wygasłe blokady i cooldowny dostawców AI…");
  try {
    resetHealth();
    note("✓ Wyczyszczono blokady/cooldowny dostawców AI");
  } catch {
    /* ignore */
  }

  if (isColabConfigured()) {
    const usage = getColabUsageSummary(store.settings.modalUrl);
    if (usage.limits.exceeded && usage.config.autoDisconnectOnLimit) {
      note(`🛡 ${usage.limits.reason} — automatycznie odłączam Google Colab i przełączam na zapas.`);
      await disconnectColab();
    }
  }

  const heal = await runAndFix((m) => note(m));

  try {
    const vg = await checkPinnedVoice();
    if (vg.changed && vg.to) {
      store.setSettings({ voiceName: vg.to });
      note(`✓ Naprawiono głos TTS: przełączono z „${vg.from}” na „${vg.to}”`);
    }
  } catch {
    /* brak głosów w tym środowisku */
  }

  let platformAudit: PlatformAuditResult | undefined;
  if (level === "full" || level === "code_fix") {
    note("Skanuję platformę (Android APK / Ubuntu Desktop) i usługi lokalne…");
    platformAudit = await auditAndWakePlatform({ wakeServices: true });
    note(`✓ ${platformAudit.summary}`);
  }

  // Poziom 3: autonomiczna naprawa kodu JARVIS-a przez Jarvis Forge Autopilot (z checkpointem, testami i rollbackiem)
  if (level === "code_fix") {
    const recentErrors = getEvents(25)
      .filter((e) => e.level === "error")
      .slice(-5);
    const diagLines = recentErrors.map((e) => {
      const d = diagnoseError(e.message, { scope: e.scope });
      return `- [${e.scope}] ${e.message.slice(0, 140)} → prawdopodobna przyczyna: ${d.cause}`;
    });
    const problemCore = (opts.problemDescription || "").trim()
      || (diagLines.length ? `Napraw wykryte błędy z dziennika JARVIS-a:\n${diagLines.join("\n")}` : "Wykonaj przegląd zdrowia kodu JARVIS-a i napraw wykryte regresje bez osłabiania testów.");

    const goal = [
      "AUTONOMICZNA SAMONAPRAWA KODU JARVIS-A (z checkpointem i testami):",
      problemCore,
      "Wymagania twarde: zrób małą, precyzyjną poprawkę root-cause, NIE osłabiaj istniejących testów, uruchom testy oraz npm run build i zgłoś wynik.",
    ].join("\n");

    const { requestConsent } = await import("./permissions");
    const allowed = await requestConsent("autopilot_run", { goal: goal.slice(0, 220), source: "jarvis_self_repair" });
    if (!allowed) {
      note("🛡 Anulowano uruchomienie samonaprawy kodu w Forge (brak zgody użytkownika).");
      return {
        ok: heal.ok,
        level,
        steps,
        platformAudit,
        summary: `${heal.summary} (Samonaprawa kodu anulowana — wymaga Twojego potwierdzenia).`,
      };
    }

    try {
      note("Łączę z Jarvis Forge (Ubuntu) w celu uruchomienia bezpiecznej misji samonaprawy kodu…");
      const { startAutopilotRun } = await import("./forgeClient");
      const run = await startAutopilotRun({
        goal,
        costPolicy: "zero_cost",
        initiatedBy: "agent",
      });
      const rid = run.runId || run.run?.id || "?";
      note(`🚀 Uruchomiono bezpieczną samonaprawę kodu w Jarvis Forge (ID: ${rid}, status: ${run.status})`);
      return {
        ok: true,
        level,
        steps,
        platformAudit,
        forgeRunId: rid,
        summary: `🛠 Samonaprawa kodu uruchomiona w Jarvis Forge (${rid} · ${run.status}). Runtime: ${heal.summary}`,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      note(`⚠ Jarvis Forge nieosiągalny (${errMsg}). Naprawiono warstwę runtime; do naprawy kodu uruchom na Ubuntu: ./scripts/jarvis-ubuntu-doctor.sh --fix`);
      return {
        ok: heal.ok,
        level,
        steps,
        platformAudit,
        summary: `${heal.summary} (Samonaprawa kodu wymaga działającego Jarvis Forge na Ubuntu: ./scripts/jarvis-ubuntu-doctor.sh --fix).`,
      };
    }
  }

  return {
    ok: heal.ok,
    level,
    steps,
    platformAudit,
    summary: platformAudit ? `${heal.summary} ${platformAudit.summary}` : heal.summary,
  };
}
