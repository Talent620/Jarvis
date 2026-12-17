import { useCallback, useState } from "react";
import { Play, QrCode, ShieldAlert, Sparkles } from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import { desktopApi } from "../lib/desktop";
import { runShowcaseRealityChain, type RealityChainReport } from "../lib/omni/showcaseEngine";
import { usePersistentState } from "../lib/workspaceState";

interface QrSessionInfo {
  sessionId: string;
  label: string;
  ring: string;
  url: string;
  expiresAt: number;
}

export default function ShowcaseWorkspace({ onClose }: { onClose: () => void }) {
  const [prompt, setPrompt] = usePersistentState("showcase", "prompt", "Sterownik PWM 12V 8A w wodoszczelnej obudowie");
  const [pcbW, setPcbW] = usePersistentState<number>("showcase", "pcbW", 68);
  const [pcbD, setPcbD] = usePersistentState<number>("showcase", "pcbD", 46);
  const [session, setSession] = useState<QrSessionInfo | null>(null);
  const [report, setReport] = useState<RealityChainReport | null>(null);
  const [bridgeMsg, setBridgeMsg] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const startQrSession = useCallback(async () => {
    const api = desktopApi();
    if (!api || typeof api.omniCall !== "function") {
      setBridgeMsg("Tryb lokalny bez mostu Electron: symulacja sesji R4 dostępna poniżej.");
      return;
    }
    const res = await api.omniCall("showcase.createSession", { label: "Live Showcase R4" });
    if (res.ok && res.result) {
      const data = res.result as { session?: QrSessionInfo };
      if (data.session) setSession(data.session);
      setBridgeMsg("Uruchomiono lokalny most QR w pierścieniu kwarantanny R4_GUEST_SHOWCASE.");
    } else {
      setBridgeMsg(res.error || "Nie udało się uruchomić mostu QR.");
    }
  }, []);

  const runChain = async () => {
    setBusy(true);
    try {
      const out = await runShowcaseRealityChain(
        { prompt, pcbWidthMm: pcbW, pcbDepthMm: pcbD, loadCurrentA: 8, supplyVoltageV: 12 },
        "R4_GUEST_SHOWCASE",
      );
      setReport(out);
    } finally {
      setBusy(false);
    }
  };

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
          <QrCode size={14} /> QR Guest Bridge (R4)
        </div>
        <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>
          {session ? "Sesja: " + session.sessionId + " · " + session.ring : "Most QR nieaktywny."}
        </div>
        <button type="button" className="btn ghost" style={{ minHeight: 44, marginTop: 8, width: "100%" }} onClick={() => void startQrSession()}>
          Utwórz sesję QR gościa
        </button>
        {bridgeMsg && <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>{bridgeMsg}</div>}
      </div>

      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
          <ShieldAlert size={14} /> Pułapki bezpieczeństwa R4
        </div>
        <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>
          Każda próba dostępu do `OWNER_PASS`, sejfu `.jvs` lub użycia `GUEST_CHALLENGE_PASS` do eskalacji uprawnień jest natychmiast blokowana kodem `403 Forbidden`.
        </div>
      </div>
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 700 }}>Podgląd STL &amp; Krytyk</div>
      {report ? (
        <div className="journal-card" style={{ padding: 10, fontSize: 12 }}>
          <div><b>Plik STL:</b> {report.stlFilename}</div>
          <div><b>Pierścień:</b> {report.ring}</div>
          <div><b>Krytyk P4:</b> {report.criticApproved ? "ZATWIERDZONO" : "UWAGI"}</div>
          <div><b>Sprzęt IoT:</b> {report.simulatedHardware ? "SIMULATED" : "FIZYCZNY"}</div>
        </div>
      ) : (
        <div className="muted" style={{ fontSize: 11.5 }}>Uruchom 4-aktowy Reality Chain, aby zobaczyć wygenerowaną obudowę i werdykt Krytyka.</div>
      )}
    </div>
  );

  return (
    <Modal ariaLabel="Live Showcase Mode — Pokaz Na Żywo i QR Challenge" className="panel-xl ows-hosted" onClose={onClose}>
      <WorkspaceLayout
        moduleId="showcase"
        title="Live Showcase · 4-Aktowy Reality Chain & QR Challenge"
        subtitle="Bezpieczny pokaz możliwości na żywo: Rozpoznanie -> Kalkulator -> Wodoszczelny STL -> IoT STATE ACK [SIMULATED]"
        breadcrumbs={["JARVIS", "Pulpit & Forge", "Live Showcase"]}
        leftLabel="Most QR & Kwarantanna R4"
        rightLabel="Artefakty & Krytyk"
        defaultPanes={{ left: 265, right: 295, bottom: 130 }}
        left={leftPane}
        right={rightPane}
        toolbar={
          <button type="button" className="ows-tool-btn" style={{ minHeight: 44 }} disabled={busy} onClick={() => void runChain()}>
            <Sparkles size={14} /> {busy ? "Realizuję pokaz…" : "Uruchom Reality Chain (4 akty)"}
          </button>
        }
        onClose={onClose}
      >
        <div className="journal-card" style={{ padding: 12, marginBottom: 12 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Temat wyzwania gościa…"
              style={{ flex: "1 1 260px" }}
            />
            <input type="number" value={pcbW} onChange={(e) => setPcbW(Number(e.target.value) || 60)} style={{ width: 85 }} aria-label="Szerokość PCB mm" />
            <input type="number" value={pcbD} onChange={(e) => setPcbD(Number(e.target.value) || 40)} style={{ width: 85 }} aria-label="Głębokość PCB mm" />
            <button type="button" className="btn primary" style={{ minHeight: 44, marginTop: 0, width: "auto" }} disabled={busy} onClick={() => void runChain()}>
              <Play size={14} /> Start 4-Aktowego Pokazu
            </button>
          </div>
        </div>

        <div style={{ display: "grid", gap: 10 }}>
          {report ? (
            report.acts.map((a) => (
              <div key={a.act} className="journal-card" style={{ padding: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ fontSize: 13 }}>{a.title}</strong>
                  <span className="tag">{a.status}</span>
                </div>
                <div style={{ fontSize: 12.5, marginTop: 6 }}>{a.summary}</div>
              </div>
            ))
          ) : (
            <div className="muted" style={{ fontSize: 12.5 }}>
              Kliknij „Start 4-Aktowego Pokazu”, aby przejść pełny łańcuch od rozpoznania PCB, przez obliczenia strat MOSFET IRFZ44N i wodoszczelną obudowę STL, aż po zamkniętą pętlę `STATE ACK [SIMULATED]`.
            </div>
          )}
        </div>
      </WorkspaceLayout>
    </Modal>
  );
}
