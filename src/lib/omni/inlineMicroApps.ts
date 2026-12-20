/**
 * JARVIS 7.0 — Ephemeral Inline Micro-Apps (Żywe mini-kalkulatory z suwakami w bąbelkach czatu)
 *
 * Zero sieci, < 0.2 ms detekcji, 0 MB narzutu iframe w oknie czatu.
 * Rozpoznaje 4 domeny i generuje samowystarczalny HTML do publikacji QR na telefon gościa.
 *
 * 100% ES2019 safe (zero lookbehind, zero klas Unicode, zero replaceAll, zero at()).
 */

export type InlineMicroAppKind = "biz_margin" | "elec_pwm" | "print_3d" | "finance_roi";

export interface MicroAppSlider {
  id: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
}

export interface MicroAppMetric {
  label: string;
  value: string;
  tone?: "ok" | "warn" | "accent" | "bad";
}

export interface InlineMicroAppSpec {
  kind: InlineMicroAppKind;
  title: string;
  subtitle: string;
  sliders: MicroAppSlider[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function escapeHtml(raw: string): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function pickNumber(text: string, re: RegExp, fallback: number, min: number, max: number): number {
  const m = re.exec(text);
  if (!m) return fallback;
  const normalized = String(m[1] || "").replace(",", ".");
  const n = Number(normalized);
  if (!Number.isFinite(n)) return fallback;
  return clamp(n, min, max);
}

const ELEC_RE = /\b(?:mosfet|pwm|rds\(on\)|radiator|flyback|schottky|diod[aęy]|rezystor|amper|wolta|zasilacz\s*\d+\s*v|esp32)\b/i;
const PRINT3D_RE = /\b(?:druk\s*3d|drukark[aęi]\s*3d|chiron|filament|pla|petg|szpul|warstw|gcode|stl)\b/i;
const ROI_RE = /\b(?:roi|zwrot\s+z\s+inwestycj|okres\s+zwrotu|amortyzacj|inwestycj[aęi]\s+.*?\d|oszcz[ęe]dno[śs][ćc]\s+miesi)\b/i;
const BIZ_RE = /\b(?:mar[żz][aęy]|bep|pr[óo]g\s+rentowno[śs]ci|konwersj[aęi]|koszt\s+jednostkow|1000\s+klient|oferta|kurs\s+ai|cena\s+sprzeda[żz]y|przych[óo]d)\b/i;

/**
 * Rozpoznaje z treści wiadomości asystenta, czy warto pokazać klikalny mini-kalkulator z suwakami.
 */
export function detectInlineMicroApp(text: string): InlineMicroAppSpec | null {
  const clean = String(text || "");
  if (clean.length < 40) return null;

  if (ELEC_RE.test(clean)) {
    const v = pickNumber(clean, /(\d{1,2}(?:[.,]\d)?)\s*v\b/i, 12, 3, 48);
    const amp = pickNumber(clean, /(\d{1,2}(?:[.,]\d)?)\s*a\b/i, 8, 0.5, 40);
    const rds = pickNumber(clean, /(\d{1,3}(?:[.,]\d)?)\s*(?:m\s*ohm|mΩ)/i, 18, 2, 150);
    return {
      kind: "elec_pwm",
      title: "Kalkulator MOSFET / PWM",
      subtitle: "Moc strat P = I² · Rds(on), przyrost temperatury ΔT i dobór zabezpieczenia.",
      sliders: [
        { id: "voltage", label: "Napięcie zasilania", unit: "V", min: 3, max: 48, step: 0.5, defaultValue: v },
        { id: "current", label: "Prąd obciążenia", unit: "A", min: 0.5, max: 40, step: 0.5, defaultValue: amp },
        { id: "rds", label: "Rezystancja Rds(on)", unit: "mΩ", min: 2, max: 150, step: 1, defaultValue: rds },
      ],
    };
  }

  if (PRINT3D_RE.test(clean)) {
    const grams = pickNumber(clean, /(\d{2,4})\s*g\b/i, 120, 5, 1500);
    const hours = pickNumber(clean, /(\d{1,2}(?:[.,]\d)?)\s*(?:h|godz)/i, 6, 0.5, 48);
    return {
      kind: "print_3d",
      title: "Kalkulator Druku 3D (PLA / PETG)",
      subtitle: "Koszt filamentu, energii i sugerowana wycena detaliczna 2,5×.",
      sliders: [
        { id: "grams", label: "Masa wydruku", unit: "g", min: 5, max: 1500, step: 5, defaultValue: grams },
        { id: "spoolPrice", label: "Cena szpuli 1 kg", unit: "zł", min: 35, max: 220, step: 5, defaultValue: 79 },
        { id: "hours", label: "Czas druku", unit: "h", min: 0.5, max: 48, step: 0.5, defaultValue: hours },
        { id: "watts", label: "Średnia moc drukarki", unit: "W", min: 60, max: 600, step: 10, defaultValue: 220 },
      ],
    };
  }

  if (ROI_RE.test(clean)) {
    const invest = pickNumber(clean, /(\d{3,6})\s*(?:z[łl]|pln)/i, 5000, 200, 100000);
    return {
      kind: "finance_roi",
      title: "Kalkulator Zwrotu Inwestycji (ROI)",
      subtitle: "Próg zwrotu w miesiącach, łączny zysk i wskaźnik ROI %.",
      sliders: [
        { id: "invest", label: "Kwota inwestycji", unit: "zł", min: 200, max: 100000, step: 100, defaultValue: invest },
        { id: "monthly", label: "Miesięczny zysk / oszczędność", unit: "zł", min: 50, max: 25000, step: 50, defaultValue: Math.max(250, Math.round(invest * 0.2)) },
        { id: "months", label: "Horyzont analizy", unit: "mies.", min: 3, max: 48, step: 1, defaultValue: 12 },
      ],
    };
  }

  if (BIZ_RE.test(clean)) {
    const price = pickNumber(clean, /(\d{2,5})\s*(?:z[łl]|pln|złotych)/i, 299, 19, 5000);
    const conv = pickNumber(clean, /(\d{1,2}(?:[.,]\d)?)\s*%/i, 3.5, 0.5, 25);
    return {
      kind: "biz_margin",
      title: "Kalkulator Marży, BEP i 1000 Klientów",
      subtitle: "Przeliczaj cenę, koszt i konwersję na żywo.",
      sliders: [
        { id: "price", label: "Cena oferty", unit: "zł", min: 19, max: 5000, step: 10, defaultValue: price },
        { id: "unitCost", label: "Koszt jednostkowy", unit: "zł", min: 0, max: 2000, step: 5, defaultValue: Math.round(price * 0.22) },
        { id: "fixedCost", label: "Koszty stałe", unit: "zł", min: 0, max: 50000, step: 100, defaultValue: 1500 },
        { id: "conv", label: "Konwersja na 1000 osób", unit: "%", min: 0.5, max: 25, step: 0.5, defaultValue: conv },
      ],
    };
  }

  return null;
}

export function buildDefaultMicroAppValues(spec: InlineMicroAppSpec): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < spec.sliders.length; i++) {
    const s = spec.sliders[i];
    out[s.id] = s.defaultValue;
  }
  return out;
}

export function computeMicroAppMetrics(
  spec: InlineMicroAppSpec,
  values: Record<string, number>,
): { metrics: MicroAppMetric[]; note: string } {
  if (spec.kind === "elec_pwm") {
    const v = Number(values.voltage) || 12;
    const i = Number(values.current) || 8;
    const rOhm = (Number(values.rds) || 18) / 1000;
    const pLoss = i * i * rOhm;
    const pLoad = v * i;
    const dt = pLoss * 42; // bez radiatora typowe Rth(ja) ~ 42 C/W dla TO-220
    const eff = pLoad > 0 ? Math.max(0, 100 - (pLoss / pLoad) * 100) : 100;
    const needsHeatsink = pLoss >= 1.2;
    return {
      metrics: [
        { label: "Moc obciążenia", value: `${pLoad.toFixed(1)} W`, tone: "accent" },
        { label: "Straty MOSFET", value: `${pLoss.toFixed(2)} W`, tone: needsHeatsink ? "warn" : "ok" },
        { label: "Przyrost ΔT (goły TO-220)", value: `+${dt.toFixed(0)} °C`, tone: dt > 70 ? "bad" : dt > 40 ? "warn" : "ok" },
        { label: "Sprawność przewodzenia", value: `${eff.toFixed(1)}%`, tone: "ok" },
      ],
      note: needsHeatsink
        ? `Zalecenie: zastosuj radiator + diodę flyback Schottky ≥ ${Math.ceil(i * 1.5)} A / ${Math.ceil(v * 2)} V.`
        : `Tranzystor poradzi sobie bez dużego radiatora. Dodaj diodę flyback Schottky ≥ ${Math.ceil(i * 1.5)} A.`,
    };
  }

  if (spec.kind === "print_3d") {
    const grams = Number(values.grams) || 120;
    const spool = Number(values.spoolPrice) || 79;
    const hours = Number(values.hours) || 6;
    const watts = Number(values.watts) || 220;
    const matCost = (grams / 1000) * spool;
    const kwh = (watts / 1000) * hours;
    const energyCost = kwh * 1.15;
    const total = matCost + energyCost;
    const sell = total * 2.5;
    return {
      metrics: [
        { label: "Koszt filamentu", value: `${matCost.toFixed(2)} zł`, tone: "accent" },
        { label: "Koszt energii (1,15 zł/kWh)", value: `${energyCost.toFixed(2)} zł`, tone: "ok" },
        { label: "Koszt łączny", value: `${total.toFixed(2)} zł`, tone: "warn" },
        { label: "Sugerowana cena (2,5×)", value: `${sell.toFixed(2)} zł`, tone: "ok" },
      ],
      note: `Zużycie energii: ${kwh.toFixed(2)} kWh. Dolicz 15% bufora na nieudane pierwsze warstwy.`,
    };
  }

  if (spec.kind === "finance_roi") {
    const invest = Math.max(1, Number(values.invest) || 5000);
    const monthly = Math.max(1, Number(values.monthly) || 1000);
    const months = Math.max(1, Number(values.months) || 12);
    const totalReturn = monthly * months;
    const netProfit = totalReturn - invest;
    const roiPct = (netProfit / invest) * 100;
    const payback = invest / monthly;
    return {
      metrics: [
        { label: "Czas zwrotu", value: `${payback.toFixed(1)} mies.`, tone: payback <= months ? "ok" : "warn" },
        { label: "Łączny przychód", value: `${totalReturn.toFixed(0)} zł`, tone: "accent" },
        { label: "Zysk netto", value: `${netProfit.toFixed(0)} zł`, tone: netProfit >= 0 ? "ok" : "bad" },
        { label: "ROI", value: `${roiPct.toFixed(1)}%`, tone: roiPct >= 20 ? "ok" : roiPct >= 0 ? "warn" : "bad" },
      ],
      note: netProfit >= 0 ? "Projekt zwraca się w założonym horyzoncie." : "Wydłuż horyzont lub obniż koszt inwestycji.",
    };
  }

  // biz_margin
  const price = Number(values.price) || 299;
  const unitCost = Number(values.unitCost) || 0;
  const fixedCost = Number(values.fixedCost) || 0;
  const conv = Number(values.conv) || 3.5;
  const unitMargin = price - unitCost;
  const marginPct = price > 0 ? (unitMargin / price) * 100 : 0;
  const clients = Math.round(1000 * (conv / 100));
  const netProfit1000 = clients * unitMargin - fixedCost;
  const bep = unitMargin > 0 ? Math.ceil(fixedCost / unitMargin) : 999999;
  return {
    metrics: [
      { label: "Marża jednostkowa", value: `${unitMargin.toFixed(0)} zł (${marginPct.toFixed(0)}%)`, tone: marginPct >= 50 ? "ok" : "warn" },
      { label: "Próg rentowności (BEP)", value: unitMargin > 0 ? `${bep} szt.` : "brak", tone: "accent" },
      { label: "Klienci / 1000 leadów", value: `${clients} osób`, tone: "ok" },
      { label: "Zysk netto / 1000", value: `${netProfit1000.toFixed(0)} zł`, tone: netProfit1000 >= 0 ? "ok" : "bad" },
    ],
    note: netProfit1000 >= 0 ? "Dodatni wynik na próbce 1000 leadów — warto zrobić test 48h." : "Zbyt niska marża lub konwersja względem kosztów stałych.",
  };
}

/**
 * Generuje elegancki, samowystarczalny plik HTML z żywymi suwakami do publikacji przez QR na smartfon.
 */
export function buildMicroAppStandaloneHtml(
  spec: InlineMicroAppSpec,
  initialValues: Record<string, number>,
): string {
  const safeTitle = escapeHtml(spec.title);
  const safeSub = escapeHtml(spec.subtitle);
  const payloadJson = JSON.stringify({ kind: spec.kind, sliders: spec.sliders, values: initialValues }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeTitle} · JARVIS Micro-App</title>
<style>
  :root{color-scheme:dark;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
  *{box-sizing:border-box}
  body{margin:0;padding:16px;background:#070c17;color:#e2e8f0;max-width:520px;margin-inline:auto}
  .card{border:1px solid rgba(45,212,191,.35);border-radius:16px;background:#0d1526;padding:16px;display:grid;gap:12px}
  h1{margin:0;font-size:18px;color:#2dd4bf}
  .sub{margin:0;font-size:12.5px;color:#94a3b8}
  .sl{display:grid;gap:4px}
  .sl label{display:flex;justify-content:space-between;font-size:13px}
  input[type=range]{width:100%;accent-color:#2dd4bf}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .m{border:1px solid rgba(148,163,184,.2);border-radius:10px;padding:10px;background:#070c17}
  .ml{font-size:11px;color:#94a3b8}
  .mv{font-size:16px;font-weight:700;margin-top:2px;color:#34d399}
  .note{font-size:12px;color:#cbd5e1;background:rgba(45,212,191,.08);padding:8px 10px;border-radius:8px;border:1px solid rgba(45,212,191,.2)}
</style>
</head>
<body>
<div class="card">
  <div><h1>⚡ ${safeTitle}</h1><p class="sub">${safeSub}</p></div>
  <div id="sliders" style="display:grid;gap:10px"></div>
  <div class="grid" id="metrics"></div>
  <div class="note" id="note"></div>
</div>
<script>
(function(){
  var DATA = ${payloadJson};
  var vals = Object.assign({}, DATA.values);
  var sEl = document.getElementById("sliders");
  var mEl = document.getElementById("metrics");
  var nEl = document.getElementById("note");
  function render(){
    var ms = [], note = "";
    if(DATA.kind === "elec_pwm"){
      var v=+vals.voltage||12, i=+vals.current||8, r=(+vals.rds||18)/1000;
      var pl=i*i*r, load=v*i, dt=pl*42, eff=load>0?Math.max(0,100-(pl/load)*100):100;
      ms=[["Moc obciążenia",load.toFixed(1)+" W"],["Straty MOSFET",pl.toFixed(2)+" W"],["ΔT goły TO-220","+"+dt.toFixed(0)+" °C"],["Sprawność",eff.toFixed(1)+"%"]];
      note=pl>=1.2?"Zalecany radiator + dioda flyback Schottky.":"Poradzi sobie bez dużego radiatora; dodaj diodę flyback.";
    } else if(DATA.kind === "print_3d"){
      var g=+vals.grams||120, sp=+vals.spoolPrice||79, h=+vals.hours||6, w=+vals.watts||220;
      var mc=(g/1000)*sp, ec=(w/1000)*h*1.15, tot=mc+ec;
      ms=[["Filament",mc.toFixed(2)+" zł"],["Energia",ec.toFixed(2)+" zł"],["Koszt łączny",tot.toFixed(2)+" zł"],["Cena 2,5×",(tot*2.5).toFixed(2)+" zł"]];
      note="Dolicz 15% rezerwy na próby.";
    } else if(DATA.kind === "finance_roi"){
      var inv=Math.max(1,+vals.invest||5000), mo=Math.max(1,+vals.monthly||1000), msN=Math.max(1,+vals.months||12);
      var tr=mo*msN, net=tr-inv;
      ms=[["Zwrot",(inv/mo).toFixed(1)+" mies."],["Przychód",tr.toFixed(0)+" zł"],["Zysk netto",net.toFixed(0)+" zł"],["ROI",((net/inv)*100).toFixed(1)+"%"]];
      note=net>=0?"Inwestycja zwraca się w zakładanym okresie.":"Wydłuż horyzont lub obniż koszt.";
    } else {
      var p=+vals.price||299, uc=+vals.unitCost||0, fc=+vals.fixedCost||0, cv=+vals.conv||3.5;
      var um=p-uc, cl=Math.round(1000*(cv/100)), net1k=cl*um-fc, bep=um>0?Math.ceil(fc/um)+" szt.":"brak";
      ms=[["Marża szt.",um.toFixed(0)+" zł"],["BEP",bep],["Klienci/1000",cl+" osób"],["Zysk/1000",net1k.toFixed(0)+" zł"]];
      note=net1k>=0?"Dodatnia projekcja — zrób szybki test 48h.":"Podnieś marżę lub konwersję.";
    }
    mEl.innerHTML = ms.map(function(x){return '<div class="m"><div class="ml">'+x[0]+'</div><div class="mv">'+x[1]+'</div></div>';}).join("");
    nEl.textContent = note;
  }
  DATA.sliders.forEach(function(s){
    var w=document.createElement("div"); w.className="sl";
    var l=document.createElement("label");
    var sp1=document.createElement("span"); sp1.textContent=s.label;
    var sp2=document.createElement("b"); sp2.textContent=vals[s.id]+" "+s.unit;
    l.appendChild(sp1); l.appendChild(sp2);
    var inp=document.createElement("input");
    inp.type="range"; inp.min=s.min; inp.max=s.max; inp.step=s.step; inp.value=vals[s.id];
    inp.addEventListener("input",function(){ vals[s.id]=+this.value; sp2.textContent=vals[s.id]+" "+s.unit; render(); });
    w.appendChild(l); w.appendChild(inp); sEl.appendChild(w);
  });
  render();
})();
</script>
</body>
</html>`;
}
