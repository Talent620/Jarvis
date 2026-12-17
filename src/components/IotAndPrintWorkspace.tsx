import { useEffect, useState } from "react";
import { Box, Flame, Printer, Radio, ShieldCheck, Zap } from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import { generateWaterproofEnclosureStl } from "../lib/omni/stlGenerator";
import { filamentEstimate, mosfetPwmLosses } from "../lib/omni/expertCalc";
import {
  dispatchIotCommand,
  enableWorkshopSimulator,
  ingestDeviceStateAck,
  listIotDevices,
  listIotEvents,
  subscribeIotHub,
} from "../lib/iotHub";
import {
  ANYCUBIC_CHIRON_PROFILE,
  MATERIAL_CATALOG,
  analyzeGcode,
  getPrinterConnectionStatus,
  listPrintJobs,
  queuePrintJob,
  sendPrinterGcodeCommand,
  type FilamentMaterial,
} from "../lib/printer3dManager";
import { usePersistentState } from "../lib/workspaceState";
import { toast } from "../lib/toast";

const SAMPLE_GCODE = `;FLAVOR:Marlin
;LAYER:0
M140 S60
M104 S205
G28
G1 X10 Y10 Z0.2 F1500
G1 X110 Y10 E12.5 F1200
;LAYER:1
G1 Z0.4 F600
G1 X110 Y110 E25.0 F1200
M104 S0
M140 S0`;

export default function IotAndPrintWorkspace({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = usePersistentState<"iot" | "print3d" | "enclosure">("iotHub", "tab", "iot");
  const [devices, setDevices] = useState(() => listIotDevices());
  const [events, setEvents] = useState(() => listIotEvents());

  // Generator Obudów STL + Kalkulator
  const [pcbW, setPcbW] = usePersistentState<number>("iotHub", "pcbW", 68);
  const [pcbD, setPcbD] = usePersistentState<number>("iotHub", "pcbD", 48);
  const [pcbH, setPcbH] = usePersistentState<number>("iotHub", "pcbH", 24);
  const [generatedStl, setGeneratedStl] = useState(() =>
    generateWaterproofEnclosureStl({ name: "sterownik-pwm-12v", pcbWidthMm: 68, pcbDepthMm: 48, pcbHeightMm: 24 }),
  );

  // Druk 3D
  const [gcodeText, setGcodeText] = usePersistentState("iotHub", "gcode", SAMPLE_GCODE);
  const [material, setMaterial] = usePersistentState<FilamentMaterial["id"]>("iotHub", "material", "PLA");
  const [gcodeCmd, setGcodeCmd] = useState("G28");
  const [analysis, setAnalysis] = useState(() => analyzeGcode(SAMPLE_GCODE, "PLA"));
  const [jobs, setJobs] = useState(() => listPrintJobs());

  useEffect(() => {
    return subscribeIotHub(() => {
      setDevices(listIotDevices());
      setEvents(listIotEvents());
    });
  }, []);

  const refreshIot = () => {
    setDevices(listIotDevices());
    setEvents(listIotEvents());
  };

  const handleToggleFanSim = async (nextPower: boolean) => {
    const confirmed = window.confirm(
      `[SIMULATED] Czy zatwierdzasz wysłanie komendy power=${String(nextPower)} do urządzenia warsztatowego?`,
    );
    const out = await dispatchIotCommand("sim-wentylator-12v", "power", nextPower, {
      ctx: { origin: "ui", approved: confirmed },
      simulateAutoAckDelayMs: 60,
    });
    toast(out.message);
    refreshIot();
  };

  const handleAnalyzeGcode = () => {
    const res = analyzeGcode(gcodeText, material);
    setAnalysis(res);
  };

  const handleSendGcode = async (approveFlag: boolean) => {
    const res = await sendPrinterGcodeCommand(gcodeCmd, { origin: "ui", approved: approveFlag });
    toast(res.message);
  };

  const conn = getPrinterConnectionStatus();

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Urządzenia IoT ({devices.length})</p>
      <button
        type="button"
        className="btn primary"
        style={{ marginTop: 0, fontSize: 12 }}
        onClick={() => {
          enableWorkshopSimulator();
          refreshIot();
          toast("Uruchomiono deterministyczny symulator warsztatowy [SIMULATED].");
        }}
      >
        <Radio size={13} /> Uruchom Symulator Warsztatu
      </button>
      {devices.length === 0 ? (
        <p className="muted" style={{ fontSize: 12 }}>Brak aktywnych urządzeń. Uruchom symulator powyżej lub skonfiguruj MQTT/USB.</p>
      ) : (
        devices.map((d) => (
          <div key={d.id} className="journal-card" style={{ padding: 8, fontSize: 11.5 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
              <b>{d.name}</b>
              <span className={`ows-badge ${d.simulated ? "is-simulated" : "is-ok"}`}>{d.badge}</span>
            </div>
            <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>{d.protocol.toUpperCase()} · {d.online ? "online" : "offline"}</div>
          </div>
        ))
      )}

      <div className="journal-card" style={{ padding: 8, marginTop: 6, fontSize: 11.5 }}>
        <b>Drukarka 3D ({ANYCUBIC_CHIRON_PROFILE.model})</b>
        <div className="muted" style={{ marginTop: 2 }}>Pole: {ANYCUBIC_CHIRON_PROFILE.bedWidthMm}×{ANYCUBIC_CHIRON_PROFILE.bedDepthMm}×{ANYCUBIC_CHIRON_PROFILE.maxHeightMm} mm</div>
        <span className={`ows-badge ${conn.connected ? "is-ok" : "is-warn"}`} style={{ marginTop: 4 }}>
          {conn.connected ? conn.transport : "OFFLINE (tylko analiza .gcode)"}
        </span>
      </div>
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Diagnostyka &amp; Bezpieczeństwo</p>
      <div className="journal-card" style={{ padding: 10, fontSize: 12 }}>
        <strong style={{ display: "block", marginBottom: 4 }}>
          <ShieldCheck size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
          Zasada Closed-Loop STATE ACK
        </strong>
        <p className="muted" style={{ fontSize: 11.5, margin: 0 }}>
          Żadne przełączenie przekaźnika ani wentylatora nie jest raportowane jako wykonane po wysłaniu pakietu CMD — wymagane jest potwierdzenie stanu zwrotnego lub zgłoszenie timeoutu.
        </p>
      </div>
      <div className="journal-card" style={{ padding: 10, fontSize: 12 }}>
        <strong style={{ display: "block", marginBottom: 4 }}>Profil {ANYCUBIC_CHIRON_PROFILE.model}</strong>
        <ul className="muted" style={{ fontSize: 11.5, paddingLeft: 16, margin: 0 }}>
          {ANYCUBIC_CHIRON_PROFILE.diagnostics.map((d) => <li key={d}>{d}</li>)}
        </ul>
      </div>
    </div>
  );

  const bottomDrawer = (
    <div>
      <strong style={{ fontSize: 12 }}>Dziennik telemetrii IoT i zdarzeń ACK ({events.length})</strong>
      {events.length === 0 ? (
        <p className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>Brak zdarzeń telemetrii.</p>
      ) : (
        events.slice(0, 8).map((e) => (
          <div key={e.id} style={{ fontSize: 11.5, padding: "2px 0" }}>
            <span className={`ows-badge ${e.simulated ? "is-simulated" : "is-accent"}`} style={{ marginRight: 4 }}>{e.badge}</span>
            <span className="ows-badge" style={{ marginRight: 6 }}>{e.kind}</span>
            <span className="muted">{e.detail}</span>
          </div>
        ))
      )}
    </div>
  );

  return (
    <Modal ariaLabel="IoT Hub & 3D Printing Manager" className="panel-xl ows-hosted" onClose={onClose}>
      <WorkspaceLayout
        moduleId="iotHub"
        title="IoT Hub & 3D Printing Manager"
        subtitle="MQTT/HTTP/Serial, Closed-Loop STATE ACK, symulator SIMULATED oraz Anycubic Chiron"
        breadcrumbs={["JARVIS", "IoT / 3D Print"]}
        leftLabel="Urządzenia"
        rightLabel="Bezpieczeństwo i Diagnostyka"
        bottomLabel="Telemetria i Log ACK"
        defaultPanes={{ left: 265, right: 320, bottom: 160 }}
        left={leftPane}
        right={rightPane}
        bottom={bottomDrawer}
        onClose={onClose}
        toolbar={
          <div className="ows-step-bar">
            <button type="button" className={`ows-step-pill${tab === "iot" ? " is-active" : ""}`} onClick={() => setTab("iot")}>
              <Zap size={12} /> IoT Warsztat
            </button>
            <button type="button" className={`ows-step-pill${tab === "print3d" ? " is-active" : ""}`} onClick={() => setTab("print3d")}>
              <Printer size={12} /> Druk 3D · Anycubic Chiron
            </button>
            <button type="button" className={`ows-step-pill${tab === "enclosure" ? " is-active" : ""}`} onClick={() => setTab("enclosure")}>
              <Box size={12} /> Obudowy STL &amp; Kalkulator
            </button>
          </div>
        }
      >
        {tab === "iot" && (
          <div style={{ display: "grid", gap: 10 }}>
            {devices.length === 0 ? (
              <div className="journal-card" style={{ padding: 14 }}>
                <p className="muted" style={{ margin: 0 }}>
                  Brak podłączonego fizycznego brokera MQTT ani ESP32. Kliknij „Uruchom Symulator Warsztatu” po lewej, aby przetestować telemetrię i pętlę STATE ACK (oznaczoną jawnie jako SIMULATED).
                </p>
              </div>
            ) : (
              devices.map((d) => (
                <div key={d.id} className="journal-card" style={{ padding: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <div>
                      <b>{d.name}</b> <span className={`ows-badge ${d.simulated ? "is-simulated" : "is-ok"}`}>{d.badge}</span>
                      <div className="muted" style={{ fontSize: 11.5 }}>{d.address} · stan: <code>{JSON.stringify(d.state)}</code></div>
                    </div>
                    {d.id === "sim-wentylator-12v" && (
                      <div style={{ display: "flex", gap: 6 }}>
                        <button type="button" className="chip" onClick={() => void handleToggleFanSim(true)}>Włącz (wymaga zgody)</button>
                        <button type="button" className="chip" onClick={() => void handleToggleFanSim(false)}>Wyłącz</button>
                      </div>
                    )}
                    {d.id === "sim-bme280-warsztat" && (
                      <button
                        type="button"
                        className="chip"
                        onClick={() => {
                          ingestDeviceStateAck(d.id, { temperatureC: 22.1, humidityPct: 43 });
                          refreshIot();
                        }}
                      >
                        Odśwież odczyt [SIMULATED]
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === "print3d" && (
          <div style={{ display: "grid", gap: 12 }}>
            <div className="journal-card" style={{ padding: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <strong>Analizator .gcode ({ANYCUBIC_CHIRON_PROFILE.model})</strong>
                <select value={material} onChange={(e) => setMaterial(e.target.value as FilamentMaterial["id"])} style={{ width: 120 }}>
                  {MATERIAL_CATALOG.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </div>
              <textarea className="ta" style={{ minHeight: 110, fontFamily: "var(--font-mono)", fontSize: 12 }} value={gcodeText} onChange={(e) => setGcodeText(e.target.value)} />
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0 }} onClick={handleAnalyzeGcode}>
                  Analizuj .gcode
                </button>
                <button type="button" className="btn" style={{ width: "auto", marginTop: 0 }} onClick={() => { queuePrintJob("warsztat.gcode", gcodeText, material); setJobs(listPrintJobs()); }}>
                  Dodaj do kolejki ({jobs.length})
                </button>
              </div>
              <div className="ows-kpi-strip" style={{ marginTop: 10, marginBottom: 0 }}>
                <div className="ows-kpi-box"><div className="ows-kpi-box-label">Warstwy</div><div className="ows-kpi-box-val">{analysis.layerCount}</div></div>
                <div className="ows-kpi-box"><div className="ows-kpi-box-label">Filament ({analysis.material})</div><div className="ows-kpi-box-val">{analysis.filamentMm} mm ({analysis.filamentGrams} g)</div></div>
                <div className="ows-kpi-box"><div className="ows-kpi-box-label">Szac. czas</div><div className="ows-kpi-box-val">{analysis.estimatedMinutes} min</div></div>
                <div className="ows-kpi-box"><div className="ows-kpi-box-label">Temp. (Hotend/Stół)</div><div className="ows-kpi-box-val">{analysis.maxNozzleTempC}° / {analysis.maxBedTempC}°</div></div>
              </div>
              {analysis.riskWarnings.length > 0 && (
                <ul style={{ fontSize: 12, color: "var(--oss-danger)", marginTop: 8 }}>
                  {analysis.riskWarnings.map((w) => <li key={w}>{w}</li>)}
                </ul>
              )}
            </div>

            <div className="journal-card" style={{ padding: 12 }}>
              <strong style={{ fontSize: 12.5 }}>
                <Flame size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
                Sterowanie bezpośrednie G-code (Bramka zgód ruchu G0/G1/G28 i grzania M104/M109/M140/M190)
              </strong>
              <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                <input value={gcodeCmd} onChange={(e) => setGcodeCmd(e.target.value)} style={{ flex: "1 1 200px" }} />
                <button type="button" className="btn" style={{ width: "auto", marginTop: 0 }} onClick={() => void handleSendGcode(false)}>
                  Wyślij bez zgody (zostanie zablokowane)
                </button>
                <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0 }} onClick={() => void handleSendGcode(true)}>
                  Zatwierdź i wyślij G-code
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === "enclosure" && (
          <div style={{ display: "grid", gap: 12 }}>
            <div className="journal-card" style={{ padding: 12 }}>
              <strong>Parametryczny Generator Wodoszczelnej Obudowy (.stl)</strong>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8, alignItems: "center" }}>
                <label style={{ fontSize: 12 }}>
                  Szer. PCB (mm)
                  <input type="number" value={pcbW} onChange={(e) => setPcbW(Number(e.target.value) || 40)} style={{ width: 90, marginLeft: 6 }} />
                </label>
                <label style={{ fontSize: 12 }}>
                  Głęb. PCB (mm)
                  <input type="number" value={pcbD} onChange={(e) => setPcbD(Number(e.target.value) || 30)} style={{ width: 90, marginLeft: 6 }} />
                </label>
                <label style={{ fontSize: 12 }}>
                  Wys. (mm)
                  <input type="number" value={pcbH} onChange={(e) => setPcbH(Number(e.target.value) || 18)} style={{ width: 90, marginLeft: 6 }} />
                </label>
                <button
                  type="button"
                  className="btn primary"
                  style={{ minHeight: 44, marginTop: 0, width: "auto" }}
                  onClick={() =>
                    setGeneratedStl(
                      generateWaterproofEnclosureStl({
                        name: "obudowa-pwm-" + pcbW + "x" + pcbD,
                        pcbWidthMm: pcbW,
                        pcbDepthMm: pcbD,
                        pcbHeightMm: pcbH,
                      }),
                    )
                  }
                >
                  Generuj siatkę STL
                </button>
              </div>
              <div className="ows-kpi-strip" style={{ marginTop: 10, marginBottom: 0 }}>
                <div className="ows-kpi-box">
                  <div className="ows-kpi-box-label">Wymiar zewn.</div>
                  <div className="ows-kpi-box-val">
                    {generatedStl.outerDimsMm.width}×{generatedStl.outerDimsMm.depth}×{generatedStl.outerDimsMm.height} mm
                  </div>
                </div>
                <div className="ows-kpi-box">
                  <div className="ows-kpi-box-label">Trójkąty / Siatka</div>
                  <div className="ows-kpi-box-val">
                    {generatedStl.triangleCount} ({generatedStl.watertightAudit.isWatertight ? "WATERTIGHT OK" : "BŁĄD"})
                  </div>
                </div>
                <div className="ows-kpi-box">
                  <div className="ows-kpi-box-label">Filament PETG (30%)</div>
                  <div className="ows-kpi-box-val">
                    {(() => {
                      const est = filamentEstimate({ volumeCm3: generatedStl.estimatedVolumeCm3, material: "PETG" });
                      return est.ok ? est.massGrams + " g · " + est.estimatedMinutes + " min" : "—";
                    })()}
                  </div>
                </div>
                <div className="ows-kpi-box">
                  <div className="ows-kpi-box-label">Przykł. straty IRFZ44N (12V 8A)</div>
                  <div className="ows-kpi-box-val">
                    {(() => {
                      const m = mosfetPwmLosses({ currentA: 8, rdsOnMOhm: 17.5, freqHz: 25000, vSupply: 12 });
                      return m.ok ? m.pTotalW + " W (Tj " + m.estimatedTjC + "°C)" : "—";
                    })()}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </WorkspaceLayout>
    </Modal>
  );
}
