import { useEffect, useRef, useState, type ChangeEvent } from "react";
import {
  MODAL_BRAIN_PRESET_CATALOG,
  connectModalFromInput,
  dispatchModalDeployFromApp,
  getModalStatus,
  pollLatestModalDeployRun,
  startModalWakeInBackground,
  subscribeModalStatus,
  type ModalGpuChoice,
  type ModalRuntimeStatus,
  type ModalTtsEngineChoice,
} from "../lib/modalControl";
import {
  hasColabApiCredentials,
  importGoogleTokenJsonToSettings,
  syncKeysFromGoogleAccount,
} from "../lib/colabAutoLauncher";
import { activateBuiltInAiOneClick, verifyActiveBrainLive } from "../lib/readinessGate";
import { store } from "../lib/store";
import { toast } from "../lib/toast";

interface ModalControlCardProps {
  compact?: boolean;
  onConnected?: () => void;
  onClosePanel?: () => void;
}

const DEFAULT_DEPLOYED_BRAIN_URL = "https://ajozefczak59--jarvis-brain-serve.us-east.modal.run/v1";
const DEFAULT_DEPLOYED_VOICE_URL = "https://ajozefczak59--jarvis-voice-voiceservice-web.us-east.modal.run";

function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Nie udało się odczytać pliku."));
    reader.readAsText(file, "utf-8");
  });
}

/**
 * Prosty panel Modal 72B (+ Polski Głos) dla każdego użytkownika:
 * - Zero pola ręcznego wpisywania klucza na wierzchu — 1-klik przez Google / ze schowka / QR z komputera
 *   albo natychmiastowe wbudowane AI bez kluczy.
 * - Pasek postępu na żywo + wybudzanie w tle po wyjściu z ustawień / aplikacji.
 */
export default function ModalControlCard({ compact = false, onConnected, onClosePanel }: ModalControlCardProps) {
  const [status, setStatus] = useState<ModalRuntimeStatus>(() => getModalStatus());
  const [preset, setPreset] = useState<string>("qwen2.5-72b-awq");
  const [gpu, setGpu] = useState<ModalGpuChoice>("auto");
  const [ttsEngine, setTtsEngine] = useState<ModalTtsEngineChoice>("auto");
  const [pairInput, setPairInput] = useState("");
  const [modalKeyInput, setModalKeyInput] = useState("");
  const [busy, setBusy] = useState<"" | "wake" | "deploy" | "poll" | "pair" | "builtin" | "google">("");
  const [feedback, setFeedback] = useState<string>("");
  const [runUrl, setRunUrl] = useState<string>("");
  const tokenFileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  const currentModalKey = String(store.settings.keys?.modal || "").trim();
  const needsModalApiKey = !currentModalKey || /^tok_/i.test(currentModalKey) || Boolean(status.authError);
  const hasGoogleAuth = hasColabApiCredentials();

  useEffect(() => {
    mountedRef.current = true;
    const off = subscribeModalStatus(setStatus);
    if (hasColabApiCredentials()) {
      const curKey = String(store.settings.keys?.modal || "").trim();
      const curUrl = String(store.settings.modalUrl || "").trim();
      if (!curKey || /^tok_/i.test(curKey) || !curUrl) {
        void syncKeysFromGoogleAccount({ silent: true, activateModal: true }).then((res) => {
          if (!mountedRef.current || !res?.ok) return;
          setStatus(getModalStatus());
          setFeedback(res.message);
          onConnected?.();
        });
      }
    }
    return () => {
      mountedRef.current = false;
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedMeta =
    MODAL_BRAIN_PRESET_CATALOG.find((p) => p.id === preset) || MODAL_BRAIN_PRESET_CATALOG[0];

  const isWaking = status.state === "waking";
  const isOnline = status.state === "online";
  const isModalActiveBrain = store.settings.provider === "modal" && Boolean(status.brainUrl);
  const hasGh = Boolean(String(store.settings.keys?.github || "").trim());

  const stateBadge = isOnline
    ? "🟢 Gotowy"
    : isWaking
      ? `⏳ Budzi się (${status.pct || 20}%)`
      : status.state === "error"
        ? "🔒 Wymaga sparowania"
        : status.brainUrl
          ? "💤 Włączy się sam ($0)"
          : "🔒 Nie sparowano";

  const handleWakeAndUse = async () => {
    if (busy) return;
    const targetModel = status.activeModel || selectedMeta.model;
    store.setSettings({
      provider: "modal",
      model: targetModel,
      freeMode: false,
      onDeviceOnly: false,
      ...(selectedMeta.uncensored ? { unfilteredLocal: true } : {}),
    });
    setBusy("wake");
    setFeedback("⚡ Budzę Modal 72B w tle — możesz już wyjść z ustawień albo przełączyć aplikację!");
    toast("⚡ Modal 72B budzi się w tle — możesz wrócić do czatu!");
    try {
      const st = await startModalWakeInBackground();
      if (mountedRef.current) {
        setFeedback(st.message || (st.state === "online" ? "🟢 Modal 72B gotowy!" : "💤 Modal włączy się przy 1. wiadomości."));
        if (st.state === "online") onConnected?.();
      }
      if (st.state === "online" || st.authError) {
        toast(st.message || "Sprawdzono Modal GPU");
      }
    } finally {
      if (mountedRef.current) setBusy("");
    }
  };

  const handleOneTapConnectDeployed = async (overrideKey?: string) => {
    if (busy) return;
    let rawClip = "";
    if (!overrideKey && !modalKeyInput.trim() && typeof navigator !== "undefined" && navigator.clipboard?.readText) {
      try {
        rawClip = (await navigator.clipboard.readText()).trim();
      } catch {
        /* brak uprawnień schowka */
      }
    }
    if (rawClip && /^jarvis-modal:\/\//i.test(rawClip)) {
      await handlePair(rawClip);
      return;
    }
    let keyToSave = String(overrideKey ?? modalKeyInput).trim() || (!needsModalApiKey ? currentModalKey : "");
    if (!keyToSave && rawClip && !/\s/.test(rawClip) && rawClip.length >= 8) {
      keyToSave = rawClip;
    }
    if (!keyToSave) {
      setFeedback("Zeskanuj kod QR z komputera albo kliknij „⚡ Wbudowane AI bez kluczy”, aby zacząć od razu.");
      toast("Skopiuj link parowania lub kliknij „⚡ Wbudowane AI bez kluczy”");
      return;
    }
    setBusy("pair");
    setFeedback("⚡ Łączę z Modal 72B + Polskim głosem…");
    try {
      const res = await connectModalFromInput(
        `jarvis-modal://pair?url=${encodeURIComponent(DEFAULT_DEPLOYED_BRAIN_URL)}&voice=${encodeURIComponent(DEFAULT_DEPLOYED_VOICE_URL)}&token=${encodeURIComponent(keyToSave)}&preset=${encodeURIComponent(preset)}`,
      );
      if (mountedRef.current) {
        setFeedback(res.message);
        if (res.ok) {
          setModalKeyInput("");
          void verifyActiveBrainLive({ force: true });
          onConnected?.();
        }
      }
      toast(res.message);
    } finally {
      if (mountedRef.current) setBusy("");
    }
  };

  const handleBuiltInFallback = async () => {
    if (busy) return;
    setBusy("builtin");
    setFeedback("⏳ Włączam wbudowane AI i sprawdzam gotowość na żywo…");
    try {
      const res = await activateBuiltInAiOneClick();
      if (mountedRef.current) {
        setFeedback(res.message);
        if (res.ok) {
          onConnected?.();
          onClosePanel?.();
        }
      }
      toast(res.message);
    } finally {
      if (mountedRef.current) setBusy("");
    }
  };

  const handleDeploy = async () => {
    if (busy) return;
    setBusy("deploy");
    setFeedback(`🚀 Wysyłam zlecenie wdrożenia ${selectedMeta.label} na Modal…`);
    try {
      const res = await dispatchModalDeployFromApp({
        preset,
        gpu,
        ttsEngine,
        deployVoice: true,
        deploySleep: true,
      });
      if (mountedRef.current) {
        setFeedback(res.message);
        if (res.runUrl) setRunUrl(res.runUrl);
      }
      toast(res.message);
    } finally {
      if (mountedRef.current) setBusy("");
    }
  };

  const handlePoll = async () => {
    if (busy) return;
    setBusy("poll");
    try {
      const res = await pollLatestModalDeployRun();
      if (mountedRef.current) {
        setFeedback(res.message);
        if (res.runUrl) setRunUrl(res.runUrl);
      }
      toast(res.message);
    } finally {
      if (mountedRef.current) setBusy("");
    }
  };

  const handlePair = async (raw?: string) => {
    if (busy) return;
    let text = String(raw ?? pairInput).trim();
    if (!text && typeof navigator !== "undefined" && navigator.clipboard?.readText) {
      try {
        text = (await navigator.clipboard.readText()).trim();
      } catch {
        /* brak uprawnień schowka */
      }
    }
    if (!text) {
      setFeedback("Skopiuj link jarvis-modal://… do schowka lub zeskanuj kod QR z komputera.");
      return;
    }
    setBusy("pair");
    try {
      const res = await connectModalFromInput(text);
      if (mountedRef.current) {
        setFeedback(res.message);
        if (res.ok) {
          setPairInput("");
          void verifyActiveBrainLive({ force: true });
          onConnected?.();
        }
      }
      toast(res.message);
    } finally {
      if (mountedRef.current) setBusy("");
    }
  };

  const runGoogleSyncAndApply = async () => {
    setBusy("google");
    setFeedback("🔐 Pobieram Modal 72B, Polski Głos i klucze Google…");
    try {
      const res = await syncKeysFromGoogleAccount({ silent: false, activateModal: true, force: true });
      if (mountedRef.current) {
        setStatus(getModalStatus());
        setFeedback(res.message);
        if (res.ok) {
          void verifyActiveBrainLive({ force: true });
          onConnected?.();
        }
      }
      toast(res.message);
    } finally {
      if (mountedRef.current) setBusy("");
    }
  };

  const handleGoogleOneTapSync = async () => {
    if (busy) return;
    if (hasColabApiCredentials()) {
      await runGoogleSyncAndApply();
      return;
    }
    tokenFileInputRef.current?.click();
  };

  const handleModalTokenFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const raw = await readFileAsText(file);
      const imp = importGoogleTokenJsonToSettings(raw);
      if (!imp.ok) {
        setFeedback(`❌ ${imp.message}`);
        toast(imp.message);
        return;
      }
      await runGoogleSyncAndApply();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Nie udało się odczytać pliku Google.";
      setFeedback(`❌ ${msg}`);
      toast(msg);
    }
  };

  const showKeyConnectBox = !status.brainUrl || needsModalApiKey;

  return (
    <div
      className="journal-card"
      style={{
        margin: compact ? "8px 0 0" : "10px 0",
        padding: compact ? "10px 12px" : "12px 14px",
        borderColor: isOnline
          ? "rgba(34, 197, 94, 0.5)"
          : isWaking
            ? "rgba(250, 204, 21, 0.55)"
            : status.authError
              ? "rgba(248, 113, 113, 0.55)"
              : "rgba(56, 189, 248, 0.35)",
      }}
    >
      <input
        ref={tokenFileInputRef}
        type="file"
        accept=".json,.txt,application/json,text/plain,*/*"
        onChange={(e) => void handleModalTokenFilePick(e)}
        style={{ display: "none" }}
      />
      {/* Nagłówek: jednoznaczny, bez żargonu */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <strong style={{ fontSize: compact ? 13 : 14 }}>
          ⚡ Modal 72B — prywatny serwer GPU + Polski głos
        </strong>
        <span
          className="muted"
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: isOnline ? "#86efac" : isWaking ? "#fde047" : status.authError ? "#fca5a5" : undefined,
          }}
        >
          {stateBadge}
          {status.latencyMs && isOnline ? ` · ${status.latencyMs} ms` : ""}
        </span>
      </div>

      <p className="muted" style={{ fontSize: 12, margin: "6px 0 10px", lineHeight: 1.45 }}>
        {isOnline
          ? "Serwer jest rozgrzany i odpowiada od razu w 1–2 sekundy. Gdy nie rozmawiasz, sam usypia po minucie ($0)."
          : isWaking
            ? "Pierwsze wybudzenie trwa ok. 30–75 s. Możesz już wyjść z ustawień albo przełączyć aplikację — dokończy w tle."
            : showKeyConnectBox
              ? "Prywatny serwer 72B i klucze Google pobierzesz 1 kliknięciem przez konto Google — albo sparujesz z komputera / włączysz wbudowane AI."
              : "Stały prywatny serwer AI (Qwen2.5 72B + Polski głos). Sam usypia, gdy go nie używasz ($0 na postoju)."}
      </p>

      {/* Pasek postępu podczas budzenia w tle */}
      {isWaking && (
        <div style={{ marginBottom: 10 }}>
          <div
            style={{
              width: "100%",
              height: 7,
              borderRadius: 99,
              background: "rgba(148, 163, 184, 0.2)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${Math.max(12, Math.min(100, status.pct || 20))}%`,
                height: "100%",
                borderRadius: 99,
                background: "linear-gradient(90deg, #38bdf8, #22c55e)",
                transition: "width 0.4s ease",
              }}
            />
          </div>
        </div>
      )}

      {/* Główna akcja 1-klik (ZERO odsłoniętych pól API!) */}
      {showKeyConnectBox ? (
        <div style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="btn primary"
              style={{ flex: "1 1 200px", marginTop: 0, minHeight: 44, padding: "8px 12px", fontSize: 12.5 }}
              disabled={Boolean(busy)}
              onClick={() => void handleGoogleOneTapSync()}
            >
              {busy === "google"
                ? "⏳ Pobieram z Google…"
                : hasGoogleAuth
                  ? "🔐 Połącz Modal i klucze przez Google (1 klik)"
                  : "🔐 Zaloguj przez Google (Modal + wszystkie klucze)"}
            </button>
            <button
              type="button"
              className="btn"
              style={{ flex: "1 1 170px", marginTop: 0, minHeight: 44, padding: "8px 12px", fontSize: 12 }}
              disabled={Boolean(busy)}
              onClick={() => void handleBuiltInFallback()}
            >
              {busy === "builtin" ? "⏳ Sprawdzam…" : "⚡ Wbudowane AI (bez kluczy)"}
            </button>
            <button
              type="button"
              className="btn"
              style={{ flex: "1 1 150px", marginTop: 0, minHeight: 44, padding: "8px 12px", fontSize: 12 }}
              disabled={Boolean(busy)}
              onClick={() => void handleOneTapConnectDeployed()}
            >
              {busy === "pair" ? "⏳ Paruję…" : "📋 Sparuj Modal ze schowka"}
            </button>
          </div>
          <details>
            <summary className="muted" style={{ cursor: "pointer", fontSize: 11.5, padding: "2px 0" }}>
              🔧 Zaawansowane: ręczne parowanie serwera Modal ▾
            </summary>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 6 }}>
              <input
                type="password"
                value={modalKeyInput}
                onChange={(e) => setModalKeyInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleOneTapConnectDeployed();
                }}
                placeholder="Token dostępowy serwera Modal"
                spellCheck={false}
                style={{ flex: "1 1 180px", fontFamily: "monospace", fontSize: 12.5, padding: "8px 10px", minHeight: 44 }}
              />
              <button
                type="button"
                className="btn primary"
                style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "8px 14px", fontSize: 12.5 }}
                disabled={Boolean(busy) || !modalKeyInput.trim()}
                onClick={() => void handleOneTapConnectDeployed()}
              >
                Połącz
              </button>
            </div>
          </details>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className="btn primary"
            style={{ flex: "1 1 180px", marginTop: 0, minHeight: 44, padding: "8px 14px", fontSize: 12.5 }}
            disabled={Boolean(busy) || isWaking}
            onClick={() => void handleWakeAndUse()}
          >
            {isWaking
              ? `⏳ Budzi się w tle… (${status.pct || 20}%)`
              : isOnline && isModalActiveBrain
                ? "✓ Modal 72B gotowy i aktywny"
                : "⚡ Włącz i wybudź Modal 72B"}
          </button>

          {isWaking && onClosePanel && (
            <button
              type="button"
              className="btn"
              onClick={onClosePanel}
              style={{
                flex: "1 1 150px",
                marginTop: 0,
                minHeight: 44,
                padding: "8px 12px",
                fontSize: 12,
                borderColor: "rgba(56,189,248,0.55)",
                color: "#7dd3fc",
              }}
            >
              ↩ Wróć do czatu (ładuj w tle)
            </button>
          )}
        </div>
      )}

      {/* Komunikat stanu / błędu */}
      {(feedback || status.message) && (
        <p
          className="muted"
          style={{
            fontSize: 12,
            margin: "8px 0 0",
            lineHeight: 1.4,
            color: status.authError ? "#fca5a5" : isOnline ? "#86efac" : undefined,
          }}
        >
          {status.state === "waking" ? status.message : feedback || status.message}
          {runUrl && (
            <>
              {" "}
              <a href={runUrl} target="_blank" rel="noreferrer" style={{ color: "var(--cyan)" }}>
                Otwórz log ↗
              </a>
            </>
          )}
        </p>
      )}

      {/* Opcje dla zaawansowanych — zwinięte domyślnie, żeby nie przytłaczać zwykłego użytkownika */}
      <details style={{ marginTop: 10 }}>
        <summary className="muted" style={{ cursor: "pointer", fontSize: 12, padding: "4px 0" }}>
          ⚙ Zmień model (24B–72B), zmień klucz lub wdróż inny model ▾
        </summary>
        <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
          <div style={{ display: "grid", gridTemplateColumns: compact ? "1fr" : "2fr 1fr 1fr", gap: 6 }}>
            <select
              aria-label="Wybierz flagowy preset Modal"
              value={preset}
              onChange={(e) => setPreset(e.target.value)}
              style={{ fontSize: 12, padding: "6px 8px", minHeight: 44 }}
            >
              {MODAL_BRAIN_PRESET_CATALOG.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.badge} {p.label} — {p.gpu}{p.uncensored ? " · bez cenzury" : " · narzędzia"}
                </option>
              ))}
            </select>

            {!compact && (
              <>
                <select
                  aria-label="Wybierz GPU Modal"
                  value={gpu}
                  onChange={(e) => setGpu(e.target.value as ModalGpuChoice)}
                  style={{ fontSize: 12, padding: "6px 8px", minHeight: 44 }}
                >
                  <option value="auto">GPU: Auto ({selectedMeta.gpu})</option>
                  <option value="L4">L4 (~$0.80/h · 37h/$30)</option>
                  <option value="L40S">L40S (48 GB)</option>
                  <option value="A100-40GB">A100 40GB (32B/35B)</option>
                  <option value="A100-80GB">A100 80GB (70B/72B)</option>
                </select>

                <select
                  aria-label="Silnik głosu Modal Voice"
                  value={ttsEngine}
                  onChange={(e) => setTtsEngine(e.target.value as ModalTtsEngineChoice)}
                  style={{ fontSize: 12, padding: "6px 8px", minHeight: 44 }}
                >
                  <option value="auto">Głos: Auto (Edge PL + Chatterbox)</option>
                  <option value="chatterbox">Chatterbox GPU (emocjonalny)</option>
                  <option value="edge">Edge Neural PL (~200 ms)</option>
                </select>
              </>
            )}
          </div>

          <div className="muted" style={{ fontSize: 11.5 }}>
            {selectedMeta.tagline} · ~{selectedMeta.estFreeHoursPerMonth} h/mies. w pakiecie $30 Modal Starter.
          </div>

          {!showKeyConnectBox && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <input
                type="password"
                value={modalKeyInput}
                onChange={(e) => setModalKeyInput(e.target.value)}
                placeholder="Podmień klucz VLLM_API_KEY (opcjonalnie)"
                spellCheck={false}
                style={{ flex: "1 1 170px", fontFamily: "monospace", fontSize: 12, padding: "6px 8px", minHeight: 44 }}
              />
              <button
                type="button"
                className="btn"
                style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "7px 11px", fontSize: 12 }}
                disabled={Boolean(busy) || !modalKeyInput.trim()}
                onClick={() => void handleOneTapConnectDeployed()}
              >
                🔑 Zapisz nowy klucz
              </button>
            </div>
          )}

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="btn"
              style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "7px 11px", fontSize: 12 }}
              disabled={Boolean(busy)}
              onClick={() => void handleGoogleOneTapSync()}
            >
              {busy === "google" ? "⏳ Pobieram…" : "🔄 Pobierz / odśwież klucze z Google"}
            </button>

            <button
              type="button"
              className="btn"
              style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "7px 11px", fontSize: 12 }}
              disabled={Boolean(busy)}
              onClick={() => void handleDeploy()}
              title={
                hasGh
                  ? "Uruchamia GitHub Actions deploy-modal.yml z wybranym modelem bez wychodzenia z JARVIS-a"
                  : "Dodaj GitHub PAT w ⚙ → Klucze API → GitHub, aby odpalać wdrożenia z aplikacji"
              }
            >
              {busy === "deploy" ? "⏳ Wysyłam…" : "🚀 Wdróż wybrany model na Modal"}
            </button>

            <button
              type="button"
              className="btn"
              style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "7px 11px", fontSize: 12 }}
              disabled={Boolean(busy)}
              onClick={() => void handlePoll()}
            >
              {busy === "poll" ? "⏳ Sprawdzam…" : "🔍 Status wdrożenia"}
            </button>

            {compact && (
              <button
                type="button"
                className="btn"
                style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "7px 11px", fontSize: 12 }}
                disabled={Boolean(busy)}
                onClick={() => void handlePair()}
              >
                {busy === "pair" ? "⏳ Łączę…" : "📋 Podłącz link ze schowka"}
              </button>
            )}
          </div>

          {!compact && (
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <input
                value={pairInput}
                onChange={(e) => setPairInput(e.target.value)}
                placeholder="Własny adres Modal (https://…modal.run lub jarvis-modal://…)"
                spellCheck={false}
                style={{ flex: "1 1 200px", fontFamily: "monospace", fontSize: 12, padding: "6px 8px", minHeight: 44 }}
              />
              <button
                type="button"
                className="btn"
                style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "7px 12px", fontSize: 12 }}
                disabled={Boolean(busy)}
                onClick={() => void handlePair()}
              >
                {busy === "pair" ? "⏳ Łączę…" : "🔗 Podłącz ręczny adres"}
              </button>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
