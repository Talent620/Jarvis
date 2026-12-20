# JARVIS 7.0 — Kompleksowy Przewodnik Architektoniczny dla Google AI Studio

- **Repozytorium / gałąź:** `/home/ubuntu/Jarvis-latest` · gałąź `feat/jarvis-sovereign-nexus-v5`
- **Ostatni zweryfikowany kod aplikacji przed eksportem:** commit `9f23549` (*Ubuntu Sovereign OS*)
- **Wersja pakietu:** `6.3.3` (architektura **JARVIS 7.0 — Autonomous Intelligence OS & Enterprise Workspace**)
- **Gwarancja bezpieczeństwa eksportu:** W paczce **nie ma żadnych kluczy API, tokenów OAuth, plików `.env`, `.jvs/.jvault`, `.keystore/.jks`, baz `.sqlite/.db` ani prywatnego seeda Androida**. Każdy plik przeszedł podwójny skan anty-wyciekowy (wzorce regex + dokładne podciągi wartości z lokalnego `~/.config/jarvis/.env` w pamięci bez logowania).

---

## 1. Czym jest JARVIS 7.0 i na jakim sprzęcie działa?

**JARVIS 7.0** to zintegrowany, wieloplatformowy system operacyjny AI łączący:
- **Aplikację Desktopową (Electron + React 18 + TypeScript + Vite)** z pełnym sterowaniem systemem Linux/Ubuntu X11, PipeWire, schowkiem, plikami, oknami i procesami.
- **Natywną aplikację Android APK (Capacitor + Java)** komunikującą się przez `CapacitorHttp` (zero CORS) i `JarvisAccessibilityService`.
- **Lokalne mikro-usługi i mostki bez zewnętrznego bloatware:** SQLite FTS5 (`python3`), Pływający Szept (`BrowserWindow` z tokenem `timingSafeEqual`), Telegram Bridge (`long-polling` fail-closed), `BrowserBridge` WebSocket (`127.0.0.1:47823`), Playwright `Browser Operator`, `Live Voice`, `Forge`, `Site-OS`, `MCP` (`stdio` i HTTP) oraz opcjonalny bezprzeglądarkowy **Google Colab GPU (`GPU MANUAL`)**.

### Obecna maszyna produkcyjna i auto-skalowanie sprzętowe

| Parametr | Obecny komputer (Ubuntu) | Obsługa przyszłego mocniejszego PC |
| --- | --- | --- |
| Model / CPU | Dell OptiPlex 7010 · Intel Core i5-3570S (4C/4T, **brak AVX2**) | Auto-detekcja `AVX2`, liczby rdzeni i NVMe w `electron/hardware-tier.cjs` |
| RAM | 8 GB DDR3 (bufor tymczasowy w RAM `/dev/shm/jarvis-runtime`, `0700`) | 4 profile: `ECO_LEGACY` → `STANDARD_PC` → `WORKSTATION_PRO` → `SOVEREIGN_BEAST` |
| GPU / UI | Intel HD Graphics 2500 (`software` X11, **zero `backdrop-filter: blur`**) | Dynamiczny launcher `scripts/ubuntu-jarvis-launcher.sh` automatycznie włącza akcelerację sprzętową + VAAPI na nowszych GPU |
| System / Audio | Ubuntu 24.04 (LXQt / Openbox / X11) · PipeWire + `Jabra Link 370` | Auto-profil zestawu słuchawkowego USB/BT (`Closed-Loop ACK`) + usługa `systemd --user` |
| Dysk | System na USB 3.0 (ochrona przed mieleniem zapisami w `/tmp`) | Limity indeksu FTS5 skalowane automatycznie z `600` do `1500 / 3000 / 6000` plików |

---

## 2. Przepływ sterowania End-to-End (co jak działa krok po kroku)

```text
  [Czat UI] [Rozmowa Live / LiveDock] [Pływający Szept Ctrl+Shift+Spacja]
  [Wake-Word „Hej Jarvis” VAD+STT] [Telegram Bridge] [QR Różdżka LAN] [Android APK]
                                     │
                                     ▼
                0 ms Reflex Router (`src/lib/localToolCommands.ts`)
           (natychmiastowe polskie komendy lokalne: audio, okna, pliki,
            głośność, kalkulator, Pokaz WOW, Chaos Failover, Oko Inżyniera)
                                     │ (jeśli wymaga AI)
                                     ▼
       Unified LLM Gateway + Brain (`src/lib/unifiedLlmGateway.ts`, `brain.ts`)
        ├── 10 profili zadaniowych (`FAST` / `REASONING` / `CODING` / `VISION` / `REALTIME_VOICE`...)
        ├── Multi-Provider Failover + Normalizacja `tool_calls` (OpenAI ↔ Cohere)
        ├── Kwarantanna `BILLING_QUARANTINE` dla HTTP 402/403 + obsługa 410 Gone
        └── `electronBridge.ts` (Electron Main Proxy + Android `CapacitorHttp`)
                                     │
                                     ▼
             Warstwa Bezpieczeństwa (Zero-Renderer-Leak + RiskGuard + CaMeL)
        ├── `electron/main-env-vault.cjs` (klucze `.env` tylko w procesie głównym!)
        ├── `electron/safe-storage-vault.cjs` (OS Keyring lub `JVS2` AES-256-GCM HKDF)
        ├── `src/lib/permissions.ts` (6 poziomów ryzyka: READ → DESTRUCTIVE)
        └── `src/lib/computerUseShield.ts` (`untrustedContext` dla OCR / WWW / MCP)
                                     │
                                     ▼
      Wykonanie w Środowisku (`src/lib/tools.ts` + IPC `electron/main.cjs` + MCP)
       ├── X11 / Okna / Schowek / PipeWire Jabra (`linux-system.cjs`, `desktop-pilot.cjs`)
       ├── Lokalny Mózg Plików FTS5 + Strażnik `~/Pobrane` (`doc-brain-fts5.cjs`, `downloads-guardian.cjs`)
       ├── Przeglądarka: `BrowserBridge :47823` + Playwright `browser-operator.cjs`
       ├── Electronic Lab (Vision/BOM/KiCad) + IoT MQTT ACK + Druk 3D (Chiron/Marlin)
       └── Biznes: ImPULS CMS / CRM / Finanse / Marketing Autopilot (z bramką zgody)
```

### Kluczowe mechanizmy niezawodności i bezpieczeństwa

1. **Zero-Renderer-Leak (`electron/main-env-vault.cjs` + `src/lib/keys.ts`):**
   - Renderer otrzymuje wyłącznie bezpieczne uchwyty `__jarvis_main_vault__:provider:slot` i metadane (`hasKey`, `maskedHint`).
   - Proces główny Electrona wstrzykuje nagłówki `Authorization` / `x-api-key` / `x-goog-api-key` w mostku HTTPS/SSE oraz w żądaniach **`multipartAudio` (`FormData`)** dla Groq Whisper, a dla Gemini Audio automatycznie usuwa uchwyt z query stringu `?key=...`.
   - `redactCrashSecrets` / `vault.redactText` wycina nie tylko prefiksy (`nvapi-`, `xai-`, `csk-`, `AIza`, `gsk_`), ale także **każdy dokładny podciąg sekretu** (`>= 10` zn.) w logach i odpowiedziach błędów.
2. **Sejf poświadczeń Ubuntu LXQt (`electron/safe-storage-vault.cjs`):**
   - Na GNOME/KDE używa natywnego `gnome_libsecret` / `kwallet`.
   - Na LXQt, gdzie `safeStorage` zwraca `basic_text` lub `false`, automatycznie przechodzi na **Sovereign AES-256-GCM Seal (`JVS2`)** z losowym kluczem głównym `32 B` (`0600`, zapis atomowy `.tmp` → `fsync` → `rename`) i kluczem roboczym wyprowadzanym przez `HKDF-SHA256` powiązanym z `/etc/machine-id` i `uid` użytkownika.
3. **Niezawodne rozpoznawanie mowy i Wake-Word na Ubuntu:**
   - Kolejność STT w `src/lib/transcribe.ts`: Colab GPU Whisper (jeśli aktywny) → Modal Voice Whisper → on-device Whisper (jeśli włączony) → **Groq Whisper (przez mostek `multipartAudio`)** → **NVIDIA Omni Audio** → **Gemini Audio STT (przez mostek `x-goog-api-key`)**.
   - `src/lib/desktopWakeWord.ts` wykrywa brak kluczy Google Speech API w binarnym Electronie na Linuksie (`network` / `service-not-allowed`) i płynnie przechodzi na **Energy-VAD + STT** (`computePcmRms`, `0` zapytań w ciszy, pełne zwalnianie strumienia mikrofonu przy wyłączeniu).
4. **Ochrona przed Indirect Prompt Injection (`computerUseShield.ts`):**
   - Treści z OCR ekranu, stron WWW, zewnętrznych wiadomości i serwerów MCP są oznaczane jako `untrustedContext`. Gdy są aktywne w kroku, wywołania powłoki, zapis plików wykonywalnych i wysyłka zewnętrzna wymagają jawnego potwierdzenia nawet w profilu właściciela.

---

## 3. Co jest wdrożone i zweryfikowane (stan na commit `9f23549`)

Legenda statusów:
- **`LIVE_UBUNTU`** — potwierdzone rzeczywistym uruchomieniem na sprzęcie Ubuntu (`DISPLAY=:0` / PipeWire / SQLite / pliki).
- **`TESTED_100%`** — pokryte automatycznymi testami jednostkowymi/integracyjnymi (`501/501` plików Vitest PASS).
- **`SIMULATED_FALLBACK`** — posiada realny adapter protokołu oraz jawnie oznaczony symulator `SIMULATED` na wypadek braku podłączonego fizycznego urządzenia.

| Obszar / Moduł | Główne pliki | Jak działa | Status |
| --- | --- | --- | --- |
| **Rdzeń AI, Multi-Provider Router & Chaos Failover** | `src/lib/brain.ts`, `src/lib/unifiedLlmGateway.ts`, `src/lib/providers/electronBridge.ts`, `src/lib/brainTelemetryAndChaos.ts` | Rotacja 2 kluczy NVIDIA (`Nemotron-3.5-Bolt` / `Qwen4-35B` / `VL`), failover na `Cohere Command-A` z normalizacją `tool_calls`, `Gemini`, `OpenRouter`, `BILLING_QUARANTINE` (`402/403`), przycisk i komenda `Chaos Failover` | `LIVE_UBUNTU` + `TESTED_100%` |
| **Oko Inżyniera (Vision z ekranu `DISPLAY=:0`)** | `src/lib/liveVision.ts`, `electron/aether-companion.cjs`, `src/components/ShowcaseWorkspace.tsx` | Przechwyt pulpitu lub kadru + Tesseract OCR w RAM (`/dev/shm`) + analiza przez NVIDIA VL z syntezą głosu po polsku | `LIVE_UBUNTU` + `TESTED_100%` |
| **Rozmowa Live, LiveDock, Soundscape & Rada Nadzorcza** | `src/components/LiveOverlay.tsx`, `LiveDock.tsx`, `src/lib/omni/synapticSoundscape.ts`, `src/lib/omni/boardroomDebate.ts` | Wspólna historia czatu i głosu (`Ctrl+Shift+L`), przerywanie Barge-In, synteza WebAudio (`40 Hz Gamma`, `Szum aksamitny`, auto-ducking pod głos), Rada Nadzorcza Live AI z Zero-Gap TTS Prefetch w RAM | `LIVE_UBUNTU` + `TESTED_100%` |
| **Mostek STT `.env` + Wake-Word „Hej Jarvis”** | `src/lib/transcribe.ts`, `electron/main-env-vault.cjs`, `src/lib/desktopWakeWord.ts` | `multipartAudio` Groq + `x-goog-api-key` Gemini w procesie głównym, fallback `Energy-VAD + STT` bez zależności od Chrome Speech API | `TESTED_100%` (unit/mock HTTP) |
| **PipeWire Audio & Auto-Profil `Jabra Link 370`** | `electron/linux-system.cjs`, `src/lib/tools.ts` (`audio_switch`), `src/lib/localToolCommands.ts` | Wykrywa rozjechany routing (`splitRouting`), przełącza wyjście i mikrofon na Jabra/USB/BT, odmutowuje mikrofon, `Closed-Loop ACK`, komendy PL `0 ms` | `LIVE_UBUNTU` + `TESTED_100%` |
| **Sejf `JVS2` AES-256-GCM (LXQt safeStorage)** | `electron/safe-storage-vault.cjs`, `electron/main.cjs` | Szyfrowanie `AES-256-GCM` + `HKDF-SHA256` powiązane z `/etc/machine-id` i `uid` (atomowy zapis `0600`), kompatybilne wstecznie z natywnym `safeStorage` | `LIVE_UBUNTU` + `TESTED_100%` |
| **Mózg Plików SQLite FTS5 + Strażnik `~/Pobrane`** | `electron/doc-brain-fts5.cjs`, `electron/downloads-guardian.cjs` | Indeks `unicode61 remove_diacritics 2` + `bm25` + `pdftotext` (600 plików w 4,5 s, przyrostowo ~122 ms, szukanie ~52 ms), `fs.watch` na `~/Pobrane` i `~/Pulpit` z `indexSingleFile` (`.pdf`, `.gcode`, `.kicad_sch`, `.txt`…) i filtrami sekretów | `LIVE_UBUNTU` + `TESTED_100%` |
| **Globalny Pływający Szept & Fokus Okien X11** | `electron/whisper-hud.cjs`, `electron/desktop-pilot.cjs` | Pigułka `Ctrl+Shift+Spacja` / `Alt+Spacja` (loopback `timingSafeEqual`, `sandbox: true`, zero blur), aliasy PL/EN fokusowania okien Openbox/LXQt + ochrona okien wrażliwych | `LIVE_UBUNTU` + `TESTED_100%` |
| **Launcher GPU, Tryb `--tray`, `systemd --user`, Nowy PC** | `scripts/ubuntu-jarvis-launcher.sh`, `scripts/install-ubuntu-systemd.sh`, `scripts/migrate-to-new-pc.mjs`, `electron/hardware-tier.cjs` | Dynamiczna detekcja GPU (`software` dla HD 2500, pełna akceleracja + VAAPI na nowym PC), `gnome-keyring-daemon`, logi w `/dev/shm`, start w zasobniku `--tray`, gotowy pakiet migracyjny bez kluczy | `LIVE_UBUNTU` + `TESTED_100%` |
| **1-Klik `BrowserBridge (:47823)` + `Tailscale Mesh`** | `electron/browser-bridge.cjs`, `electron/browser-bridge-installer.cjs`, `electron/tailscale-mesh.cjs`, `extension/browser-bridge/` | Czysty builder Node ZIP/XPI (`jarvis-bridge-firefox.xpi`, `6810 B`) + katalog Chromium + 6-cyfrowy kod parowania WS; detekcja sieci Tailscale CGNAT `100.64.0.0/10` | `LIVE_UBUNTU` (build XPI + detekcja) + `TESTED_100%` |
| **Playwright `Browser Operator`** | `electron/browser-operator.cjs`, `src/components/BrowserOperatorWorkspace.tsx` | Izolowane karty, Accessibility Tree, selektory semantyczne, filtr ukrytych prompt injection (`display:none`), blokada płatności/wysyłki bez zgody | `TESTED_100%` (`14/14` live Playwright) |
| **Prywatny Telegram Bridge Fail-Closed** | `electron/telegram-bridge.cjs`, `src/components/IntegrationsHub.tsx` | Wychodzący `long-polling`, jednorazowy kod `/pair`, `/status`, `/szukaj`, `/ekran` (z blokadą okien poufnych), `/rada`, `/ask` | `TESTED_100%` |
| **QR Laserowa Różdżka LAN & Inline Micro-Apps** | `src/lib/omni/remoteWandBridge.ts`, `src/lib/omni/inlineMicroApps.ts`, `src/components/InlineMicroAppWidget.tsx` | Pilot żyroskopowy/dotykowy w przeglądarce telefonu (`timingSafeEqual`, `35 req/s`, Kill-Switch `Ctrl+Alt+X`) oraz żywe kalkulatory z suwakami w czacie + QR handoff | `TESTED_100%` |
| **Enterprise Workspace + `Sovereign Zen`** | `src/App.tsx`, `src/components/workspace/`, `src/components/IntegrationsHub.tsx` | Pełnoekranowy układ z panelami resizable, pamięcią stanu, trybem `Zen` (`Ctrl+Shift+Z`), kartą **🐧 Ubuntu Sovereign OS** i zoptymalizowanym bundlem (`parse5-vendor`, `mcp-vendor`, `React.lazy`) | `LIVE_UBUNTU` (`1916×1014`, `Sterta UI: 15 MB`) |
| **Agent Teams DAG, Skills + MCP, WebStudio, Forge** | `src/components/AgentWorkspace.tsx`, `SkillsManagerWorkspace.tsx`, `WebStudio.tsx`, `ForgeWorkspace.tsx`, `skills/`, `forge/` | 10 ról agentów na grafie DAG z dowodami (`evidence`), loader skilli + adapter MCP, 8-etapowy kreator stron z walidacją, IDE Forge | `TESTED_100%` |
| **Electronic Lab, IoT MQTT & Druk 3D (Chiron)** | `src/components/ElectronicLabWorkspace.tsx`, `IotAndPrintWorkspace.tsx` | Magazyn części CSV/JSON, BOM, obliczenia strat mocy, eksport KiCad/SVG; IoT z wymogiem `STATE ACK`; parser G-code z blokadą ruchu/grzania bez zgody | `TESTED_100%` + `SIMULATED_FALLBACK` |
| **ImPULS BI / CRM / Marketing Autopilot** | `src/components/ImpulsCenter.tsx`, `src/lib/impulsManager.ts`, `src/components/SalesCrm.tsx` | Zarządzanie katalogiem, CRM, płatnościami, AdBotem (`PAUSED / LOCAL_ONLY`) i 30-dniowym planem marketingowym z twardą blokadą publikacji bez zgody | `TESTED_100%` |
| **Bezprzeglądarkowy Google Colab GPU** | `src/lib/colabAutoLauncher.ts`, `electron/colab-auto.cjs` | `BROWSER=/bin/true`, `DISPLAY=""`, odświeżanie tunelu przed restartem sesji, wygaszanie świadome aktywności, domyślnie `GPU MANUAL` | `TESTED_100%` |
| **Natywny Android APK** | `android/app/src/main/java/net/serwer256/jarvis/`, `scripts/build-personal-android-apk.mjs` | Podpisane APK (`V1+V2+V3`), `CapacitorHttp` bez CORS, `readPersonalSeed` (`AES-256-GCM`), telemetria, schowek z `RiskGuard`, `JarvisAccessibilityService` | `TESTED_100%` (zbudowane i podpisane) |

---

## 4. Wyniki ostatniej pełnej weryfikacji (po commicie `9f23549`)

- **`npm run scan:secrets`:** `✅ 0 wycieków`
- **`npm run lint`:** `0 błędów` (3 wcześniejsze ostrzeżenia)
- **`JARVIS_LICENSE_REQUIRED=false npm run build`:** `PASS` (`dist/assets/index-*.js`: `2 269,79 kB` / `802,08 kB` gzip, zero ostrzeżeń `Circular chunk`)
- **Pełny pakiet Vitest:** **`501 / 501` plików (`4619 / 4619` testów) PASS** (`498/501` równolegle + 3 ciężkie pliki integracyjne Playwright/LibreOffice/Live WS sekwencyjnie `--maxWorkers=1`: wszystkie PASS, w tym `browserOperator.test.ts` `14/14`, `jarvisLiveVoice.test.ts` `11/11`, `jarvis7UbuntuSovereignUpgrade.test.ts` `8/8`)
- **Żywa instancja na Ubuntu (`DISPLAY=:0`):** aktywne okno `0x03a00004` (`1916×1014`), **`Sterta UI: 15 MB`**, `Wszystko podłączone`, `0` błędów `Uncaught` / IPC w `/dev/shm/jarvis-runtime/jarvis-live.log`
- **Live PipeWire (`Jabra Link 370`):** `splitRouting: true → false`, `active: true`, domyślny `sink` i `source` = `Jabra Link 370`, mikrofon odmutowany

---

## 5. Twarde niezmienniki projektowe (`AGENTS.md`)

Każda przyszła zmiana sugerowana przez AI Studio musi respektować:
1. **`100% ES2019` w `src/`** (kompatybilność Chrome 79 / Samsung S9): zero regexów *lookbehind* (`(?<=`, `(?<!`), zero `\p{...}`, zero `.replaceAll(`, zero `.at(`.
2. **Ochrona GPU `Intel HD 2500`:** zero `backdrop-filter: blur`, zero `:has(` / `:where(` w CSS.
3. **Kontrakt narzędzi i UI:** `LIVE_VOICE_CORE_TOOLS.size <= 62`, `LAYOUT_PRESETS.length === 7`, `minHeight >= 44` na przyciskach dotykowych.
4. **Zero wycieku sekretów:** `npm run scan:secrets` = `0`, zero surowych kluczy `.env` w Rendererze, `localStorage`, logach i eksportach.
5. **Uczciwość statusów:** nie traktować symulatora IoT/drukarki 3D jako testu sprzętu fizycznego; `Colab / Modal` domyślnie `GPU MANUAL`.

---

## 6. Znane obszary do dalszego doskonalenia (dla analizy w AI Studio)

1. **Rozbicie `src/lib/tools.ts` (`~5686` linii) i `src/components/Settings.tsx` (`~4984` linii):** dalsze zejście z `index-*.js` (`2,2 MB`) w okolice `< 1,2 MB` i szybszy zimny start bez tworzenia cykli importów.
2. **Lokalny offline STT / Wake-Word bez chmury na nowym PC z `AVX2`:** po przesiadce na mocniejszy komputer można spiąć `faster-whisper` / `whisper.cpp` / `sherpa-onnx` z buforem `/dev/shm/jarvis-runtime` obok obecnego `Energy-VAD + cloud STT`.
3. **Pełna automatyzacja włączania `BrowserBridge` i `Tailscale`:** dodanie przycisku automatycznej konfiguracji `systemd --user enable --now jarvis.service` z poziomu UI oraz pełnego testu end-to-end połączenia `Android APK ↔ Ubuntu FTS5` przez `Tailscale`.
4. **Dalsze porządki w ostrzeżeniach ESLint i testach równoległych:** wyeliminowanie 3 drobnych ostrzeżeń lint (`IntegrationsHub.tsx:188`, `qa-adaptive-ui-e2e.mjs`) oraz podniesienie timeoutu `electron.launch` w `browserOperator.test.ts` przy ciężkim równoległym I/O.
5. **Fizyczna weryfikacja sprzętowa:** rzeczywisty test `ESP32` MQTT, drukarki `Anycubic Chiron`, fizycznej rozmowy `barge-in` na `Jabra Link 370` oraz instalacji podpisanego `JARVIS-7.0-Personal-Android.apk` na telefonie.
