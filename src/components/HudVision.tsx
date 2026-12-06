import { useEffect, useRef, useState } from "react";
import { askJarvis } from "../lib/brain";
import { speak, stopSpeaking } from "../lib/voice";
import { store } from "../lib/store";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";

const PROMPT =
  "Jesteś wizją JARVIS-a (interfejs HUD). Zwięźle, w 1–2 zdaniach po polsku opisz co widać na obrazie, zidentyfikuj kluczowe obiekty i odczytaj widoczny tekst, jeśli jest. Bez wstępów.";

export default function HudVision({ onClose }: { onClose: () => void }) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [caption, setCaption] = useState("Inicjalizacja sensorów…");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // aktualny stan dla interwału auto (bez stale-closure)
  const [auto, setAuto] = useState(false);
  const autoRef = useRef<number | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let disposed = false;
    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (disposed) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = s;
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          await videoRef.current.play();
        }
        if (!disposed) setCaption("Gotowy. Naciśnij przycisk Skanuj.");
      } catch {
        if (!disposed) setErr("Brak dostępu do aparatu.");
      }
    })();
    return () => {
      disposed = true;
      if (autoRef.current) clearInterval(autoRef.current);
      stopSpeaking();
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const grabBase64 = (): { data: string; mediaType: string } | null => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1024 / v.videoWidth);
    canvas.width = v.videoWidth * scale;
    canvas.height = v.videoHeight * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", 0.7);
    return { data: url.slice(url.indexOf(",") + 1), mediaType: "image/jpeg" };
  };

  const scan = async () => {
    if (busyRef.current) return;
    const img = grabBase64();
    if (!img) return;
    busyRef.current = true;
    setBusy(true);
    setCaption("Analizuję obraz…");
    try {
      const reply = await askJarvis([{ role: "user", content: PROMPT, image: img }]);
      setCaption(reply.text);
      if (store.settings.speak) void speak(reply.text, store.settings).catch(() => {});
    } catch (e) {
      setCaption(`Błąd analizy: ${e instanceof Error ? e.message : e}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const toggleAuto = () => {
    if (auto) {
      if (autoRef.current) clearInterval(autoRef.current);
      autoRef.current = null;
      setAuto(false);
    } else {
      setAuto(true);
      autoRef.current = window.setInterval(() => {
        if (!busyRef.current) void scan();
      }, 7000);
      void scan();
    }
  };

  return (
    <div className="sheet hud" onClick={(e) => e.stopPropagation()}>
      <div
        {...dialogTrap}
        role="dialog"
        aria-modal="true"
        aria-label="Wizja HUD"
        style={{ position: "relative", width: "100%", height: "100%" }}
      >
        <video ref={videoRef} playsInline className="hud-video" />
        <div className="hud-overlay">
          <div className="hud-bracket tl" />
          <div className="hud-bracket tr" />
          <div className="hud-bracket bl" />
          <div className="hud-bracket br" />
          <div className="hud-scan" />
          <div className="hud-top">JARVIS · WIZJA {auto ? "· AUTO" : ""}{busy ? " · SKAN…" : ""}</div>
        </div>
        <div className="hud-caption" aria-live="polite">{err || caption}</div>
        <div className="hud-controls">
          <button type="button" className="btn" onClick={onClose}>Zakończ</button>
          <button type="button" className="btn" onClick={toggleAuto}>{auto ? "Auto: wł." : "Auto: wył."}</button>
          <button type="button" className="btn primary" onClick={() => void scan()} disabled={busy}>Skanuj</button>
        </div>
      </div>
    </div>
  );
}
