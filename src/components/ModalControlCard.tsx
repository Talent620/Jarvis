import { useEffect, useState } from "react";
import {
  MODAL_BRAIN_PRESET_CATALOG,
  connectModalFromInput,
  dispatchModalDeployFromApp,
  getModalStatus,
  pollLatestModalDeployRun,
  subscribeModalStatus,
  wakeModalGpu,
  type ModalGpuChoice,
  type ModalRuntimeStatus,
  type ModalTtsEngineChoice,
} from "../lib/modalControl";
import { store } from "../lib/store";
import { toast } from "../lib/toast";

interface ModalControlCardProps {
  compact?: boolean;
  onConnected?: () => void;
}

/**
 * Panel sterowania Modal Serverless GPU bezpośrednio z wnętrza JARVIS-a (Android APK + Ubuntu):
 * - ⚡ Wybudź / Sprawdź GPU (GPU Memory Snapshot — 0 s czekania na 1. odpowiedź)
 * - 🚀 Wdróż / Zmień flagowy model (Dolphin 24B, Cydonia 24B, Mistral 3.2 24B, Qwen3.6 35B MoE, Euryale 70B, Llama 3.3 70B)
 *   bezpośrednio przez GitHub Actions bez wychodzenia z aplikacji!
 * - 📋 1-klik parowanie linkiem jarvis-modal:// albo URL *.modal.run
 */
export default function ModalControlCard({ compact = false, onConnected }: ModalControlCardProps) {
  const [status, setStatus] = useState<ModalRuntimeStatus>(() => getModalStatus());
  const [preset, setPreset] = useState<string>("qwen2.5-72b-awq");
  const [gpu, setGpu] = useState<ModalGpuChoice>("auto");
  const [ttsEngine, setTtsEngine] = useState<ModalTtsEngineChoice>("auto");
  const [pairInput, setPairInput] = useState("");
  const [busy, setBusy] = useState<"" | "wake" | "deploy" | "poll" | "pair">("");
  const [feedback, setFeedback] = useState<string>("");
  const [runUrl, setRunUrl] = useState<string>("");

  useEffect(() => subscribeModalStatus(setStatus), []);

  const selectedMeta =
    MODAL_BRAIN_PRESET_CATALOG.find((p) => p.id === preset) || MODAL_BRAIN_PRESET_CATALOG[0];

  const handleWake = async () => {
    if (busy) return;
    setBusy("wake");
    setFeedback("⚡ Budzę Modal Serverless GPU (GPU Snapshot)…");
    try {
      const st = await wakeModalGpu();
      setFeedback(st.message || (st.state === "online" ? "🟢 Modal GPU gotowy!" : "⚪ Modal GPU śpi ($0)."));
      toast(st.message || "Sprawdzono Modal GPU");
    } finally {
      setBusy("");
    }
  };

  const handleDeploy = async () => {
    if (busy) return;
    setBusy("deploy");
    setFeedback(`🚀 Wysyłam zlecenie wdrożenia ${selectedMeta.label} na Modal Serverless…`);
    try {
      const res = await dispatchModalDeployFromApp({
        preset,
        gpu,
        ttsEngine,
        deployVoice: true,
        deploySleep: true,
      });
      setFeedback(res.message);
      if (res.runUrl) setRunUrl(res.runUrl);
      toast(res.message);
    } finally {
      setBusy("");
    }
  };

  const handlePoll = async () => {
    if (busy) return;
    setBusy("poll");
    try {
      const res = await pollLatestModalDeployRun();
      setFeedback(res.message);
      if (res.runUrl) setRunUrl(res.runUrl);
      toast(res.message);
    } finally {
      setBusy("");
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
      setFeedback("Wklej link jarvis-modal://… albo adres https://…modal.run.");
      return;
    }
    setBusy("pair");
    try {
      const res = await connectModalFromInput(text);
      setFeedback(res.message);
      toast(res.message);
      if (res.ok) {
        setPairInput("");
        onConnected?.();
      }
    } finally {
      setBusy("");
    }
  };

  const stateBadge =
    status.state === "online"
      ? "🟢 Online"
      : status.state === "waking"
        ? "🟡 Budzi się…"
        : status.state === "sleeping"
          ? "⚪ Śpi ($0/h)"
          : "⚙ Do podłączenia";

  const hasGh = Boolean(String(store.settings.keys?.github || "").trim());
  const isModalActiveBrain =
    store.settings.provider === "modal" && Boolean(status.brainUrl);

  const handleActivateSelectedModel = () => {
    store.setSettings({
      provider: "modal",
      model: selectedMeta.model,
      freeMode: false,
      onDeviceOnly: false,
      ...(selectedMeta.uncensored ? { unfilteredLocal: true } : {}),
    });
    const msg = `🎯 Ustawiono główny mózg Modal: ${selectedMeta.badge} ${selectedMeta.label}`;
    setFeedback(msg);
    toast(msg);
    onConnected?.();
  };

  const DEFAULT_DEPLOYED_BRAIN_URL = "https://ajozefczak59--jarvis-brain-serve.us-east.modal.run/v1";
  const DEFAULT_DEPLOYED_VOICE_URL = "https://ajozefczak59--jarvis-voice-voiceservice-web.us-east.modal.run";
  const [modalKeyInput, setModalKeyInput] = useState("");
  const currentModalKey = String(store.settings.keys?.modal || "").trim();
  const needsModalApiKey = !currentModalKey || /^tok_/i.test(currentModalKey);

  const handleOneTapConnectDeployed = async (overrideKey?: string) => {
    if (busy) return;
    let keyToSave = String(overrideKey ?? modalKeyInput).trim() || (!needsModalApiKey ? currentModalKey : "");
    if (!keyToSave && typeof navigator !== "undefined" && navigator.clipboard?.readText) {
      try {
        const clip = (await navigator.clipboard.readText()).trim();
        if (clip && !/\s/.test(clip) && clip.length >= 8) {
          keyToSave = clip;
          setModalKeyInput(clip);
        }
      } catch {
        /* brak uprawnień schowka */
      }
    }
    if (!keyToSave) {
      setFeedback("🔑 Skopiuj swój klucz VLLM_API_KEY lub wpisz go w pole obok i kliknij ponownie.");
      toast("Wklej klucz VLLM_API_KEY obok");
      return;
    }
    setBusy("pair");
    try {
      const res = await connectModalFromInput(
        `jarvis-modal://pair?url=${encodeURIComponent(DEFAULT_DEPLOYED_BRAIN_URL)}&voice=${encodeURIComponent(DEFAULT_DEPLOYED_VOICE_URL)}&token=${encodeURIComponent(keyToSave)}&preset=${encodeURIComponent(preset)}`,
      );
      setFeedback(res.message);
      toast(res.message);
      if (res.ok) {
        setModalKeyInput("");
        onConnected?.();
      }
    } finally {
      setBusy("");
    }
  };

  return (
    <div
      className="journal-card"
      style={{
        margin: compact ? "8px 0 0" : "10px 0",
        padding: compact ? "10px 12px" : "12px 14px",
        borderColor: status.state === "online" ? "rgba(34, 197, 94, 0.45)" : "rgba(56, 189, 248, 0.35)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <strong style={{ fontSize: compact ? 13 : 14 }}>
          ⚡ Modal Serverless GPU — flagowe modele 24B–72B (A100 / L4)
        </strong>
        <span className="muted" style={{ fontSize: 12 }}>
          {stateBadge}
          {status.latencyMs && status.state === "online" ? ` · ${status.latencyMs} ms` : ""}
        </span>
      </div>

      <p className="muted" style={{ fontSize: 12, margin: "6px 0 8px", lineHeight: 1.45 }}>
        Stały adres bez wygasania sesji, <b>usypianie po 60 s ciszy ($0 na postoju)</b> i $30/mies. darmowych kredytów Modal Starter (~37 h L4 lub ~12 h A100-80GB dla 70B/72B).
      </p>

      <div style={{ display: "grid", gridTemplateColumns: compact ? "1fr" : "2fr 1fr 1fr", gap: 6, marginBottom: 8 }}>
        <select
          aria-label="Wybierz flagowy preset Modal"
          value={preset}
          onChange={(e) => setPreset(e.target.value)}
          style={{ fontSize: 12.5, padding: "6px 8px", minHeight: 44 }}
        >
          {MODAL_BRAIN_PRESET_CATALOG.map((p) => (
            <option key={p.id} value={p.id}>
              {p.badge} {p.label} — {p.gpu}{p.uncensored ? " · bez cenzury" : " · agent/narzędzia"}
            </option>
          ))}
        </select>

        {!compact && (
          <>
            <select
              aria-label="Wybierz GPU Modal"
              value={gpu}
              onChange={(e) => setGpu(e.target.value as ModalGpuChoice)}
              style={{ fontSize: 12.5, padding: "6px 8px", minHeight: 44 }}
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
              style={{ fontSize: 12.5, padding: "6px 8px", minHeight: 44 }}
            >
              <option value="auto">Głos: Auto (Edge PL + Chatterbox)</option>
              <option value="chatterbox">Chatterbox GPU (emocjonalny)</option>
              <option value="edge">Edge Neural PL (~200 ms)</option>
            </select>
          </>
        )}
      </div>

      <p className="muted" style={{ fontSize: 11.5, margin: "0 0 8px" }}>
        {selectedMeta.tagline} · ~{selectedMeta.estFreeHoursPerMonth} h/mies. w darmowym pakiecie $30 Modal Starter.
      </p>

      {/* Szybkie 1-klik podpięcie wdrożonego serwera Modal (Brain 72B + Voice PL) */}
      {(!status.brainUrl || needsModalApiKey) && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8, alignItems: "center" }}>
          <input
            type="password"
            value={modalKeyInput}
            onChange={(e) => setModalKeyInput(e.target.value)}
            placeholder={needsModalApiKey ? "Wklej klucz VLLM_API_KEY (sekret Modal)" : "Nowy VLLM_API_KEY (opcjonalnie)"}
            spellCheck={false}
            style={{ flex: "1 1 170px", fontFamily: "monospace", fontSize: 12, padding: "6px 8px", minHeight: 44 }}
          />
          <button
            type="button"
            className="btn primary"
            style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "7px 12px", fontSize: 12 }}
            disabled={Boolean(busy)}
            onClick={() => void handleOneTapConnectDeployed()}
          >
            {busy === "pair" ? "⏳ Łączę…" : "⚡ Włącz Modal 72B (1 klik)"}
          </button>
        </div>
      )}

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        {status.brainUrl && (
          <button
            type="button"
            className="btn primary"
            style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "7px 12px", fontSize: 12 }}
            disabled={Boolean(busy)}
            onClick={handleActivateSelectedModel}
          >
            {isModalActiveBrain && store.settings.model === selectedMeta.model
              ? `✓ Aktywny: ${selectedMeta.label}`
              : `🎯 Używaj Modal (${selectedMeta.label})`}
          </button>
        )}

        <button
          type="button"
          className="btn"
          style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "7px 11px", fontSize: 12 }}
          disabled={Boolean(busy)}
          onClick={() => void handleWake()}
        >
          {busy === "wake" ? "⏳ Budzę GPU…" : "⚡ Wybudź Modal GPU"}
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
          {busy === "deploy" ? "⏳ Wysyłam…" : "🚀 Wdróż ten model na Modal"}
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
            {busy === "pair" ? "⏳ Łączę…" : "📋 Podłącz URL ze schowka"}
          </button>
        )}
      </div>

      {!compact && (
        <div style={{ display: "flex", gap: 6, marginTop: 8, alignItems: "center", flexWrap: "wrap" }}>
          <input
            value={pairInput}
            onChange={(e) => setPairInput(e.target.value)}
            placeholder="Wklej inny URL Modal (opcjonalnie: https://<workspace>--jarvis-brain-serve...modal.run)"
            spellCheck={false}
            style={{ flex: "1 1 220px", fontFamily: "monospace", fontSize: 12, padding: "6px 8px", minHeight: 44 }}
          />
          <button
            type="button"
            className="btn"
            style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "7px 12px", fontSize: 12 }}
            disabled={Boolean(busy)}
            onClick={() => void handlePair()}
          >
            {busy === "pair" ? "⏳ Łączę…" : "🔗 Podłącz adres Modal"}
          </button>
        </div>
      )}

      {(feedback || status.message) && (
        <p className="muted" style={{ fontSize: 12, margin: "8px 0 0", lineHeight: 1.4 }}>
          {feedback || status.message}
          {runUrl && (
            <>
              {" "}
              <a href={runUrl} target="_blank" rel="noreferrer" style={{ color: "var(--cyan)" }}>
                Otwórz log Actions ↗
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}
