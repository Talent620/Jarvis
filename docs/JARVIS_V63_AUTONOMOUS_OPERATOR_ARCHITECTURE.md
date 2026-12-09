# JARVIS v6.3 — Architektura Autonomicznego Operatora & Raport Integracji WOW

Data: 2026-12-09
Gałąź integracyjna: `feat/jarvis-operator-autonomy-v62` (aktualizacja **PR #26**, obejmującego bazowy commit `b7fd622` z **PR #25** oraz `3ce02ea` z v6.2 — bez tworzenia konkurencyjnego PR i bez bezpośrednich zmian na `main`).

---

## 1. Audyt projektu (`main` + PR #25 + PR #26)

| Obszar | Stan przed v6.3 | Ustalenia audytu v6.3 i naprawy |
|---|---|---|
| Historia Git i PR #25 / #26 | `main (cbc9ab2)` → PR #25 (`b7fd622`) → PR #26 (`3ce02ea`) | Zachowano spójną linię integracji na PR #26 bez tworzenia konkurencyjnego PR. Wykonano lokalny backup `backup/pre-v63-3ce02ea`. |
| Kontrakt wykonawczy i ADB | PR #25 wdrożył `desktopExecutionContract.ts`, izolację ADB, `linux-files.cjs`, weryfikację audio i `jarvis-gnome-bridge` | Spięto z nowym `CapabilityRegistry` (`adbIsolated: true`) tak, aby błędy telefonu Android nigdy nie blokowały lokalnego pulpitu Ubuntu. |
| `tmux` i potwierdzenia | `sendKeys()` w `electron/tmux-manager.cjs` zwracało `SUCCESS` i `verified: true` od razu po wysłaniu klawiszy | **Naprawiono:** `sendKeys()` zwraca teraz uczciwie `UNVERIFIED` (`verified: false`). Dodano `runVerifiedCommand` (`exec_verified` ze znacznikiem `__JARVIS_DONE_<nonce>:$?__` i redakcją sekretów) oraz `interruptSession` (`Ctrl+C`). |
| `MissionManager` (`PAUZA`/`STOP`/`KONTYNUUJ`) | `stop()` oznaczało statusy w pamięci, bez przerwania kontrolera ani procesów `tmux` | Dodano `AbortController` per misja, `Promise.race` w trakcie wykonywania kroku, śledzenie sesji `tmux` i wysyłanie `Ctrl+C` (`interrupt`) + `pilotAbort`/`agyStop` przy `STOP`. |
| Katalog MCP | `@playwright/mcp@latest` naruszał wymóg przypiętych wersji; ponadto `electron-builder.json` nie kopiował `linux-files.cjs`, `tmux-manager.cjs`, `context-engine.cjs` do `laptop-bridge`, a `jarvis:mcp-stdio-connect` szukał skryptu w `JARVIS Workspace` | Zastąpiono `@latest` przypiętymi wersjami dla 5 bezpiecznych serwerów (`2.0.0`, `0.0.86`, `2.2.1`, `4.9.8`, `2.106.0`), dodano macierz `OPTIONAL_MCP_EVALUATIONS`, Zero-Port MCP Self-Tester (`probeCatalogPresetHealth`), uzupełniono `electron-builder.json` i rozwiązywanie `scripts/laptop-mcp-server.mjs` w `electron/main.cjs`. |
| Testy CI w PR #26 | `jarvisPhase4Autopilot.test.ts` (Scenario 4 timeout 5s) oraz `siteOsHardening.test.ts` (P1-C Chrome CDP flake na runnerze 2-vCPU) | **Naprawiono** bez podnoszenia globalnego `testTimeout` (dostosowano lokalne limity per test i utwardzono start headless Chrome CDP). |

---

## 2. Jednolita architektura (Capability Registry + MissionManager + Tool Orchestrator)

Zamiast dublować logikę, wszystkie istniejące moduły zostały połączone w trzy centralne filary:
1. **`CapabilityRegistry` ([src/lib/capabilityRegistry.ts](src/lib/capabilityRegistry.ts)):** jedno źródło prawdy o rzeczywistej gotowości 12 podsystemów (`vision_context`, `window_workspace`, `input_pilot`, `terminal_tmux`, `files_downloads`, `smart_clipboard`, `browser_web`, `ai_brains`, `missions_workflows`, `smart_guardian`, `n8n_automation`, `mcp_servers`) z jawną izolacją kanału `android-adb`.
2. **`MissionManager` ([src/lib/missionManager.ts](src/lib/missionManager.ts)):** trwała kolejka DAG z checkpointami, zatwierdzaniem kroków `outbound`, bramką `ResultVerifier` oraz kontrolą `PAUZA` / `STOP` (przerywanie `AbortController` + `tmux` `Ctrl+C`) / `KONTYNUUJ`.
3. **Centralny `ToolOrchestrator` (`orchestrateVerifiedAction` + `verifyDesktopStateDelta`):** weryfikuje wymagane zdolności przed wywołaniem narzędzia, porównuje zrzuty `UnifiedContextSnapshot` przed i po akcji (Snapshot Time-Machine Delta) oraz filtruje wyniki przez `desktopExecutionContract` i kwarantannę `UNTRUSTED_OBSERVATION`.

### Wykorzystane istniejące moduły
- `electron/desktop-pilot.cjs`, `electron/ui-tree.cjs`, `electron/linux-keyboard.cjs`, `electron/desktop-doctor.cjs`
- `electron/linux-files.cjs`, `electron/linux-system.cjs`, `electron/tmux-manager.cjs`
- `electron/context-engine.cjs`, `electron/event-engine.cjs`, `electron/mcp-stdio.cjs`, `electron/public-page.cjs`
- `src/lib/contextEngine.ts`, `src/lib/desktopEventEngine.ts`, `src/lib/workflowRecorder.ts`, `src/lib/workflowLearning.ts`
- `src/lib/autonomousSupervisor.ts`, `src/lib/resultVerifier.ts`, `src/lib/taskCheckpointLedger.ts`, `src/lib/actionOutcome.ts`
- `src/lib/errorLog.ts`, `src/lib/errorDoctor.ts`, `src/lib/selfRepairAgent.ts`, `src/lib/research.ts`, `src/lib/projectKnowledge.ts`
- `src/lib/n8n.ts`, `src/lib/computerUseShield.ts`, `src/lib/permissions.ts`, `src/lib/toolSelector.ts`, `src/lib/liveVoice.ts`
- `src/components/JarvisCommandCenter.tsx`, `src/components/AutonomyOperatorDeck.tsx`

---

## 3. Nowe funkcje WOW i rozszerzenia operatora

Zaimplementowano w [`src/lib/operatorExtensions.ts`](src/lib/operatorExtensions.ts) oraz wystawiono w [`src/lib/tools.ts`](src/lib/tools.ts) (wyłącznie dla sesji desktopowej `LIVE_VOICE_DESKTOP_TOOLS` — Android mobile pozostaje poniżej limitu `<= 62` narzędzi):

1. **A. JARVIS WORKBENCH (`runJarvisWorkbench` / `operator_workbench`):** sprawdza i budzi Ollama / `:3230`, weryfikuje sesję roboczą `tmux` (`exec_verified` z `git status`), porównuje delty stanu i raportuje gotowość 12 podsystemów.
2. **B. SMART GUARDIAN (`runSmartGuardianSweep` / `operator_smart_guardian`):** łączy zdarzenia z `DesktopEventEngine` (Pobrane, wolne miejsce, Ollama, `:3230`), błędy z `errorLog` + diagnozy `errorDoctor` oraz oczekujące zgody misji.
3. **C. ONE COMMAND MISSIONS (`planAndRunOneCommandMission` / `operator_one_command_mission`):** tłumaczy naturalne polskie polecenia na wieloetapowe plany DAG w `MissionManager` z automatycznym wykonywaniem i wznawianiem.
4. **D. RESEARCH MODE (`runOperatorResearchMode` / `operator_research_report`):** łączy wieloźródłowe wyszukiwanie z bezpiecznym odczytem stron (`browser_read_public` / `public-page.cjs`, bez skryptów i ciasteczek), wiedzą z repozytorium oraz raportem Markdown z linkami i kwarantanną `UNTRUSTED_OBSERVATION source="web"`.
5. **E. SELF-REPAIR (`runOperatorSelfRepair` / `operator_self_repair`):** diagnozuje ostatnie błędy z `errorLog` i `DesktopDoctor`, wskazuje podejrzany moduł przez `projectKnowledge`, uruchamia bezpieczną naprawę i ponownie weryfikuje stan.
6. **F. TEACH JARVIS (`installStarterWorkflowTemplates` + `workflowRecorder.ts`):** dodaje gotowe szablony procedur (Przegląd stanowiska, Porządek w Pobranych, Audyt audio/modeli) do nagrywania, podglądu i powtarzania przez `MissionManager`.
7. **G. Smart Clipboard Copilot (własne #1 — `runSmartClipboardCopilot` / `operator_clipboard_copilot`):** rozpoznaje stacktrace błędów, linki HTTP, JSON, NIP/PESEL/IBAN oraz komendy powłoki z redakcją sekretów i BEZ automatycznego uruchamiania poleceń ze schowka.
8. **H. Snapshot Time-Machine Verifier (własne #2 — `verifyDesktopStateDelta`):** dowodzi rzeczywistej zmiany okien, pulpitu, sesji `tmux` lub audio między zrzutem przed i po akcji.
9. **I. n8n Hybrid Automation Bridge (własne #3 — `runN8nHybridAutomation`):** spina `n8n-mcp@2.106.0` (projektowanie/walidacja workflow) z wykonywaniem webhooków `src/lib/n8n.ts`.
10. **J. Zero-Port MCP Health Inspector (własne #4 — `runMcpEcosystemSelfTest`):** wykonuje test handshake JSON-RPC `initialize -> tools/list`, waliduje schematy i mierzy latencję bez otwierania portów proxy.

---

## 4. Research i macierz bezpieczeństwa MCP (stan na 2026-12-09)

Wszystkie zintegrowane serwery używają **wyłącznie przypiętych wersji** (brak `@latest`):

| Serwer MCP | Wersja / Spec | Licencja | Decyzja w v6.3 | Ocena bezpieczeństwa i uzasadnienie |
|---|---|---|---|---|
| **Local Desktop MCP (`jarvis-desktop`)** | `2.0.0` (`node scripts/laptop-mcp-server.mjs`) | MIT | **ZINTEGROWANY** | Zero zewnętrznych zależności npm, stdio JSON-RPC, sandbox `$HOME`, redakcja sekretów, weryfikacja `exec_verified` i `interrupt` w `tmux`. |
| **Microsoft Playwright MCP** | `@playwright/mcp@0.0.86` | Apache-2.0 | **ZINTEGROWANY** | Oficjalny pakiet Microsoft; steruje przeglądarką przez drzewo dostępności DOM/ARIA. Usunięto niebezpieczne `@latest`. |
| **MCP Sequential Thinking** | `@modelcontextprotocol/server-sequential-thinking@2.2.1` | MIT | **ZINTEGROWANY** | Minimalne zależności (`zod`, `chalk`, `@modelcontextprotocol/server`); brak dostępu do sieci i dysku — czyste planowanie wieloetapowe. |
| **Upstash Context7 Docs MCP** | `@upstash/context7-mcp@4.9.8` | MIT | **ZINTEGROWANY** *(nowość z researchu)* | Bezpłatny dostęp do aktualnej dokumentacji bibliotek dla Research Mode i Self-Repair bez wymaganego klucza API. |
| **n8n Workflow MCP (`n8n-mcp`)** | `n8n-mcp@2.106.0` | MIT | **ZINTEGROWANY** | Podpis provenance/SLSA, wbudowana ochrona SSRF (`ipaddr.js`) i rate-limit; działa offline (walidacja węzłów) lub z lokalnym URL n8n. |
| **Browser Use MCP** | `browser-use` (Python `uvx`) | MIT | **Opcjonalny ręczny** | Powiela `@playwright/mcp@0.0.86` i `DualCortex`; uruchamia własną pętlę LLM w Pythonie z osobnymi kluczami API. |
| **MCP Filesystem** | `@modelcontextprotocol/server-filesystem@2.4.2` | MIT | **Opcjonalny ręczny** | Powiela `linux-files.cjs` i `workspace-tools.cjs`. Starsze wersje miały luki symlink/traversal (`CVE-2025-53110` / `GHSA-hc55-p739-j48w`). |
| **Official MCP Fetch** | `mcp-server-fetch` (PyPI) | MIT | **WYŁĄCZONY (zastąpiony)** | Zastąpiony surowszym czytnikiem SSRF-safe `electron/public-page.cjs` + `page-extract.cjs`. Starsze wersje miały SSRF IPv6 (`CVE-2026-134492`). |
| **Git MCP** | `mcp-server-git` (Python) | MIT | **WYŁĄCZONY (zastąpiony)** | Zastąpiony narzędziem `system_git` (`shell: false`, blokada `--force`/`reset --hard`). Liczne historyczne GHSA (`GHSA-vjqx-cfc4-9h6v`). |
| **MCP Inspector** | `@modelcontextprotocol/inspector@2.18.0` | MIT | **Tylko CLI deweloperskie** | Wersje przed `2.18.0` miały krytyczne RCE na proxy (`CVE-2025-49596`). W JARVIS-ie wbudowano bezpieczniejszy Zero-Port Self-Tester bez otwierania portów. |

**Ocena n8n jako dodatkowego silnika automatyzacji:** warto używać `n8n` jako opcjonalnego zewnętrznego silnika harmonogramów i integracji SaaS — `n8n-mcp@2.106.0` pozwala JARVIS-owi projektować i walidować workflowy, a `src/lib/n8n.ts` (`runAutomation`) wyzwala je przez uwierzytelniony webhook po zatwierdzeniu użytkownika.

---

## 5. Rozgraniczenie: co zostało zweryfikowane w VM vs testy wymagające fizycznego sprzętu Ubuntu Wayland

Środowisko wykonawcze VM jest środowiskiem **headless Linux (bez aktywnego pulpitu GNOME Wayland użytkownika, mikrofonu ani fizycznych głośników)**. Wszystkie mechanizmy pulpitu, `tmux`, Electron IPC, `MissionManager`, `CapabilityRegistry`, MCP stdio JSON-RPC, Chrome CDP oraz testy UI React zostały zweryfikowane automatycznie przy pomocy realnych procesów lokalnych (`laptop-mcp-server.mjs`, `google-chrome`, `vitest`) i deterministycznych atrap podsystemów OS.

### Testy wymagające fizycznego sprzętu na Twoim Ubuntu (`NEEDS_LIVE_HARDWARE`)
Po pobraniu/uruchomieniu tej gałęzi na Twoim laptopie Ubuntu Wayland wykonaj:
1. `./scripts/jarvis-ubuntu-doctor.sh --fix` — weryfikacja i konfiguracja `xdg-desktop-portal-gnome`, `pipewire`, `wireplumber`, `wl-clipboard`, `tmux` oraz mostka `jarvis-gnome-bridge`.
2. Uruchom JARVIS Desktop → otwórz **Centrum Dowodzenia → 1B. Centrum Operatora**:
   - Kliknij **👁 PODGLĄD PULPITU** i zaakceptuj systemowe okno *ScreenCast* XDG Desktop Portal (sprawdź, czy wyświetla się zrzut pulpitu i pozycja kursora).
   - Kliknij **🛠 Jarvis Workbench** (sprawdź realną sesję `tmux jarvis-work` i wynik `git status`).
   - Kliknij **🔍 Testuj** przy *Local Desktop MCP*, a przy pierwszym użyciu zewnętrznych serwerów (`Playwright@0.0.86`, `Sequential Thinking`, `Context7`, `n8n-mcp`) kliknij **Połącz MCP**.
   - Przetestuj głosowo **Gemini Live**: „Otwórz terminal”, „Pokaż otwarte okna”, „Zapisz w schowku test”, „Wstrzymaj misję / PAUZA”, „STOP”.
3. Własne pliki użytkownika `.jarvis/` i `JARVIS_V6_DEPLOYMENT_REPORT.md` pozostają nietknięte w lokalnym katalogu roboczym.
