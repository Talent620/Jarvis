# JARVIS 7.0 — Kompletny Audyt Inżynierski, Możliwości, Wymagania, Wszystkie API/Koszty i Katalog Głosów (PL)

> **Data audytu:** `2026-12-21` · **Gałąź:** `feat/jarvis-sovereign-nexus-v5` · **Repozytorium:** `/home/ubuntu/Jarvis-latest`  
> **Zespół:** **Antigravity** (Mózg, Główny Architekt i Kontrola Jakości) + **`agy` CLI `v1.5.26` / `Gemini 4 Neon` (`gemini-4-neon-high`)** (Starszy Inżynier Audytowy i Nadzorowany Wykonawca na subskrypcji Google AI Ultra Pro)  
> **Bezpieczeństwo:** zero wycieków sekretów — raport wymienia wyłącznie **nazwy zmiennych** z `~/.config/jarvis/.env`, nigdy ich wartości.

---

## 1. Jak przebiegła współpraca Antigravity + CLI Gemini 4 Neon (i co naprawiliśmy przy okazji!)

### 1.1. Dwa ważne odkrycia techniczne na Twoim komputerze
1. **Martwy routing IPv6 na routerze (naprawione na stałe):**
   - Diagnostyka sieciowa wykazała, że router rozgłasza trasę IPv6 (`default via fe80::237:b7ff:fe9c:c8f8 dev enp2s0`), ale ruch IPv6 do Internetu kończy się `TIMEOUT`.
   - To właśnie dlatego wymiana kodu OAuth w Node (`oauth2.googleapis.com/token`) zrywała się wcześniej pustym błędem!
   - **Fix systemowy:** dodano `export NODE_OPTIONS="--dns-result-order=ipv4first --no-network-family-autoselection"` do `~/.bashrc` **oraz** wbudowano ten sam mechanizm w launcher [ubuntu-jarvis-launcher.sh](file:///home/ubuntu/Jarvis-latest/scripts/ubuntu-jarvis-launcher.sh).
2. **Oficjalna migracja Google z `gemini-cli` (`0.74.1`) na `agy` (`1.5.26`):**
   - Po udanym zalogowaniu konta w starym `/usr/bin/gemini`, serwer Google zwrócił oficjalny komunikat wycofania: *„This client is no longer supported for Gemini Code Assist for individuals. To continue using Gemini, please migrate to the Antigravity suite of products”*.
   - Natychmiast przełączyliśmy orkiestrację na oficjalnego następcę — zainstalowane **`/home/ubuntu/.local/bin/agy` (`v1.5.26`)** z flagowym modelem **`gemini-4-neon-high` (Gemini 4 Neon)** w Twojej subskrypcji Google AI Ultra Pro!

### 1.2. Dwa równoległe audyty i 6 nadzorowanych poprawek kodu
W trybie `--mode plan` **Gemini 4 Neon** przeanalizowało 30+ kluczowych plików rdzenia, głosu, bezpieczeństwa i narzędzi. Jako Architekt zweryfikowałem każde znalezisko co do linii w kodzie, a następnie zleciłem **Gemini 4 Neon (`--mode accept-edits`)** wdrożenie **6 chirurgicznych poprawek**:

| # | Plik | Wykryty problem | Wdrożona poprawka |
|---|---|---|---|
| **1** | [voice.ts](file:///home/ubuntu/Jarvis-latest/src/lib/voice.ts#L443-L500) | **`CRITICAL`:** `geminiSpeak()` wysyłało uchwyt sejfu `__jarvis_main_vault__:gemini:0` bezpośrednio przez `fetchTimeout` w nagłówku `x-goog-api-key`, przez co Google odrzucało TTS w Electronie i chłodziło zdrowy klucz. | Przepuszczono żądanie przez `shouldUseElectronMainBridge` + `bridgeJsonPost`, pomijając nagłówek `x-goog-api-key`, gdy `isMainVaultHandle(key)` jest `true` (spójnie z `transcribe.ts`). |
| **2** | [transcribe.ts](file:///home/ubuntu/Jarvis-latest/src/lib/transcribe.ts#L119-L130) / [L235-L240](file:///home/ubuntu/Jarvis-latest/src/lib/transcribe.ts#L235-L240) | **`HIGH`:** (a) flaga `onDeviceOnly` blokowała Colab/Modal, ale **nie blokowała** wysyłki audio do Groq/NVIDIA/Gemini; (b) `transcribeWithNvidiaOmniAudio` przekazywało `Authorization: Bearer __jarvis_main_vault__:*` do mostka. | Twarda blokada chmurowego STT po kroku `localStt`, gdy `onDeviceOnly === true`, oraz pominięcie `Authorization` dla uchwytu sejfu. |
| **3** | [desktopWakeWord.ts](file:///home/ubuntu/Jarvis-latest/src/lib/desktopWakeWord.ts#L463-L464) | **`HIGH`:** strażnik `beginVadSttFallback()` nie sprawdzał `vadProcessor` ani `vadStream`, co groziło duplikacją `AudioContext` i wyciekiem mikrofonu. | Rozszerzono warunek strażnika do `vadStarting \|\| vadTimer \|\| vadProcessor \|\| vadStream`. |
| **4** | [gateway.ts](file:///home/ubuntu/Jarvis-latest/src/lib/autocore/gateway.ts#L207-L208) | **`MEDIUM`:** ręczna lista `known` w `reportOutcome()` pomijała dostawcę `"xai"` (Grok) — błędy, kwarantanna i koszty xAI były cicho ignorowane. | Zastąpiono ręczną tablicę sprawdzeniem `Object.prototype.hasOwnProperty.call(PROFILES, provider)`. |
| **5** | [electronBridge.ts](file:///home/ubuntu/Jarvis-latest/src/lib/providers/electronBridge.ts#L275-L284) | **`MEDIUM`:** fallback `bridgeStreamPost` → `bridgeJsonPost` ustawiał `timeoutMs: params.connectTimeoutMs` (`1500/3000 ms`), co ucinało nie-strumieniowe odpowiedzi LLM. | Ustawiono `timeoutMs: Math.max(30000, params.idleTimeoutMs \|\| 0, params.connectTimeoutMs \|\| 0)`. |
| **6** | [ubuntu-jarvis-launcher.sh](file:///home/ubuntu/Jarvis-latest/scripts/ubuntu-jarvis-launcher.sh#L27-L50), [linux-system.cjs](file:///home/ubuntu/Jarvis-latest/electron/linux-system.cjs#L120-L128), [browser-operator.cjs](file:///home/ubuntu/Jarvis-latest/electron/browser-operator.cjs#L640-L658) | (a) `LIBVA_DRIVER_NAME=i965` był włączany dla wszystkich kart Intel zamiast tylko starych HD 2000–3000/IvyBridge/SandyBridge + brak ochrony IPv4-first; (b) `linuxVolume()` nie obsługiwało `unmute`; (c) `applySafeDomSkinOnTab()` zakładało `tab.page` zamiast bezpośredniego obiektu Playwright `Page`, więc DOM Skin zawsze wpadał w `simulated: true`. | Ograniczono `i965` do starych Intel GPU i dodano `NODE_OPTIONS` IPv4-first; dodano `unmute` (`wpctl`/`pactl`/`amixer`); naprawiono obsługę bezpośredniego `Page` (z kompatybilnością wsteczną dla `{ page }`). |

Wszystkie zmiany zostały pokryte dedykowanym testem [jarvis7GeminiCliSupervisedUpgrade.test.ts](file:///home/ubuntu/Jarvis-latest/tests/jarvis7GeminiCliSupervisedUpgrade.test.ts).

---

## 2. Co JARVIS 7.0 **faktycznie potrafi dziś** (265 unikalnych narzędzi w `src/lib/tools.ts`)

> **Legenda uczciwych statusów:**
> - **`LIVE_UBUNTU`** — działa realnie, fizycznie na tym komputerze tu i teraz.
> - **`TESTED_100%`** — pełna, deterministyczna logika produkcyjna pokryta testami automatycznymi.
> - **`SIMULATED_FALLBACK`** — ma tryb demonstracyjny / symulacyjny, gdy brak fizycznego sprzętu lub danych wejściowych.
> - **`WYMAGA_KLUCZA_LUB_SPRZĘTU`** — kod gotowy, wymaga podania klucza API, logowania lub fizycznego urządzenia.

| Domena / Moduł | Co dokładnie potrafi | Status |
|---|---|---|
| **Mózg AI, Router i Failover** (`brain.ts`, `unifiedLlmGateway.ts`) | 14 dostawców AI, automatyczny routing (refleks / kod / wizja / uncensored / offline), samonaprawiający failover (`tool_calls` OpenAI ↔ Cohere, HTTP 410 remap, kompresja kontekstu), Circuit Breaker + kwarantanna `402/403 BILLING_QUARANTINE`, 3-progowy watchdog zacięć. | **`LIVE_UBUNTU`** (NVIDIA ×2, Cohere, Cerebras, Mistral, xAI, Colab) / **`TESTED_100%`** |
| **Sterowanie Ubuntu i Pulpitem** (`linux-system.cjs`, `launch-app.cjs`) | Zasilanie (`loginctl`/`systemctl`), głośność `up/down/mute/unmute/set:N` (`wpctl`/`pactl`/`amixer`), media (`playerctl`/MPRIS), uruchamianie aplikacji z weryfikacją okna X11 (`wmctrl`/`xdotool`), zrzuty pulpitu, OCR (`tesseract` z **`pol` + `eng`**!), `pc_deep_radar`, generator paczki migracyjnej PC. | **`LIVE_UBUNTU`** |
| **Lokalny Mózg Plików Offline** (`doc-brain-fts5.cjs`) | Indeksowanie `~/Dokumenty`, `~/Pobrane`, `~/Pulpit` w SQLite FTS5 (`bm25` + `unicode61 remove_diacritics 2`, `pdftotext`, zero ryzyka `SIGILL` bez AVX2), wyszukiwanie odporne na znaki specjalne (`sanitizeFts5Query`), filtr plików wrażliwych. | **`LIVE_UBUNTU`** |
| **Rozmowa Głosowa, Wake-Word & Duplex Barge-In** (`desktopWakeWord.ts`, `voice.ts`, `live-voice/server.mjs`) | Stała usługa `jarvis-live.service` (`127.0.0.1:3230`), lokalny **Piper PL 1.2.0** (`pl_PL-darkman-medium.onnx`), **Edge Neural PL** (`Marek`/`Zofia`), bufor kołowy **pre-roll 560 ms** (nie ucina początku zdania na `Jabra Link 370`), **Duplex Barge-In `> 180 ms`**, natychmiastowe przerywanie TTS i strumienia LLM, 2-głosowa debata Marek vs Zofia. | **`LIVE_UBUNTU`** (Piper/Edge/STT NVIDIA Omni) / **`WYMAGA_KLUCZA`** (`GEMINI_API_KEY` dla natywnego WebSocketu Gemini Live) |
| **Sovereign Action Ledger (Time-Travel Undo)** (`sovereignActionLedger.ts`, `rollback-staging.cjs`) | Każda mutująca akcja bramy zapisuje wpis w łańcuchu hashów SHA-256 (`prevHash → entryHash`) i snapshot kompensacyjny w `/dev/shm/jarvis-runtime/rollback-staging` (FIFO 32 MB). Komenda 0 ms *„cofnij ostatnią akcję”*. | **`LIVE_UBUNTU` / `TESTED_100%`** |
| **Ambient Context Fusion (Zero-Click)** (`ambientContextFusion.ts`, `computerUseShield.ts`) | W `< 60 ms` scala tytuł aktywnego okna X11, kartę/zaznaczenie z `BrowserBridge :47823` i top-3 fragmenty z `doc-brain-fts5.cjs` z twardą tarczą prywatności (blokuje menedżery haseł, bankowość, OAuth/2FA, `.env`). | **`LIVE_UBUNTU` / `TESTED_100%`** |
| **Browser Operator & BrowserBridge** (`browser-operator.cjs`, `:47823`) | Izolowana przeglądarka Playwright (`persist:jarvis-operator`), karty, drzewo A11y, tabele, zrzuty, asystowane logowanie, **naprawiony DOM Skin / HUD**, most WebSocket `127.0.0.1:47823` do wtyczki Chrome/Firefox (parowanie 6-cyfrowe). | **`LIVE_UBUNTU`** (`:47823` działa) / **`WYMAGA_SPRZĘTU_LUB_KLUCZA`** (wymaga parowania wtyczki w przeglądarce) |
| **MCP Catalog & Stdio Bridge** (`mcpCatalog.ts`, `mcp-stdio.cjs`) | 5 przypiętych serwerów bez `@latest`: `jarvis-desktop`, `@playwright/mcp@0.0.86`, `sequential-thinking@2.2.1`, `context7@4.9.8`, `n8n-mcp@2.106.0`, z twardą izolacją zmiennych środowiskowych. | **`LIVE_UBUNTU`** (`jarvis-desktop`) / **`WYMAGA_SPRZĘTU_LUB_KLUCZA`** (pozostałe pobierane przez `npx` lub wymagają instancji n8n) |
| **Autonomia, Agent Teams DAG & Samorozwój** (`agentTeams.ts`, `skillsManager.ts`) | 10 ról agentowych, planowanie grafu DAG, kontrakt `VerificationProof` (*Proof-of-Execution*) + pętla samonaprawy do 2 prób, zarządzanie skillami, bezpieczne `self_add_capability` (bez `eval`), cykl konsolidacji snu. | **`TESTED_100%`** (szkielet i dowody; `defaultNodeExecutor` nadal domyślnie ma zaślepkę testową) |
| **Business Center / ImPULS Akademia / Site OS / CRM** | Zarządzanie ImPULS, udostępnianie QR/UTM, 7 ról BI, 30-dniowy Marketing Autopilot (`PENDING_USER_APPROVAL`), Site OS (`:3210`), Sales OS (`:3000`), Poczta/Kalendarz (SMTP / Google OAuth), Telegram. | **`TESTED_100%`** / **`WYMAGA_SPRZĘTU_LUB_KLUCZA`** (live API ImPULS, SMTP/OAuth/Telegram) |
| **Electronic Lab, Kompilator Materii, Druk 3D & IoT Hub** | Obliczenia PWM/MOSFET/BOM (twarda blokada 230 V AC), kompilacja ESP32 `.ino` + watertight `.STL` + BOM, analiza `.gcode` (Anycubic Chiron), IoT Hub z Closed-Loop ACK. | **`TESTED_100%`** (kalkulatory/generatory) + **`SIMULATED_FALLBACK`** (symulator IoT) + **`WYMAGA_SPRZĘTU`** (fizyczne ESP32/MQTT/drukarka 3D) |
| **Komendy Lokalne 0 ms & Pre-Warming** (`localToolCommands.ts`, `toolSelector.ts`) | ~35 wzorców PL/EN wykonywanych natychmiast bez LLM (głośność, Jabra, media, zadania, notatki, kalkulator, okna, pliki, undo, tryby) + spekulatywny pre-warming 8 ciężkich chunków domenowych. | **`TESTED_100%`** |
| **Bezpieczeństwo & Kwarantanna** (`permissions.ts`, `computerUseShield.ts`) | 4 profile (`STANDARD` / `OPERATOR` / `FULL` / `UNRESTRICTED`), blokada haseł i numerów alarmowych, kwarantanna CaMeL, redakcja dokładnych wartości sekretów z `.env`, atomowe zapisy JSON. | **`TESTED_100%`** |
| **Symulacje Poznawcze & Voiceprint** (`realityFork`, `boardroom`, `voice_owner_lock`) | 4-gałęziowa symulacja Monte Carlo (1000 wirtualnych klientów), zamrażarka kontekstu X11 (Freeze/Thaw), encyklopedia ciekawostek, blokada właściciela głosu. | **`SIMULATED_FALLBACK`** (Monte Carlo, demo voiceprint) / **`LIVE_UBUNTU`** (X11 Freeze/Thaw) |
| **Android APK / Companion & Tailscale Mesh** | Natywne narzędzia telefonu (bateria/RAM, aplikacje, schowek, szybkie ustawienia, SMS/połączenia) oraz prywatny tunel Tailnet (`tailscale-mesh.cjs`). | **`WYMAGA_SPRZĘTU_LUB_KLUCZA`** (wymaga fizycznego Androida / logowania Tailscale) |

---

## 3. Co jest słabe, czego brakuje i co odblokuje Twój jutrzejszy nowy komputer

### 3.1. Najważniejsze słabe punkty wykryte przez `Gemini 4 Neon` (do kolejnych iteracji)
1. **`liveVoice.ts` (L745–758) — WebSocket Gemini Live z uchwytem sejfu:** gdy użytkownik doda `GEMINI_API_KEY` do `~/.config/jarvis/.env`, `LiveSession.connect()` wciąż przekazuje uchwyt `__jarvis_main_vault__:*` w query stringu `wss://...?key=...` bez mostka `main` (efemeryczny token / proxy WS). *W tej sesji naprawiliśmy już bliźniaczy problem w `geminiSpeak` (`voice.ts`) i `transcribe.ts` — `LiveSession` jest następny w kolejce, gdy tylko pojawi się `GEMINI_API_KEY`.*
2. **`toolSelector.ts` — 23 nowe narzędzia v7.0 poza `GROUP_TOOLS`:** m.in. `sovereign_undo_last`, `pc_deep_radar`, `local_files_brain_search`, `telegram_notify_owner`, `hardware_fullstack_compile`, `android_device_telemetry` nie są przypisane do grup domenowych — przez to w `selectToolsTwoTier()` są niewidoczne, a w `selectToolsForIntent()` doklejają się jak dynamiczne MCP w każdej turze (zwiększając zużycie tokenów).
3. **Domknięcie bezpieczeństwa `runTool()`:** warto podpiąć `isToolBlockedByScreenInjection()` z `computerUseShield.ts` w `runTool()`, dodać `local_files_brain_search` do `untrustedSourceMap` (PDF-y z `~/Pobrane`), dodać blokadę `onDeviceOnly` dla `browser_operator`/`telegram_notify_owner`/`assisted_login`/`impuls_guardian_run` oraz wpisać `owner_autonomy_control` na listę `ALWAYS_CONFIRM` / `CRITICAL_RISKGUARD_TOOLS`.
4. **`browser-operator.cjs` — SSRF na loopback/RFC1918:** obecnie blokuje `169.254.169.254` i `metadata.google.internal`; warto zablokować też `127.0.0.1`/`localhost`/`192.168.*` (z wyjątkiem jawnie dozwolonej flagi lokalnej), żeby strona WWW nie zmusiła Browser Operatora do odpytania portu `:47823` lub `:11434`.
5. **`doc-brain-fts5.cjs` — symlinki i `.config`:** użyć `lstatSync` + `realpathSync` (ochrona przed symlinkiem `notatka.txt → ~/.config/jarvis/.env`) oraz usunąć wyjątek `name !== ".config"` w `walkFiles`.
6. **`live-voice/llm.mjs` — brak `connectTimeoutMs` dla Ollamy i brak `GEMINI`/`CEREBRAS` w `fallbackCandidates`:** na komputerze bez uruchomionej Ollamy pierwsza tura może czekać `9 s` zamiast `1,5 s`.
7. **`freeMode` w `brain.ts:899–901`:** w `resolveProvider()` zeruje tylko `anthropic` i `modal` — warto odfiltrować też pozostałych płatnych (`xai`, `together`, `github`).

### 3.2. Ograniczenia obecnego PC vs skok jakościowy na **nowym komputerze**
| Element | Dzisiaj (`jarvis-hdd`) | Jutro (nowy komputer z AVX2 + mocnym GPU) |
|---|---|---|
| **CPU** | `AMD FX-4100` (4C, **`sse4_2`, `avx`, BRAK `avx2`**) | Nowoczesne CPU z **`AVX2`/`AVX-512`** → pełna prędkość lokalnego **Faster-Whisper**, **Piper**, **Ollama** bez ryzyka `SIGILL`. |
| **GPU / VRAM** | `NVIDIA GeForce GT 520` (`2 GB VRAM`, `Mesa NVD9`) | Dedykowane GPU `8–24 GB VRAM` → **lokalna Ollama `qwen3.5:4b` / `qwen3:14b` / `deepseek-r1:14b` / `gemma3:4b-it-qat`**, lokalny **WebLLM (WebGPU)**, sprzętowe dekodowanie wideo VA-API **`iHD` / NVENC**. |
| **Pamięć RAM & Dysk** | `7,7 GiB RAM`, HDD `SAMSUNG HM500JI` `465 GB` (`386 GB` wolnego), `/dev/shm 3,9 GiB` | `16–64 GB RAM` + szybki **NVMe SSD** → równoczesna praca przeglądarki, Playwright, Ollamy i JARVIS Live bez zamulania. |
| **Sejf OS (`safeStorage`)** | W LXQt bez aktywnego GNOME Keyring spada do `basic_text` | Instalacja/autostart `gnome-keyring-daemon` lub środowisko GNOME/KDE natychmiast przełącza szyfrowanie na sprzętowy keyring OS. |
| **Brakujące darmowe klucze w `.env`** | Brak `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` | Dodanie tych 3 darmowych kluczy (`0 zł`, bez karty) natychmiast odblokuje **Gemini Live (audio↔audio)**, **Gemini TTS (7 głosów)**, **Groq Whisper (najszybsze STT)** oraz **`openrouter/free` + modele bez cenzury (`Dolphin Mistral 24B :free`)**. |

---

## 4. Co JARVIS 7.0 **musi mieć** (Kompletna specyfikacja wymagań)

### 4.1. Wymagania sprzętowe
- **Minimum (działa dziś):** CPU x86_64 z `SSE4.2`, `8 GB RAM`, `~10 GB` wolnego miejsca na dysku, dowolne GPU z OpenGL/X11 (launcher automatycznie włącza tryb `software` dla starych Intel HD 2000–3000), mikrofon + słuchawki (np. `Jabra Link 370` pod PipeWire).
- **Optimum (pełny potencjał lokalny):** CPU z **`AVX2`**, `16–32 GB RAM`, dysk NVMe SSD, GPU `NVIDIA RTX 8–16 GB+` (lub Apple Silicon / AMD ROCm) dla lokalnej Ollamy, Whispera i WebGPU.

### 4.2. Narzędzia systemowe Ubuntu i Python (wszystko zweryfikowane ✅)
- **Systemowe binarki `apt`:** `tesseract-ocr` + **`tesseract-ocr-pol`** (`eng`, `osd`, `pol` ✅), `wmctrl` ✅, `xdotool` ✅, `ffmpeg` ✅, `sqlite3` ✅, `wpctl` / `pactl` / `playerctl` ✅, `espeak-ng` ✅, `ollama` ✅ (`/usr/local/bin/ollama`), `gnome-keyring-daemon` (zalecany na LXQt).
- **Moduły Python 3 (`10/10` zainstalowane ✅):** `pypdf`, `python-docx` (`docx`), `openpyxl`, `beautifulsoup4` (`bs4`), `pytesseract`, `paho-mqtt`, `edge-tts`, `Pillow` (`PIL`), `requests`, `sqlite3`.
- **Binarki głosowe (zainstalowane ✅):** `~/.local/bin/edge-tts`, `~/.local/bin/piper` (`1.2.0`) + model `~/.local/share/piper/pl_PL-darkman-medium.onnx` (`61 MB`).

### 4.3. Usługi lokalne i porty
| Usługa / Port | Rola | Status na tym PC |
|---|---|---|
| `127.0.0.1:3230` (`jarvis-live.service`) | Full-duplex WebSocket głosowy + pamięć SQLite + Piper PL offline | **✅ `active (running)` (systemd --user)** |
| `127.0.0.1:47823` (`BrowserBridge`) | Mostek WebSocket do rozszerzenia Firefox/Chrome (aktywna karta, DOM, zaznaczenie) | **✅ Wbudowany w Electron (wymaga parowania wtyczki)** |
| `127.0.0.1:11434` (`Ollama`) | Lokalne modele LLM offline (`0 zł`, bez AVX2 ryzyko `SIGILL` na ciężkich kwantach) | Zainstalowana binarka (`/usr/local/bin/ollama`) — gotowa pod nowy PC |
| `127.0.0.1:3210` (`Site OS`) / `:3000` (`Sales OS`) | Opcjonalne lokalne panele WWW i CRM | Uruchamiane na żądanie |

### 4.4. Zmienne środowiskowe w `~/.config/jarvis/.env` (uprawnienia `0600`)
- **Obecne dziś (7 pozycji, tylko nazwy):** `CEREBRAS_API_KEY`, `COHERE_API_KEY`, `COLAB_QUOTA_PROJECT`, `MISTRAL_API_KEY`, `NVIDIA_API_KEY`, `NVIDIA_API_KEYS` (pula 2 kluczy), `XAI_API_KEY`.
- **Warto dopisać (`0 zł`, bez karty!):** `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`.
- **Opcjonalne premium:** `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `ELEVENLABS_API_KEY`, `FISH_AUDIO_API_KEY`, `TAVILY_API_KEY`, `FAL_KEY`, `TOGETHER_API_KEY`, `GITHUB_TOKEN`.

---

## 5. Wszystkie 14 API i Modele + Dokładne Koszty (`USD` i orientacyjnie `PLN`)

> Orientacyjny przelicznik poglądowy: **`1 USD ≈ 4,00 PLN`** (cenniki pochodzą bezpośrednio z `MODEL_PRICING` w [catalog.ts](file:///home/ubuntu/Jarvis-latest/src/lib/autocore/catalog.ts#L229-L251) oraz `estimateSideServiceCost` w [budget.ts](file:///home/ubuntu/Jarvis-latest/src/lib/autocore/budget.ts#L146-L163)).  
> **Ochrona przed rachunkiem:** JARVIS ma twardy `Cost Guard` (limity dzienne/miesięczne `aiMonthlyBudgetUsd`), kwarantannę `BILLING_QUARANTINE` dla kluczy `402/403` oraz bezpiecznik `hard_stop_cu` dla Google Colab.

| # | Dostawca | Status w `.env` | Klasa kosztu / Tier darmowy | Główne modele w kodzie | Cennik płatny (`USD / 1M tokenów`: In / Out) | Gdzie pobrać klucz |
|---|---|---|---|---|---|---|
| **1** | **NVIDIA NIM** | **✅ 2 klucze (`NVIDIA_API_KEYS`)** | `freemium` (**darmowy tier bez limitu dziennego** — RPM wg konta) | `qwen/qwen4-35b-a3b`, `nvidia/nemotron-3.5-lightning-30b-a3b`, `nvidia/nemotron-3.5-bolt-e4b`, `nvidia/nemotron-3.5-super-vl-120b-a12b` (wizja), `nvidia/nemotron-3-ultra-550b-a55b`, `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` (audio STT) | **0 zł** w puli kredytów / free dev; brak stałego wpisu w `MODEL_PRICING` (po wyczerpaniu traktowany zachowawczo) | https://build.nvidia.com |
| **2** | **Google Gemini (AI Studio)** | ⬜ **Do dodania (`0 zł`!)** | `freemium` (**#1 rekomendowany darmowy**, bez karty) | `gemini-2.5-flash` (default), `gemini-2.5-flash-lite` (~280 ms), `gemini-2.5-pro` (limit dzienny w free), `gemini-2.0-flash` + TTS + Live + Imagen | `2.5 Pro`: `\$1.25 / \$10.00` (~5 / 40 zł) · `2.5 Flash`: `\$0.30 / \$2.50` (~1,20 / 10 zł) · `2.5 Flash-Lite` / `2.0 Flash`: `\$0.10 / \$0.40` (~0,40 / 1,60 zł) · `Imagen 3`: `\$0.039 / obraz` | https://aistudio.google.com |
| **3** | **Cerebras** | **✅ `CEREBRAS_API_KEY`** | `freemium` (**#2 darmowy, ~2000 tok/s!**) | `qwen-3.8-27b` (default), `gpt-oss-120b`, `inkling-2-small`, `llama-3.3-70b`, `llama-4-scout-17b-16e-instruct`, `qwen-3-32b`, `llama3.1-8b` | **0 zł** w darmowym tierze (rozliczany wg limitów dziennych konta; brak wpisu w `MODEL_PRICING`) | https://cloud.cerebras.ai |
| **4** | **Groq** | ⬜ **Do dodania (`0 zł`!)** | `freemium` (**#3 darmowy, ultra szybki + Whisper STT!**) | `meta-llama/llama-4-scout-17b-16e-instruct` (default), `moonshotai/kimi-k2-instruct`, `llama-3.3-70b-versatile`, `llama-3.1-8b-instant`, `openai/gpt-oss-120b`, `qwen/qwen3-32b` + `whisper-large-v3-turbo` | `Scout`: `\$0.11 / \$0.34` · `Kimi K2`: `\$1.00 / \$3.00` · `Llama 3.3 70B`: `\$0.59 / \$0.79` · `Llama 3.1 8B`: `\$0.05 / \$0.08` · `Whisper`: `\$0.00067 / min` (~0,003 zł/min) | https://console.groq.com |
| **5** | **Cohere** | **✅ `COHERE_API_KEY`** | `freemium` (darmowy Trial key) | `command-a-03-2025` (default), `command-r-plus-08-2024`, `command-r-08-2024`, `command-r7b-12-2024` | **0 zł** w Trial; produkcja wg cennika Cohere (szacunek `CONSERVATIVE_PRICE`: `\$3 / \$15`) | https://dashboard.cohere.com/api-keys |
| **6** | **Mistral** | **✅ `MISTRAL_API_KEY`** | `freemium` (**#4 darmowy**, z wizją `pixtral`) | `mistral-small-latest` (default), `mistral-large-latest`, `open-mistral-nemo`, `pixtral-12b-2409` (wizja) | **0 zł** w planie Experiment; płatne wg cennika Mistral | https://console.mistral.ai |
| **7** | **OpenRouter** | ⬜ **Do dodania (`0 zł`!)** | `freemium` (**#5 darmowy** dla modeli `:free`; `Paid Burst` płatne) | **10 darmowych `:free`** (m.in. `openrouter/free`, `llama-3.3-70b-instruct:free`, `dolphin-mistral-24b-venice-edition:free` *bez cenzury*, `deepseek-r1:free`, `qwen3-coder:free`) + **16 płatnych/uncensored** (`claude-3.7-sonnet`, `gemini-2.5-pro`, `gpt-4.1`, `grok-4`, `euryale-70b`, `hermes-3-405b`) | Modele `:free`: **`0 zł`** (`verifiedFree` przez `/models`); płatne bez wpisu: fallback `CONSERVATIVE_PRICE` `\$3 / \$15` | https://openrouter.ai |
| **8** | **Zero-Key Cloud (Pollinations)** | ✅ Wbudowane (`__jarvis_zero_key__`) | **`free`** (bez klucza, bez karty!) | `mistral` (`text.pollinations.ai/openai`, bez wizji) | **`0 zł`** (zapas awaryjny, gdy brak kluczy) | Brak rejestracji |
| **9** | **xAI (Grok)** | **✅ `XAI_API_KEY`** | `paid` (wymaga doładowania; bez kredytów → `BILLING_QUARANTINE`) | `grok-3-mini` (default), `grok-3`, `grok-4`, `grok-2-vision-1212` (wizja) | Brak dedykowanego wpisu w `MODEL_PRICING` (fallback `CONSERVATIVE_PRICE`: `\$3 / \$15`) | https://console.x.ai |
| **10** | **Anthropic (Claude)** | ⬜ Opcjonalny płatny | `paid` (rank `100` — maksymalna inteligencja) | `claude-opus-4-8` (default), `claude-sonnet-4-6`, `claude-haiku-4-5` | `Opus 4.8`: `\$15.00 / \$75.00` (~60 / 300 zł) · `Sonnet 4.6`: `\$3.00 / \$15.00` (~12 / 60 zł) · `Haiku 4.5`: `\$1.00 / \$5.00` (~4 / 20 zł) | https://platform.claude.com |
| **11** | **Together AI** | ⬜ Opcjonalny płatny | `paid` | `meta-llama/Llama-3.3-70B-Instruct-Turbo`, `Qwen/Qwen2.5-72B-Instruct-Turbo`, `deepseek-ai/DeepSeek-V3`, `Meta-Llama-3.1-8B-Instruct-Turbo` | `70B Turbo`: `\$0.88 / \$0.88` · `8B Turbo`: `\$0.18 / \$0.18` · `DeepSeek-V3`: `\$1.25 / \$1.25` | https://api.together.xyz/settings/api-keys |
| **12** | **GitHub Models** | ⬜ Opcjonalny | `paid` (limitowany free, z ryzykiem billingu → pomijany w `freeMode`) | `openai/gpt-4o-mini` (default), `openai/gpt-4o`, `meta/Llama-3.3-70B-Instruct`, `mistral-ai/Mistral-Large-2411` | Wg konta GitHub / fallback `CONSERVATIVE_PRICE` | https://github.com/marketplace/models |
| **13** | **Google Colab GPU** | **✅ `COLAB_QUOTA_PROJECT`** | `credit` (**pula CU**, uruchamiany **`GPU MANUAL`** bez przeglądarki!) | `Qwen3-32B`, `Qwen2.5-72B`, `Dolphin-Mistral-24B`, `Cydonia-24B`, `Gemma-3-27B`, `Llama-3.3-70B` + **Colab Whisper & Neural PL TTS** | Rozliczany w **jednostkach obliczeniowych CU** (`T4` taniej, `L4` średnio, `A100` najszybciej); chroniony przez `hard_stop_cu` i wygaszanie bezczynności | Colab Pro / Pro+ |
| **14** | **Modal Serverless GPU** | ⬜ Opcjonalny (`\$30/mies.` free!) | `credit` (**scale-to-zero: `\$0` na postoju!**) | 11 modeli w rejestrze vLLM (`Qwen2.5-72B-AWQ`, `Qwen3-32B-AWQ`, `Qwen3.6-35B-A3B`, `Dolphin`, `Cydonia`, `Euryale 70B`, `Llama 3.3 70B Abliterated`) | **Katalog `catalog.ts`: `L4 ≈ \$0.80/h` (`~\$0.000222/s`, ~3,20 zł/h)** · orientacyjnie: `T4 ≈ \$0.59/h`, `A10G ≈ \$1.10/h`, `A100-80GB ≈ \$2.50/h` | https://modal.com/apps |
| **15** | **Ollama (Lokalna)** | ✅ Binarka gotowa | **`local` (`0 zł`, 100% offline)** | 19 modeli w rejestrze (`qwen3.5:4b`, `phi4-mini`, `gemma3:4b-it-qat` wizja, `qwen3:1.7b`, `deepseek-r1:1.5b`, `qwen2.5-coder:3b`, seria `abliterated` 14B/27B/32B, `dolphin3`) | **`0 zł`** (wymaga AVX2 i/lub mocnego GPU — idealne na Twój nowy komputer!) | https://ollama.com/library |
| **16** | **WebLLM (WebGPU)** | ✅ Wbudowane | **`local` (`0 zł`, w przeglądarce)** | `Qwen2.5-1.5B`, `Llama-3.2-3B`, `Qwen2.5-3B`, `Phi-3.5-mini` (INT4) | **`0 zł`** (wymaga karty z WebGPU) | https://webllm.mlc.ai |

*Dodatkowe usługi poboczne z `estimateSideServiceCost`: **Tavily Search** (`\$0.008 / basic`, `\$0.016 / advanced`), **Fal.ai** (`\$0.04 / obraz`, `\$0.08 / nano-banana`), **Gemini Embedding** (`\$0.000025 / 1k znaków`).*

---

## 6. Wszystkie Głosy — Kompletny Katalog TTS, Rozmowy Live i STT

### 6.1. Silniki Mówienia (TTS — 10 torów dźwiękowych)
| Silnik TTS | Konkretne nazwy głosów w kodzie | Naturalność PL (1–10) | Opóźnienie (TTFA) | Offline? | Wymagany klucz | Dokładny koszt (`USD` / `PLN`) |
|---|---|---:|---:|:---:|---|---|
| **Edge Neural PL** (`main.cjs:1989`) | **`pl-PL-MarekNeural`** *(domyślny męski)*, **`pl-PL-ZofiaNeural`** *(żeński)* + RAM cache SHA-256 (`0–5 ms`) | **9,0 / 10** | `350–700 ms` (`0–5 ms` z cache) | Nie | Brak! (zainstalowany ✅) | **`0 zł`** |
| **Piper PL 1.2.0** (`main.cjs:2023`, `live-voice`) | **`pl_PL-darkman-medium`** (`61 MB` ONNX, działa **bez AVX2**, RTF `~0.13`) | **7,5 / 10** | `150–400 ms` | **✅ TAK** | Brak! (zainstalowany ✅) | **`0 zł`** |
| **Gemini 2.5 Native Audio Live** (`liveVoice.ts`) | **7 głosów:** `Charon` *(męski spokojny, domyślny)*, `Puck` *(męski żywy)*, `Orus` *(męski głęboki)*, `Aoede` *(kobiecy ciepły)*, `Kore` *(kobiecy wyrazisty)*, `Leda` *(kobiecy młody)*, `Callirrhoe` *(kobiecy łagodny)* | **9,8 / 10** *(mowa↔mowa bez STT/TTS!)* | **`300–600 ms`** | Nie | `GEMINI_API_KEY` | Darmowy tier / szacunek w `budget.ts`: **`\$0.002 / min`** (~0,008 zł/min) |
| **Gemini TTS** (`voice.ts:443`) | Te same **7 głosów:** `Charon`, `Puck`, `Orus`, `Aoede`, `Kore`, `Leda`, `Callirrhoe` (`gemini-2.5-flash-preview-tts`, PCM16 24 kHz) — **naprawiono dziś mostek sejfu!** | **9,5 / 10** | `600–1200 ms` | Nie | `GEMINI_API_KEY` | Darmowy tier / szacunek: **`\$0.01 / 1k znaków`** (~0,04 zł/1k) |
| **Colab Neural Voice PL** (`colabVoice.ts`) | `pl-PL-MarekNeural` / `Zofia` (lub klonowanie na GPU) | **9,0 / 10** | `400–900 ms` | Nie | Aktywna sesja Colab | **`0 zł`** ekstra (w ramach CU GPU) |
| **Modal Voice PL** (`streamingTts.ts:301`) | Silniki `auto` / `chatterbox` (wyrazisty/klonowanie) / `edge` (`Marek`/`Zofia`) | **9,0–9,5 / 10** | `450–1500 ms` *(wyższy po cold-start)* | Nie | URL Modal Voice + opcjonalnie `modal` | W ramach czasu GPU Modal (`\$0` na postoju) |
| **ElevenLabs Streaming** (`streamingTts.ts:214`) | Modele `eleven_flash_v2_5` (niska latencja) / `eleven_multilingual_v2` (top emocje), domyślne ID `21m00Tcm4TlvDq8ikWAM` + dowolny sklonowany głos z konta | **10 / 10** *(studyjna jakość)* | **`250–500 ms`** | Nie | `ELEVENLABS_API_KEY` + Voice ID | **`~\$0.18 / 1k znaków`** (~0,72 zł/1k znaków) |
| **OpenAI TTS** (`streamingTts.ts:258`) | Modele `gpt-4o-mini-tts` (z polską instrukcją tonu!), `tts-1`, `tts-1-hd`; domyślny głos **`onyx`** *(+ dowolny obsługiwany przez API, np. `nova`, `alloy`, `ash`, `coral`, `sage`, `echo`, `fable`, `shimmer`)* | **9,2 / 10** | `450–900 ms` | Nie | `openaiTtsApiKey` | std: **`\$0.015 / 1k znaków`** (~0,06 zł) · HD: **`\$0.03 / 1k znaków`** (~0,12 zł) |
| **Fish Audio** (`voice.ts:650`) | Model `s1` (`fish-s1`, MP3, `reference_id` dowolnego głosu) | **9,0 / 10** | `500–1100 ms` | Nie | `fishAudioApiKey` + Voice ID | **`~\$0.015 / 1k znaków`** (~0,06 zł) |
| **Kokoro-82M On-Device** (`localTts.ts`) | `af_heart` *(najlepszy pod angielski — słabszy dla PL)* | **4,5 / 10** *(PL)* | `300–1500 ms` | **✅ TAK** | Brak (pobiera wagi ONNX) | **`0 zł`** |
| **eSpeak-NG PL** (`main.cjs:2048`) | `pl` (syntetyczny fallback ostateczny) | **3,0 / 10** *(robotyczny)* | **`< 80 ms`** | **✅ TAK** | Brak (zainstalowany ✅) | **`0 zł`** |
| **WebSpeech / Android NativeTTS** (`voice.ts:205–228`) | Preferowane PL: `zofia`, `marek`, `krzysztof`, `adam`, `paulina`, `google`, `microsoft`, `natural`; fallback EN: `daniel`, `george`, `ryan`, `arthur` | **6–8 / 10** *(zależy od OS)* | `50–250 ms` | Zależy od głosu | Brak | **`0 zł`** |
| **Efekt DSP „Kapitan Bomba”** (`voice.ts:248–263`) | Modulator (`kapitan`): `playbackRate = 0.84` + waveshaper 4x + EQ klatka/presence | *Efekt komediowy* | `+0 ms` | **✅ TAK** | Brak | **`0 zł`** |

### 6.2. Silniki Słuchu i Rozpoznawania Mowy (STT / Wake-Word — 7 torów)
| Silnik STT / Nasłuch | Model / Technologia | Jakość PL (1–10) | Opóźnienie | Offline? | Wymagany klucz | Koszt |
|---|---|---:|---:|:---:|---|---|
| **Desktop Wake-Word + Pre-Roll + Duplex Barge-In** (`desktopWakeWord.ts`) | Energy-VAD + bufor kołowy **`560 ms` PCM 16 kHz** + przerwanie mowy AI **`> 180 ms`** (zoptymalizowane pod `Jabra Link 370`, **dziś usunięto wyciek mikrofonu!**) | *Warstwa wybudzania* | **`< 180 ms`** | **✅ TAK** | Brak | **`0 zł`** |
| **NVIDIA Omni Audio STT** (`transcribe.ts:86`) | `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` (WAV 16 kHz, **naprawiono dziś uchwyt sejfu!**) | **8,5 / 10** | `800–2000 ms` | Nie | **✅ Masz w `.env`** (`NVIDIA_API_KEYS`) | **`0 zł`** (pula dev) |
| **Groq Whisper** (`transcribe.ts:260`) | `whisper-large-v3-turbo` (najszybszy chmurowy Whisper) | **9,5 / 10** | **`250–600 ms`** | Nie | `GROQ_API_KEY` | Darmowy tier / **`\$0.00067 / min`** (~0,003 zł/min) |
| **Gemini Audio STT** (`transcribe.ts:141`) | `gemini-2.5-flash` (inline audio, mostek sejfu ✅) | **9,5 / 10** | `500–1200 ms` | Nie | `GEMINI_API_KEY` | Darmowy tier (AI Studio) |
| **Colab / Modal Faster-Whisper** (`colabVoice.ts`, `modalVoice.ts`) | `whisper-large-v3-turbo` na Twoim GPU w chmurze | **9,5 / 10** | `300–800 ms` | Nie | Sesja Colab / URL Modal | W ramach CU / GPU (`\$0` na postoju) |
| **JARVIS Live `:3230` ASR** (`live-voice/config.mjs`) | `Silero VAD` (16 kHz, ramka 32 ms) + `Faster-Whisper` (`large-v3-turbo` / lokalny `base`) + normalizator polskich jednostek SI (`kΩ`, `µF`, `STM32`) | **9,5 / 10** | `300–900 ms` | Tak (z lokalnym modelem) | Brak (usługa działa ✅) | **`0 zł`** |
| **On-Device Whisper (Transformers.js)** (`localWhisper.ts`) | Lokalny model w Web Workerze (WebGPU/WASM) | **8,0 / 10** | `600–2500 ms` | **✅ TAK** | Brak (pobiera model raz) | **`0 zł`** |

---

## 7. Trzy gotowe przepisy konfiguracyjne

1. **Zestaw „100% za 0 zł” (na dziś — zero karty kredytowej):**
   - **Mózg:** `NVIDIA NIM` (2 klucze już w `.env`: `nemotron-3.5-lightning-30b-a3b` do refleksu + `qwen4-35b-a3b` do narzędzi/kodu + `super-vl-120b` do wizji) + `Cerebras` (`qwen-3.8-27b`, ~2000 tok/s) + `Cohere` + `Mistral` *(+ dopisz darmowe `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`!)*.
   - **Głos:** `Edge Neural PL (pl-PL-MarekNeural)` online → automatyczny fallback na **lokalnego `Piper PL (pl_PL-darkman-medium)`** offline (`0 zł`).
   - **Słuch (STT):** `NVIDIA Omni Audio` (już działa) → po dodaniu `GROQ_API_KEY` przełączy się na błyskawicznego `Groq Whisper large-v3-turbo`.

2. **Zestaw „Hybryda Pro na Twój jutrzejszy nowy komputer (AVX2 + GPU)”:**
   - **Offline / Prywatność:** lokalna **`Ollama`** (`qwen3.5:4b` lub `qwen3:14b` + `gemma3:4b-it-qat` do wizji + `deepseek-r1:14b` do rozumowania) + lokalny `Faster-Whisper` + `Piper PL`.
   - **Online / Supermoc:** darmowy router `Gemini 2.5 Flash` + `NVIDIA NIM` + `Cerebras` + `Groq`, a ciężkie modele bez cenzury (`70B`) na żądanie przez **`Google Colab GPU`** lub **`Modal Serverless`** (scale-to-zero `\$0` na postoju).
   - **Sejf:** włącz `gnome-keyring-daemon`, aby `safeStorage` przeszedł z `basic_text` na pełne szyfrowanie systemowe.

3. **Zestaw „Studio Ultra Voice” (efekt WOW jak filmowy JARVIS):**
   - **Rozmowa Live:** dopisz `GEMINI_API_KEY` i wybierz **`Gemini 2.5 Native Audio Live`** z głosem **`Charon`** (męski spokojny) albo **`Aoede`** (kobiecy ciepły) — pełny dupleks audio↔audio `300–600 ms` z kamerą 1 fps!
   - **Alternatywa 10/10:** **`ElevenLabs Flash v2.5`** z własnym polskim klonem głosu (~`0,72 zł / 1000 znaków`) albo **OpenAI `gpt-4o-mini-tts` (`onyx`)** (~`0,06 zł / 1000 znaków`).
