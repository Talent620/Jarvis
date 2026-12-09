// === Ujednolicony 5-stanowy kontrakt wykonania i rejestr możliwości pulpitu ===
// S9 / Chrome 79 (ES2019) safe: bez flagi /u, bez lookbehind, bez klas Unicode ani .replaceAll / .at.

export type DesktopOutcomeStatus =
  | "SUCCESS"
  | "FAILED"
  | "PERMISSION_REQUIRED"
  | "UNAVAILABLE"
  | "UNVERIFIED";

export type DesktopChannel =
  | "desktop-local"
  | "android-adb"
  | "android-ws"
  | "browser"
  | "network";

export interface DesktopToolOutcome {
  status: DesktopOutcomeStatus;
  channel: DesktopChannel;
  action: string;
  summary: string;
  detail?: string;
  fixHint?: string;
  verified: boolean;
}

const SENSITIVE_TOKEN_RE = /\b(?:KGAT_[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{16,})\b/g;

function sanitizeText(raw: string): string {
  return String(raw || "")
    .replace(SENSITIVE_TOKEN_RE, "[REDACTED]")
    .trim();
}

export function formatDesktopOutcome(outcome: DesktopToolOutcome): string {
  const summary = sanitizeText(outcome.summary);
  const detail = outcome.detail ? sanitizeText(outcome.detail) : "";
  const fixHint = outcome.fixHint ? sanitizeText(outcome.fixHint) : "";
  const lines = [`[${outcome.status}][${outcome.channel}] ${summary}`];
  if (detail) lines.push(detail);
  if (fixHint) lines.push(`Wskazówka: ${fixHint}`);
  return lines.join("\n");
}

export function classifyDesktopError(
  rawError: string,
  channel: DesktopChannel = "desktop-local",
): { status: DesktopOutcomeStatus; channel: DesktopChannel; reason: string; fixHint?: string } {
  const err = sanitizeText(rawError);
  const low = err.toLowerCase();

  // Wyraźna separacja kanału Android ADB od lokalnego pulpitu Ubuntu
  if (
    channel === "android-adb" ||
    /\badb\b|ensure adb is enabled|uiautomator dump|brak podłączonego urządzenia adb/i.test(err)
  ) {
    return {
      status: "UNAVAILABLE",
      channel: "android-adb",
      reason:
        "Błąd dotyczy wyłącznie mostka ADB dla telefonu Android — nie dotyczy lokalnego pulpitu Ubuntu. Jeśli chcesz sterować tym komputerem, użyj lokalnych narzędzi desktop_* / XDG Desktop Portal.",
      fixHint: "Dla Androida włącz debugowanie USB / sparuj APK przez Wi-Fi. Dla Ubuntu nie potrzebujesz ADB.",
    };
  }

  // Wayland Portal ScreenCast / RemoteDesktop odmowa uprawnień lub anulowanie okna
  if (
    /err:wayland-portal-permission|err:no-source|\bscreencast\b|\bremotedesktop\b|\bxdg-desktop-portal\b|portal.*(?:denied|cancelled|permission)|permission\s*denied/i.test(
      low,
    )
  ) {
    return {
      status: "PERMISSION_REQUIRED",
      channel: "desktop-local",
      reason:
        "System Wayland wymaga zgody w oknie XDG Desktop Portal (ScreenCast / RemoteDesktop) na dostęp do ekranu lub wejścia.",
      fixHint: "Zatwierdź udostępnienie ekranu w oknie systemowym GNOME i upewnij się, że działa xdg-desktop-portal oraz pipewire.",
    };
  }

  // Izolacja okien/przestrzeni roboczych Wayland bez rozszerzenia JARVIS GNOME Bridge
  if (/err:wayland-window-move-unavailable|err:wayland-workspace-unavailable|err:wayland-window-list/i.test(low)) {
    return {
      status: "UNAVAILABLE",
      channel: "desktop-local",
      reason:
        "Sesja Wayland izoluje listę lub przemieszczanie obcych okien i obszarów roboczych na poziomie kompozytora.",
      fixHint:
        "Zainstaluj lokalne rozszerzenie scripts/jarvis-gnome-bridge/install.sh (bezpieczny D-Bus bez Eval) lub opcjonalnie przełącz sesję na X11.",
    };
  }

  // Brak narzędzia sterującego wejściem na Wayland (nie wymuszaj X11 jako jedynej drogi)
  if (/err:wayland-ydotool-missing|err:wayland-hotkey-unsupported/i.test(low)) {
    return {
      status: "UNAVAILABLE",
      channel: "desktop-local",
      reason:
        "Na sesji Wayland brakuje aktywnego narzędzia wejścia (ydotool/wtype) lub dostępu do /dev/uinput / XDG RemoteDesktop Portal.",
      fixHint: "Zainstaluj: sudo apt install -y ydotool wtype && sudo systemctl enable --now ydotoold",
    };
  }

  if (/err:not-found|err:unsupported|err:linux-xdotool-missing|err:no-window-manager/i.test(low)) {
    return {
      status: "UNAVAILABLE",
      channel,
      reason: err || "Narzędzie lub funkcja nie jest dostępna w bieżącym środowisku.",
    };
  }

  if (/unverified|nie potwierdzono|brak potwierdzenia/i.test(low)) {
    return {
      status: "UNVERIFIED",
      channel,
      reason: err,
    };
  }

  return {
    status: "FAILED",
    channel,
    reason: err || "Nieznany błąd wykonania.",
  };
}

export interface DiagnosticCheckSummary {
  id: string;
  label?: string;
  status: string;
  detail?: string;
}

export function buildLiveDesktopCapabilityPrompt(
  diag: { sessionType?: string; checks?: DiagnosticCheckSummary[] } | null | undefined,
): string {
  if (!diag || typeof diag !== "object") return "";
  const session = String(diag.sessionType || "unknown").toLowerCase();
  const checks = Array.isArray(diag.checks) ? diag.checks : [];
  const interesting = ["audio", "xdg_portal", "omni_stack", "terminal", "gnome_bridge", "ollama_models"];
  const picked: string[] = [];
  for (const id of interesting) {
    const c = checks.find((x) => x && x.id === id);
    if (!c) continue;
    const rawDetail = sanitizeText(String(c.detail || "")).slice(0, 48);
    picked.push(`${id}=${c.status}${rawDetail ? `(${rawDetail})` : ""}`);
  }
  const capsLine = picked.length ? picked.join("; ") : "brak danych diagnostycznych";
  const block = [
    `[MOZLIWOSCI_PULPITU session=${session}] ${capsLine}.`,
    "ZASADA: Funkcji oznaczonych warn/missing/error/disabled NIE ogłaszaj jako gotowych. Lokalny pulpit != ADB telefonu.",
  ].join(" ");
  return block.length > 540 ? block.slice(0, 537) + "..." : block;
}
