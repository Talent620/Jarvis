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
import { desktop, isDesktop } from "../lib/desktop";
import { store } from "../lib/store";
import { toast } from "../lib/toast";
import type { SettingsTab } from "../lib/settingsModel";
import { MAX_AUTONOMOUS_SPEND, PROVIDER_CATALOG } from "../lib/omni/freeApiNetwork";
import type { OmniDesktopStatus, OmniIntegrationItem } from "../lib/desktop";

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
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string>("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [pairCode, setPairCode] = useState<string>("");
  const [omniStatus, setOmniStatus] = useState<OmniDesktopStatus | null>(null);
  const [omniReg, setOmniReg] = useState<Record<string, OmniIntegrationItem>>({});
  const [vaultNames, setVaultNames] = useState<string[]>([]);
  const [showAllApi, setShowAllApi] = useState(false);
  const [tgStatus, setTgStatus] = useState<{
    configured?: boolean;
    running?: boolean;
    pairedChatCount?: number;
    maskedBotHint?: string;
    activePairCode?: string | null;
    lastError?: string | null;
  } | null>(null);
  const [tgTokenDraft, setTgTokenDraft] = useState("");
  const [hwTier, setHwTier] = useState<{ label?: string; summary?: string; ftsMaxFiles?: number; recommendedLocalModel?: string | null } | null>(null);
  const [migMsg, setMigMsg] = useState("");
  const [ubuntuAudio, setUbuntuAudio] = useState<{
    defaultSink?: string;
    defaultSource?: string;
    sourceMuted?: boolean | null;
    volumePercent?: number | null;
    headset?: { detected: boolean; label: string; splitRouting: boolean; active: boolean };
  } | null>(null);
  const [ubuntuAudioMsg, setUbuntuAudioMsg] = useState("");
  const [safeInfo, setSafeInfo] = useState<{ available?: boolean; backend?: string; fallbackActive?: boolean } | null>(null);
  const [dlGuardian, setDlGuardian] = useState<{
    running?: boolean;
    activeWatchers?: number;
    recent?: Array<{ id: string; name: string; label: string; indexed: boolean; quickPrompt: string }>;
  } | null>(null);
  const [extPair, setExtPair] = useState<{
    pairingCode?: string;
    unpackedDir?: string;
    firefoxXpiPath?: string;
    wsUrl?: string;
    detectedBrowsers?: Array<{ id: string; label: string; loadHint: string }>;
  } | null>(null);
  const [extMsg, setExtMsg] = useState("");
  const [tsInfo, setTsInfo] = useState<{
    installed?: boolean;
    running?: boolean;
    tailscaleIps?: string[];
    magicDns?: string;
    peerCount?: number;
    installHint?: string;
  } | null>(null);

  const refreshTgAndHw = useCallback(async () => {
    const d = desktop();
    if (!d) return;
    if (typeof d.telegramStatus === "function") {
      const st = await d.telegramStatus().catch(() => null);
      if (st && st.ok) setTgStatus(st);
    }
    if (typeof d.hardwareTier === "function") {
      const hw = await d.hardwareTier().catch(() => null);
      if (hw && hw.ok) setHwTier(hw);
    }
    if (typeof d.audioDevices === "function") {
      const aud = await d.audioDevices().catch(() => null);
      if (aud && aud.ok) setUbuntuAudio(aud);
    }
    if (typeof d.safeStorageInfo === "function") {
      const sf = await d.safeStorageInfo().catch(() => null);
      if (sf && sf.ok) setSafeInfo(sf);
    }
    if (typeof d.downloadsGuardianStatus === "function") {
      const dg = await d.downloadsGuardianStatus().catch(() => null);
      if (dg && dg.ok) setDlGuardian(dg);
    }
    if (typeof d.tailscaleStatus === "function") {
      const ts = await d.tailscaleStatus().catch(() => null);
      if (ts && ts.ok) setTsInfo(ts);
    }
  }, []);

  const refreshOmni = useCallback(async () => {
    const d = desktop();
    if (!d?.omniStatus) return;
    try {
      const [st, reg, sec] = await Promise.all([
        d.omniStatus(),
        d.omniIntegrations ? d.omniIntegrations() : Promise.resolve({ ok: false, registry: { v: 1, items: {} } }),
        d.omniVaultSecrets ? d.omniVaultSecrets() : Promise.resolve({ ok: false, names: [], status: { initialized: false, unlocked: false } }),
      ]);
      setOmniStatus(st);
      setOmniReg(reg.registry?.items || {});
      setVaultNames(Array.isArray(sec.names) ? sec.names : []);
    } catch {
      /* brak mostka desktopowego */
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await probeAllIntegrations();
      setItems(res);
    } finally {
      setLoading(false);
    }
  }, []);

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
    void refreshTgAndHw();
    void refreshOmni();
  }, [refreshAll, refreshTgAndHw, refreshOmni]);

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

      <div className="journal-card" style={{ padding: 12, marginBottom: 14, display: "grid", gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div>
            <strong>API Provider Center &amp; Przenośny Sejf (limit autonomiczny: ${MAX_AUTONOMOUS_SPEND})</strong>
            <div className="muted" style={{ fontSize: 12 }}>
              Tryb: <b>{omniStatus?.mode || (isDesktop() ? "DESKTOP" : "WEB")}</b> · Sejf:{" "}
              <b>
                {omniStatus?.vault.unlocked
                  ? `ODBLOKOWANY (${vaultNames.length} kluczy)`
                  : omniStatus?.vault.initialized
                    ? "ZABLOKOWANY"
                    : "NIEUTWORZONY"}
              </b>
            </div>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn primary"
              style={{ width: "auto", marginTop: 0, minHeight: 44 }}
              onClick={async () => {
                const d = desktop();
                if (!d?.omniVaultIngest) {
                  toast("Przenośny sejf AES-256-GCM wymaga aplikacji desktopowej.");
                  return;
                }
                const mode = omniStatus?.vault.initialized ? "unlock" : "vault-init";
                const res = await d.omniVaultIngest({ mode });
                if (res.ok) toast(mode === "vault-init" ? "Utworzono sejf." : "Sejf odblokowany.");
                await refreshOmni();
              }}
            >
              {omniStatus?.vault.unlocked ? "Zmień/dodaj w sejfie" : omniStatus?.vault.initialized ? "Odblokuj sejf" : "Utwórz sejf"}
            </button>
            <button
              type="button"
              className="btn"
              style={{ width: "auto", marginTop: 0, minHeight: 44 }}
              onClick={async () => {
                const d = desktop();
                if (!d?.omniPanicLock) {
                  toast("Panic Lock dostępny w aplikacji desktopowej (Ctrl+Shift+K).");
                  return;
                }
                await d.omniPanicLock();
                toast("PANIC LOCK aktywowany — sejf zamknięty i żądania przerwane.");
                await refreshOmni();
              }}
            >
              Panic Lock (Ctrl+Shift+K)
            </button>
            <button
              type="button"
              className="btn"
              style={{ width: "auto", marginTop: 0, minHeight: 44 }}
              onClick={() => setShowAllApi((s) => !s)}
            >
              {showAllApi ? "Tylko darmowe" : `Pokaż wszystkie (${PROVIDER_CATALOG.length})`}
            </button>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 8 }}>
          {PROVIDER_CATALOG.filter((p) =>
            showAllApi ? true : p.billing === "FREE" || p.billing === "FREE_LIMITED" || p.billing === "LOCAL" || p.billing === "TRIAL",
          ).map((p) => {
            const reg = omniReg[`ai.${p.id}`];
            const hasKey = vaultNames.indexOf(`api.${p.id}`) >= 0;
            return (
              <div key={p.id} className="journal-card" style={{ padding: 8, fontSize: 12, display: "grid", gap: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                  <b>{p.label}</b>
                  <span className={`ows-badge ${p.billing === "PAID_ONLY" || p.billing === "DEPRECATED" ? "is-warn" : "is-accent"}`}>
                    {p.billing}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: 11.5 }}>
                  {p.defaultFreeModel || "wymaga wyboru"} · {p.trainsOnFreeData === false ? "bez trenowania" : p.trainsOnFreeData === true ? "trenuje na Free" : "polityka nieznana"}
                  {hasKey ? " · klucz w sejfie ✓" : ""}
                  {reg ? ` · ${reg.state}: ${reg.detail}` : ""}
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {p.id !== "ollama" && p.billing !== "DEPRECATED" && (
                    <button
                      type="button"
                      className="chip"
                      onClick={async () => {
                        const d = desktop();
                        if (!d?.omniVaultIngest) {
                          toast("Zero-Context Key Ingestion działa w aplikacji desktopowej.");
                          return;
                        }
                        const res = await d.omniVaultIngest({
                          mode: "secret",
                          secretName: `api.${p.id}`,
                          title: `Klucz API: ${p.label}`,
                          label: "Wklej klucz (nie trafi do LLM, logów ani DOM)",
                        });
                        if (res.ok) toast(`Zapisano klucz ${p.id} w sejfie.`);
                        await refreshOmni();
                      }}
                    >
                      Wklej klucz (Zero-Context)
                    </button>
                  )}
                  {p.sourceUrl && p.billing !== "DEPRECATED" && (
                    <button
                      type="button"
                      className="chip"
                      onClick={async () => {
                        const d = desktop();
                        if (d?.omniBlindAuthOpen) {
                          await d.omniBlindAuthOpen(p.sourceUrl);
                          toast("Otwarto izolowany portal Blind Auth.");
                        }
                      }}
                    >
                      Blind Auth Portal
                    </button>
                  )}
                  {p.billing !== "DEPRECATED" && (
                    <button
                      type="button"
                      className="chip"
                      onClick={async () => {
                        const d = desktop();
                        if (!d?.omniProviderTest) {
                          toast("Test połączenia wymaga aplikacji desktopowej.");
                          return;
                        }
                        const res = await d.omniProviderTest(p.id);
                        toast(`${p.id}: ${res.item.state} (${res.item.detail})`);
                        await refreshOmni();
                      }}
                    >
                      Testuj
                    </button>
                  )}
                </div>
              </div>
            );
          })}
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

      {isDesktop() && (
        <div className="ihub-card" style={{ marginTop: 12, padding: 14, display: "grid", gap: 10 }} data-testid="ihub-telegram-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>📡 Prywatny Telegram (Sterowanie z ulicy · Fail-Closed)</div>
            <span className="tag">
              {tgStatus?.running ? "AKTYWNY" : tgStatus?.configured ? "ZATRZYMANY" : "NIEUSTAWIONY"} · Sparowane: {tgStatus?.pairedChatCount || 0}
            </span>
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            Wklej token od <b>@BotFather</b> (zapisywany wyłącznie w procesie głównym z uprawnieniami 0600 — pole czyści się natychmiast). Potem wygeneruj 6-cyfrowy kod i wyślij na Telegramie <code>/pair KOD</code>.
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              type="password"
              value={tgTokenDraft}
              onChange={(e) => setTgTokenDraft(e.target.value)}
              placeholder={tgStatus?.maskedBotHint ? `Token zapisany (${tgStatus.maskedBotHint}) — wpisz nowy aby zmienić` : "Token z @BotFather…"}
              style={{ flex: "1 1 240px", minHeight: 44 }}
              aria-label="Token bota Telegram"
            />
            <button
              type="button"
              className="btn primary"
              style={{ width: "auto", marginTop: 0, minHeight: 44 }}
              onClick={() => {
                const tok = tgTokenDraft.trim();
                if (!tok) return;
                setTgTokenDraft("");
                void desktop()?.telegramConfigure?.({ token: tok, enabled: true }).then((st) => {
                  setTgStatus(st);
                  toast("📡 Token Telegram zapisany w procesie głównym — bot uruchomiony.");
                });
              }}
            >
              Zapisz i uruchom
            </button>
            <button
              type="button"
              className="btn"
              style={{ width: "auto", marginTop: 0, minHeight: 44 }}
              onClick={() => {
                void desktop()?.telegramPairCode?.().then((res) => {
                  if (res?.ok && res.code) {
                    void refreshTgAndHw();
                    toast(`Kod parowania (5 min): /pair ${res.code}`);
                  }
                });
              }}
            >
              Generuj kod parowania
            </button>
            <button
              type="button"
              className="btn"
              style={{ width: "auto", marginTop: 0, minHeight: 44 }}
              onClick={() => {
                const fn = tgStatus?.running ? desktop()?.telegramStop : desktop()?.telegramStart;
                void fn?.().then(() => void refreshTgAndHw());
              }}
            >
              {tgStatus?.running ? "Zatrzymaj" : "Start"}
            </button>
            <button
              type="button"
              className="btn"
              style={{ width: "auto", marginTop: 0, minHeight: 44 }}
              onClick={() => {
                void desktop()?.telegramSend?.({ text: "⚡ Test połączenia: Twój JARVIS 7.0 jest gotowy." }).then((r) => {
                  toast(r?.ok ? "Wysłano test na Telegram ✓" : r?.error || "Brak sparowanego telefonu.");
                });
              }}
            >
              Wyślij test
            </button>
          </div>
          {tgStatus?.activePairCode && (
            <div style={{ fontSize: 13, fontWeight: 700, color: "#5eead4" }}>
              Aktywny kod (5 min): wyślij do swojego bota <code>/pair {tgStatus.activePairCode}</code>
            </div>
          )}
          {tgStatus?.lastError && <div style={{ fontSize: 11.5, color: "#fbbf24" }}>Ostatni status: {tgStatus.lastError}</div>}
        </div>
      )}

      {isDesktop() && (
        <div className="ihub-card" style={{ marginTop: 12, padding: 14, display: "grid", gap: 10 }} data-testid="ihub-ubuntu-sovereign-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>🐧 Ubuntu Sovereign OS — Audio, Sejf, Strażnik i Wtyczka</div>
            <span className="tag">{safeInfo?.available ? `🔐 ${safeInfo.backend || "AES-256-GCM"}` : "Sprawdzanie…"}</span>
          </div>

          {/* 1. Audio PipeWire & Jabra */}
          <div style={{ display: "grid", gap: 4, padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.08)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                🎧 Audio PipeWire{ubuntuAudio?.headset?.detected ? ` · ${ubuntuAudio.headset.label}` : ""}
              </span>
              <span className="tag" style={{ color: ubuntuAudio?.headset?.splitRouting ? "#fbbf24" : "#5eead4" }}>
                {ubuntuAudio?.headset?.splitRouting
                  ? "Rozjechane audio (Split)"
                  : ubuntuAudio?.headset?.active
                    ? "Zestaw aktywny"
                    : "Domyślne systemowe"}
              </span>
            </div>
            <div className="muted" style={{ fontSize: 11.5 }}>
              Wyjście: {ubuntuAudio?.defaultSink || "—"} · Mikrofon: {ubuntuAudio?.defaultSource || "—"}
              {ubuntuAudio?.sourceMuted ? " [WYCISZONY]" : ""} · Głośność: {ubuntuAudio?.volumePercent ?? "—"}%
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 4 }}>
              <button
                type="button"
                className="btn primary"
                style={{ width: "auto", marginTop: 0, minHeight: 44 }}
                data-testid="ihub-ubuntu-headset-btn"
                onClick={() => {
                  void desktop()?.audioOptimizeHeadset?.().then((res) => {
                    if (res?.ok) {
                      setUbuntuAudioMsg(res.detail || `Wyrównano audio (${res.label || "zestaw"}).`);
                      toast("🎧 Audio PipeWire wyrównane ✓");
                    } else {
                      setUbuntuAudioMsg(res?.detail || res?.error || "Nie udało się wyrównać audio.");
                    }
                    void refreshTgAndHw();
                  });
                }}
              >
                🎧 Wyrównaj Jabra / Słuchawki
              </button>
              {ubuntuAudioMsg && <span className="muted" style={{ fontSize: 11.5 }}>{ubuntuAudioMsg}</span>}
            </div>
          </div>

          {/* 2. Sejf poświadczeń */}
          <div className="muted" style={{ fontSize: 12 }}>
            🔐 <b>Sejf Poświadczeń:</b> {safeInfo?.available
              ? (safeInfo.fallbackActive
                ? "Sovereign AES-256-GCM Seal (HKDF + machine-id, 0600 — pełne szyfrowanie bez LXQt keyring)"
                : `Natywny pęk kluczy OS (${safeInfo.backend})`)
              : "Ładowanie…"}
          </div>

          {/* 3. Strażnik ~/Pobrane + FTS5 */}
          <div style={{ display: "grid", gap: 6, padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.08)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                📥 Strażnik ~/Pobrane i ~/Pulpit (inotify + FTS5)
              </span>
              <span className="tag">
                {dlGuardian?.running ? `Aktywny (${dlGuardian.activeWatchers || 0} kat.)` : "Wstrzymany"}
              </span>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className="btn"
                style={{ width: "auto", marginTop: 0, minHeight: 44 }}
                data-testid="ihub-downloads-guardian-toggle"
                onClick={() => {
                  const next = !dlGuardian?.running;
                  void desktop()?.downloadsGuardianToggle?.(next).then((res) => {
                    if (res) {
                      setDlGuardian((prev) => ({ ...(prev || {}), running: Boolean(res.running), activeWatchers: res.activeWatchers }));
                      toast(res.running ? "📥 Strażnik ~/Pobrane włączony ✓" : "📥 Strażnik ~/Pobrane wstrzymany");
                    }
                  });
                }}
              >
                {dlGuardian?.running ? "Wstrzymaj Strażnika" : "Włącz Strażnika"}
              </button>
              <span className="muted" style={{ fontSize: 11.5 }}>
                Ostatnie wykryte: {dlGuardian?.recent?.length || 0}
              </span>
            </div>
            {Array.isArray(dlGuardian?.recent) && dlGuardian!.recent.length > 0 && (
              <div style={{ display: "grid", gap: 4, fontSize: 11.5 }}>
                {dlGuardian!.recent.slice(0, 4).map((item) => (
                  <div key={item.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span>{item.indexed ? "✓" : "•"} <b>{item.name}</b> ({item.label})</span>
                    <span className="muted">{item.indexed ? "FTS5" : "Zauważony"}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4. Wtyczka BrowserBridge + Tailscale Mesh */}
          <div style={{ display: "grid", gap: 6, padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.08)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>🧩 Wtyczka BrowserBridge (:47823) &amp; 🌐 Tailscale</span>
              <span className="tag">
                {tsInfo?.running ? `Tailscale ${tsInfo.tailscaleIps?.[0] || "OK"}` : tsInfo?.installed ? "Tailscale zatrzymany" : "Brak Tailscale"}
              </span>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className="btn primary"
                style={{ width: "auto", marginTop: 0, minHeight: 44 }}
                data-testid="ihub-browser-ext-pair-btn"
                onClick={() => {
                  void desktop()?.browserExtPreparePair?.().then((res) => {
                    if (res?.ok) {
                      setExtPair(res);
                      setExtMsg(
                        res.pairingCode
                          ? `Pakiet gotowy! Kod 6-cyfrowy: ${res.pairingCode} (Firefox XPI / Chromium rozpakowane)`
                          : "Pakiet wtyczki zbudowany (XPI + katalog Chromium).",
                      );
                      toast("🧩 Pakiet BrowserBridge + kod parowania gotowe ✓");
                    } else {
                      setExtMsg(res?.error || "Nie udało się przygotować wtyczki.");
                    }
                  });
                }}
              >
                🧩 Przygotuj wtyczkę + kod 6-cyfrowy
              </button>
              <button
                type="button"
                className="btn"
                style={{ width: "auto", marginTop: 0, minHeight: 44 }}
                data-testid="ihub-browser-ext-folder-btn"
                onClick={() => {
                  void desktop()?.browserExtOpenFolder?.().then((res) => {
                    if (res?.ok) toast("📂 Otwarto folder z wtyczką BrowserBridge");
                  });
                }}
              >
                📂 Otwórz folder wtyczki
              </button>
            </div>
            {extPair?.pairingCode && (
              <div style={{ fontSize: 13, fontWeight: 700, color: "#5eead4" }}>
                Kod parowania BrowserBridge: <code>{extPair.pairingCode}</code> · <code>{extPair.wsUrl || "ws://127.0.0.1:47823"}</code>
              </div>
            )}
            {extMsg && <div className="muted" style={{ fontSize: 11.5 }}>{extMsg}</div>}
            <div className="muted" style={{ fontSize: 11.5 }}>
              🌐 <b>Tailscale (Ubuntu ↔ Android po LTE):</b>{" "}
              {tsInfo?.running
                ? `Połączono (${(tsInfo.tailscaleIps || []).join(", ")}${tsInfo.magicDns ? ` · ${tsInfo.magicDns}` : ""})`
                : `Brak połączenia · instalacja: ${tsInfo?.installHint || "curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up"}`}
            </div>
          </div>
        </div>
      )}

      {isDesktop() && (
        <div className="ihub-card" style={{ marginTop: 12, padding: 14, display: "grid", gap: 8 }} data-testid="ihub-hardware-migration-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>🚀 Profil Sprzętowy &amp; Migracja na Nowy Komputer</div>
            <span className="tag">{hwTier?.label || "Wykrywanie…"}</span>
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            {hwTier?.summary || "Automatyczne skalowanie FTS5 / TTS / GPU"} · Limit FTS5: <b>{hwTier?.ftsMaxFiles || 600}</b> plików
            {hwTier?.recommendedLocalModel ? ` · Rekomendowana Ollama: ${hwTier.recommendedLocalModel}` : " · Zalecana praca przez darmowe API"}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="btn primary"
              style={{ width: "auto", marginTop: 0, minHeight: 44 }}
              data-testid="ihub-prepare-migration-btn"
              onClick={() => {
                void desktop()?.prepareMigrationPack?.().then((res) => {
                  if (res?.ok && res.outputDir) {
                    setMigMsg(`Gotowe: ${res.outputDir} (zero kluczy API w paczce).`);
                    toast("📦 Pakiet migracyjny zapisany na Pulpicie ✓");
                  } else {
                    setMigMsg(res?.error || "Nie udało się utworzyć pakietu.");
                  }
                });
              }}
            >
              📦 Przygotuj migrację na nowy PC
            </button>
            {migMsg && <span className="muted" style={{ fontSize: 12 }}>{migMsg}</span>}
          </div>
        </div>
      )}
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
