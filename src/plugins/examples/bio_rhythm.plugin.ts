import { createElement as h, type ReactNode } from "react";
import type { JarvisPlugin, PluginAPI } from "../PluginRegistry";

// === Wtyczka: Biorytm, Energia i Higiena Umysłu (Ultradian 90/20 & Chronobiology) ===
// Wylicza okna głębokiej pracy, twardy limit ostatniej kofeiny, dzienne nawodnienie
// oraz szybki protokół fizjologicznego resetu stresu. S9 / ES2019 safe.

function fmtHm(totalMinutes: number): string {
  const norm = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hh = Math.floor(norm / 60);
  const mm = norm % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function parseHm(strVal: string, fallbackMinutes: number): number {
  const m = String(strVal || "").trim().match(/^(\d{1,2})(?::(\d{2}))?$/);
  if (!m) return fallbackMinutes;
  const hh = Math.min(23, Math.max(0, Number(m[1])));
  const mm = Math.min(59, Math.max(0, Number(m[2] || 0)));
  return hh * 60 + mm;
}

const bioRhythmPlugin: JarvisPlugin = {
  id: "biorhythm",
  name: "Biorytm i Energia — okna skupienia, kofeina i nawodnienie",
  version: "1.0.0",

  register(api: PluginAPI): void {
    api.registerTool(
      "pulse",
      "Oblicz optymalny rozkład energii na dzień: 90-minutowe bloki głębokiej pracy, godzinę ostatniej kawy przed snem, dzienne zapotrzebowanie na wodę i 60-sekundowy reset stresu.",
      {
        type: "object",
        properties: {
          wakeTime: { type: "string", description: "Godzina pobudki HH:MM (np. 07:00)" },
          sleepTime: { type: "string", description: "Planowana godzina snu HH:MM (np. 23:00)" },
          weightKg: { type: "number", description: "Opcjonalna masa ciała w kg do wyliczenia nawodnienia" },
        },
        required: [],
      },
      ({ wakeTime, sleepTime, weightKg }) => {
        const savedSleep = api.getMemory("sleep_time") || "23:00";
        const wakeMin = parseHm(String(wakeTime || "07:00"), 7 * 60);
        const sleepMin = parseHm(String(sleepTime || savedSleep), 23 * 60);

        const firstCaffeine = wakeMin + 90; // 90 min po przebudzeniu (ochrona przed zjazdem adenozynowym)
        const caffeineCutoff = sleepMin - 9 * 60; // 9 h przed snem (okres półtrwania kofeiny ~5-6 h)
        const peak1Start = wakeMin + 75;
        const peak1End = peak1Start + 90;
        const peak2Start = peak1End + 25;
        const peak2End = peak2Start + 90;
        const windDown = sleepMin - 60;

        const wKg = Number(weightKg);
        const waterLiters = Number.isFinite(wKg) && wKg > 25 ? ((wKg * 35) / 1000).toFixed(2) : "2.20–2.80";

        return [
          `🧬 Plan Biorytmu i Energii (pobudka ${fmtHm(wakeMin)} → sen ${fmtHm(sleepMin)}):`,
          `• 🧠 Szczyt Skupienia #1 (najtrudniejsze zadanie): **${fmtHm(peak1Start)}–${fmtHm(peak1End)}** (+ 20 min regeneracji oczu)`,
          `• 🧠 Szczyt Skupienia #2 (egzekucja / kod / kreacja): **${fmtHm(peak2Start)}–${fmtHm(peak2End)}**`,
          `• ☕ Okno kofeinowe: pierwsza kawa od **${fmtHm(firstCaffeine)}**, ostatnia maksymalnie o **${fmtHm(caffeineCutoff)}** (chroni sen głęboki)`,
          `• 💧 Cel nawodnienia: **${waterLiters} L** wody w ciągu dnia (większość do godz. 18:00)`,
          `• 🌙 Wyciszenie ekranów i świateł górnych: od **${fmtHm(windDown)}**`,
          `• 🫁 Natychmiastowy reset napięcia (60 s): wykonaj 3× „Westchnienie Fizjologiczne” (podwójny wdech nosem do pełna + bardzo długi, powolny wydech ustami).`,
        ].join("\n");
      },
    );

    api.addSettingsSection("🧬 Biorytm i Energia", (): ReactNode => {
      const current = api.getMemory("sleep_time") || "23:00";
      return h("div", { className: "field" }, [
        h("label", { key: "l" }, "Domyślna godzina snu (HH:MM)"),
        h("input", {
          key: "i",
          type: "text",
          defaultValue: current,
          placeholder: "23:00",
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
            api.setMemory("sleep_time", e.target.value.trim() || "23:00");
          },
        }),
      ]);
    });
  },
};

export default bioRhythmPlugin;
