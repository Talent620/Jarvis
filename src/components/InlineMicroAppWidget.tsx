/**
 * JARVIS 7.0 — Ephemeral Inline Micro-App Widget (renderowane w bąbelkach czatu)
 * Zero iframe, 60 FPS na Intel HD 2500, 1-klik eksport QR na telefon gościa.
 */
import { useMemo, useState } from "react";
import QRCode from "qrcode";
import { QrCode, Sliders, X } from "lucide-react";
import {
  buildDefaultMicroAppValues,
  buildMicroAppStandaloneHtml,
  computeMicroAppMetrics,
  detectInlineMicroApp,
} from "../lib/omni/inlineMicroApps";
import { desktop } from "../lib/desktop";
import { toast } from "../lib/toast";

export default function InlineMicroAppWidget({ text }: { text: string }) {
  const spec = useMemo(() => detectInlineMicroApp(text), [text]);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, number>>(() =>
    spec ? buildDefaultMicroAppValues(spec) : {},
  );
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [qrImg, setQrImg] = useState<string | null>(null);
  const [busyQr, setBusyQr] = useState(false);

  if (!spec) return null;

  const { metrics, note } = computeMicroAppMetrics(spec, values);

  const pushToPhoneQr = async () => {
    if (busyQr) return;
    setBusyQr(true);
    try {
      const html = buildMicroAppStandaloneHtml(spec, values);
      const api = desktop();
      if (api && typeof api.artifactHandoffPublish === "function") {
        const pub = await api.artifactHandoffPublish({
          title: spec.title,
          html,
          ttlMs: 15 * 60_000,
        });
        if (pub.ok && pub.url) {
          const img = await QRCode.toDataURL(pub.url, { width: 152, margin: 1 });
          setQrUrl(pub.url);
          setQrImg(img);
          setOpen(true);
          toast("📱 Widget wysłany — zeskanuj kod QR telefonem!");
          return;
        }
      }
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const localUrl = URL.createObjectURL(blob);
      const img = await QRCode.toDataURL(localUrl, { width: 152, margin: 1 });
      setQrUrl(localUrl);
      setQrImg(img);
      setOpen(true);
      toast("Wygenerowano podgląd QR widgetu.");
    } finally {
      setBusyQr(false);
    }
  };

  return (
    <div
      data-testid="inline-micro-app"
      style={{
        marginTop: 8,
        borderRadius: 12,
        border: "1px solid rgba(45, 212, 191, 0.3)",
        background: "rgba(10, 18, 34, 0.9)",
        padding: open ? "10px 12px" : "6px 10px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: "#5eead4", display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Sliders size={13} aria-hidden="true" />
          <span>{spec.title}</span>
        </span>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className="chip"
            style={{ minHeight: 30, fontSize: 11.5 }}
            onClick={() => setOpen((v) => !v)}
            data-testid="inline-micro-app-toggle"
          >
            {open ? "Zwiń suwaki" : "Otwórz suwaki"}
          </button>
          <button
            type="button"
            className="chip"
            style={{ minHeight: 30, fontSize: 11.5, borderColor: "rgba(45, 212, 191, 0.5)" }}
            onClick={() => void pushToPhoneQr()}
            disabled={busyQr}
            data-testid="inline-micro-app-qr-btn"
          >
            <QrCode size={12} aria-hidden="true" /> {busyQr ? "QR…" : "Na telefon (QR)"}
          </button>
        </div>
      </div>

      {open && (
        <div style={{ marginTop: 10, display: "grid", gap: 10 }}>
          <div style={{ display: "grid", gap: 7 }}>
            {spec.sliders.map((s) => (
              <label key={s.id} style={{ display: "grid", gap: 2, fontSize: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#cbd5e1" }}>{s.label}</span>
                  <b style={{ color: "#2dd4bf" }}>
                    {values[s.id]} {s.unit}
                  </b>
                </div>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={values[s.id]}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    setValues((prev) => ({ ...prev, [s.id]: num }));
                  }}
                  style={{ width: "100%", accentColor: "#2dd4bf" }}
                />
              </label>
            ))}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 6 }}>
            {metrics.map((m) => (
              <div
                key={m.label}
                style={{
                  padding: "6px 8px",
                  borderRadius: 8,
                  border: "1px solid rgba(148, 163, 184, 0.2)",
                  background: "rgba(7, 12, 23, 0.9)",
                }}
              >
                <div style={{ fontSize: 10.5, color: "#94a3b8" }}>{m.label}</div>
                <div
                  style={{
                    fontSize: 13.5,
                    fontWeight: 700,
                    color:
                      m.tone === "bad"
                        ? "#f87171"
                        : m.tone === "warn"
                          ? "#fbbf24"
                          : m.tone === "accent"
                            ? "#67e8f9"
                            : "#34d399",
                  }}
                >
                  {m.value}
                </div>
              </div>
            ))}
          </div>

          <div style={{ fontSize: 11.5, color: "#cbd5e1" }}>{note}</div>

          {qrImg && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", paddingTop: 4 }}>
              <img
                src={qrImg}
                alt="Kod QR interaktywnego kalkulatora"
                style={{ width: 124, height: 124, borderRadius: 8, border: "1px solid #2dd4bf" }}
              />
              <div style={{ display: "grid", gap: 4, maxWidth: 260 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: "#5eead4" }}>Zeskanuj telefonem (LAN)</div>
                <div className="muted" style={{ fontSize: 10.5, wordBreak: "break-all" }}>{qrUrl}</div>
                <button
                  type="button"
                  className="chip"
                  style={{ minHeight: 28, width: "fit-content" }}
                  onClick={() => {
                    setQrImg(null);
                    setQrUrl(null);
                  }}
                >
                  <X size={11} aria-hidden="true" /> Zamknij QR
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
