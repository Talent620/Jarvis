import { useMemo, useState } from "react";
import { Cpu, Download, FileSearch, Plus, Search, Upload, Wrench } from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import {
  COMPONENT_CATEGORIES,
  adjustInventoryStock,
  designCircuit,
  exportInventoryCsv,
  exportInventoryJson,
  importInventoryCsv,
  importInventoryJson,
  listInventory,
  recognizeElectronicComponent,
  removeInventoryItem,
  searchDatasheets,
  upsertInventoryItem,
  type ComponentCategory,
  type ComponentCondition,
} from "../lib/electronicLab";
import { usePersistentState } from "../lib/workspaceState";
import { toast } from "../lib/toast";

export default function ElectronicLabWorkspace({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = usePersistentState<"designer" | "inventory" | "vision" | "datasheets">("electronicLab", "tab", "designer");
  const [catFilter, setCatFilter] = usePersistentState<ComponentCategory | "all">("electronicLab", "cat", "all");
  const [invQuery, setInvQuery] = usePersistentState("electronicLab", "invQuery", "");
  const [rev, setRev] = useState(0);

  // Circuit Designer
  const [cTitle, setCTitle] = usePersistentState("electronicLab", "cTitle", "Regulator PWM 12V wentylatora warsztatowego");
  const [cVolt, setCVolt] = useState(12);
  const [cCurr, setCCurr] = useState(6);
  const [cFreq, setCFreq] = useState(15000);
  const [cDuty, setCDuty] = useState(0.85);
  const [designResult, setDesignResult] = useState(() =>
    designCircuit({ title: "Regulator PWM 12V wentylatora warsztatowego", inputVoltageV: 12, loadCurrentA: 6, pwmFreqHz: 15000, dutyCycle: 0.85 }),
  );

  // Vision
  const [vMarking, setVMarking] = useState("IRLZ44N");
  const [vPkg, setVPkg] = useState("TO-220AB");
  const [vBlurry, setVBlurry] = useState(false);
  const [visionRes, setVisionRes] = useState(() =>
    recognizeElectronicComponent({ markingText: "IRLZ44N", packageHint: "TO-220AB" }),
  );

  // Datasheets
  const [dsQuery, setDsQuery] = useState("");
  const datasheets = useMemo(() => searchDatasheets(dsQuery), [dsQuery]);

  // Inventory add
  const [nName, setNName] = useState("");
  const [nMpn, setNMpn] = useState("");
  const [nCat, setNCat] = useState<ComponentCategory>("mosfet");
  const [nQty, setNQty] = useState("5");
  const [nParams, setNParams] = useState("");
  const [nLoc, setNLoc] = useState("Szuflada A1");
  const [nCond, setNCond] = useState<ComponentCondition>("new");

  const items = useMemo(() => {
    void rev;
    return listInventory(catFilter, invQuery);
  }, [catFilter, invQuery, rev]);

  const runDesign = () => {
    const out = designCircuit({
      title: cTitle,
      inputVoltageV: cVolt,
      loadCurrentA: cCurr,
      pwmFreqHz: cFreq,
      dutyCycle: cDuty,
    });
    setDesignResult(out);
    if (!out.ok) toast(out.message);
  };

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const handleImportFile = (file: File) => {
    const r = new FileReader();
    r.onload = () => {
      const txt = String(r.result || "");
      const res = file.name.toLowerCase().endsWith(".json") ? importInventoryJson(txt) : importInventoryCsv(txt);
      if (res.ok) {
        setRev((x) => x + 1);
        toast(`📥 Zaimportowano ${res.count} elementów do magazynu.`);
      } else {
        toast(res.error || "Błąd importu magazynu.");
      }
    };
    r.readAsText(file);
  };

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <input
        value={invQuery}
        onChange={(e) => setInvQuery(e.target.value)}
        placeholder="Szukaj w magazynie…"
        aria-label="Szukaj części w magazynie"
      />
      <p className="ows-pane-section-title" style={{ marginTop: 4 }}>Kategorie (12)</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <button type="button" className={`ows-list-btn${catFilter === "all" ? " is-selected" : ""}`} onClick={() => setCatFilter("all")}>
          <span>Wszystkie</span>
          <span className="ows-badge">{listInventory("all").length}</span>
        </button>
        {COMPONENT_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`ows-list-btn${catFilter === cat ? " is-selected" : ""}`}
            onClick={() => setCatFilter(cat)}
          >
            <span>{cat}</span>
            <span className="ows-badge">{listInventory(cat).length}</span>
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>
        <button type="button" className="chip" onClick={() => downloadFile(exportInventoryCsv(), "jarvis-magazyn.csv", "text/csv")}>
          <Download size={11} /> CSV
        </button>
        <button type="button" className="chip" onClick={() => downloadFile(exportInventoryJson(), "jarvis-magazyn.json", "application/json")}>
          <Download size={11} /> JSON
        </button>
        <label className="chip" style={{ cursor: "pointer" }}>
          <Upload size={11} /> Import
          <input type="file" accept=".csv,.json" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImportFile(f); e.currentTarget.value = ""; }} />
        </label>
      </div>
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Kalkulator Inżynierski &amp; BOM</p>
      {designResult.ok && designResult.calculations ? (
        <div className="journal-card" style={{ padding: 10, fontSize: 12 }}>
          <div><b>Topologia:</b> {designResult.topology}</div>
          <div style={{ marginTop: 4 }}><b>MOSFET:</b> <code>{designResult.calculations.mosfetMpn}</code></div>
          <div><b>Moc obciążenia:</b> {designResult.calculations.loadPowerW} W</div>
          <div><b>Strata przewodzenia:</b> {designResult.calculations.conductionLossW} W</div>
          <div><b>Strata przełączania:</b> {designResult.calculations.switchingLossW} W</div>
          <div><b>Strata całkowita:</b> <b>{designResult.calculations.totalMosfetLossW} W</b></div>
          <div style={{ marginTop: 4 }}>
            <span className={`ows-badge ${designResult.calculations.heatsinkRequired ? "is-warn" : "is-ok"}`}>
              {designResult.calculations.heatsinkRequired ? "Wymagany radiator" : "Praca bez radiatora OK"}
            </span>
          </div>
          <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>
            ⚠ Projekt wymaga weryfikacji inżynieryjnej i pomiarów. Zakaz układów bezpośrednio pod 230 V AC.
          </div>
        </div>
      ) : (
        <div className="journal-card" style={{ padding: 10, borderColor: "var(--oss-danger)", fontSize: 12 }}>
          <b>{designResult.blockedReason}</b>
          <p style={{ margin: "4px 0 0" }}>{designResult.message}</p>
        </div>
      )}

      {designResult.bom && (
        <div className="journal-card" style={{ padding: 10 }}>
          <strong style={{ fontSize: 12 }}>BOM vs Stan Magazynowy</strong>
          <div style={{ display: "grid", gap: 4, marginTop: 6 }}>
            {designResult.bom.map((b) => (
              <div key={b.refDes} style={{ fontSize: 11.5, display: "flex", justifyContent: "space-between", gap: 6 }}>
                <span><b>{b.refDes}</b> {b.mpn}</span>
                <span className={`ows-badge ${b.shortageQty === 0 ? "is-ok" : "is-danger"}`}>
                  {b.inStockQty} szt. {b.shortageQty === 0 ? "OK" : `brak ${b.shortageQty}`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <Modal ariaLabel="Electronic Lab & Component Inventory" className="panel-xl ows-hosted" onClose={onClose}>
      <WorkspaceLayout
        moduleId="electronicLab"
        title="Electronic Lab · Magazyn & Circuit Designer"
        subtitle="Vision PCB, Datasheety, Magazyn CSV/JSON, obliczenia PWM i eksport KiCad/SVG"
        breadcrumbs={["JARVIS", "Electronic Lab"]}
        leftLabel="Magazyn (12 kat.)"
        rightLabel="Kalkulator i BOM"
        defaultPanes={{ left: 255, right: 325, bottom: 155 }}
        left={leftPane}
        right={rightPane}
        onClose={onClose}
        toolbar={
          <div className="ows-step-bar">
            <button type="button" className={`ows-step-pill${tab === "designer" ? " is-active" : ""}`} onClick={() => setTab("designer")}>
              <Wrench size={12} /> Circuit Designer
            </button>
            <button type="button" className={`ows-step-pill${tab === "inventory" ? " is-active" : ""}`} onClick={() => setTab("inventory")}>
              <Cpu size={12} /> Magazyn ({items.length})
            </button>
            <button type="button" className={`ows-step-pill${tab === "vision" ? " is-active" : ""}`} onClick={() => setTab("vision")}>
              <Search size={12} /> Vision PCB
            </button>
            <button type="button" className={`ows-step-pill${tab === "datasheets" ? " is-active" : ""}`} onClick={() => setTab("datasheets")}>
              <FileSearch size={12} /> Datasheety
            </button>
          </div>
        }
      >
        {tab === "designer" && (
          <div style={{ display: "grid", gap: 12 }}>
            <div className="journal-card" style={{ padding: 12 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
                <label style={{ gridColumn: "1 / -1", fontSize: 11.5 }}>
                  Nazwa projektu (niskie napięcie DC — blokada 230 V AC)
                  <input value={cTitle} onChange={(e) => setCTitle(e.target.value)} />
                </label>
                <label style={{ fontSize: 11.5 }}>U zas. [V DC]<input type="number" value={cVolt} onChange={(e) => setCVolt(Number(e.target.value))} /></label>
                <label style={{ fontSize: 11.5 }}>Prąd [A]<input type="number" value={cCurr} onChange={(e) => setCCurr(Number(e.target.value))} /></label>
                <label style={{ fontSize: 11.5 }}>PWM [Hz]<input type="number" value={cFreq} onChange={(e) => setCFreq(Number(e.target.value))} /></label>
                <label style={{ fontSize: 11.5 }}>Wypełnienie (0.1–1)<input type="number" step="0.05" value={cDuty} onChange={(e) => setCDuty(Number(e.target.value))} /></label>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0 }} onClick={runDesign}>
                  ⚡ Policz i generuj schemat
                </button>
                {designResult.kicadSch && (
                  <button type="button" className="btn" style={{ width: "auto", marginTop: 0 }} onClick={() => downloadFile(designResult.kicadSch!, "jarvis-pwm.kicad_sch", "text/plain")}>
                    ⬇ Eksport KiCad (.kicad_sch)
                  </button>
                )}
                {designResult.netlistJson && (
                  <button type="button" className="btn" style={{ width: "auto", marginTop: 0 }} onClick={() => downloadFile(designResult.netlistJson!, "jarvis-netlist.json", "application/json")}>
                    ⬇ Netlista JSON
                  </button>
                )}
              </div>
            </div>

            {designResult.svgPreview && (
              <div className="journal-card" style={{ padding: 10 }}>
                <strong style={{ fontSize: 12 }}>Podgląd schematu (SVG + KiCad S-expression)</strong>
                <div style={{ marginTop: 8 }} dangerouslySetInnerHTML={{ __html: designResult.svgPreview }} />
              </div>
            )}

            {designResult.commissioningSteps && (
              <div className="journal-card" style={{ padding: 10 }}>
                <strong style={{ fontSize: 12 }}>Procedura bezpiecznego uruchomienia</strong>
                <ul className="muted" style={{ fontSize: 12, margin: "6px 0 0", paddingLeft: 18 }}>
                  {designResult.commissioningSteps.map((s) => <li key={s}>{s}</li>)}
                </ul>
              </div>
            )}
          </div>
        )}

        {tab === "inventory" && (
          <div style={{ display: "grid", gap: 12 }}>
            <div className="journal-card" style={{ padding: 10, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 6 }}>
              <input value={nName} onChange={(e) => setNName(e.target.value)} placeholder="Nazwa elementu" />
              <input value={nMpn} onChange={(e) => setNMpn(e.target.value)} placeholder="Oznaczenie MPN" />
              <select value={nCat} onChange={(e) => setNCat(e.target.value as ComponentCategory)}>
                {COMPONENT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <input type="number" value={nQty} onChange={(e) => setNQty(e.target.value)} placeholder="Ilość" />
              <input value={nParams} onChange={(e) => setNParams(e.target.value)} placeholder="Parametry (np. 55V 47A)" />
              <select value={nCond} onChange={(e) => setNCond(e.target.value as ComponentCondition)}>
                <option value="new">Nowy</option>
                <option value="desoldered">Wylut</option>
                <option value="donor">Dawca</option>
              </select>
              <input value={nLoc} onChange={(e) => setNLoc(e.target.value)} placeholder="Lokalizacja (np. A1)" />
              <button
                type="button"
                className="btn primary"
                style={{ marginTop: 0 }}
                onClick={() => {
                  if (!nName.trim() || !nMpn.trim()) return;
                  upsertInventoryItem({ name: nName, mpn: nMpn, category: nCat, quantity: Number(nQty) || 1, params: nParams, condition: nCond, location: nLoc, replacements: [] });
                  setNName("");
                  setNMpn("");
                  setRev((x) => x + 1);
                }}
              >
                <Plus size={13} /> Dodaj
              </button>
            </div>

            <table className="ows-table">
              <thead>
                <tr><th>MPN / Nazwa</th><th>Kat.</th><th>Parametry</th><th>Stan</th><th>Szt.</th><th>Lokalizacja</th><th>Akcje</th></tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id}>
                    <td><b>{it.mpn}</b><div className="muted" style={{ fontSize: 11 }}>{it.name}</div></td>
                    <td>{it.category}</td>
                    <td className="muted">{it.params}</td>
                    <td>{it.condition}</td>
                    <td><b>{it.quantity}</b></td>
                    <td>{it.location}</td>
                    <td style={{ display: "flex", gap: 4 }}>
                      <button type="button" className="chip" onClick={() => { adjustInventoryStock(it.id, 1); setRev((x) => x + 1); }}>+1</button>
                      <button type="button" className="chip" onClick={() => { adjustInventoryStock(it.id, -1); setRev((x) => x + 1); }}>-1</button>
                      <button type="button" className="chip" onClick={() => { removeInventoryItem(it.id); setRev((x) => x + 1); }}>✕</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "vision" && (
          <div className="journal-card" style={{ padding: 12 }}>
            <strong style={{ fontSize: 13 }}>Component Recognition (Vision + Oznaczenia PCB)</strong>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              <input value={vMarking} onChange={(e) => setVMarking(e.target.value)} placeholder="Odczytany napis (np. IRLZ44N)" style={{ flex: "1 1 200px" }} />
              <input value={vPkg} onChange={(e) => setVPkg(e.target.value)} placeholder="Obudowa (np. TO-220)" style={{ width: 140 }} />
              <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 4 }}>
                <input type="checkbox" checked={vBlurry} onChange={(e) => setVBlurry(e.target.checked)} /> Częściowo nieczytelne
              </label>
              <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0 }} onClick={() => setVisionRes(recognizeElectronicComponent({ markingText: vMarking, packageHint: vPkg, blurryOrPartial: vBlurry }))}>
                Analizuj element
              </button>
            </div>
            <div style={{ marginTop: 10 }}>
              <b>Pewność głównego kandydata:</b> <span className="ows-badge is-accent">{Math.round(visionRes.confidence * 100)}%</span>
              <ul style={{ fontSize: 12 }}>
                {visionRes.candidates.map((c) => (
                  <li key={c.mpn}><b>{c.mpn}</b> ({c.packageType}) — {Math.round(c.confidence * 100)}% · {c.summary}</li>
                ))}
              </ul>
              <strong style={{ fontSize: 12, color: "var(--oss-warn)" }}>Czego NIE DA SIĘ odczytać ze zdjęcia (bez zgadywania):</strong>
              <ul className="muted" style={{ fontSize: 11.5 }}>
                {visionRes.unreadableParameters.map((u) => <li key={u}>{u}</li>)}
              </ul>
            </div>
          </div>
        )}

        {tab === "datasheets" && (
          <div style={{ display: "grid", gap: 10 }}>
            <input value={dsQuery} onChange={(e) => setDsQuery(e.target.value)} placeholder="Filtruj MPN lub producenta (np. MOSFET, Infineon, ESP32)…" />
            <table className="ows-table">
              <thead><tr><th>MPN</th><th>Producent</th><th>Priorytet źródła</th><th>Parametry</th></tr></thead>
              <tbody>
                {datasheets.map((d) => (
                  <tr key={d.mpn}>
                    <td><b>{d.mpn}</b><div className="muted" style={{ fontSize: 11 }}>{d.packageType}</div></td>
                    <td>{d.manufacturer}</td>
                    <td><span className="ows-badge is-accent">{d.sourceRank}. {d.sourceTier}</span></td>
                    <td className="muted">{d.keyParams.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </WorkspaceLayout>
    </Modal>
  );
}
