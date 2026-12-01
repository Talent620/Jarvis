#!/usr/bin/env node
/**
 * JARVIS LIVE — Interaktywny szablon testu mikrofonowego i porównania A/B z ChatGPT Live.
 *
 * Przeznaczony do uruchomienia przez użytkownika na fizycznym komputerze Ubuntu (z mikrofonem
 * i opcjonalnie po zaimportowaniu wyników GPU z Google Colab Pro+ przez `apply_colab_benchmark.py`).
 * Nie fabrykuje żadnych danych — zapisuje wyłącznie ręcznie wprowadzone/zmierzone obserwacje.
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCENARIOS_PATH = path.join(__dirname, "scenarios.json");
const OUT_MD = path.join(__dirname, "USER_MIC_VS_CHATGPT_REPORT.md");
const LIVE_URL = (process.env.JARVIS_LIVE_URL || "http://127.0.0.1:3230").replace(/\/+$/, "");

async function main() {
  const scenarios = JSON.parse(fs.readFileSync(SCENARIOS_PATH, "utf8"));
  let health = null;
  try {
    const r = await fetch(`${LIVE_URL}/api/health`, { signal: AbortSignal.timeout(2000) });
    if (r.ok) health = await r.json();
  } catch {
    health = null;
  }

  console.log("=== JARVIS LIVE vs ChatGPT Live — Interaktywny test mikrofonowy (PL) ===");
  console.log(`Status lokalnego JARVIS Live (${LIVE_URL}): ${health?.ok ? `AKTYWNY (tryb: ${health.activeMode}, profil: ${health.profilesSource})` : "OFFLINE (uruchom: npm run live:server)"}`);
  console.log("Dla każdego z 20 scenariuszy przetestuj głosowo oba systemy i wpisz zmierzone wartości (Enter = pomiń).\n");

  const rl = readline.createInterface({ input, output });
  const rows = [];
  try {
    for (const sc of scenarios) {
      console.log(`\n[${sc.id}] (${sc.expectedMode} / ${sc.category})`);
      console.log(`  Wypowiedz na głos: „${sc.utterance}”`);
      const jTtfa = (await rl.question("  JARVIS Live TTFA (ms) [Enter=pomiń]: ")).trim();
      if (jTtfa.toLowerCase() === "q") break;
      const jScore = (await rl.question("  JARVIS Live ocena 1-10: ")).trim();
      const cTtfa = (await rl.question("  ChatGPT Live TTFA (ms): ")).trim();
      const cScore = (await rl.question("  ChatGPT Live ocena 1-10: ")).trim();
      const note = (await rl.question("  Uwagi (barge-in / wymowa / pamięć): ")).trim();
      rows.push({
        id: sc.id,
        category: sc.category,
        jTtfa: jTtfa || "—",
        jScore: jScore || "—",
        cTtfa: cTtfa || "—",
        cScore: cScore || "—",
        note: note || "—",
      });
    }
  } finally {
    rl.close();
  }

  const lines = [
    "# Wyniki realnego testu mikrofonowego: JARVIS Live vs ChatGPT Live",
    "",
    `- **Data:** \`${new Date().toISOString()}\``,
    `- **Profil JARVIS Live:** \`${health?.profilesSource || "nieznany"}\` (GPU: \`${health?.hardware?.gpu?.name || "CPU"}\`)`,
    "",
    "| ID | Kategoria | JARVIS TTFA (ms) | JARVIS (1-10) | ChatGPT TTFA (ms) | ChatGPT (1-10) | Uwagi |",
    "|---|---|---:|---:|---:|---:|---|",
    ...rows.map((r) => `| ${r.id} | ${r.category} | ${r.jTtfa} | ${r.jScore} | ${r.cTtfa} | ${r.cScore} | ${r.note} |`),
    "",
  ];
  fs.writeFileSync(OUT_MD, lines.join("\n"), "utf8");
  console.log(`\n✅ Zapisano raport użytkownika: ${OUT_MD}`);
}

main().catch((err) => {
  console.error("Błąd:", err);
  process.exit(1);
});
