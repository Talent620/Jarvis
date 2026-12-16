import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import jsQR from "jsqr";
import { isDesktop, isLinuxDesktop } from "../lib/desktop";
import {
  applyUbuntuPairUri,
  buildActiveColabPairingForQr,
  buildActiveModalPairingForQr,
  buildUbuntuPairUri,
  extractUbuntuPairUri,
  fetchUbuntuLanPairOffer,
  type UbuntuLanOffer,
} from "../lib/ubuntuQrPair";
import { connectColabFromInput } from "../lib/colabConnect";
import { connectModalFromInput } from "../lib/modalControl";
import { extractColabPairingUrl, extractModalPairingUrl } from "../lib/intents";
import { verifyActiveBrainLive } from "../lib/readinessGate";
import { toast } from "../lib/toast";
import Modal from "./Modal";

export default function UbuntuQrBridgeModal({ onClose, onPaired }: { onClose: () => void; onPaired?: () => void }) {
  // Na Ubuntu/Desktop domyślnie otwieramy generator QR; na telefonie — skaner kamery!
  const [mode, setMode] = useState<"show" | "scan">(() => (isDesktop() || isLinuxDesktop() ? "show" : "scan"));
  const [offer, setOffer] = useState<UbuntuLanOffer | null>(null);
  const [host, setHost] = useState("");
  const [includeOllama, setIncludeOllama] = useState(true);
  const [includeForge, setIncludeForge] = useState(true);
  const [includeColab, setIncludeColab] = useState(true);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [pairUri, setPairUri] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [manualInput, setManualInput] = useState("");
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);

  // Pobierz dane LAN z lokalnego Ubuntu (:3230/api/lan-pair) w trybie "show"
  useEffect(() => {
    if (mode !== "show") return;
    let alive = true;
    void fetchUbuntuLanPairOffer().then((res) => {
      if (!alive) return;
      setOffer(res);
      if (res.lanIps.length > 0) {
        setHost((prev) => (prev ? prev : res.lanIps[0]));
      }
      if (!res.hasActiveColab && !buildActiveColabPairingForQr() && !buildActiveModalPairingForQr()) {
        setIncludeColab(false);
      }
    });
    return () => { alive = false; };
  }, [mode]);

  // Przelicz kod QR przy każdej zmianie hosta lub opcji
  useEffect(() => {
    if (mode !== "show") return;
    const cleanHost = host.trim();
    if (!cleanHost) {
      setQrDataUrl("");
      setPairUri("");
      return;
    }
    try {
      const colabPairing = includeColab ? buildActiveColabPairingForQr() : undefined;
      const modalPairing = includeColab ? buildActiveModalPairingForQr() : undefined;
      const uri = buildUbuntuPairUri({
        host: cleanHost,
        livePort: offer?.livePort || 3230,
        liveToken: offer?.liveToken || undefined,
        ollamaPort: includeOllama ? (offer?.ollamaPort || 11434) : undefined,
        forgePort: includeForge ? (offer?.forgePort || 3220) : undefined,
        colabPairing,
        modalPairing,
        label: offer?.hostname || "Ubuntu",
      });
      setPairUri(uri);
      setStatusMsg("");
      void QRCode.toDataURL(uri, {
        width: 260,
        margin: 2,
        errorCorrectionLevel: "M",
        color: { dark: "#04070f", light: "#ffffff" },
      }).then(setQrDataUrl).catch(() => setQrDataUrl(""));
    } catch (e) {
      setQrDataUrl("");
      setPairUri("");
      setStatusMsg(e instanceof Error ? e.message : "Niepoprawny adres hosta.");
    }
  }, [mode, host, includeOllama, includeForge, includeColab, offer]);

  const stopCamera = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
  };

  useEffect(() => () => stopCamera(), []);

  const handleDecodedCode = async (raw: string) => {
    if (busy) return;
    const ubuntuUri = extractUbuntuPairUri(raw);
    const modalUri = extractModalPairingUrl(raw);
    const colabUri = extractColabPairingUrl(raw);
    if (!ubuntuUri && !modalUri && !colabUri) {
      setStatusMsg("⚠ Zeskanowany kod QR nie jest kodem parowania JARVIS.");
      return;
    }
    stopCamera();
    setBusy(true);
    setStatusMsg("⏳ Łączę wykryte usługi i sprawdzam gotowość…");
    try {
      if (ubuntuUri) {
        const res = await applyUbuntuPairUri(ubuntuUri);
        setStatusMsg(res.message);
        toast(res.message);
        if (res.ok) {
          void verifyActiveBrainLive({ force: true });
          onPaired?.();
          setTimeout(onClose, 900);
        }
      } else if (modalUri) {
        const res = await connectModalFromInput(modalUri);
        setStatusMsg(res.message);
        toast(res.message);
        if (res.ok) {
          void verifyActiveBrainLive({ force: true });
          onPaired?.();
          setTimeout(onClose, 900);
        }
      } else if (colabUri) {
        const res = await connectColabFromInput(colabUri);
        setStatusMsg(res.ok ? `🚀 ${res.message}` : `⚠ ${res.message}`);
        toast(res.ok ? `🚀 ${res.message}` : `⚠ ${res.message}`);
        if (res.ok) {
          void verifyActiveBrainLive({ force: true });
          onPaired?.();
          setTimeout(onClose, 900);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const startCameraScan = async () => {
    stopCamera();
    setStatusMsg("Uruchamiam aparat do skanowania kodu QR…");
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatusMsg("⚠ Brak dostępu do aparatu w tym środowisku — wklej kod parowania poniżej.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
      });
      streamRef.current = stream;
      setScanning(true);
      setStatusMsg("Skieruj aparat na kod QR wyświetlony w JARVIS-ie na Ubuntu…");
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {});
      }
      const tick = () => {
        const v = videoRef.current;
        const c = canvasRef.current;
        if (!v || !c || !streamRef.current) return;
        if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
          c.width = v.videoWidth;
          c.height = v.videoHeight;
          const ctx = c.getContext("2d");
          if (ctx) {
            ctx.drawImage(v, 0, 0, c.width, c.height);
            const img = ctx.getImageData(0, 0, c.width, c.height);
            const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
            if (code?.data) {
              void handleDecodedCode(code.data);
              return;
            }
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      setScanning(false);
      setStatusMsg("⚠ Nie udało się otworzyć aparatu (sprawdź uprawnienia) — wklej kod poniżej.");
    }
  };

  return (
    <Modal
      variant="dialog"
      title="📱↔🐧 Połącz Telefon z Ubuntu (QR)"
      ariaLabel="Parowanie Telefon Android i Ubuntu (QR)"
      onClose={() => { stopCamera(); onClose(); }}
    >
      <div className="chips" style={{ marginBottom: 12 }}>
        <button
          type="button"
          className={`chip ${mode === "show" ? "on" : ""}`}
          onClick={() => { stopCamera(); setMode("show"); setStatusMsg(""); }}
        >
          🐧 Pokaż QR z Ubuntu
        </button>
        <button
          type="button"
          className={`chip ${mode === "scan" ? "on" : ""}`}
          onClick={() => { setMode("scan"); setStatusMsg(""); }}
        >
          📱 Skanuj QR telefonem
        </button>
      </div>
      {mode === "show" ? (
            <>
              <p className="muted" style={{ fontSize: 12.5, marginTop: 0 }}>
                Zeskanuj ten kod w aplikacji JARVIS na telefonie — w 2 sekundy podłączy naraz <b>JARVIS Live</b>, lokalną <b>Ollamę</b>, <b>Forge</b> i aktywny <b>Colab GPU</b>.
              </p>

              {offer && !offer.allowLan && (
                <div className="journal-card" style={{ padding: "8px 11px", marginBottom: 10, borderColor: "rgba(245, 200, 90, 0.45)", fontSize: 12 }}>
                  <b>ℹ Tryb Wi-Fi LAN:</b> jeśli telefon łączy się po Wi-Fi, uruchom na Ubuntu{" "}
                  <code>./scripts/start-jarvis-live.sh --lan</code> (dla kabla USB wystarczy{" "}
                  <code>npm run ubuntu:apk-adb</code>).
                </div>
              )}

              <div className="field">
                <label>Adres IP Ubuntu w Wi-Fi / Tailscale</label>
                <input
                  value={host}
                  placeholder="np. 192.168.1.42 lub 100.x.y.z (Tailscale)"
                  onChange={(e) => setHost(e.target.value)}
                />
                {offer && offer.lanIps.length > 1 && (
                  <div className="chips" style={{ marginTop: 6 }}>
                    {offer.lanIps.map((ip) => (
                      <button key={ip} type="button" className={`chip ${host === ip ? "on" : ""}`} onClick={() => setHost(ip)}>
                        {ip}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 12.5, marginBottom: 10 }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                  <input type="checkbox" checked={includeOllama} onChange={(e) => setIncludeOllama(e.target.checked)} />
                  🦙 Ollama (:11434)
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                  <input type="checkbox" checked={includeForge} onChange={(e) => setIncludeForge(e.target.checked)} />
                  ⚒ Forge (:3220)
                </label>
                {(offer?.hasActiveColab || !!buildActiveColabPairingForQr()) && (
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                    <input type="checkbox" checked={includeColab} onChange={(e) => setIncludeColab(e.target.checked)} />
                    🚀 Aktywny Colab GPU
                  </label>
                )}
              </div>

              {qrDataUrl ? (
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "12px 0" }}>
                  <img
                    src={qrDataUrl}
                    alt="Kod QR parowania JARVIS Ubuntu"
                    style={{ width: 240, height: 240, borderRadius: 12, background: "#fff", padding: 6 }}
                  />
                  <button
                    type="button"
                    className="btn"
                    style={{ width: "auto" }}
                    onClick={async () => {
                      try {
                        await navigator.clipboard?.writeText(pairUri);
                        toast("📋 Skopiowano link parowania jarvis-ubuntu://");
                      } catch {
                        toast("Skopiuj link ręcznie poniżej.");
                      }
                    }}
                  >
                    📋 Kopiuj link jarvis-ubuntu://
                  </button>
                </div>
              ) : (
                <p className="muted" style={{ fontSize: 12.5 }}>
                  {offer?.error || "Wpisz lokalny adres IP komputera Ubuntu (np. z polecenia hostname -I), aby wygenerować kod QR."}
                </p>
              )}
            </>
          ) : (
            <>
              <p className="muted" style={{ fontSize: 12.5, marginTop: 0 }}>
                Otwórz na Ubuntu <b>⚙ Ustawienia → 📱 Połącz Telefon ↔ Ubuntu (QR)</b> i zeskanuj kod aparatem telefonu (obsługuje też kody Google Colab!).
              </p>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                {!scanning ? (
                  <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0 }} disabled={busy} onClick={() => void startCameraScan()}>
                    📷 Uruchom skaner QR (aparat)
                  </button>
                ) : (
                  <button type="button" className="btn" style={{ width: "auto", marginTop: 0 }} onClick={stopCamera}>
                    ⏹ Zatrzymaj aparat
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  style={{ width: "auto", marginTop: 0 }}
                  disabled={busy}
                  onClick={async () => {
                    try {
                      const txt = (await navigator.clipboard?.readText()) || "";
                      if (!txt.trim()) { setStatusMsg("Schowek jest pusty."); return; }
                      await handleDecodedCode(txt);
                    } catch {
                      setStatusMsg("Brak dostępu do schowka — wklej kod w pole poniżej.");
                    }
                  }}
                >
                  📋 Wklej ze schowka
                </button>
              </div>

              <div style={{ display: scanning ? "block" : "none", marginBottom: 10 }}>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  style={{ width: "100%", maxHeight: 280, borderRadius: 12, background: "#000", objectFit: "cover" }}
                />
                <canvas ref={canvasRef} style={{ display: "none" }} />
              </div>

              <div className="field">
                <label>Albo wklej link parowania ręcznie</label>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    value={manualInput}
                    placeholder="jarvis-ubuntu://pair?host=192.168.1.42&…"
                    onChange={(e) => setManualInput(e.target.value)}
                    style={{ flex: 1, minWidth: 0 }}
                  />
                  <button
                    type="button"
                    className="btn primary"
                    style={{ width: "auto", marginTop: 0 }}
                    disabled={busy || !manualInput.trim()}
                    onClick={() => void handleDecodedCode(manualInput)}
                  >
                    Połącz
                  </button>
                </div>
              </div>
            </>
          )}

          {statusMsg && (
            <p className="muted" style={{ marginTop: 10, fontSize: 12.5, color: "var(--cyan)" }} aria-live="polite">
              {statusMsg}
            </p>
          )}
    </Modal>
  );
}
