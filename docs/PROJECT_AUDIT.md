# PROJECT AUDIT — JARVIS v2.0 (Universal Master Engineer Deep Audit & Engineering Report)

Data wykonania: `2026-11-28`  
Gałąź: `feat/jarvis-forge-evolution` (punkty odniesienia: start audytu `1121ca1`, gałąź `main` nienaruszona na `8bc8e03`)  
Tryb pracy: `Principal Engineer · Software Architect · Security Engineer · QA Lead · UX/Accessibility & Performance Engineer`

---

## 1. Autonomiczne Poznanie Projektu i Architektury

### 1.1 Przeznaczenie i grupy użytkowników
**JARVIS** to wieloplatformowy, działający w modelu *local-first* autonomiczny asystent osobisty, biznesowy i inżynierski (głos + tekst + wizja + sterowanie pulpitem/telefonem). Obsługuje:
- **Właścicieli firm i freelancerów** — pozyskiwanie leadów (OSM / Tavily), teczki analityczne klientów, generator stron (`WebStudio` + `Site OS`), szkice kampanii i postów, CRM sprzedażowy, symulator decyzji finansowych, wysyłkę ofert (SMTP / Gmail OAuth / przekaźnik BFF).
- **Inżynierów i twórców oprogramowania** — autonomiczny silnik programistyczny **Jarvis Forge** (`Planner → Coder → Verifier → Reviewer`, izolowane `git worktree`, tryb konkurencyjny kandydatów, twardy sufit budżetu `\$0` `zero_cost`), narzędzia przestrzeni roboczej Electron i klient MCP (`stdio` oraz HTTP/SSE).
- **Użytkowników codziennych i mobilnych (w tym starsze urządzenia Android / Galaxy S9, Chrome 79+)** — rozmowa głosowa hands-free (`LiveOverlay`, `HeadsetMode`, `BossMode`), `OMNI-PILOT` + `Strażnik Ekranu` na pulpicie Linux/Windows, `JARVIS Flow` (skupienie), `Anioł Stróż & Kompas Życia` (wartości, rytuały, oddech 4-4-6), zadania GTD, fiszki SM-2, dziennik i sejf.

### 1.2 Mapa architektury i przepływu danych

```mermaid
flowchart LR
  subgraph Client["Klient React 18 + TypeScript + Vite (Target ES2019 / Chrome 79)"]
    UI["App.tsx + uiRoute + 40+ leniwych ekranów"]
    Brain["brain.ts + AutoCore Router + Refleks/Kora"]
    Tools["tools.ts (100+ narzędzi + dynamiczne importy)"]
    Perms["permissions.ts (Standard / Operator + RiskGuard + Undo)"]
    Store["store.ts (Pamięć + localStorage + Dexie IndexedDB)"]
    Vault["secretsVault.ts (PBKDF2 150k + AES-GCM, 16 pól)"]
    UI --> Brain --> Tools --> Perms --> Store
    Store <--> Vault
  end

  subgraph Desktop["Powłoka Desktopowa Electron 35 (Linux / Windows)"]
    Main["electron/main.cjs + preload.cjs (mainFrame guard + safeStorage)"]
    Ws["workspace-tools.cjs + mcp-stdio.cjs"]
    Omni["desktop-pilot.cjs + ui-tree.cjs + linux-keyboard.cjs"]
    Main --> Ws
    Main --> Omni
  end

  subgraph LocalDaemons["Lokalne Usługi Node.js (127.0.0.1)"]
    Forge["forge/ (:3220 — Worktree, Multi-Agent, Auto-Rollback)"]
    SiteOS["site-os/ (:3210 — Edytor Stron, Audyt, Eksport)"]
  end

  subgraph EdgeCloud["Chmura Opcjonalna (BFF / GPU / Sync)"]
    Worker["proxy/ Cloudflare Worker (Auth, SSRF Guard, OAuth, KV Sync)"]
    Modal["deploy/modal_voice.py (STT/TTS GPU z HMAC)"]
    Providers["Ollama (LAN/PC) · Gemini · Anthropic · Groq · OpenRouter · NVIDIA"]
  end

  subgraph Mobile["Android Capacitor 6"]
    Cap["MainActivity + WakeWordForegroundService + SystemActionsPlugin"]
  end

  Client <-->|"IPC"| Main
  Client <-->|"HTTP Bearer"| Forge
  Client <-->|"HTTP Bearer + SSE"| SiteOS
  Client <-->|"HTTPS + x-app-token"| Worker
  Client <-->|"Natywny Most"| Cap
  Worker --> Providers
  Worker --> Modal
  Brain -->|"Bezpośrednio lokalnie / BYOK"| Providers
```

---

## 2. Wykryte Problemy i Wdrożone Rozwiązania Inżynierskie (P0 → P2)

### 2.1 Zależności, CI/CD i Infrastruktura (`ad1c4d4`)
- **[P0] 11 podatności produkcyjnych CVE w `package-lock.json`:** Podniesiono `@modelcontextprotocol/sdk` do `^1.32.2` oraz zaktualizowano drzewo zależności produkcyjnych (`@capacitor/android@6.2.1`, `@capacitor/ios@6.2.1`, `hono`, `proxy-addr`, `zod`) → `npm audit --omit=dev` zwraca **0 podatności**.
- **[P0] Bezpieczeństwo i spójność potoków GitHub Actions:** Usunięto ryzyko shell injection na `${{ env.RELEASE_TAG }}` w `android-v2.yml`, dodano sumę kontrolną `bundleSha256` do `bundle.json`, zmieniono `release.yml` na tryb fail-closed przy braku produkcyjnego keystore, dodano `npm run lint` do `test.yml` i ujednolicono Node `22`.
- **[P1] Skaner sekretów i kontenery Docker:** Rozszerzono `scripts/secret-scan.mjs` o klucze GitHub PAT, HuggingFace, NVIDIA, AWS `AKIA` i klucze prywatne PEM, włączono skanowanie `tests/` i wymuszono kod wyjścia `2` przy błędzie `git`. Przypięto obrazy Docker (`ollama/ollama:0.6.2`, `qdrant/qdrant:v1.13.4`) oraz porty do `127.0.0.1`. Dodano brakujący `modal-bridge.py` do paczki `electron-builder.json`.

### 2.2 Backend, Electron IPC, Forge, Site OS, Proxy i Android (`ffdf935`)
- **[P0] Odporność serwerów `site-os` i `forge` na uszkodzone URL-e:** Zabezpieczono konstrukcję `new URL(...)` i `decodeURIComponent(...)` przed crashami procesu na żądaniach `GET //[::1` oraz `/%E0%A4%A` (zwracają kontrolowane `400 Bad Request`).
- **[P0] Izolacja IPC i piaskownicy narzędzi w Electronie:** Dodano weryfikację `senderFrame === mainWindow.webContents.mainFrame`, szyfrowanie tokenów OAuth przez `safeStorage`, eliminację `cmd /c start`, blokadę flag wykonania kodu (`node -e`, `npx -y`, `git -c`, `docker -v`) i zapytań wielozdaniowych SQL w `workspace-tools.cjs`, wykluczenie `:3210`/`:3220` z wstrzykiwania nagłówków CORS oraz walidację sesji pliku w `jarvis:update-open-file`.
- **[P0] Gwarancje budżetowe i integralność repozytorium w Jarvis Forge:** Wprowadzono twardy sufit `POLICY_RANK` dla kandydatów w `executeCompetitiveForgeRun`, automatyczny rollback przy nieudanej weryfikacji testowej po merge, blokadę `/rollback` z kodem `409` podczas aktywnego przebiegu oraz walidację granic ścieżek i uprawnienia `0o600`.
- **[P0] Utwardzenie Cloudflare Worker BFF, Modal i Androida:** Wymuszono `requireAppAuth` + rate-limiting na `/v1/smtp/*` i `/v1/sync`, pełną ochronę SSRF dla IPv6 i przekierowań HTTP w `/v1/site-audit`, powiązanie OAuth `state` z KV + ciasteczkiem `HttpOnly`, usunięcie DOM XSS w `/admin` (+ CSP), paginację kursorową KV w cronie, fail-closed HMAC w `modal_voice.py` oraz `RiskGuard` i weryfikację uprawnień `RECORD_AUDIO` w kodzie Java Androida.

### 2.3 Rdzeń AI, Sejf Kluczy, Synchronizacja i Narzędzia (`3cef184`)
- **[P0] Usunięcie luki eskalacji uprawnień w `update_jarvis_settings`:** Próba włączenia profilu `OPERATOR` lub zmiany `proxyUrl`/`modalUrl`/`modalVoiceUrl` wymaga teraz świeżej zgody użytkownika (`outbound` + `freshOnly: true`), a adresy metadanych chmury (`169.254.169.254`) są twardo odrzucane.
- **[P1] Pełny Sejf 16 Pól Poświadczeń (`secretsVault.ts`) i Backup (`backup.ts`):** Zaszyfrowano i wyczyszczono z jawnego `localStorage` wszystkie 16 wrażliwych pól ustawień (`keys` + 15 tokenów usług i serwerów MCP), naprawiono fałszywą blokadę po imporcie kopii bez bloba (`hasBlob()`) oraz dodano pełne pokrycie kolekcji `AppData` podczas importu/eksportu.
- **[P1] Eliminacja cykli modułów i błędy strumieniowania AI:** Usunięto wszystkie 4 cykliczne zależności `providers/* ↔ tools.ts` (przez wstrzykiwane `AskCtx.runTool`), naprawiono obsługę strumieni SSE z końcami linii `CRLF`, odfiltrowano wewnętrzne bloki `thought` modeli Gemini 2.5, zablokowano bezcelowe ponowienia `requestFull()` przy błędach `401/402/403/429`, naprawiono wyścigi zamykania IndexedDB przez `await store.whenReady()` w `sync.ts`, zachowano lokalny stan przy remisie znaczników czasu w `mergeById` oraz naprawiono fałszywe cofnięcia `captureUndo` przy aktualizacjach w miejscu.
- **[P1] Precyzyjny dobór narzędzi po polsku (`toolSelector.ts`):** Sklasyfikowano 21 brakujących narzędzi statycznych i zastąpiono surowe `includes()` sprawdzaniem granic prefiksów słów zgodnym z ES2019 (eliminacja fałszywych dopasowań: `wiadomość ≠ dom`, `szkoda ≠ kod`, `konkurs ≠ kurs`, `bez sensu ≠ sens`).

### 2.4 Frontend, UX/UI, Dostępność i Zgodność z Chrome 79 / S9 (`3d820b5` + poprawka Rules of Hooks w `Conversation.tsx`)
- **[P0] Naprawa naruszenia Rules of Hooks w `Conversation.tsx`:** Wykryto i naprawiono w żywym teście E2E (`test:e2e:xvfb`) warunkowe wywołanie `useEffect` w gałęzi pustego stanu `Conversation.tsx`, które powodowało wyjątek Reacta przy przejściu z pustego ekranu do pierwszej wiadomości w czacie. Hook przeniesiono bezwarunkowo na najwyższy poziom komponentu (`10/10 PASS` w żywym Chrome na Xvfb, `0` wyjątków JS).
- **[P1] Stos LIFO dla `Escape` i kanoniczny `<PromptModal />`:** Przepisano `useEscape` na globalny stos LIFO (naciśnięcie `Escape` zamyka wyłącznie najwyższy otwarty modal zamiast wszystkich warstw pod spodem) oraz zastąpiono blokujące i nieobsługiwane w Electronie `window.prompt()` dostępnym komponentem `<PromptModal />` opartym na kanonicznym `<Modal>`.
- **[P1] Nawigacja `← Wstecz` z `Centrum` (`More.tsx`) i ochrona przed utratą ustawień (`Settings.tsx`):** Usunięto przedwczesne wywołanie `onClose()` w `More.tsx` przed otwarciem docelowego ekranu (dzięki czemu router `uiRoute` zachowuje `"more"` na stosie powrotu), a w `Settings.tsx` wprowadzono różnicową synchronizację `store.subscribe`, aby zapis pojedynczej opcji nigdy nie nadpisał zaimportowanego w tle backupu lub tokenu OAuth.
- **[P1] Dostępność (WCAG / ARIA), cykl życia mediów i kompatybilność ES2019:** Dodano `useModalFocusTrap` i `role="dialog" aria-modal="true"` do pełnoekranowych trybów (`LiveOverlay`, `BossMode`, `HeadsetMode`, `HudVision`, `CommandPalette`), zabezpieczono strumienie kamery/mikrofonu przed wyciekiem po odmontowaniu (`Gadgets`, `HudVision`, `Transcribe`, `Translator`, `PermissionDialog`), uwspólniono `AudioContext` metronomu/stopera oraz dodano polyfille `String.prototype.replaceAll` i `structuredClone` i usunięto `color-mix()` dla pełnej zgodności z Chrome 79 / Samsung S9.

### 2.5 Wydajność Startu i Architektura Bundla (`c70063b`)
- **[P1] Redukcja głównego bundla startowego o `25,4%` (`-272,7 kB`):**
  - Przed optymalizacją: `dist/assets/index-*.js` = **`1 074 598 B`** (`307` modułów).
  - Po optymalizacji: `dist/assets/index-*.js` = **`801 924 B`** (`788,49 kB` raportowane przez Vite / `293,10 kB` gzip).
  - Wydzielono `dexie-vendor` (`96,59 kB`), przełączono nieinicjalne ekrany/bramki (`Guardian`, `Mind`, `LiveOverlay`, `OmniPilotHud`, `PermissionDialog`, `LicenseGate`, `LockScreen`, `UnlockKeys`) na `React.lazy` oraz zamieniono ciężkie statyczne importy w `src/lib/tools.ts` i `src/App.tsx` na ładowanie na żądanie (`await import(...)`) przy zachowaniu synchronicznego rejestru schematów `toolDefs`.

---

## 3. Rekomendacje Dalszego Rozwoju (P3 — Zgodnie z `docs/JARVIS_REPAIR_PLAN.md`)

Bez tworzenia duplikatu backlogu (`AGENTS.md` §5), otwarte kierunki rozwojowe pozostają zsynchronizowane z `docs/JARVIS_REPAIR_PLAN.md`:
1. **`K5` (Paczki instalacyjne Linux AppImage/DEB na czystym Ubuntu 22.04/24.04):** Wykonanie odbioru fizycznego zgodnie z gotowym przewodnikiem `docs/JARVIS_PHYSICAL_HANDOFF_GUIDE.md` (weryfikacja natywnego `electron.safeStorage`, `desktopCapturer` i globalnego skrótu `Ctrl+Alt+X` na fizycznej sesji X11/Wayland).
2. **`O3` (Lekki profil lokalny):** Automatyczny dobór kontekstu `num_ctx` i szybkiego modelu `1.7B` przy wykrytym wysokim obciążeniu CPU/RAM bez GPU.
3. **Dalsza dekompozycja głównego chunka poniżej `500 kB`:** Wydzielenie słownika i18n/promptów oraz leniwe dociąganie rzadziej używanych modułów analitycznych ekranu startowego (`livingPulse`, `lifeEntropy`, `ideaCollider`) po pierwszym wyrenderowaniu klatki (`requestIdleCallback`).
