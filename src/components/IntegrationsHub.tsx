import { useCallback, useEffect, useState } from "react";
import {
  Blocks,
  ChevronDown,
  ChevronUp,
  Cloud,
  Cpu,
  Globe,
  HardDrive,
  Link2,
  Mail,
  Play,
  RefreshCw,
  Server,
  Sliders,
  Unplug,
  Users,
} from "lucide-react";
import Modal from "./Modal";
import {
  applyLightweightLocalProfile,
  probeAllIntegrations,
  probeIntegration,
  type IntegrationId,
  type IntegrationSnapshot,
} from "../lib/integrationsHub";
import { connectColabFromClipboard, disconnectColab } from "../lib/colabConnect";
import { hasColabApiCredentials, startAndConnectColabAuto } from "../lib/colabAutoLauncher";
import { wakeModalGpu } from "../lib/modalControl";
import { findOllamaServer } from "../lib/privateMode";
import { desktop, isDesktop, openOnPc, probeBrowserAwarenessOnPc, type BrowserAwarenessSnapshot } from "../lib/desktop";
import { store } from "../lib/store";
import { toast } from "../lib/toast";
import type { SettingsTab } from "../lib/settingsModel";

const ICON_MAP: Record<IntegrationId, typeof Cpu> = {
  colab: Cpu,
  modal: Server,
  ollama: HardDrive,
  cloud: Cloud,
  mail: Mail,
  salesos: Users,
  siteos: Globe,
  mcp: Blocks,
};

function geminiRadarBadge(state?: string): string {
  if (state === "generating") return "⚡ Generuje odpowiedź";
  if (state === "finished") return "✅ Zakończyło";
  if (state === "waiting_for_prompt") return "⏳ Oczekuje na polecenie";
  if (state === "not_open") return "○ Nieotwarte";
  if (state === "unauthorized") return "🔒 Wymaga parowania";
  return "⚠ Nie udało się potwierdzić";
}

export interface IntegrationsHubProps {
  embedded?: boolean;
  onOpenSettings?: () => void;
  onOpenSettingsTab?: (tab: SettingsTab, anchor?: string) => void;
  onOpenScreen?: (screenId: string) => void;
  onClose?: () => void;
}

export function IntegrationsHubContent({
  onOpenSettings,
  onOpenSettingsTab,
  onOpenScreen,
}: IntegrationsHubProps) {
  const openTab = (tab: SettingsTab, anchor?: string) => {
    if (onOpenSettingsTab) onOpenSettingsTab(tab, anchor);
    else onOpenSettings?.();
  };
  const [items, setItems] = useState<IntegrationSnapshot[]>([]);
  const [browserRadar, setBrowserRadar] = useState<BrowserAwarenessSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string>("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [pairCode, setPairCode] = useState<string>("");

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [res, radar] = await Promise.all([probeAllIntegrations(), probeBrowserAwarenessOnPc()]);
      setItems(res);
      setBrowserRadar(radar);
    } finally {
      setLoading(false);
    }
  }, []);

  const checkGeminiNow = async () => {
    setBusyId("gemini-radar");
    try {
      const radar = await probeBrowserAwarenessOnPc();
      setBrowserRadar(radar);
      toast(`Radar Gemini: ${geminiRadarBadge(radar.geminiState)}`);
    } finally {
      setBusyId("");
    }
  };

  const openAiStudio = async () => {
    const url = "https://aistudio.google.com";
    if (isDesktop()) {
      const res = await openOnPc(url);
      toast(res);
      return;
    }
    if (typeof window !== "undefined") {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const refreshOne = async (id: IntegrationId) => {
    setBusyId(`check:${id}`);
    try {
      const snap = await probeIntegration(id);
      setItems((prev) => prev.map((it) => (it.id === id ? snap : it)));
      toast(`${snap.title}: ${snap.stateLabel}`);
    } finally {
      setBusyId("");
    }
  };

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handlePrimaryAction = async (it: IntegrationSnapshot) => {
    setBusyId(`act:${it.id}`);
    try {
      if (it.id === "colab") {
        if (hasColabApiCredentials()) {
          toast("Uruchamiam serwer Google Colab GPU…");
          const res = await startAndConnectColabAuto();
          toast(res.message);
        } else {
          const clip = await connectColabFromClipboard();
          if (clip.ok) {
            toast(clip.message);
          } else {
            openTab("voice", "set-colab");
          }
        }
      } else if (it.id === "modal") {
        if (it.state === "unconfigured") {
          openTab("ai");
        } else {
          const st = await wakeModalGpu();
          toast(st.message || "Sprawdzono Modal GPU");
        }
      } else if (it.id === "ollama") {
        const det = await findOllamaServer();
        if (det?.ok) {
          const model = det.models[0] || "qwen2.5:3b";
          store.setSettings({ ollamaUrl: det.url, provider: "ollama", model });
          toast(`Połączono z lokalną Ollamą (${model}) ✓`);
        } else {
          openTab("ai");
        }
      } else if (it.id === "cloud") {
        openTab("ai");
      } else if (it.id === "mail") {
        openTab("integrations");
      } else if (it.id === "salesos") {
        if (it.state === "detected") {
          store.setSettings({ salesOsUrl: "http://127.0.0.1:3000" });
          toast("Połączono lokalny AI Sales OS (:3000) ✓");
        } else {
          openTab("integrations", "set-salesos");
        }
      } else if (it.id === "siteos") {
        if (it.state === "detected") {
          store.setSettings({ siteOsUrl: "http://127.0.0.1:3210" });
          toast("Połączono lokalny serwer Site OS (:3210) ✓");
        } else {
          onOpenScreen?.("web");
        }
      } else if (it.id === "mcp") {
        if (isDesktop() && desktop()?.browserBridge) {
          const issued = await desktop()!.browserBridge!({ action: "pair" });
          if (issued.ok && issued.code) {
            setPairCode(issued.code);
            toast(`Kod parowania BrowserBridge: ${issued.code} (ważny 2 min)`);
          }
        } else {
          openTab("integrations");
        }
      }
      await refreshAll();
    } finally {
      setBusyId("");
    }
  };

  const handleDisconnect = async (id: IntegrationId) => {
    setBusyId(`disc:${id}`);
    try {
      if (id === "colab") {
        await disconnectColab();
        toast("Odłączono Google Colab GPU");
      } else if (id === "modal") {
        store.setSettings({ modalUrl: "", modalVoiceUrl: "" });
        toast("Odłączono Modal Serverless");
      } else if (id === "ollama") {
        store.setSettings({ ollamaUrl: "", onDeviceOnly: false, provider: "auto" });
        toast("Odłączono lokalną Ollamę");
      } else if (id === "salesos") {
        store.setSettings({ salesOsUrl: "", salesOsToken: "" });
        toast("Odłączono AI Sales OS");
      } else if (id === "siteos") {
        store.setSettings({ siteOsUrl: "", siteOsToken: "" });
        toast("Odłączono zewnętrzny Site OS");
      } else if (id === "mcp") {
        if (desktop()?.browserBridge) await desktop()!.browserBridge!({ action: "revoke" });
        toast("Wycofano sesje BrowserBridge");
      }
      await refreshAll();
    } finally {
      setBusyId("");
    }
  };

  const onlineCount = items.filter((i) => i.state === "online" || i.state === "ready").length;

  return (
    <div className="ihub-wrap">
      <div className="ihub-summary">
        <div>
          <strong>Kreator połączeń i usług</strong>
          <p className="muted" style={{ margin: "2px 0 0", fontSize: 12.5 }}>
            Automatycznie wykrywa lokalne usługi i prowadzi krok po kroku bez ręcznego wpisywania portów.
          </p>
        </div>
        <div className="ihub-summary-right">
          <span className="ihub-count-pill num-tab">{onlineCount}/{items.length || 8} aktywnych</span>
          <button
            type="button"
            className="btn"
            style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "8px 12px" }}
            disabled={loading}
            onClick={() => void refreshAll()}
          >
            <RefreshCw size={14} className={loading ? "spin" : ""} aria-hidden="true" /> Odśwież
          </button>
        </div>
      </div>

      {pairCode && (
        <div className="ihub-pair-banner" role="status">
          <div>
            <strong>Kod parowania wtyczki BrowserBridge:</strong>{" "}
            <code className="ihub-pair-code num-tab">{pairCode}</code>
            <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
              Otwórz opcje wtyczki z katalogu <code>extension/browser-bridge</code> w Chrome lub Firefox i wpisz powyższy kod (ważny 2 minuty).
            </div>
          </div>
          <button type="button" className="chip" onClick={() => setPairCode("")}>Ukryj</button>
        </div>
      )}

      <div className="ihub-pair-banner" role="region" aria-label="Radar Przeglądarki i Gemini">
        <div>
          <strong>Radar Ubuntu, Przeglądarki &amp; Gemini Web:</strong>{" "}
          <span className={`ihub-badge is-${browserRadar?.geminiState === "generating" || browserRadar?.geminiState === "finished" ? "online" : browserRadar?.connected ? "ready" : "unconfigured"}`}>
            {geminiRadarBadge(browserRadar?.geminiState)}
          </span>
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
            Sesja: {browserRadar ? browserRadar.session.toUpperCase() : "—"} · Przeglądarki:{" "}
            {browserRadar?.runningBrowsers?.length
              ? browserRadar.runningBrowsers.map((b) => b.label).join(", ")
              : "brak wykrytych"}
            {browserRadar?.connected
              ? ` · Otwarte karty: ${browserRadar.tabsCount}${browserRadar.activeTabTitle ? ` (${browserRadar.activeTabTitle.slice(0, 36)})` : ""}`
              : ""}
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button
            type="button"
            className="btn"
            style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "8px 12px", fontSize: 12.5 }}
            disabled={busyId !== ""}
            onClick={() => void checkGeminiNow()}
          >
            🔍 Sprawdź Gemini
          </button>
          <button
            type="button"
            className="btn primary"
            style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "8px 12px", fontSize: 12.5 }}
            onClick={() => void openAiStudio()}
          >
            ✨ Otwórz AI Studio
          </button>
        </div>
      </div>

      <div className="ihub-grid">
        {items.map((it) => {
          const Icon = ICON_MAP[it.id];
          const isExp = Boolean(expanded[it.id]);
          const canDisconnect =
            (it.id === "colab" || it.id === "modal" || it.id === "ollama" || it.id === "salesos" || it.id === "siteos" || it.id === "mcp") &&
            (it.state === "online" || it.state === "ready");
          const primaryLabel =
            it.id === "colab"
              ? hasColabApiCredentials()
                ? "Uruchom GPU"
                : "Połącz"
              : it.id === "modal" && it.state !== "unconfigured"
                ? "Wybudź"
                : it.id === "siteos" && it.state !== "detected"
                  ? "Otwórz Kreator"
                  : it.id === "mcp" && isDesktop()
                    ? "Sparuj przeglądarkę"
                    : it.state === "detected"
                      ? "Połącz (1 klik)"
                      : it.state === "online" || it.state === "ready"
                        ? "Konfiguruj"
                        : "Połącz";

          return (
            <article key={it.id} className={`ihub-card is-${it.state}`}>
              <div className="ihub-card-head">
                <div className="ihub-ico-well">
                  <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
                </div>
                <div className="ihub-head-copy">
                  <div className="ihub-title-row">
                    <strong>{it.title}</strong>
                    <span className={`ihub-badge is-${it.state}`}>{it.stateLabel}</span>
                  </div>
                  <span className="muted" style={{ fontSize: 12 }}>{it.subtitle}</span>
                </div>
              </div>

              <p className="ihub-verdict">{it.userVerdict}</p>

              <div className="ihub-actions">
                <button
                  type="button"
                  className="btn primary"
                  style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "8px 13px", fontSize: 12.5 }}
                  disabled={busyId !== ""}
                  onClick={() => void handlePrimaryAction(it)}
                >
                  {it.state === "detected" || it.state === "unconfigured" ? (
                    <Link2 size={14} aria-hidden="true" />
                  ) : (
                    <Play size={14} aria-hidden="true" />
                  )}{" "}
                  {primaryLabel}
                </button>

                <button
                  type="button"
                  className="btn"
                  style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "8px 12px", fontSize: 12.5 }}
                  disabled={busyId !== ""}
                  onClick={() => void refreshOne(it.id)}
                >
                  <RefreshCw size={13} aria-hidden="true" /> Sprawdź
                </button>

                {it.id === "ollama" && (
                  <button
                    type="button"
                    className="btn"
                    style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "8px 12px", fontSize: 12.5 }}
                    onClick={() => {
                      const msg = applyLightweightLocalProfile();
                      toast(msg);
                      void refreshOne("ollama");
                    }}
                    title="O3: Ustaw oszczędny model lokalny bez podwójnego obciążania pamięci RAM"
                  >
                    <Sliders size={13} aria-hidden="true" /> Lekki profil
                  </button>
                )}

                {canDisconnect && (
                  <button
                    type="button"
                    className="btn"
                    style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "8px 12px", fontSize: 12.5 }}
                    disabled={busyId !== ""}
                    onClick={() => void handleDisconnect(it.id)}
                  >
                    <Unplug size={13} aria-hidden="true" /> Odłącz
                  </button>
                )}

                <button
                  type="button"
                  className="ihub-tech-toggle"
                  aria-expanded={isExp}
                  onClick={() => setExpanded((prev) => ({ ...prev, [it.id]: !prev[it.id] }))}
                >
                  <span>Raport</span>
                  {isExp ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              </div>

              {isExp && (
                <div className="ihub-tech-box">
                  {it.technicalReport.map((line, idx) => (
                    <div key={idx} className="ihub-tech-line">{line}</div>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

export default function IntegrationsHub({
  embedded = false,
  onClose,
  onOpenSettings,
  onOpenSettingsTab,
  onOpenScreen,
}: IntegrationsHubProps) {
  if (embedded) {
    return (
      <IntegrationsHubContent
        embedded
        onOpenSettings={onOpenSettings}
        onOpenSettingsTab={onOpenSettingsTab}
        onOpenScreen={onOpenScreen}
        onClose={onClose}
      />
    );
  }
  return (
    <Modal
      title="Centrum Połączeń i Integracji"
      ariaLabel="Centrum Połączeń i Integracji"
      className="panel-xl"
      onClose={onClose || (() => {})}
      foot={
        <button type="button" className="btn" onClick={onClose}>
          Zamknij
        </button>
      }
    >
      <IntegrationsHubContent
        onOpenSettings={onOpenSettings}
        onOpenSettingsTab={onOpenSettingsTab}
        onOpenScreen={onOpenScreen}
        onClose={onClose}
      />
    </Modal>
  );
}
