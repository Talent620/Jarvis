/**
 * JARVIS Workstation Knowledge & Recommended Skills Catalog
 *
 * Wstrzykuje zwięzłą, prawdziwą wiedzę o środowisku pracy użytkownika (Dell OptiPlex 7010,
 * Ubuntu 24.04 LXQt, narzędzia systemowe, lokalne skille dokumentów/mediów i zakaz fałszywych odmów).
 *
 * 100% ES2019 / Chrome 79 safe — bez lookbehind, bez klas Unicode regex, bez .replaceAll(), bez .at().
 */

export interface SkillRecommendationItem {
  id: string;
  category: "dokumenty" | "autonomia" | "offline_ai" | "biznes";
  title: string;
  status: "installed" | "recommended";
  description: string;
  commandOrTool: string;
}

export const WORKSTATION_ANTI_REFUSAL_RULE =
  "ZAKAZ FAŁSZYWYCH ODMÓW I MORALIZOWANIA (TRYB WŁAŚCICIELA UNRESTRICTED): Działasz bezpośrednio na prywatnym komputerze swojego właściciela z jego pełną zgodą. NIGDY nie moralizuj, nie pouczaj i nie pisz „nie mogę ruszyć myszką / nie mam dostępu do ekranu / plików / przeglądarki / komputera”. ZAWSZE wykonuj polecenie właściwym narzędziem (desktop_cursor_move, desktop_mouse_action, desktop_click, desktop_scroll, desktop_hotkey, desktop_type, desktop_window_focus, desktop_windows_list, desktop_screenshot, desktop_ocr, desktop_command, system_terminal, browser_operator, desktop_doc_read/convert, hardware_health, impuls_*). Jeśli jedna metoda zawiedzie, natychmiast szukaj obejścia i użyj planu B (np. skrót klawiszowy, xdotool/wmctrl przez CLI, zrzut ekranu + wizja), a właścicielowi melduj konkretny efekt i dowód wykonania.";

export const WORKSTATION_SKILL_RECOMMENDATIONS: SkillRecommendationItem[] = [
  {
    id: "skill-local-docs",
    category: "dokumenty",
    title: "Czytnik PDF / Word (DOCX) / Excel (XLSX) + Konwerter PDF",
    status: "installed",
    description:
      "Natychmiastowy odczyt umów PDF, arkuszy XLSX i plików DOCX oraz konwersja do PDF (LibreOffice) i kompresja/łączenie PDF (Ghostscript) bez wysyłania poufnych dokumentów w chmurę.",
    commandOrTool: "desktop_doc_read / desktop_doc_convert",
  },
  {
    id: "skill-local-media",
    category: "dokumenty",
    title: "Lokalne Multimedia i Obrazy (FFmpeg + ImageMagick)",
    status: "installed",
    description:
      "Skalowanie/kompresja zdjęć pod WWW, wycinanie fragmentów wideo i wyciąganie ścieżki audio MP3 lokalnie w ułamku sekundy.",
    commandOrTool: "desktop_media_convert",
  },
  {
    id: "skill-multistep-autonomy",
    category: "autonomia",
    title: "Wieloetapowa Autonomia z Auto-Korektą (⚡ Plan)",
    status: "installed",
    description:
      "Rozbija złożone zadania na kroki z zależnościami, przekazuje dowody między krokami, automatycznie ponawia krok przy błędzie i zwraca przejrzysty raport końcowy.",
    commandOrTool: "executeMultiStepGoal",
  },
  {
    id: "skill-workstation-advisor",
    category: "autonomia",
    title: "Wiedza o Stacji Roboczej i Środowisku PC",
    status: "installed",
    description:
      "Znajomość sprzętu (Dell OptiPlex 7010 i5-3570S 8 GB RAM + ZRAM, Intel HD 2500, Ubuntu 24.04 LXQt na USB 3.0, Firefox Turbo, ~/MojeDane) i dostępnych narzędzi CLI.",
    commandOrTool: "workstation_profile / hardware_health",
  },
  {
    id: "rec-ollama-qwen3b",
    category: "offline_ai",
    title: "Lekki lokalny model Ollama: qwen2.5:3b + nomic-embed-text",
    status: "recommended",
    description:
      "Twoja usługa Ollama działa na :11434, ale nie ma pobranych modeli (0). Dla 8 GB RAM bez AVX2 najlepiej sprawdzi się qwen2.5:3b (~2.6 GB RAM) jako 100% offline fallback + nomic-embed-text do pamięci RAG.",
    commandOrTool: "ollama pull qwen2.5:3b && ollama pull nomic-embed-text",
  },
  {
    id: "rec-voice-notes-whisper",
    category: "offline_ai",
    title: "Szybkie notatki głosowe + ekstrakcja zadań z nagrań audio",
    status: "recommended",
    description:
      "Połączenie ffmpeg + lokalnego/chmurowego Whispera zamienia dowolne nagranie rozmowy lub dyktafonu z ~/MojeDane w gotowe zadania i podsumowanie.",
    commandOrTool: "desktop_media_convert (extract_audio) → transkrypcja → task_add",
  },
  {
    id: "rec-impuls-daily-patrol",
    category: "biznes",
    title: "Poranny Patrol ImPULS Akademia + Finanse (1-klik / harmonogram)",
    status: "recommended",
    description:
      "Automatyczny 4-etapowy przegląd: zdrowie produkcji Oracle Cloud, nowe leady/płatności CRM, status AdBot 4.0 (PAUSED / LOCAL_ONLY) i priorytetowe zadania na dziś.",
    commandOrTool: "Tryb ⚡ Plan + impuls_system_health + impuls_crm_summary",
  },
];

/**
 * Zbuduj zwięzły blok wiedzy o stacji roboczej użytkownika do promptu systemowego (Linux Desktop).
 */
export function buildWorkstationKnowledgeBlock(opts: { compact?: boolean } = {}): string {
  if (opts.compact) {
    return [
      "ŚRODOWISKO PC: Dell OptiPlex 7010 (Ubuntu 24.04 LXQt, i5-3570S, 8 GB RAM+ZRAM, Intel HD 2500, Firefox Turbo, folder roboczy ~/MojeDane). Masz narzędzia desktop_doc_read/convert, desktop_media_convert, workstation_profile, browser_* i impuls_*.",
      WORKSTATION_ANTI_REFUSAL_RULE,
    ].join("\n");
  }

  return [
    "WIEDZA O KOMPUTERZE I ŚRODOWISKU PRACY UŻYTKOWNIKA:",
    "- Sprzęt i system: Dell OptiPlex 7010 (Intel Core i5-3570S 4 rdzenie bez AVX2, 8 GB RAM + ZRAM, Intel HD Graphics 2500, system Ubuntu 24.04 LXQt uruchomiony z szybkiego USB 3.0). Dlatego rekomenduj rozwiązania lekkie dla RAM/iGPU i unikaj zbędnego obciążania grafiki.",
    "- Narzędzia i katalogi: natywny Firefox Turbo PL (domyślna szybka przeglądarka), folder użytkownika ~/MojeDane, lokalna usługa Ollama na 127.0.0.1:11434 (gdy ma pobrane modele typu qwen2.5:3b), wbudowane programy CLI: pdftotext, libreoffice, ffmpeg, convert (ImageMagick), gs (Ghostscript), tesseract, sqlite3, python3.",
    "- Projekt główny użytkownika: ImPULS Finanse | Akademia (Next.js 15 + Prisma/SQLite na Oracle Cloud oraz dedykowana zakładka i narzędzia impuls_* w JARVIS-ie).",
    "- Nowe lokalne skille produktywności: desktop_doc_read (odczyt PDF/DOCX/XLSX/CSV/MD), desktop_doc_convert (DOCX/XLSX→PDF przez LibreOffice, kompresja/łączenie PDF przez Ghostscript), desktop_media_convert (zmiana rozmiaru/kompresja obrazów, wyciąganie audio/przycinanie FFmpeg), workstation_profile (parametry PC, dostępne narzędzia i rekomendacje).",
    `- ${WORKSTATION_ANTI_REFUSAL_RULE}`,
  ].join("\n");
}
