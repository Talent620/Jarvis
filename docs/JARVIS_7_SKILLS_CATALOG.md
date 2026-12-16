# JARVIS 7.0 — Katalog Narzędzi i Umiejętności (Skills & Tools Catalog)

**Stan faktyczny na gałęzi `fix/real-hardware-lxqt-optiplex-polish`:**  
- Łącznie w rejestrze `toolDefs` (`src/lib/tools.ts`): **230 narzędzi**  
- Narzędzia w trybie mobilnym (`LIVE_VOICE_CORE_TOOLS`): **62** (twardy limit `<= 62` zweryfikowany)  
- Rozszerzenie desktopowe w trybie Live (`LIVE_VOICE_DESKTOP_TOOLS`): **137**  
- Liczba grup domenowych w selektorze `toolSelector.ts` (`GROUP_TOOLS`): **17** (`sales`, `finance`, `mail`, `calendar`, `memory`, `productivity`, `device`, `browser`, `desktop`, `android`, `drive`, `info`, `coding`, `life`, `polymath`, `system`, `impuls`)

---

## 1. Nowe narzędzia dodane w JARVIS 7.0 (Iteracja 1)

| Nazwa narzędzia | Grupa w `toolSelector.ts` | Poziom ryzyka (`permissions.ts`) | Dostępność Live Voice | Opis działania |
|---|---|---|---|---|
| `task_status` | `productivity`, `system` | `read` | Tak (`LIVE_VOICE_DESKTOP_TOOLS`) | Odczytuje stan aktywnego lub wstrzymanego zadania z `autonomousTasks.ts`: bieżący krok, ukończone/pozostałe, użyty model i aktywną politykę GPU (`describeTaskForVoice`). |
| `task_control` | `productivity`, `system` | `write` | Tak (`LIVE_VOICE_DESKTOP_TOOLS`) | Steruje cyklem życia zadania: `start` (uruchom w tle), `pause` (zatrzymaj na granicy kroku z checkpointem), `resume` (wznów z ewentualną poprawką `amendment`), `cancel` (anuluj). |
| `security_status` | `desktop`, `system` | `read` | Tak (`LIVE_VOICE_DESKTOP_TOOLS`) | Wywołuje `getSecurityStatusOnPc()` -> Electron IPC `jarvis:security-status`: sprawdza rzeczywisty stan `safeStorage.isEncryptionAvailable()` / `backend`, wersję jądra Linux i obecność `mitigations=off` w `/proc/cmdline`. |

---

## 2. Kluczowe narzędzia stacji roboczej i operacyjne (istniejące i zweryfikowane)

- **Stacja robocza i pliki:** `workstation_profile`, `desktop_doc_read`, `desktop_doc_convert`, `desktop_media_convert`, `desktop_files_list/search/read/write/manage`, `audio_switch`, `hardware_health`.
- **Pulpit, okna, wizja, terminal:** `desktop_launch_app`, `desktop_active_window`, `desktop_windows_list`, `desktop_window_focus`, `desktop_click`, `desktop_type`, `desktop_hotkey`, `desktop_ocr`, `desktop_screen_inspect`, `desktop_foveated_inspect`, `desktop_command`, `desktop_tmux_exec`.
- **Przeglądarka:** `browser_status`, `browser_tabs_list`, `browser_gemini_status`, `browser_tab_switch`, `browser_tab_open`.
- **Produktywność i pamięć:** `add_task`, `complete_task`, `list_tasks`, `add_note`, `list_notes`, `add_reminder`, `remember_fact`, `forget_fact`, `world_recall`, `reflect`.
- **CRM / Finanse / Gmail / Kalendarz / ImPULS:** istniejące grupy `sales`, `finance`, `mail`, `calendar`, `drive`, `impuls` (uwaga: pełny graficzny Skills Manager i rozbudowa narzędzi A2A/Playwright należą do planu P5–P6).

---

## 3. Umiejętności (Skills Manager UI) — stan obecny vs plan

- W Iteracji 1 wdrożono pamięć proceduralną `procedureMemory.ts` (automatyczne zapamiętywanie i podpowiadanie ukończonych sekwencji kroków z `multiStepEngine`).
- Graficzny interfejs **Skills Manager** oraz wtyczki P5–P6 nie zostały zaimplementowane w tej iteracji i pozostają jako **PLANOWANE**.
