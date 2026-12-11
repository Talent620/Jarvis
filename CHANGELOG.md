# CHANGELOG — JARVIS

Format wg [Keep a Changelog]. Sekcja „Unreleased" = bieżący branch
`claude/functionality-modification-access-z9kod1` (PR #1 → main).

## [6.3.3] - 2026-12-10

### Naprawa startu paczki `.deb` / `.AppImage` / `.exe` (`app.asar` + `laptop-bridge`)
- **Ładowanie modułów mostka (`electron/main.cjs`):** dodano `requireElectronModule()`, który sprawdza `__dirname` i `process.resourcesPath/laptop-bridge/` (usuwa błąd `Cannot find module './launch-app.cjs'` powodowany przez przeniesienie 9 plików `.cjs` poza `app.asar` przez `extraResources`).
- **Instalator i updater (`scripts/install-ubuntu-ready.sh`, `electron/updater-native.cjs`, `electron/main.cjs`):** wykrywanie i uruchamianie rzeczywistej binarki `/opt/JARVIS/jarvis-ai-assistant` (w tym `--start` dla `--deb` oraz `--no-sandbox` przy `apparmor_restrict_unprivileged_userns=1`).
- **CI i testy:** dodano bramkę sprawdzającą moduły w `app.asar` + `laptop-bridge` w `.github/workflows/ubuntu.yml` oraz `tests/jarvisV633AsarPackaging.test.ts`.

## [6.3.2] - 2026-12-10

### Pełne Sterowanie Oknami, Układy Wielu Okien i Monitory
- **Rozszerzony router okien (`electron/desktop-pilot.cjs`):** nowe akcje `close`, `fullscreen`/`unfullscreen`, `pin_top`/`unpin_top`, `snap_left|right|top|bottom` i ćwiartki, `center`, `move_resize`, `show_desktop` — X11 przez `wmctrl` z weryfikacją geometrii (`wmctrl -lG`), Wayland przez JARVIS GNOME Bridge v2; bez mostka uczciwy fallback skrótem klawiszowym ze statusem `UNVERIFIED`. Okna haseł/Polkit/2FA nadal chronione (`PERMISSION_REQUIRED`).
- **Nowe narzędzia:** `desktop_window_layout` (side_by_side, grid, columns, rows, cascade, focus, spread_monitors — każde okno weryfikowane osobno) i `desktop_monitors_list` (GNOME Bridge / `xrandr`); IPC `jarvis:pilot-arrange-windows`, MCP laptopa `laptop_window_layout`, Gemini Live na komputerze, Capability Registry i toolSelector.
- **Wayland:** lista i fokus okien przez natywny mostek GNOME (wszystkie okna, nie tylko XWayland), skróty `wtype` → `ydotool` fallback, rozszerzona allowlista skrótów (alt+f4, super+strzałki, F1–F12, obszary robocze; bez `ctrl+alt+delete`).
- **JARVIS GNOME Bridge v2 (`scripts/jarvis-gnome-bridge`):** metody `CloseWindow`, `SetFullscreen`, `SetAbove`, `MoveResizeWindow`, `ShowDesktop`, obszar roboczy monitorów, zgodność GNOME 45–49; pakowany w `.deb`/AppImage i instalowany automatycznie przez instalator i `update-jarvis.sh`.
- **Spójność:** narzędzia bez grupy w toolSelector (`ubuntu_apk_bridge`, `colab_stats_and_limits`, `jarvis_self_repair`, `jarvis_quick_setup`) przypisane do grup, co zmniejsza szum w promptach.

## [6.3.0] - 2026-12-09

### Autonomiczny Operator WOW, Capability Registry, Zweryfikowane `tmux` & Przypięte MCP
- **Jednolity `CapabilityRegistry` & `ToolOrchestrator` (`src/lib/capabilityRegistry.ts`, `AutonomyOperatorDeck.tsx`):**
  - Centralny rejestr gotowości 12 podsystemów z jawną izolacją błędów kanału `android-adb` (błąd telefonu nigdy nie blokuje lokalnego pulpitu Ubuntu), weryfikacja zmian `verifyDesktopStateDelta` (Snapshot Time-Machine) oraz rozbudowany panel telemetryczny w Centrum Dowodzenia.
- **Uczciwa weryfikacja `tmux` i twarde `PAUZA` / `STOP` / `KONTYNUUJ` (`electron/tmux-manager.cjs`, `electron/main.cjs`, `scripts/laptop-mcp-server.mjs`, `src/lib/missionManager.ts`):**
  - `sendKeys` zwraca uczciwie `UNVERIFIED` (`verified: false`); nowe `exec_verified` (`__JARVIS_DONE_<nonce>:$?__`) potwierdza kod wyjścia i redaguje sekrety, a `MissionManager.stop()` przerywa aktywny `AbortController`, sesje `tmux` (`Ctrl+C`) oraz ruch pilota.
- **Przypięty ekosystem 5 serwerów MCP bez `@latest` + Zero-Port Self-Tester (`src/lib/mcpCatalog.ts`, `electron-builder.json`):**
  - Zintegrowano `jarvis-desktop` (`2.0.0`), `@playwright/mcp@0.0.86`, `@modelcontextprotocol/server-sequential-thinking@2.2.1`, `@upstash/context7-mcp@4.9.8` i `n8n-mcp@2.106.0`, dodano bezportowy tester `probeCatalogPresetHealth()`, macierz bezpieczeństwa GHSA oraz uzupełniono pakowanie `.cjs` w `laptop-bridge` dla paczek `.deb` / `.AppImage`.
- **Rozszerzenia WOW A–J (`src/lib/operatorExtensions.ts`, `src/lib/workflowRecorder.ts`, `src/lib/tools.ts`, `src/lib/liveVoice.ts`):**
  - Dodano **Jarvis Workbench**, **Smart Guardian**, **One-Command Missions**, **Research Mode** (`UNTRUSTED_OBSERVATION`), **Self-Repair**, **Teach Jarvis** (szablony startowe), **Smart Clipboard Copilot**, **Snapshot Delta Verifier**, **n8n Hybrid Automation** i **MCP Self-Test** (wyłącznie w `LIVE_VOICE_DESKTOP_TOOLS`).

## [5.4.0] - 2026-12-08

### Modal-First Always-Ready, Głosowy Computer Use Shield, Rejestr Zadań & Naturalna Polszczyzna Live
- **Modal-First Live & Priorytet Głosu (`LiveOverlay.tsx`, `liveVoice.ts`, `autocore/gateway.ts`, `liveVoicePro.ts`, `voice.ts`, `live-voice/tts.mjs`):**
  - Naprawiono cichy skok `pickInitialEngine()` na Gemini Live gdy użytkownik ma podpięty Modal (`provider === "modal"`, `*.modal.run`) mimo zapisanych poświadczeń Google/Colab; jawny wybór silnika (`gemini` / `jarvis-live`) oraz tryb prywatny `onDeviceOnly` / `voiceMode: "local"` nadal są respektowane.
  - Rozruch Modal Brain/Voice następuje od razu w tle po wejściu do `LiveOverlay`, a `keepModalWarmOnce()` utrzymuje ciepły kontener wyłącznie podczas aktywnej rozmowy (scale-to-zero po zamknięciu).
- **Always-Ready `BootCoordinator` & Ratunkowy Parser `<tool_call>` (`src/lib/bootCoordinator.ts`, `src/App.tsx`, `src/lib/providers/openai.ts`, `src/lib/modalControl.ts`):**
  - Dodano nieblokujący koordynator startowy ujawniający rzeczywiste flagi gotowości (`CONVERSATION_READY`, `VOICE_READY`, `BRAIN_WARMING_UP`, `BRAIN_READY`, `EXECUTOR_READY`, `COMPUTER_USE_READY`, `VISION_READY`, `READY_DEGRADED`, `RECONNECTING`, `NEEDS_OWNER_ACTION`), pamięć ostatniego sprawnego profilu oraz `verifyModalInferenceProbe()`.
  - Dodano routing tury `selectModalTurnTier` (`FAST` / `SMART` / `DEEP`) oraz uniwersalny parser `extractEmbeddedToolCalls` wyłapujący `<tool_call>{...}</tool_call>` i bloki ```json dla modeli bez natywnego parsera narzędzi (np. `Dolphin-Mistral-24B-Venice-Edition`).
- **Idempotentny Rejestr Zadań & Ciągłość („Kontynuujemy wczorajszą pracę”) (`src/lib/taskCheckpointLedger.ts`, `src/lib/tools.ts`, `src/lib/voiceLoop.ts`):**
  - Rozdzielono pamięć konwersacji od trwałego stanu wykonania z atomową kopią `.bak`, sumą FNV-1a i ochroną przed podwójną wysyłką narzędzi zewnętrznych (`gmail_send`, `send_sms`, `make_call`, `desktop_power` itd.) po restarcie; zapytania o powrót do wczorajszej pracy automatycznie wstrzykują kontekst ukończonych i oczekujących kroków.
- **Voice Computer Use Shield, Colab CLI `AUTO` & Koszty Dual-GPU Modal 2026-12 (`src/lib/computerUseShield.ts`, `omniPilot.ts`, `electron/colab-auto.cjs`, `colabAutoLauncher.ts`, `JARVIS_COLAB_LIVE_PHONE.ipynb`, `globalCostLedger.ts`):**
  - Neutralizacja wstrzyknięć prompt-injection z treści ekranu/DOM/tytułów okien (`[UNTRUSTED_OBSERVATION]` + kwarantanna narzędzi krytycznych), hierarchia wykonania `official_api → dom_browser_bridge → accessibility_ui_tree → vision_screenshot → coordinates`, weryfikacja zmiany po akcji oraz diagnostyka Wayland vs X11.
  - Naprawiono `sanitizeGpu("AUTO")` w `electron/colab-auto.cjs` (`A100 → L4 → T4`), dodano wykładniczy backoff dla `RESOURCE_EXHAUSTED` w MCP, uwzględniono `vram_free_gb` w notebooku Colab, dodano kalkulator `estimateConcurrentModalSessionUsd` wg stawek z grudnia 2026 oraz 31-scenariuszowy benchmark (`tests/modalFirstAlwaysReadyBenchmark.test.ts`).

## [5.2.0] - 2026-12-07

### Uniwersalny Silnik Kaggle T4×2 (Android APK Standalone + Ubuntu Zero-CLI) & Integracja Mesh 4.0
- **Bezpośredni transport Kaggle REST API v1 na Android APK (`src/lib/kaggleRestClient.ts`, `capacitor.config.ts`):**
  - Wyłączono globalny patch `CapacitorHttp: { enabled: false }`, przywracając natywny `ReadableStream` / SSE w LLM oraz Live Audio; transport Kaggle wykonuje bezpośrednie wywołania `CapacitorHttp.request(...)` z `@capacitor/core` na `https://www.kaggle.com/api/v1` (omijając CORS w WebView nawet bez dostępu do PC `:3230` na LTE).
  - Pełna obsługa obu formatów uwierzytelniania (`KGAT_...` Bearer oraz `kaggle.json` Basic — z automatycznym guardem dla `KGAT_` w JSON), auto-detekcja `username` (`kernels/list?mine=true` + `oauth2/introspect`), push/status/output + podgląd `jarvis_checkpoint.json` i `jarvis_result.json`.
- **Zero-CLI Node.js HTTPS Fallback na Ubuntu & `0600` Sejf (`electron/kaggle-bridge.cjs`, `electron/main.cjs`, `live-voice/server.mjs`, `secretsVault.ts`):**
  - Działa od razu na świeżym Ubuntu Desktop i serwerze `:3230` nawet przy braku `python3-pip` ani binarki `kaggle` CLI (`ENOENT`), zapisując poświadczenia w `~/.kaggle/{access_token|kaggle.json}` z uprawnieniami `0600` (katalog `0700`) oraz w szyfrowanym `secretsVault`.
  - Dodano autoryzowaną synchronizację klucza PC ↔ Telefon (`/api/kaggle/credentials`, `/api/kaggle/export-for-mobile`), 100% redakcję `KGAT_...`/`KGRT_...` w logach/skanerze sekretów i czytelne komunikaty po polsku przy braku weryfikacji SMS dla GPU/Internetu.
- **Command Center 3C (Desktop & Mobile ≥ 44 px, `src/components/JarvisCommandCenter.tsx`, `src/lib/intelligenceMesh.ts`, `autonomousSupervisor.ts`):**
  - 1-klikowe wklejenie klucza ze schowka, plakietka trybu (`📱 Direct Mobile` / `🖥 Host Bridge :3230` / `💻 Ubuntu Direct`), szablony wsadowe T4×2 (32 GB VRAM, `$0 FREE-FIRST`, `canServeLive=false`) i offload oszczędzający Google Colab CU.

## [5.1.0] - 2026-12-07

### JARVIS Mesh 4.0 — Pełna Autonomia Android APK, Auto-Parowanie LAN/Tailscale & Updater (PR #11)
- **Universal Host Bridge Resolver (`src/lib/hostBridgeResolver.ts`):**
  - Automatyczne wykrywanie 2 pełnych trybów pracy na telefonie Android (`window.electronAPI === undefined` — zero strzałów w martwe `127.0.0.1:3230` w trybie Standalone LTE/poza domem) oraz płynne przełączanie trasy `LAN -> Tailscale -> Standalone` na `online` / `visibilitychange` bez podwójnego audio.
- **Zero-Token-in-URL Magic Link & Hardened Bridge Server (`live-voice/server.mjs`, `src/lib/jarvisLiveClient.ts`, `ubuntuQrPair.ts`, `intents.ts`):**
  - Trwały token mostka (`~/.config/jarvis/bridge-token.json`, `0600`), autoryzacja `Authorization: Bearer` / `X-Jarvis-Token` + post-connect ramka WS `{ type: "auth", token }`, nagłówki CORS + `Access-Control-Allow-Private-Network: true`, wykrywanie interfejsu Tailscale `100.64.0.0/10`, deep link `jarvis-live://` oraz natychmiastowe czyszczenie tokena z paska URL (`history.replaceState`).
- **Audio/WakeLock/UI 44px & Updaters (`src/lib/githubReleaseUpdater.ts`, `scripts/update-jarvis.sh`, `LiveOverlay.tsx`, `JarvisCommandCenter.tsx`):**
  - Odblokowanie `AudioContext` pierwszym dotykiem w Android WebView, `WakeLock` podczas rozmowy, responsywne przyciski/pola ≥ 44 px, wbudowane sprawdzanie najnowszych wydań `.apk` na GitHub Releases oraz 1-poleceniowa aktualizacja Ubuntu (`npm run jarvis:update`).

## [Unreleased]

### JARVIS Autonomy & Command Center 3.0 (ADR-0018)
- **Zunifikowany `JARVIS COMMAND CENTER 3.0` (`src/components/JarvisCommandCenter.tsx`, `src/styles/commandCenter.css`):**
  - Jeden ekran dowodzenia łączący `AutonomousSupervisor` (`SAFE` / `OPERATOR` / `AUTONOMOUS`, globalne `STOP` / `PAUZA` / `WZNÓW`, zachowany `RiskGuard`, `Smart CU Saver`, pamięć ostatnich sprawnych modeli i dziennik akcji), centralny `EngineManager` dla 9 silników (`colab`, `modal`, `gemini-live`, `ollama`, `jarvis-live`, `whisper-stt`, `tts`, `forge`, `antigravity`), telemetrię salda Google Colab Compute Units z 11-etapowym auto-launcherem oraz `Auto Update 3.0`.
- **Prawdziwe saldo Compute Units z `colab usage` (`electron/colab-auto.cjs`, `src/lib/colabTelemetry.ts`, `colabAutoLauncher.ts`):**
  - Integracja z oficjalnym Google Colab CLI `colab usage` oraz `colab sessions` przez bezpieczne `execFile` bez powłoki (z usuwaniem ANSI i redakcją tokenów), rozróżnienie źródeł `CLI` / `Ręczna kalibracja` / `Estymacja` / `UNKNOWN`, wyliczanie pozostałych godzin wyłącznie z realnej stawki `CU/h` (zero zmyślonych stawek GPU), alarmy progowe `25%` / `15%` / `10%`, opcjonalny auto-stop GPU oraz odzyskiwanie utraconego tunelu z weryfikacją rzeczywistej odpowiedzi modelu (`/v1/chat/completions`).
- **Live Command Center HUD (`src/components/LiveOverlay.tsx`, `src/lib/engineManager.ts`):**
  - Ścisła separacja ról (`Audio ≠ Mózg AI ≠ STT ≠ TTS` — `Gemini Live` nigdy nie przypisuje odpowiedzi do Colaba), 9 przycisków szybkich akcji, bezpieczna kolejka przełączania modelu na granicy tury oraz nienaruszone przerywanie głosem (`BargeInController`).
- **Auto Update 3.0 & Rollback (`electron/updater-native.cjs`, `src/lib/updater.ts`, `autoUpdater.ts`, `liveUpdate.ts`, `UpdateModal.tsx`):**
  - Obsługa trybów `"auto" | "stage" | "notify"`, pełna weryfikacja SHA-256 i ochrona TOCTOU, jawnie potwierdzana instalacja `.deb` przez `pkexec`, wykrywanie `requiresFullApk` (`minNativeBuild`) oraz atomowy rollback `.AppImage.bak` i OTA (`rollbackLiveUpdateToBuiltin`).

### Równoważność Google Colab GPU z Modalem & Pełne Narzędzia (ADR-0017)
- **Odblokowane wywoływanie narzędzi AI (`tool_calls`) dla Google Colab (`src/lib/toolSelector.ts`, `src/lib/brain.ts`, `src/lib/providers/openai.ts`):**
  - Usunięto twarde `tools = []` dla zapytań kierowanych do Google Colab GPU: nowa funkcja `selectToolsForColabGpu` przekazuje do `64` dopasowanych intencją narzędzi (m.in. `voice_confirm_popup`, `dual_cortex_execute`, `antigravity_k53_run`, `system_terminal`, `add_task`, `gmail_send`), zostawiając `0` narzutu dla luźnych powitań i zwykłej rozmowy oraz automatycznie ponawiając bez `tools`, gdy model bez cenzury (`uncensored`) na vLLM nie wspiera szablonu narzędzi.
- **Natywne audio i mniejsze opóźnienia Colaba w serwerze Full-Duplex `:3230` (`live-voice/`):**
  - `live-voice/server.mjs`, `asr.mjs`, `tts.mjs` i `llm.mjs` wykorzystują teraz aktywne `/v1/audio/transcriptions` (`colab_whisper_gpu`), `/v1/audio/speech` (`colab_remote_tts` + dekodowanie MP3 przez `ffmpeg` i barge-in), nagłówek `X-Colab-Token` oraz `enable_thinking: false` dla modeli Qwen3.

### Głosowy Auto-Klikacz Okienek („Potwierdzam → Akceptuj”) & Rozmowa na Żywo (ADR-0016)
- **Zatwierdzanie dowolnych wyskakujących okien głosem (`src/lib/voicePopupClicker.ts`, `voiceConsent.ts`, `PermissionDialog.tsx`, `LiveOverlay.tsx`, `Dual-Cortex`):**
  - Słowa *„potwierdzam”*, *„akceptuj”*, *„akcept”*, *„zatwierdź”*, *„zaakceptuj”* zamykają i zatwierdzają zarówno wewnętrzne okna JARVISA (`PermissionDialog`, `OMNI-PILOT`, `Sentinel`, `:3230`), jak i zewnętrzne komunikaty systemowe Ubuntu (`AT-SPI2`) oraz Androida (`Accessibility` / `ADB`) — z bezwzględnym zachowaniem blokady `RiskGuard` na hasła i Polkit.
  - W otwartej Rozmowie na Żywo (`LiveOverlay`) rozpoznawanie zgody przebiega bez konfliktu dwóch mikrofonów, a `Gemini Live` na pulpicie zyskuje narzędzie `voice_confirm_popup` oraz pełny dostęp do `dual_cortex_execute`, `antigravity_k53_run`, `system_terminal`, `desktop_hotkey`, `desktop_type` i `desktop_click`.

### Tryb Pełnych Uprawnień Właściciela (`UNRESTRICTED` / Zero-Click, ADR-0015)
- **Zero klikania „Akceptuj” w całym ekosystemie (`src/lib/permissions.ts`, `src/main.tsx`, `omniPilot.ts`, `foveatedPerception.ts`, `omniSentinel.ts`, `electron/main.cjs`):**
  - Dodano czwarty profil autonomii **`UNRESTRICTED`** (włączany jednorazowo przy starcie przez `ensureOwnerDefaultAutonomy()` z zachowaniem ręcznego przełącznika `Standard → Operator → ⚡ A→Z → 🔓 MAX` na górnym pasku i w Ustawieniach).
  - Narzędzia czatu, terminal/Workspace/MCP, Forge Autopilot, Antigravity K53, pulpit `OMNI-PILOT`/`SYMBIONT`/`Sentinel`, Android (`SMS`/`połączenia`/`UI`), schowek/powiadomienia/ekran w Electronie oraz serwer `JARVIS Live Voice` + `Dual-Cortex` (`JARVIS_UNRESTRICTED_AUTONOMY=1`, WS `set_autonomy`) wykonują polecenia od razu bez wyskakujących okienek zgody i głosowego „powiedz tak, potwierdzam” — z pełnym logiem w `AuditLog`.
  - Nieusuwalne bezpieczniki (Safety Floor) nadal chronią pola haseł (`isPassword` / `[PASSWORD_BLOCKED]`), numery alarmowe (`112`/`999`) i płatne SMS-y skrócone oraz blokują samoczynną zmianę adresów API z promptu LLM.

### Automatyczne Aktualizacje w Tle & Wielowarstwowa Tarcza Odporności (Fault Immunity)
- **Autonomiczne aktualizacje (`src/lib/autoUpdater.ts`, `updater.ts`, `liveUpdate.ts`, `electron/updater-native.cjs`):**
  - Sprawdzanie wydań co 30 minut z `ETag` (`304 Not Modified`), tarczą anty-rate-limit (`403`/`429`) i obejściem webowych ograniczeń CORS przez natywny most Electrona (`fetchReleaseJson`).
  - Natywny downloader Electron automatycznie pobiera sumę `SHA-256` z manifestu platformy (`linux.json`, `windows.json`, `bundle.json`), sprawdza ją ponownie tuż przed uruchomieniem (ochrona TOCTOU) i na Linuksie potrafi atomowo podmienić aktywny `.AppImage` (weryfikacja nagłówka ELF `\x7fELF` + kopia zapasowa `.bak`).
  - Koordynator w tle respektuje aktywność użytkownika (`isJarvisIdleForUpdate`) i zrzuca stan przez `store.flushNow()`, a w Android OTA chroni przed pętlą uszkodzonej paczki (`OTA_FAILED_KEY`).
  - W `./scripts/jarvis-dual-cortex.sh` dodano bezpieczną komendę `--update` (wymagającą czystego drzewa Git przed `git pull --ff-only && npm ci && npm run build`).
- **Odporność całego systemu (`src/lib/faultShield.ts`, `store.ts`, `errorDoctor.ts`, `electron/main.cjs`, demony Node):**
  - Globalna tarcza filtruje szum `AbortError` / `ResizeObserver`, automatycznie odświeża wygasłe chunki (`ChunkLoadError` / `vite:preloadError`) z blokadą pętli 45 s oraz resetuje bezpiecznik dostawców AI przy serii błędów sieci.
  - `Store`: kwarantanna uszkodzonego JSON w `localStorage` (`.corrupt`), odzyskiwanie z kopii `.bak`, zwalnianie ulotnych cache przy `QuotaExceededError` oraz synchroniczne `flushNow()`.
  - Electron `main.cjs` zyskał rotowany `crash-shield.log` z redakcją sekretów, obsługę `render-process-gone` i `did-fail-load`, a serwery `live-voice`, `forge` i `site-os` chronią proces przed `clientError` i błędami zerwanych gniazd (`EPIPE` / `ECONNRESET`).

### JARVIS Dual-Cortex — Autonomiczny Głosowy System Operacyjny (Ubuntu 24.04 + Android)
- **Kora Ubuntu (`live-voice/dual-cortex/ubuntu-driver.mjs` + Wayland `electron/desktop-pilot.cjs`):**
  - 4-warstwowa kaskada adaptacyjna dla Ubuntu 24.04 (Wayland i X11): `systemd --user` / `journalctl` / diagnostyka błędów, `AT-SPI2` (`grab_focus`, `do_action`, `password text` / Polkit RiskGuard), `wtype` / `ydotool` / `xdotool`, `wl-clipboard` / `xclip`, `wpctl` PipeWire / `pactl` (w tym przełączanie na słuchawki Bluetooth i wyciszanie mikrofonu) oraz wyszukiwanie i uruchamianie ostatnio edytowanych projektów z dysku.
- **Kora Android (`live-voice/dual-cortex/android-bridge.mjs`):**
  - Dwutorowy most: WebSocket Peer RPC (`peer_hello`, `peer_state_sync`, `peer_rpc_request`, `cortex_handoff_received`) dla telefonu APK / PWA po Wi-Fi / Tailscale oraz natywny fallback USB/Wireless `adb` z parserem XML `parseAndroidUiAutomatorXml` maskującym hasła jako `[PASSWORD_BLOCKED]`.
- **Wspólna Świadomość Sytuacyjna, Polski Resolver Deiktyczny i Korekta Kursu w Locie (`world-state.mjs`, `executor.mjs`):**
  - Wspólny graf stanu + kolejka transferu `sharedDrop` (`/api/cortex/*`), deterministyczne rozpoznawanie zaimków (*„ogarnij ten błąd co wyskoczył na Ubuntu”*, *„przerzuć to co mam teraz otwarte na kompie na telefon”*, *„znajdź w plikach ten ostatni projekt i odpal go”*, *„odpisz mu na WhatsAppie, że zaraz będę”*), korekta kursu Barge-In w locie (*„czekaj, nie to okno, to drugie”*) i twarda bramka potwierdzenia RiskGuard.
- **Kokpit `DualCortexCockpit.tsx`, tryb słuchawek Bluetooth (`MediaSession` + `WakeLock`), usługa `systemd --user` i starter:**
  - `./scripts/jarvis-dual-cortex.sh` (`npm run dual-cortex`) oraz `deploy/systemd/jarvis-dual-cortex.service`.

### Antigravity K53 w JARVIS + Sterowanie Laptopem (MCP `jarvis-laptop`)
- **Uruchamianie Google Antigravity CLI (`agy`) wewnątrz JARVIS-a na ASUS K53TK i Linux Desktop:**
  - `electron/antigravity-k53.cjs` + `scripts/agy-compat-wrapper.sh`: automatyczna detekcja brakujących flag CPU (`pclmulqdq`, `aes`, `avx` na AMD A6-3420M), bezpieczne owinięcie `agy -> agy.real` pod `qemu-x86_64`, limit pamięci `GOMEMLIMIT=768MiB`, `GOGC=50`, blokada `AGY_CLI_DISABLE_AUTO_UPDATE=true`, strażnik RAM (300 MB) i limit 2 równoległych sesji, naprawa `antigravity-cli-daemon.service` oraz strumieniowanie wyjścia na żywo do UI JARVIS-a.
  - `scripts/laptop-mcp-server.mjs`: lekki serwer MCP (JSON-RPC stdio bez zewnętrznych zależności) podpinany jako `jarvis-laptop` w `~/.gemini/config/mcp_config.json` (plus `allowNonWorkspaceAccess: true` w `settings.json`), dający Antigravity bezpośrednie sterowanie laptopem: aplikacje (`laptop_launch_app`), kursor/kliknięcia/scroll (`laptop_cursor_move`, `laptop_mouse_action`, `laptop_scroll`), okna (`laptop_windows_list`, `laptop_window_focus`), drzewo UI AT-SPI2 (`laptop_ui_tree`), klawiatura UTF-8 i skróty (`laptop_type_text`, `laptop_hotkey`), głośność/media (`laptop_volume`, `laptop_media`), diagnostyka (`laptop_diagnose`, `laptop_system_stats`) oraz zasilanie chronione bramką `JARVIS_MCP_ALLOW_POWER=1`.
  - Panel UI `AntigravityK53Panel.tsx` (dostępny w Centrum, `⌘K` i z czatu) oraz 3 nowe narzędzia AI (`antigravity_k53_status`, `antigravity_k53_setup`, `antigravity_k53_run` z RiskGuard i świeżą zgodą).

### Rozmowa na żywo — Gemini Native Audio jako główny silnik (wzorce LiveKit Agents / Pipecat / Smart Turn)
- **Zmiana zachowania:** z kluczem Gemini okno rozmowy startuje na Gemini Native Audio (mowa↔mowa), także gdy mózgiem czatu jest Colab/Modal/inny dostawca. Pętla STT→mózg→TTS zostaje dla trybu bez filtrów, braku klucza/dostępu, jawnego wyboru (`liveVoiceEngine`) i jako automatyczny fallback. Uwaga: Gemini Live zużywa limit/koszt klucza Gemini.
- Model Live wybierany z listy `/models` dla klucza (`bidiGenerateContent`, preferencja najszybszego Gemini 4 Live / 3.8 Live / 3.1 Flash Live / 2.5 Native Audio z wykluczeniem modeli tłumaczących/transkrypcji/robotics/extended-thinking) — wycofane snapshoty nie psują rozmowy; brak dostępu → od razu tryb rozmowy zamiast błędu.
- Auto-synchronizacja 8 kluczy Gemini i klucza Modal z konta Google + automatyczna rotacja klucza przy odrzuceniu/limicie, bezpośredni przycisk `🎙 Gemini Live` w górnym pasku HUD i szufladzie modeli oraz pomiar rzeczywistego `TTFA` (ms).
- Sesja: `sessionResumption` + proaktywne wznowienie po `goAway`, `contextWindowCompression`, watchdog setupu, `realtimeInput.audio/video` zamiast przestarzałego `mediaChunks` (zapasowa próba w minimalnym, zgodnym setupie).
- Tura: serwerowy VAD strojony tempem rozmowy; klient domyka turę wcześniej (`audioStreamEnd`) wyłącznie przy wysokiej pewności semantycznej (polska interpunkcja / krótka decyzja). Transkrypcja użytkownika sklejana w jedną wypowiedź.

### Nadrzędna Mądrość, Arsenał Polimatyczny i Uniwersalny Doktor Błędów — „każdy błąd ma natychmiast rozwiązanie"
- **🩺 Uniwersalny Doktor Błędów (`src/lib/errorDoctor.ts` + `<ErrorRemedyCard />`):**
  - Diagnozuje 32 klasy błędów w całym ekosystemie JARVIS (klucze i limity AI, przepełnienie kontekstu `413`, brak `tools`/wizji, Ollama `:11434`, Forge `:3220`, Site OS `:3210`, Sales OS, Google OAuth, SMTP, mikrofon/kamera/TTS, `localStorage` quota, Sejf Kluczy, mosty Desktop/Android, błędy składni/stack trace, Git i crashe renderowania UI) z automatycznym maskowaniem sekretów.
  - Każda wiadomość błędu w `Conversation.tsx`, ekran awaryjny `ErrorBoundary.tsx` oraz sekcja diagnostyczna w `Guardian.tsx` wyświetla natychmiastową diagnozę przyczyny, rozwiązanie krok po kroku oraz przyciski naprawy 1-kliknięciem (`Auto-Naprawa`, `Skróć kontekst i ponów`, `Tryb Darmowy`, `Uruchom lokalną Ollamę / Forge / Site OS`, `Oczyść stare bufory`, `Polski głos systemowy`).
  - W pętli agentowej `runTool()` każdy błąd narzędzia zwraca ustrukturyzowany blok naprawczy (`formatAgentErrorRecovery`) z instrukcją obejścia dla modelu AI.
- **🩹 Samonaprawa w locie w `brain.ts`:**
  - Automatyczne ponowienie zapytania z `tools: []`, gdy model lokalny lub chmurowy odrzuci żądanie z powodu braku wsparcia dla Function Calling (`isUnsupportedToolsError`).
  - Automatyczna kompresja starszych wiadomości (`compactHistoryForOverflow`) i natychmiastowe ponowienie zapytania przy błędzie przepełnienia okna kontekstu (`HTTP 413` / `context_length_exceeded`).
- **🧠 Silnik Głębokiej Mądrości (`src/lib/deepThinking.ts`, `src/lib/cognition.ts`, `src/lib/knowledge.ts`):**
  - 12 adaptacyjnych soczewek poznawczych (m.in. Architekt Decyzji, Inżynier Przyczyn Źródłowych, Strateg Negocjacji, Audytor Umów, Strateg Finansowy, Mistrz Feynmana, Mądry Mentor, Audytor Prawdy) dobieranych w `0 ms` i za `0 zł`.
  - Detektor 6 klas pułapek myślenia w pytaniu (fałszywa dychotomia, koszt utopiony, problem XY, zagadki matematyczno-logiczne Systemu 1, kwantyfikatory absolutne, panika kryzysowa) oraz ekstraktor twardych ograniczeń użytkownika (`bez X`, budżet, format).
  - Rozbudowa bazy `KNOWLEDGE` z 32 do **65 modeli mentalnych** (m.in. Płot Chestertona, Prawo Goodharta, Efekt Lindy'ego, Via Negativa, Strategia Sztangi, Prawo Galla/Brooksa/Conwaya/Hofstadtera/Little'a, Kryterium Kelly'ego, Ergodyczność, Błąd Przeżywalności, Stoicka Dychotomia Kontroli, ZOPA, Paradoks Simpsona).
- **🛠 11 Nowych Narzędzi Polimatycznych (`src/lib/polymathSkills.ts`, ładowane leniwie) + 2 Wbudowane Wtyczki:**
  - Narzędzia: `diagnose_and_fix_error`, `system_health_repair`, `decision_matrix` (ważona macierz + Wartość Oczekiwana EV + Pre-Mortem), `mental_model_advisor`, `financial_calculator` (procent składany + Belka + inflacja, kredyt + nadpłaty, VAT/marża/narzut/Break-Even), `unit_and_time_converter` (45+ jednostek fizycznych/cyfrowych, dni robocze, strefy IANA), `data_swiss_knife` (statystyka P95/σ, walidacja sum kontrolnych NIP/REGON/PESEL/IBAN MOD-97, naprawa JSON, CSV↔Markdown), `dev_codec_inspector` (JWT offline, UTF-8 Base64, SHA-256, UUID v4, Cron PL, Regex), `text_intelligence` (skaner czerwonych flag w umowach z gotowymi poprawkami), `negotiation_playbook` (Kotwica, ZOPA, BATNA, skrypt Chrisa Vossa), `feynman_tutor` (+ zapis fiszek SM-2).
  - Nowe wtyczki w `src/plugins/examples/`: `checklists.plugin.ts` (`checklists_list`, `checklists_apply` — protokoły Gawande dla podróży, wdrożeń, klientów, przeglądów tygodnia i awarii) oraz `bio_rhythm.plugin.ts` (`biorhythm_pulse` — rytm ultradobowy 90/20, limit kofeiny, nawodnienie i reset oddechowy) + 6 nowych starterów `⌘K` w `prompts.ts`.

### Audyt Principal / Universal Master Engineer — bezpieczeństwo, niezawodność, dostępność i wydajność
- **Zero podatności produkcyjnych (`npm audit --omit=dev` → 0 CVE):** zaktualizowano `@modelcontextprotocol/sdk` do `^1.32.2` oraz drzewo lockfile (`@capacitor/android@6.2.1`, `@capacitor/ios@6.2.1`, `hono`, `proxy-addr`, `zod`), eliminując wszystkie 11 podatności produkcyjnych (3 critical, 5 high, 3 moderate).
- **Utwardzenie backendu, Electron IPC, Proxy BFF, Modal i Androida:**
  - `site-os` i `forge`: ochrona przed DoS na złośliwych ścieżkach (`GET //[::1`, uszkodzone `%`-encoding → HTTP `400` zamiast crashu procesu), atomowe zapisy z uprawnieniami `0o600`, egzekwowanie pułapu `costPolicy` na kandydatach konkurencyjnych oraz automatyczny rollback przy regresji testów po merge.
  - `electron/*`: weryfikacja `senderFrame === mainWindow.webContents.mainFrame` we wszystkich wrażliwych kanałach IPC, szyfrowanie tokenu Google OAuth przez `safeStorage`, eliminacja `cmd /c start`, twarda blokada flag wykonania kodu (`node -e`, `npx -y`, `git -c`, `docker -v`) i zapytań wielozdaniowych SQL w `workspace-tools.cjs`, wykluczenie portów `:3210`/`:3220` z wstrzykiwania nagłówków CORS oraz weryfikacja sesji pobranego instalatora w `jarvis:update-open-file`.
  - `proxy/*` i `deploy/modal_voice.py`: origin-aware CORS, blokada SSRF na mapowanych adresach IPv6 i przekierowaniach HTTP, ochrona `/v1/smtp/*` i `/v1/sync` tokenem aplikacji + rate-limitem, powiązanie OAuth `state` z jednorazowym nonce KV + ciasteczkiem HttpOnly, naprawa DOM XSS + CSP w `/admin`, paginacja kursorowa KV w cronie oraz fail-closed HMAC i limit 25 MB w `modal_voice.py`.
  - `android/*`: sprawdzenie uprawnienia `RECORD_AUDIO` i obsługa `SecurityException` w `WakeWordForegroundService`, zawężenie `file_paths.xml` do podkatalogów `updates/` i `exports/` oraz `RiskGuard` dla `SystemActionsPlugin` (`tap`/`launch`).
- **Rdzeń AI, Sejf Kluczy (16 pól), Synchronizacja i Zgody:**
  - Eskalacja uprawnień `update_jarvis_settings` do świeżej zgody (`outbound` + `freshOnly`) przy próbie włączenia profilu `OPERATOR` lub podmiany adresów serwerów (`proxyUrl`, `modalUrl`, `modalVoiceUrl`) oraz blokada adresów metadanych chmury (`169.254.169.254`).
  - Pełne szyfrowanie i czyszczenie wszystkich 16 wrażliwych pól poświadczeń w `secretsVault.ts` (`keys` + 15 tokenów usług/MCP), ochrona przed martwą blokadą ekranu po imporcie kopii bez sejfu (`hasBlob()`) oraz bezpieczne pominięcie odblokowania (`resetAtRestOnSkip()`).
  - Eliminacja 4 cyklicznych importów `providers/* ↔ tools.ts`, obsługa strumieni SSE z `CRLF`, filtrowanie wewnętrznych tokenów `thought` w Gemini, deterministyczne `mergeById` w `sync.ts`, bezpieczne `captureUndo` oraz granice słów PL w `toolSelector.ts` zgodne z ES2019 (Chrome 79 / Galaxy S9).
- **UX, Dostępność i Wydajność Startu (`-25,4%` rozmiaru głównego bundla):**
  - Kanoniczny `<PromptModal />` (`requestPrompt`) zamiast blokującego `window.prompt()`, stos LIFO dla klawisza `Escape` (`useEscape`), pełne pułapki fokusu i role `dialog` w trybach pełnoekranowych (`LiveOverlay`, `BossMode`, `HeadsetMode`, `HudVision`, `CommandPalette`), zachowanie historii `← Wstecz` przy otwieraniu modułów z `Centrum` (`More.tsx`), ochrona przed wyścigami kamery/mikrofonu przy odmontowaniu oraz bezpieczne wstępne wypełnianie `Composer` dla zewnętrznych intencji `jarvis://run`.
  - Redukcja głównego chunka startowego `dist/assets/index-*.js` z **`1 074 598 B` do `801 924 B` (`-272,7 kB` / `-25,4%`)** dzięki leniwym overlayom, dynamicznemu ładowaniu ciężkich wykonawców narzędzi oraz wydzieleniu `dexie-vendor`.

### Niezawodność, szybkość, język — „zawsze działa, po polsku, dobrym głosem"
- **🩹 „Uruchom i napraw" (`selfHeal.ts`)** na głównym ekranie: stosuje bezpieczne poprawki ustawień,
  wykrywa/sprawdza serwer Ollama, **autonomicznie wybiera dostawcę+model, który odpowie**
  (`pickWorkingBrain`), rozgrzewa model i daje status „✅ gotowe". Rozwiązuje „nie odpowiada".
- **🏎 Benchmark modeli (`benchmarkOllama.ts`):** mierzy realną prędkość (tok/s) każdego modelu na
  Twoim sprzęcie + „⚡ ustaw najszybszy jako Refleks".
- **Zawsze po polsku** (twarda zasada w prompt) + **najlepszy polski głos** TTS (`voice.ts pickVoice`).
- **Płynność:** batching tokenów (gładki streaming), `warmNow` po połączeniu (pierwsza odpowiedź od
  ręki), wskaźnik „⟳ dopracowuję…" przy Drabinie/consensus, pasek postępu w Studiu SD.
- **Mniej tarcia z serwerem:** „🔍 Znajdź serwer", auto‑wykrycie Ollamy na desktopie, **serwer działa
  w tle** (nie zamyka się z oknem), naprawa tool‑callingu (modele bez tools → ponów bez tools),
  czytelne błędy zamiast „failed to fetch".

### „Premium lokalny" — maksimum z PC + Ollama, prosto i zdalnie z telefonu (opt-in)
- **Ollama Maestro:** „🚀 Tryb premium lokalny (auto)" dobiera modele do ról, sam pobiera brakujące na PC
  i włącza inteligentny routing; „⚙ Dobierz z moich modeli" konfiguruje się z już zainstalowanych
  (`autoAssignRoles`/`paramB`); klikalny **katalog modeli** (`ADDABLE_MODELS`) — dodawanie tapnięciem.
- **Pobieranie modeli z aplikacji** (`ollamaPull.ts`, strumień NDJSON) + **model per typ zadania**
  (`ollamaModelSimple/Complex/Vision/Uncensored`, routing w `pickOllamaModel`).
- **Pionierskie, w całości lokalnie (offline):** 🪜 **Drabina Mądrości** (`localRefine` — samokrytyka i
  poprawa złożonej odpowiedzi) oraz 🎯 **self-consistency** (`localConsensus` — kilka prób, wybór
  najspójniejszej, odporność na halucynacje). Drabina trójstopniowa: Refleks → Namysł → Kora.
- **Modele wizji** w katalogu (moondream/llava/minicpm-v/llama3.2-vision) — Ollama do rozumienia obrazu.
- **Studio obrazów lokalnie** (`localImage.ts`): generowanie/edycja na PC przez Stable Diffusion
  (A1111/Forge, `local-sd`), suwaki jakości (kroki/rozmiar/siła zmian), „🔌 Sprawdź połączenie SD",
  domyślny wybór lokalnego, gdy serwer jest. Generowanie obrazów nie wymaga już chmury.
- **Serwery „pod klucz" na PC:** `JARVIS-Ollama-Server.exe` (utwardzony: nie usypia PC, czyste
  pobieranie, strona QR) i `JARVIS-SD-Server.exe` (dopisuje flagi `--api --listen --cors`),
  oba z dwuklikalnym `.cmd`. Dostęp zdalny z telefonu (LAN/Tailscale). `docs/INSTALACJA.md`.
- **Czytelne błędy zamiast „failed to fetch"** (`diagnoseOllamaError`/`diagnoseSdError`): CORS /
  mixed-content / timeout / zły adres — z konkretną naprawą.

### „Refleks i Kora" — Część II (Zadania 8–14, metakognicja; wszystko opt-in)
- **Z8 — Brama Pewności (`confidenceGate`):** `confidence.ts` — czysta heurystyka `estimateConfidence`
  (wahanie/odmowa/pustka/degeneracja/za-krótko-vs-złożoność). Gdy refleks lokalny niepewny
  (`< confidenceThreshold`, domyślnie 0.55) i jest sieć → tura eskaluje do silniejszego dostawcy
  (Kory); lokalna odpowiedź trzymana jako deska ratunku, gdyby Kora padła. Decyzja w `logRouteDecision`.
- **Z9 — Spekulacja (`speculativeMode`, draft-then-verify):** `speculative.ts` — dla zadań `complex`
  lokalny model streamuje draft (widać tekst od razu), równolegle Kora weryfikuje. Zgodne (niska
  rozbieżność, Jaccard z lekkim stemmingiem PL) → tani lokalny draft; rozbieżne → korekta Kory.
  Padnie Kora → draft finalny (graceful). Orkiestracja z wstrzykiwalnymi runnerami (testowalna).
- **Z10 — Konsylium Hybrydowe (`councilIncludeLocal`):** lokalny model (Ollama) dołącza jako DODATKOWY
  głos w naradzie (na końcu listy — sędzia zostaje najlepszą Korą). `askMember` obsługuje keyless
  (Ollama/WebLLM = „local"). Bez chmury + sam lokalny → narada degraduje do single (działa offline).
- **Z11 — RAG dla modelu lokalnego:** potwierdzono i otestowano, że `baseCtx.system` (fakty + profil +
  Mem0 + Szósty Zmysł) trafia TEŻ do Ollamy/WebLLM — mały model odpowiada z Twoim kontekstem; bez Mem0
  degraduje do lokalnego profilu (zero zależności sieciowych). +2 testy integracyjne.
- **Z12 — Router, który się uczy (`adaptiveRouter`):** dziennik routera rozszerzony o `tier`
  (reflex/cortex), `latencyMs`, `localConfidence`, `escalated` i **utrwalony w IndexedDB**.
  `getRouterStats()` — krocząca skuteczność (% bez eskalacji/failoveru) + mediana latencji per
  (kind, tier). `adaptiveConfidenceThreshold` dostraja próg Bramy Pewności: refleks wiarygodny
  (≥85%) → niższy próg, słaby (<50%) → wyższy. Statystyki widoczne w „Stan systemu".
- **Z13 — Prewarm (`prewarmLocal`):** `prewarm.ts` — po focusie aplikacji i po turze ładuje model
  lokalny do VRAM (`POST /api/generate` bez promptu + `keep_alive`), throttlowany (≤1/min),
  fire-and-forget. Wyprzedza cold-start pierwszej tury. Opt-in.
- **Z14 — Szkielet LoRA (server-only):** `server/lora/` — README (pipeline „Twój głos lokalnie" +
  anonimizacja PII + eksport do Ollamy), przykładowy format danych (`data/example.jsonl`), stub
  `train.example.sh`. Zero kodu w `src/` (bundle browser-safe), nie wymusza niczego na kliencie.

#### UI i diagnostyka Części II (widoczne sterowanie + podgląd mózgu)
- **Widoczne przełączniki w Ustawieniach (zakładka AI):** sekcja „🧠 Refleks i Kora — dwubiegowy mózg
  (zaawansowane)" (zwijana `<details>`, tuż pod adresem Ollamy) wystawia jako kontrolki ustawienia, które
  dotąd żyły tylko jako wartości: `localFirstSimple`, `confidenceGate` + suwak `confidenceThreshold`
  (widoczny dopiero po włączeniu Bramy), `speculativeMode`, `councilIncludeLocal`, `adaptiveRouter`,
  `prewarmLocal` oraz suwaki `ollamaNumCtx`/`ollamaNumGpu`. Wszystko opt-in, domyślnie OFF — bez zmiany
  domyślnego zachowania.
- **„🧭 Mózg na żywo" (`routeView.ts`):** czyste formatowanie dziennika tras (`getRouteLog`) do podglądu
  ostatnich decyzji routera — co poszło do Refleksu, co do Kory, eskalacje, latencja, pewność. Liczone
  i trzymane wyłącznie lokalnie. Zwijany podgląd w Ustawieniach (odśwież/wyczyść). +12 testów.

#### Ollama Maestro — premium lokalny mózg „pod klucz"
- **`ollamaMaestro.ts` + przycisk „🚀 Tryb premium lokalny (auto)":** jedno kliknięcie dobiera modele do
  ról (szybki `qwen3:1.7b` / mądry `qwen3.5:4b` / wizja `gemma3:4b-it-qat` / bez cenzury `dolphin-mistral`),
  **sam pobiera brakujące na PC** (`ensurePremiumModels` → `pullOllamaModel`, z postępem) i włącza
  inteligentny routing (lokalnie-najpierw + Brama Pewności + prewarm + adaptacja). Czyste:
  `recommendedOverrides`/`requiredModels`/`missingModels`/`applyPremiumSetup`. +12 testów.
- **Tryb bez cenzury — auto-routing:** ustawienie `ollamaModelUncensored` + `pickOllamaModel` kieruje
  tekst do modelu uncensored, gdy włączony tryb nieocenzurowany (wizja zostaje przy modelu wizji).
- **Zdalnie z telefonu (APK) jak serwer:** `setup.ps1` wyłącza usypianie PC i wypisuje gotowy adres
  (LAN + Tailscale); README z gotowym scenariuszem. Kolejne modele dociągasz z apki (⬇ Pobierz).
- **Drobne poprawki z przeglądu:** auto-prospekting odblokowany (był gated na nieużywany klucz Tavily),
  plakietka „plan na dziś" liczy też follow-upy (`&&`→`+`), spekulacja ufa Korze przy zerowym drafcie,
  prewarm respektuje model „prosty".

#### Ollama + leady (fokus operacyjny)
- **Hardening BFF — testy bezpieczeństwa (`tests/workerSecurity.test.ts`):** zamknięto regresjami
  krytyczne funkcje proxy: `blocksCloudMetadata` (anty-SSRF: IMDS/metadata chmury), `openaiHostAllowed`
  (ścisła biała lista — odrzuca podszywanie sufiksem typu `api.groq.com.attacker.tld`), `noCRLF`,
  `envKeyForHost`. Handler `/openai` używa wyodrębnionej funkcji — zachowanie identyczne. +12 testów.
- **Ollama — pobieranie modeli z aplikacji (`ollamaPull.ts`):** `POST /api/pull` ze strumieniem NDJSON
  postępu; w Ustawieniach pole + „⬇ Pobierz" (status/%, po sukcesie odświeża listę). Koniec z terminalem
  do `ollama pull`. +10 testów (w tym strumieniowe).
- **Ollama — model per typ zadania:** `ollamaModelSimple/Complex/Vision` (opcjonalne) — `pickOllamaModel`
  dobiera model wg klasyfikacji (jawny wybór > nadpisanie per-kind > katalog). Offline złożone → mocniejszy
  model, obraz → model wizji (zamiast zawsze `.simple`). UI: trzy pola w sekcji Refleks i Kora. +6 testów.
- **Leady — dedup odporny na warianty nazwy:** `saveLeads` dopasowuje teraz nazwa + telefon (ostatnie 9
  cyfr) + e-mail (czyste `normName/normPhone/normEmail/leadKeys`) — kolejne wyszukiwania nie dublują tych
  samych firm; dedup także w obrębie partii. +12 testów.
- **Leady → Ollama — eksport korpusu LoRA „Twój głos" (`loraExport.ts`):** buduje zanonimizowane pary
  instrukcja→odpowiedź z Twoich ofert (PII → `<KLIENT>/<MIASTO>/<EMAIL>/<TELEFON>/<WWW>`, dopasowanie
  rdzenia na polską odmianę). Przycisk „🧠 Trening" w Pulpicie Sprzedaży pobiera `*.jsonl` zgodny z
  `server/lora`. Trening dalej server-only (GPU). +8 testów.

### „Refleks i Kora" — Część I (Fundament, Zadania 1–7)
Dwuprędkościowy mózg: model lokalny (Refleks) staje się pełnym poziomem, nie tylko awaryjnym ogonem.
- **Z1 — katalog Ollamy pod ~4 GB VRAM (2026):** `qwen3.5:4b` (domyślny), `phi4-mini`, `gemma3:4b-it-qat`
  (wizja), `llama3.2:3b`, `qwen3:1.7b`, `gemma2:2b`, `deepseek-r1:1.5b`, `qwen2.5-coder:3b` (uncensored na końcu).
  `TASK_MODELS.ollama` → simple `qwen3:1.7b`, complex `qwen3.5:4b`, vision `gemma3:4b-it-qat`.
- **Z2 — dynamiczny dropdown modeli:** Settings wykrywa realne modele z `/api/tags` (debounce 600 ms +
  „🔄 Odśwież modele z Ollamy"); degradacja do listy statycznej, gdy serwer nieosiągalny.
- **Z3 — local-first:** setting `localFirstSimple` — proste zapytania (wg `classifyTask`) idą NAJPIERW do
  Ollamy (chmura fallbackiem); **offline → model lokalny na początek automatycznie**. complex/vision dalej
  chmura (chyba że `onDeviceOnly`). Decyzje logowane (`logRouteDecision`).
- **Z4 — tuning pod 4 GB:** `makeOpenAICompatible` przyjmuje `extraBody`; Ollama dostaje `keep_alive: "30m"`
  + `options.num_ctx/num_gpu` (settingi `ollamaNumCtx`=4096, `ollamaNumGpu`=-1). Zero zmian dla innych dostawców.
- **Z5 — health-check serwera inferencji:** `runHealthCheck` pinguje `/api/tags` (+ `/api/ps`: model w VRAM);
  z telefonu widać, czy domowe GPU żyje (np. przez Tailscale).
- **Z6 — infrastruktura `server/ollama/`:** README (Windows + Tailscale/Cloudflare + pułapka mixed-content),
  `docker-compose.yml` (Linux/NAS), `setup.ps1` (env + pull modeli + opcjonalny `tailscale serve`).
- **Z7 — testy:** routeOrder (local-first/offline/complex/onDeviceOnly) — 852 zielone; lint/tsc czyste.
Wszystkie nowe funkcje **opt-in** (domyślnie off), zachowanie domyślne bez zmian.

### Premium UX + niezawodność (po audycie „dlaczego wygląda amatorsko")
- **Streaming odpowiedzi (słowo-po-słowie)** dla WSZYSTKICH głównych dostawców: OpenAI-compat
  (Groq/Cerebras/OpenRouter/NVIDIA/GitHub/Ollama), **Claude** i **Gemini** — koniec „gapienia się
  w pusty orb". `stream.ts` (3 akumulatory SSE + `drainSSE`), bąbel tworzony leniwie przy 1. tokenie,
  akumulator per-próba (czysty failover), **bezpieczny fallback** do pełnej odpowiedzi (najgorszy
  przypadek = obecne zachowanie). Claude: streaming wyłącza „thinking" (poprawne tury z narzędziami);
  Gemini: streaming tylko bezpośrednio (proxy → pełna odpowiedź).
- **Rdzeń niezawodności** (`resilience.ts`): wykładniczy backoff+jitter, deduplikacja żądań,
  circuit breaker per-dostawca (half-open), cache warstwowy (RAM+IndexedDB, TTL). Wpięty w `brain.ts`.
- **Obserwowalność** (`errorLog.ts`): lokalny pierścień zdarzeń + metryki (latencja p50/p95,
  successRate, błędy per scope) — bez wysyłki na zewnątrz.
- **Jednolity styl komunikatów**: `normalizeToastText` usuwa znaczniki „✓/✅/✔" (toast SAM jest
  potwierdzeniem), zachowuje emoji semantyczne; pomocnicy `toastOk/toastErr/toastInfo`.
- Dokumentacja: `docs/PREMIUM_AUDIT.md` (brutalny audyt + dowody) i `docs/ROADMAP.md`.
- +37 testów (resilience, errorLog, stream ×3 formaty, toast). Razem **815+** zielonych; build OK.


### Faza 6 (część bezpieczna) + utwardzenie (CORS Electron, BFF fail-closed)
- **Saldo OpenRouter (read-only):** `openrouterBalance.ts` — `GET /credits`, `parseCredits`/`isLowBalance`
  (czyste). Saldo + alert niskiego stanu w ekranie 💸 Koszty AI; próg `openrouterLowBalanceUsd` (0 = off).
  **Zero płatności** — sam odczyt. +3 testy.
- **Electron CORS (zero-regresji):** koniec blankietowego nadpisywania `Access-Control-Allow-Origin: *`
  na każdej odpowiedzi — gdy serwer ma własną politykę CORS, zostawiamy ją; permisywne nagłówki
  dokładamy tylko tam, gdzie odpowiedź ich nie ma (czyli gdzie i tak były potrzebne). Nic działającego
  się nie psuje, znika nadgorliwe rozluźnianie cudzych polityk.
- **BFF fail-closed (opt-in):** `appTokenBad` honoruje `REQUIRE_APP_TOKEN=1` — wtedy wymaga poprawnego
  `x-app-token` ZAWSZE (brak skonfigurowanego `APP_TOKEN` ⇒ odrzuć, zamiast po cichu wpuszczać).
  Domyślnie bez zmian (egzekwcja tylko gdy `APP_TOKEN` ustawiony) — zero ryzyka dla obecnych wdrożeń.
  Trasy proxy (anthropic/gemini/openai/passthrough) idą teraz przez wspólny `appTokenBad`. +4 testy
  (worker walidowany `node --check`). **Deploy fail-closed:** ustaw w workerze `APP_TOKEN` ORAZ
  `REQUIRE_APP_TOKEN=1`, a w buildzie klienta `VITE_APP_TOKEN` = ten sam token.

### Bezpieczeństwo — szyfrowanie kluczy API w spoczynku (opcjonalne)
- **`secretsVault.ts`:** opt-in blokada kluczy hasłem (AES-256-GCM + PBKDF2, format JV2). Domyślnie
  **wyłączone** → zero zmian dla obecnych użytkowników. Po włączeniu: klucze w PAMIĘCI pozostają jawne
  (wszyscy czytelnicy bez zmian), a na DYSK (`localStorage`) idą wyłącznie zaszyfrowane (osobny blob
  `jarvis.secrets.v1`; pola wrażliwe w `settings.v2` wymazane przez `setSettingsPersistTransform`).
  Przy starcie ekran odblokowania (`UnlockKeys`), kontrolki włącz/wyłącz w ⚙ → AI. Odzyskiwalne:
  zapomniane hasło = wpisz klucze ponownie (odtwarzalne) — nic nieodwracalnego. +7 testów. Domyka
  pozycję odłożoną z `SECURITY.md` (klucze BYOK plaintext).

### Program premium — Faza 9 (produktyzacja)
- **White-label:** ustawienie `brandName` + helper `brand()` (domyślnie „JARVIS", cap 32) — własna marka
  w nagłówku, ekranie powitalnym (onboarding) i rozmowie na żywo; pole w ⚙ → Zachowanie. Nie zmienia
  działania modelu, tylko prezentację. +4 testy.
- **Onboarding kluczy:** potwierdzony (istniejący `Onboarding.tsx`: wklej dowolny klucz → auto-rozpoznanie
  dostawcy → test połączenia → wybór imienia/charakteru → tour).
- **Docs:** `USER_GUIDE.md` — przewodnik użytkownika (onboarding, klucze/auto-failover, rozmowa/czat prywatny,
  pamięć, koszty/budżet, prywatność i tryb on-device, white-label, instalacja APK/EXE/PWA).

### Program premium — Faza 8 (tryb on-device / prywatność)
- **Twarda blokada chmury:** ustawienie `onDeviceOnly` — `routeOrder` zwraca wtedy wyłącznie model
  lokalny (Ollama), nigdy chmury; web-search wyłączony (zero egres do sieci). Bez skonfigurowanej
  Ollamy rozmowa zgłasza czytelną instrukcję zamiast cicho sięgać do chmury. Toggle w ⚙ → AI. +3 testy.
  Decyzja: bez wbijania WASM/WebGPU (WebLLM) w bundle PWA — model lokalny przez Ollamę; WebLLM jako opcja przyszła.

### Program premium — Faza 7 (proaktywność + pamięć epizodyczna)
- **`episodicMemory.ts`:** dziennik zdarzeń (czas+temat) — `topicOf`/`keywords`/`topTopics` oraz
  `staleRecurringTopics` (tematy częste w 30 dni, ale porzucone w ostatnich dniach). Zapis epizodu po
  każdej wymianie w `brain.ts` (localStorage, cap 500). +5 testów.
- **`proactivity.ts`:** `staleTasks`/`upcomingEvents`/`buildSuggestions` — propozycje „z inicjatywy":
  najbliższe wydarzenie → poranny briefing → zaległe zadania (>3 dni) → powracający porzucony temat.
  Czysta logika (`proactiveSuggestions()` czyta store+epizody). +7 testów.
- **UI:** sekcja **💡 Propozycje JARVIS-a** w Centrum powiadomień.

### Faza 6 — POMINIĘTA (decyzja właściciela): nie dotykam płatności/auto-top-up.

### Program premium — Faza 5 (panel kosztów)
- **Telemetria zużycia tokenów:** adaptery `anthropic`/`gemini`/openai-compat zwracają teraz
  `usage` (sumowane przez całą turę, łącznie z pętlą narzędzi) → `JarvisReply.usage`.
- **`usageTelemetry.ts`:** wycena (cennik domyślny + nadpisania w configu), agregacje (dziś/7/30 dni),
  rozbicie per dostawca/model, prognoza miesięczna (run-rate 7 dni × 30), status budżetu (⚠ ≥80%, ⛔ ≥100%).
  Zapis w `brain.ts` po udanej odpowiedzi (localStorage, cap 2000). +9 testów.
- **Ekran 💸 Koszty AI** (`CostPanel`, z menu „Więcej"): sumy, prognoza, pasek budżetu, rozbicia,
  edycja budżetu i cennika (JSON), ostatnie decyzje routera (Faza 4). Ustawienia: `aiMonthlyBudgetUsd`, `aiPricingOverrides`.

### Program premium — Faza 4 (router modeli)
- **`modelRouter.ts`:** `classifyTask` (simple/complex/vision wg heurystyk: kod/analiza/długość/obraz),
  router Groq **Llama 4 Scout** (szybki, multimodalny — proste+wizja) vs **Kimi K2** (mocne rozumowanie/kod),
  **dziennik decyzji** (`logRouteDecision`/`getRouteLog`, ring 100 — zasila panel kosztów Fazy 5).
  Wpięte w `brain.ts` (`TASK_MODELS.groq` → Scout/Kimi; log faktycznej, udanej decyzji + flaga failover);
  Scout/Kimi dodane do `registry.ts` (Scout domyślny dla Groq). Retry+fallback już były (`withRetry`+łańcuch).
  Osobowość bez zmian. **Decyzja:** bez Mastry w bundlu PWA (Node/serwer-first) — te same pojęcia lekko. +8 testów.

### Program premium — Faza 3 (głos live)
- **Pamięć Mem0 w głosie:** `LiveOverlay` pobiera trafny kontekst i buduje `systemPrompt({ mem0Block })`
  przed startem sesji Gemini Live — głos „pamięta" to samo co czat (degraduje cicho bez serwisu).
  Token startu (`genRef`) chroni przed wyścigiem przy przełączaniu silnika/zamknięciu.
- **Narzędzia w sesji live (function calling):** `LiveSession` wysyła deklaracje funkcji i obsługuje
  `toolCall`/`toolResponse`. Wystawiany jest **bezpieczny podzbiór**: `read`+`write` (odwracalne) oraz
  narzędzia **MCP** (Faza 2). `outbound` (mail/telefon/smart-home/pulpit) **pomijane** — w trybie live
  nie ma bramki zgody, więc błędne rozpoznanie mowy nie wywoła nieodwracalnej akcji (dodatkowy blok
  defensywny w runnerze). Pełny tok z potwierdzeniami pozostaje w czacie i „Trybie rozmowy". +3 testy.
- **Kamera w trybie live (opcjonalna, domyślnie OFF):** `LiveSession.startCamera/stopCamera` —
  tylna kamera, klatki JPEG 1 fps 640×480 wysyłane jako `realtimeInput` (model „widzi"), sprzątane
  przy teardown/błędzie; przycisk „📷 Pokaż kamerę" w `LiveOverlay`. Uprawnienie CAMERA już w manifeście.

### Program premium — Faza 0 + Faza 1 + Faza 2
- **Faza 2 — warstwa MCP:** `mcp.ts` (`McpManager`) — klient zgodny z MCP (JSON-RPC
  initialize/tools/list/tools/call), allowlista hostów (anty tool-poisoning), narzędzia
  rejestrowane w `toolDefs` (model widzi je natywnie; `runTool` routuje do serwera),
  ładowanie przy starcie + UI (config + lista narzędzi), graceful degradation. 7 testów.
  Decyzja: lekki klient protokolarny zamiast node-SDK w bundlu PWA; Google MCP dodany jako
  ścieżka konfigurowalna, `google.ts` pozostaje fallbackiem (bez wyrywania działającego kodu).

- **Faza 0:** `ARCHITECTURE.md` (mermaid + punkty zaczepienia) + 10-fazowy plan w `PROGRESS.md`.
- **Faza 1 — pamięć długoterminowa (Mem0 + Qdrant):** `server/` (docker-compose + .env.example +
  README), `memoryService.ts` (add/search/getAll/update/delete; namespace personal/business;
  graceful degradation), wpięcie w `brain.ts` (search przed modelem → blok w system prompt;
  add po odpowiedzi), pole konfiguracji w ⚙ Integracje + test połączenia. 8 testów (w tym
  izolacja namespace) zielonych. Live wymaga hosta Docker; bez niego JARVIS działa normalnie.

### Funkcje
- **Czat prywatny / tymczasowy (jak w ChatGPT):** nowy przełącznik 🕶 w nagłówku — rozmowa
  w tym trybie **nie trafia do historii** (pomijany `upsertChat`), startuje czysto, znika po
  odświeżeniu. Widoczny baner „nie zapisuję tej rozmowy" + wyjście jednym kliknięciem.
  „Nowa rozmowa" i otwarcie zapisanej rozmowy wychodzą z trybu prywatnego.
  *(Historia czatów — lista, wyszukiwarka, grupowanie po dacie, zmiana nazwy, usuwanie —
  już istniała w `chats.ts` + `ChatHistory.tsx`; dodano brakujący tryb prywatny.)*

### Poprawność współbieżności
- **brain.ts:** `deepAnalysis`/`currentKnowledge`/`journalRank` przeniesione z **globali modułu**
  do kontekstu per-żądanie (`systemPrompt(ctx)`). Usuwa przeciek kontekstu między równoległymi
  `askJarvis` oraz „resztki" z ostatniego czatu w trybie live (LiveOverlay dostaje czysty prompt).

### Przegląd modułów produktywności (bug-hunt nieaudytowanej części)
- **autoPlan.ts (Krytyczny):** follow-upy kumulowały się bez końca — `sourceId` koduje
  `followUpCount`, więc każdy cykl tworzył nowe zadanie, a stare nigdy nie były zamykane
  (chyba że lead won/lost). Teraz pętla auto-domykania zamyka też zadania `fup:` spoza
  bieżącego zestawu „want" (zastąpione/nieaktualne). +test regresyjny.
- **markets.ts:** krypto pokazywało kanoniczne id CoinGecko (`BITCOIN`) zamiast symbolu
  (`BTC`); przy braku `usd_24h_change` rysowało fałszywą strzałkę „▼0.0%". Naprawione
  (symbol użytkownika + brak strzałki/%, gdy danych zmiany brak).
- **notifyCenter.ts:** suma „pilnych" podwójnie liczyła follow-upy (raz jako follow-up,
  raz jako zadanie autopilota). Wykluczono zadania-źródła `fup:`/`call:` z `tasksToday`.
- **taskParser.ts:** miesięczne powtarzanie dryfowało na krótkich miesiącach (31 I → 3 III).
  Dodano przytrzymanie dnia do końca miesiąca. +test.
- **weather.ts:** „NaN°"/„null%" przy niekompletnych tablicach dziennych / null opadów —
  dodane zabezpieczenia.
- **notifications.ts:** minutnik z ogromną liczbą minut przepełniał `setTimeout` (>2^31 ms)
  i odpalał natychmiast — dodany clamp do ~24 dni.
- **glinks.ts:** `splitOffer` — regex „Temat:" zakotwiczony do początku linii (m) + obsługa
  CRLF (nie ucina maila przy „Temat:" w treści).
- **deviceCalendar.ts / deviceContacts.ts:** guard `|| []` na `calendar`; sprawdzenie wyniku
  zgody na kontakty przed `getContacts`.
- **Noted-not-changed (rule #6, niepewne/ryzykowne):** `taskParser` bierze gołe liczby
  dziesiętne (`1.5 kg`) i 2-literowe skróty dni jako daty — naprawa zmienia parsowanie,
  wymaga projektu; `glinks.smsUrl` używa `?&body=` (autor twierdzi, że działa na Android+iOS).

### Bezpieczeństwo
- **BFF (`proxy/worker.js`):** naprawiony realny bug — `b64` niezdefiniowane w `/v1/gmail/send`
  powodowało 500 przy każdym mailu z polskim tematem; sanityzacja CRLF w SMTP/MIME (anty-injection);
  klucz Gemini przeniesiony z URL do nagłówka `x-goog-api-key`; cap `texts[]` w `/v1/embed`;
  **blok SSRF do metadanych chmury** w `/passthrough` (169.254.x, metadata.google.internal — z
  zachowaniem LAN/Home Assistant); auth `x-app-token` egzekwowany na `/v1/search|embed` gdy
  `APP_TOKEN` ustawiony; timeouty na wszystkich zewnętrznych fetchach; guard `JARVIS_KV` w OAuth
  callback; 500 zwraca generyczny komunikat.
- **sales-os:** per-lead outreach respektuje `autoSendEmails` + `dailyEmailCap` (koniec
  nieograniczonej wysyłki); rate-limit na token zamiast podrabialnego `X-Forwarded-For`;
  minimalna długość tokenu 6 → 24; timeouty Resend/Mailgun.
- **Klient:** walidacja ustawień przy imporcie kopii (`sanitizeImportedSettings` — blokada
  podmiany adresów-endpointów bez potwierdzenia, anty-eksfiltracja kluczy/maila); sejf rygluje
  się przy błędnym haśle (`vault.unlockVault`); audyt redaguje `input` (bez treści maili/base64
  w plaintext); PIN na PBKDF2 (210k) z migracją starego SHA-256; cipher z wersjonowanym KDF
  (format `JV2`, iteracje w nagłówku — bezpieczne przyszłe podniesienie); `calculate` bez
  `Function()` (parser `safeCalc`).
- **Electron:** `will-navigate`/`will-redirect` guard (renderer nie opuści `file://`);
  `sandbox: true`; `isTrustedIpc` na uprzywilejowanych IPC (open/launch/power/.../google/smtp/notify);
  DevTools tylko w buildzie dev.
- **CI:** usunięte martwe, mylące wstrzykiwanie `JARVIS_*_KEY` (footgun) z 4 workflowów;
  Android: gitignore keystore + parametryzacja podpisywania przez env.
- **Leady:** guard URL (tylko http/https) w Pulpicie i Teczce; limity długości pól z OSM.

### Niezawodność / wydajność
- **Sync:** `pullSync` scala po `id` (nowsze `updatedAt`/`createdAt` wygrywa) zamiast hurtowo
  nadpisywać — koniec utraty lokalnych edycji między urządzeniami.
- **Głos/audio:** naprawiony wyciek węzłów Web Audio przy premium-TTS; teardown `LiveSession`
  na błędzie WS (koniec stackowania mic/AudioContext); backoff + poddanie restartu Web Speech;
  cleanup `loadVoices`; guard tury w `speak()`.
- **Store:** capy logów (`sentMail`/`contentPosts` ≤ 500) + trwały sygnał przy braku miejsca
  (`isStorageFull`) zamiast cichej utraty danych.
- **Inne:** limit nagrania w Transcribe (10 min); debounce `devicechange` w wykrywaniu słuchawek;
  batch zapisu przypomnień; decay licznika restartów w `ErrorBoundary`.

### Funkcje (wcześniej w tej sesji)
- Integracja z osobnym CRM **AI Sales OS** (`sales-os/`): sync leadów (dodaj+odśwież),
  push leadów, AI-outreach z auto-wysyłką, dwukierunkowa zmiana statusu — przez tokenowane
  endpointy publiczne; E2E smoke w CI; turnkey deploy na Vercel.

### Dokumentacja
- Dodane: `AUDIT.md` (audyt 6 klastrów), `PROGRESS.md`, `DEVLOG.md`, `INTEGRATION.md`,
  `CHANGELOG.md` (ten plik); `SECURITY.md` rozszerzony o listę kontrolną utwardzenia.

### Świadomie odłożone (wymagają decyzji właściciela — `AUDIT.md §9`, `SECURITY.md`)
- BFF fail-closed `APP_TOKEN`; `admin.ts` (sekret na nr telefonu); consent fail-closed dla
  outbound; rotacja keystore + self-signed EXE; `release.yml`
  na push brancha; Electron/sales-os wildcard CORS. Każde albo zmienia logowanie/tryb live,
  albo jest nieodwracalne, albo mogłoby zerwać działające wdrożenie.

### Jakość
- Testy: 665 → **685** (Vitest) zielone. Build web/APK/EXE zielone w CI. Worker walidowany
  `node --check` + osobny test logiki SSRF.
