# JARVIS — Niezależny Głęboki Audyt Inżynierski, Bezpieczeństwa i Odbioru Rzeczywistego

**Data audytu:** 2026-11-29  
**Gałąź audytowana:** `feat/jarvis-forge-evolution`  
**Punkt odniesienia (`main`):** `8bc8e0388539c41adad1729ae796c998becfefe8` (nienaruszony, bez merge i bez push)  
**Rola zespołu audytowego:** Niezależny Principal Software Engineer · Security Red-Team · AI Systems Architect · QA Lead  
**Koszt zewnętrznych API / GPU podczas audytu:** `\$0.00` (100% lokalnych modeli CPU i lokalnych procesów)

---

## 1. Środowisko testowe (VM vs fizyczny komputer)

Zgodnie z wymogiem weryfikacji sprzętu przed interpretacją wyników przeprowadzono detekcję warstwy wirtualizacji, procesora, pamięci, dysku, serwera graficznego oraz zainstalowanych binarek:

| Parametr | Wartość zmierzona | Wpływ na zakres testów |
|---|---|---|
| Typ maszyny | **Maszyna wirtualna KVM (`devbox` w chmurze)** — nie fizyczny komputer Ubuntu | Wyklucza przyznanie statusu `READY FOR MERGE` przed fizycznym odbiorem sprzętu |
| System operacyjny | Ubuntu `24.04.5 LTS` (jądro Linux x86_64) | Pełna zgodność skryptów POSIX, Node.js 22, Git, SQLite, Python 3.12 |
| CPU / RAM / Dysk | `2 vCPU` Intel Xeon @ `2.30 GHz` · `7.8 GiB` RAM (`~7.1 GiB` wolne bez Ollamy) · `77 GiB` wolnego dysku | Brak fizycznego GPU (`CUDA`/`ROCm`/`WebGPU`); prefill 4B Q4_K_M na 2 rdzeniach CPU wynosi `~12.6–13.0 tok/s` |
| Wyświetlacz i przeglądarka | `Xvfb :99` (X11) + `xdotool` + `Google Chrome` (CDP) + `Vite` | Pozwala na realne testy UI, DOM, CSP/CORS i ruchu kursora X11 bez mocków |
| Lokalny silnik LLM | `Ollama 0.40.18` (`127.0.0.1:11434`) z modelami `qwen3:4b-instruct-2507-q4_K_M` (`3.2 GB`) i `qwen2.5-coder:3b` | Pozwala na 100% realne scenariusze E2E (Forge, czat, failover, benchmark A/B 30 zadań) za `\$0.00` |
| Binarka Electron | **Niezainstalowana w `node_modules`** w środowisku VM | Kod `electron/*.cjs` zbadano statycznie i przetestowano jednostkowo w Node.js, lecz natywne okno Electrona i IPC `jarvis:forge-ensure-local` wymagają fizycznego Ubuntu |
| Urządzenia fizyczne | Brak mikrofonu, głośników, kamery, Bluetooth i fizycznego telefonu Android | Ścieżki audio/wideo/APK zweryfikowano kontraktowo i w Xvfb Chrome; odbiór sprzętowy odłożony na fizyczną maszynę |

---

## 2. Zakres zmian względem `main`

Od wspólnego przodka `main` (`8bc8e0388539c41adad1729ae796c998becfefe8`) gałąź `feat/jarvis-forge-evolution` wprowadza rozbudowany zestaw podsystemów:

1. **Jarvis Forge (`forge/*.mjs`, `electron/local-forge.cjs`, `src/lib/forgeClient.ts`, `src/components/ForgeWorkspace.tsx`):** lokalny wieloagentowy serwer inżynierski (`:3220`) z indeksowaniem repozytorium, izolacją worktree Git, kontrolą komend, pauzą/wznawianiem z checkpointu, wycofaniem (`rollback`), przeglądem krzyżowym (`cross-model review`) i bramką zgody właściciela (`waiting_approval`).
2. **Site OS 2.0 (`site-os/server.mjs`, `src/components/WebStudio.tsx`, `src/lib/siteOs.ts`):** lokalny serwer kreatora stron (`:3210`) z parowaniem tokenowym, blokadą zapisu `withFileLock`, ochroną Magic Bytes obrazów (PNG/JPEG/WebP, blokada SVG XSS), strumieniem SSE z limitem klientów i izolacją podglądu `/p/:id` w piaskownicy CSP.
3. **Aktualizator wieloplatformowy (`src/lib/updater.ts`, `electron/updater-native.cjs`, `src/components/UpdateModal.tsx`):** katalog wydań Ubuntu (`AppImage`/`.deb`), Windows (`.exe`) i Android (`APK`) z weryfikacją sum `SHA-256` i ścisłą allowlistą domen wydań GitHub.
4. **Kompas Życia i Tryby Osobowości (`src/lib/lifeCompass.ts`, `src/lib/soulModes.ts`, `src/lib/sleepCompute.ts`, `src/components/GuardianSoulModal.tsx`):** pamięć obietnic, zwycięstw, lekcji korekcyjnych i otwartych pętli.
5. **Universal Error Doctor & In-Flight Self-Healing (`src/lib/errorDoctor.ts`, `src/components/ErrorRemedyCard.tsx`, `src/lib/brain.ts`):** deterministyczna klasyfikacja `33` kodów błędów, karty naprawcze 1-kliknięciem w czacie i ErrorBoundary oraz samonaprawa w locie (`tools unsupported`, kompresja historii i zrzucanie schematów przy przepełnieniu okna kontekstu).
6. **Silnik Głębokiego Myślenia i 66 Modeli Mentalnych (`src/lib/deepThinking.ts`, `src/lib/knowledge.ts`):** `12` soczewek epistemicznych, detekcja `6` pułapek poznawczych, ekstrakcja twardych ograniczeń i wyszukiwanie BM25 po `66` modelach mentalnych.
7. **Narzędzia Polimatyczne i Wtyczki (`src/lib/polymathSkills.ts`, `src/plugins/examples/checklists.plugin.ts`, `biorhythm.plugin.ts`, `pomodoro.plugin.ts`):** `11` narzędzi deterministycznych (`decision_matrix`, `mental_model_advisor`, `financial_calculator`, `unit_and_time_converter`, `data_swiss_knife`, `dev_codec_inspector`, `text_intelligence`, `negotiation_playbook`, `feynman_tutor`, `diagnose_and_fix_error`, `system_health_repair`), `11` walidatorów formalnych i `3` wtyczki.
8. **Optymalizacja bundla (`vite.config.ts`, `src/App.tsx`, `src/lib/tools.ts`):** leniwe ładowanie ciężkich widoków i wykonawców narzędzi (`index-*.js = 877.18 kB` / `328.30 kB gzip`, wydzielony `dexie-vendor`, `polymathSkills`, `ForgeWorkspace`, `Settings`, `Gadgets`).
9. **Cztery commity naprawcze z niniejszego niezależnego audytu (`d8834c3`, `eba2e77`, `f08020d`, `781b49b` + poprawka typów `updater.ts`):** zamykające łącznie **26 potwierdzonych błędów (`3 P0`, `12 P1`, `9 P2`, `2 P3`)** wraz z `3` nowymi pakietami testów regresyjnych.

---

## 3. Co naprawdę działa (potwierdzone powtarzalnymi dowodami)

Wszystkie poniższe stwierdzenia opierają się na rzeczywistych wykonaniach komend i procesów lokalnych w tym środowisku (bez polegania na wcześniejszych deklaracjach):

- **Pełna bramka repozytorium (`npm run memory:check`):** `secret-scan = PASS`, `eslint = PASS`, `vitest = PASS` (`384/384` plików testowych, `3265/3265` testów), `npm run build` (`tsc -b && vite build`) = `PASS`.
- **Pięć realnych scenariuszy End-to-End bez mocków (`5/5 PASS`):**
  - żywy serwer `Forge (:3220)` + żywa `Ollama (:11434)` wykryły błąd w kodzie, zatrzymały misję na `waiting_approval`, odrzuciły próbę samoakceptacji przez agenta kodem `HTTP 403`, a po akceptacji użytkownika naprawiły kod i przeszły `node --test` (`PASS`) oraz `cross-model review` (`Scenariusz A`);
  - żywy `Forge` + żywa `Ollama` samodzielnie utworzyły od zera moduł `src/vatCalc.mjs` z walidacją `RangeError` oraz kompletny test `test/vatCalc.test.mjs` i przeszły `node --test` (`Scenariusz B`);
  - żywy `Forge` przyjął pauzę w trakcie wykonywania zadania (`status: "paused"`), zapisał checkpoint na dysku i po `POST /api/runs/:id/resume` dokończył naprawę `src/clamp.mjs` do `PASS` (`Scenariusz C`);
  - `askJarvis` ponowił `3` razy zapytanie po błędzie `HTTP 504` głównego dostawcy, zapisał powód failoveru i automatycznie przełączył odpowiedź na żywą lokalną Ollamę (`via: "ollama"`, `fellBack: true`, wynik `"56"` w `36.1 s`), a przy całkowitym wyłączeniu serwerów zwrócił uczciwy błąd bez udawania odpowiedzi (`Scenariusz D`);
  - żywy serwer `Site OS` obsłużył `10` równoległych żądań `POST /api/leads/:projectId`: dokładnie `8` zapisano atomowo w `leads.json` pod `withFileLock` (zero utraconych zapisów), a żądania `9` i `10` zostały deterministycznie zatrzymane limitem anty-spamowym `HTTP 429` (`Scenariusz E`).
- **Sonda Live E2E UI (`npm run test:e2e:xvfb`):** `10/10 PASS` na prawdziwym `Xvfb :99` + `xdotool` + `Google Chrome CDP` + `Vite` (`0` wyjątków JS na stronie, `0` błędów CORS, działający RiskGuard, Kill-Switch Strażnika, AutoCore i LiveOverlay z lokalną Ollamą).
- **Test dymny `Site OS` (`node site-os/scripts/smoke.mjs`):** `PASS` (`commandQueue`, `preview`, `leadCapture`, `requestValidation`, `tunnelIsolation`, `magicBytesGuard`, `jarvisProjectUpsert`).
- **Weryfikator narzędzi przestrzeni roboczej (`npm run tools:verify`):** `10/10` dostępnych adapterów `PASS` (`fs read/write`, `traversal blocked`, `git`, `terminal`, `http 200`, `browser`, `generated tool sandboxed`, `docker`, `sqlite`; `postgres: null` z uczciwym komunikatem `brak klienta psql`).
- **Zgodność ES2019 (Samsung S9 / Chrome 79):** skan AST/regex potwierdza `0` wyrażeń lookbehind (`(?<=`, `(?<!`) i `0` właściwości Unicode (`\p{...}`) w całym katalogu `src/`.

---

## 4. Co działa częściowo (ograniczenia i kompromisy inżynierskie)

1. **Narzut tokenów i czasu silnika głębokiego myślenia na małych modelach CPU (`4B`):** w ślepym teście porównawczym `30` zadań silnik podnosi wynik jakościowy z `33.3%` do `56.7%` (`+14` pkt, `14` wygranych vs `1` regresja), ale zwiększa średni prompt ze `128` do `405` tokenów (`+277` tok) i średni czas odpowiedzi na 2-rdzeniowym CPU bez GPU z `21.0 s` do `47.2 s`. Przy sztywnym cięciu `num_predict=115` dłuższe wyprowadzenie algebraiczne spowodowało `1` regresję (`T04`).
2. **Kompaktowy prompt lokalny dla małych okien (`compactLocal` przy `ollamaNumCtx <= 8192`):** aby zmieścić zapytania i narzędzia w domyślnym oknie `4096` tokenów (pod karty ~4 GB VRAM) oraz uniknąć przekroczenia limitu `180 s` prefillu na wolnym CPU, dla lokalnej Ollamy (`<= 8192`) i WebLLM pomijany jest rozbudowany chmurowy opis przykładów wszystkich ~150 narzędzi na rzecz zwięzłego rdzenia + pełnej pamięci osobistej RAG (`Z11`) + soczewek `deepThinking` + modeli mentalnych. Pełny prompt chmurowy aktywuje się automatycznie po zwiększeniu `ollamaNumCtx > 8192` lub dla dostawców chmurowych.
3. **Ostrzeżenia bundlera Vite o mieszanych importach statycznych i dynamicznych (`P3`):** `npm run build` kończy się kodem `0`, lecz główny chunk startowy `index-*.js` waży `877.18 kB` (`328.30 kB gzip`), ponieważ m.in. `store.ts`, `voice.ts`, `errorLog.ts` i `tools.ts` są jednocześnie importowane statycznie w ekranie głównym i dynamicznie w modułach pobocznych.
4. **Wykonywanie dynamicznie wygenerowanych narzędzi (`system_generate_tool`):** celowo pozostaje zablokowane w trybie „tylko zapis szkicu” do czasu skonfigurowania zewnętrznego, odizolowanego sandboxa wykonawczego.

---

## 5. Co nie działa lub nie mogło być przetestowane w VM

Z uwagi na charakterystykę maszyny wirtualnej Devbox bez fizycznego pulpitu, audio i zainstalowanej binarki Electrona, **nie przetestowano w runtime** następujących elementów (wymagają one procedury z `docs/JARVIS_PHYSICAL_HANDOFF_GUIDE.md` na fizycznym Ubuntu):

- uruchomienie natywnego procesu `npm run electron:dev` oraz paczek `JARVIS.AppImage` / `JARVIS.deb` / `JARVIS.exe`;
- rzeczywiste wywołanie mostu IPC `jarvis:forge-ensure-local`, `jarvis:siteos-ensure-local` oraz `electron.safeStorage` (integracja z systemowym pękiem kluczy `libsecret` / GNOME Keyring / KWallet);
- natywne przechwytywanie ekranu `desktopCapturer` w Electronie oraz globalny skrót systemowy `Ctrl+Alt+X` poza symulowanym `Xvfb`;
- drzewo dostępności `AT-SPI2` na żywym pulpicie GNOME/KDE (`python3-gi`, `gir1.2-atspi-2.0`, `wmctrl`, `playerctl` nie są zainstalowane w bazowym obrazie VM — zadziałał bezpieczny fallback diagnostyczny);
- fizyczny mikrofon (`getUserMedia`, Web Speech API, lokalny Whisper WebWorker na żywym strumieniu audio), głośniki (rzeczywisty odsłuch TTS) oraz kamera (`live_vision`);
- akceleracja GPU (`CUDA` / `ROCm` dla Ollamy oraz `WebGPU` dla `WebLLM`);
- instalacja i uruchomienie pliku `APK` na fizycznym smartfonie z Androidem (uprawnienia runtime, Google Play Protect, natywne akcje `Capacitor` i `AccessibilityService`).

---

## 6. Pełna lista wykrytych i naprawionych błędów (`P0–P3`)

Podczas audytu kodu względem `main`, testów Red-Team oraz 5 realnych scenariuszy E2E bez mocków wykryto **26 rzeczywistych błędów** (`3 P0`, `12 P1`, `9 P2`, `2 P3`). Wszystkie błędy `P0–P2` zostały naprawione na gałęzi `feat/jarvis-forge-evolution` i pokryte testami regresyjnymi:

| ID | Waga | Lokalizacja (`plik:linia`) | Przyczyna i reprodukcja | Wpływ | Status i commit | Test regresyjny |
|---|---|---|---|---|---|---|
| `B-01` | **P0** | `electron/main.cjs:381-415` | `onHeadersReceived` wstrzykiwał `Access-Control-Allow-Origin: *` do **wszystkich** ramek (również piaskownicowych `<iframe srcDoc>` podglądu wygenerowanych stron), a żądania `file://` wysyłały `Origin: null` odrzucany przez `:3210`/`:3220` | Złośliwy kod w podglądzie strony mógł obchodzić SOP/CORS w oknie Electrona; lokalne żądania `file://` głównych paneli dostawały `403` | **FIXED** (`d8834c3`) — izolacja wyłącznie `isMainRendererFrame` + normalizacja `Origin: http://127.0.0.1` tylko dla `:3210/:3220` w `mainFrame` | `independentAuditSecurityAndBackend.test.ts` |
| `B-02` | **P0** | `electron/workspace-tools.cjs:33-52` | Funkcja `inside(root, p)` używała wyłącznie leksykalnego `path.resolve` bez `fs.realpathSync`, a `safeArgs` przepuszczało `-f`, `--upload-pack` i `-c protocol.file.allow=always` w `git` | Ucieczka poza katalog roboczy przez dowiązanie symboliczne (`symlink escape`) i wykonanie kodu przez flagi `git` | **FIXED** (`d8834c3`) — kanoniczna weryfikacja `realpathSync` + blokada niebezpiecznych flag `git` | `independentAuditSecurityAndBackend.test.ts` |
| `B-03` | **P0** | `src/lib/brain.ts:1210` · `src/lib/toolSelector.ts:150` | Dla zapytań ogólnych (`matchedGroups === []`, np. *„Ile to jest 7 razy 8?”*) `askJarvis` wysyłał do lokalnej Ollamy wszystkie `150` schematów narzędzi (`75.7 KB` JSON = `27 933` tokenów) przy domyślnym `ollamaNumCtx: 4096` | **100% ogólnych zapytań czatowych na lokalnej Ollamie z domyślnymi ustawieniami kończyło się błędem `HTTP 400 exceeds the available context size (4096 tokens)`** (wykryte wyłącznie w teście E2E bez mocków!) | **FIXED** (`781b49b`) — `selectToolsForLocalWindow` + zrzucanie narzędzi w `invokeProviderSelfHealing` | `independentAuditResilienceAndCore.test.ts` + Live E2E `D` |
| `B-04` | **P1** | `electron/mcp-stdio.cjs:18-45` · `src/lib/mcpBridge.ts:28-62` | Walidator serwerów MCP `stdio` akceptował flagi inline eval (`node -e`, `python3 -c`, `--eval`, `--import`) oraz zmienne `NODE_OPTIONS` / `LD_PRELOAD` / `PYTHONPATH` | Możliwość zdalnego wykonania dowolnego kodu (RCE) przez wstrzyknięcie konfiguracji serwera MCP | **FIXED** (`d8834c3`) — twarda blokada flag inline eval, ścieżek binarek i niebezpiecznych zmiennych `env` | `independentAuditSecurityAndBackend.test.ts` |
| `B-05` | **P1** | `forge/server.mjs:230-265` | Endpoint `/api/autopilot/run` przyjmował pole `repoPath` również wtedy, gdy `initiatedBy === "agent"` | Agent wywołujący narzędzie mógł przekierować Forge na obcy katalog poza domyślnym repozytorium sesji | **FIXED** (`d8834c3`) — `HTTP 403 REPO_ESCAPE_BLOCKED` dla `initiatedBy !== "user"` przy obcym `repoPath` | `independentAuditSecurityAndBackend.test.ts` |
| `B-06` | **P1** | `forge/security.mjs:22` · `forge/workspace.mjs:88,412` | Brak `.dev.vars` i `.envrc` na liście chronionych plików sekretów; `pytest` i `rg` pozwalały na flagi `-uuu` / `--rootdir=/tmp` i ścieżki `../`; `write_file` nadpisywał poprawny plik JS/TS kodem z błędem składni | Ryzyko odczytu lokalnych sekretów Cloudflare/direnv, wyjścia poza repo oraz psucia działających modułów przez halucynacje modelu | **FIXED** (`d8834c3`) — ochrona `.dev.vars`/`.envrc`, walidacja argumentów `pytest`/`rg`, literalny fallback dla ReDoS w `search_code` oraz auto-rollback `write_file` przy błędzie składni | `independentAuditSecurityAndBackend.test.ts` |
| `B-07` | **P1** | `forge/engine.mjs:429,914,1375` · `forge/autopilot.mjs:296` | `executeForgeRun` i `planAutopilotMission` zakładały, że `verifyCommands` zawiera wyłącznie obiekty `{ command, args }`, podczas gdy wywołania REST/CLI i JSON Architekta przekazywały tablice stringów (`["node --test ..."]`) | `cmd.command` miało wartość `undefined`, powodując fałszywy błąd `Test "undefined": FAIL ([POLITYKA:binary-allowlist])` (wykryte w Live E2E `A`!) | **FIXED** (`781b49b`) — funkcja `normalizeVerifyCommands` na wejściu, przy wznowieniu, w planie Architekta i w pętli weryfikatora | `independentAuditSecurityAndBackend.test.ts` + Live E2E `A, B, C` |
| `B-08` | **P1** | `proxy/lib/router.js:18-95` · `proxy/lib/cors.js` | Trasy `/v1/gmail/*` i `/v1/gcal/*` w Cloudflare Workerze nie egzekwowały `x-app-token`, nagłówki CORS nie respektowały `ALLOWED_ORIGINS` na ścieżkach błędów/zdrowia, a `/v1/passthrough` nie blokował adresów prywatnych RFC1918/loopback | Ryzyko nieautoryzowanego wywołania proxy OAuth oraz SSRF z Workera do adresów wewnętrznych | **FIXED** (`d8834c3`) — globalny `requireAppToken`, spójny `ALLOWED_ORIGINS` i blokada IP prywatnych/loopback w `/v1/passthrough` | `independentAuditSecurityAndBackend.test.ts` |
| `B-09` | **P1** | `src/lib/permissions.ts:118-175` | `requestConsent` bez zarejestrowanego handlera UI zwracał ciche zezwolenie dla części ryzyk, a `isPrivilegeEscalatingSettingsPatch` nie blokował wyłączenia `onDeviceOnly`, `requireConsentAlways`, `freeMode` ani włączenia `autoConsent` przez agenta | Możliwość cichego obniżenia polityki prywatności lub kosztów przez narzędzie `update_jarvis_settings` / `rollback_jarvis_settings` | **FIXED** (`eba2e77`) — ścisłe `fail-closed` bez handlera UI oraz blokada eskalacji flag prywatności/kosztów/zgód | `independentAuditResilienceAndCore.test.ts` |
| `B-10` | **P1** | `src/lib/brain.ts:88-161` | `compactHistoryForOverflow` przy nieparzystych układach wiadomości potrafił skleić dwie wiadomości tej samej roli (`user, user`), łamiąc inwariant przemienności ról wymagany przez API Anthropic i Gemini (`HTTP 400`) | Samonaprawa po błędzie `413` kończyła się wtórnym błędem `400 Invalid role alternation` | **FIXED** (`eba2e77`) — gwarancja ścisłej alternacji `[user, assistant, user, ...]` i scalanie sąsiednich ról | `independentAuditResilienceAndCore.test.ts` + Sekcja 8 (20 tur) |
| `B-11` | **P1** | `src/lib/brain.ts:550,1207,1232` | Wysyłanie `2 883` tokenów chmurowego promptu systemowego do lokalnego modelu CPU (`12.6 tok/s`) przekraczało `180 s` timeoutu HTTP (`235 s` prefillu), a `STALL_HARD_MS = 75_000` ubijał ostatniego lokalnego dostawcę przed końcem prefillu; dodatkowo `now.toLocaleString()` z sekundami na początku promptu unieważniał KV-cache w każdej turze | Timeout `Dostawca AI nie odpowiada` w 1. turze na komputerach bez GPU (wykryte w Live E2E `D`!) | **FIXED** (`781b49b`) — `compactLocal` (~250 tok, 100% RAG i myślenia), `STALL_LOCAL_HARD_MS = 185_000` oraz statyczny prefiks promptu pod KV-cache (`4.8 s` w turach 2–4!) | Live E2E `D` + Sekcja 8 (20 tur) |
| `B-12` | **P1** | `src/lib/secretsVault.ts:95-140` · `src/lib/providers/gemini.ts:34` | Błąd szyfrowania WebCrypto w `secretsVault` mógł zostawić niezaszyfrowany stan przejściowy, a adapter `gemini.ts` przekazywał klucz API w query stringu `?key=...` zamiast w nagłówku `x-goog-api-key` | Ryzyko wycieku klucza Gemini w logach URL/proxy oraz osłabienie ochrony spoczynkowej sejfu | **FIXED** (`eba2e77`) — atomowy zapis zaszyfrowanego bloba bez fallbacku plaintext + nagłówek `x-goog-api-key` | `independentAuditResilienceAndCore.test.ts` |
| `B-13` | **P1** | `src/lib/freeMode.ts` · `src/lib/brain.ts:916` | Gdy `freeMode: true` był włączony, a użytkownik miał wpisane wyłącznie płatne klucze (`anthropic`/`modal`) lub ręcznie wybrał płatnego dostawcę, router potrafił przepuścić płatne zapytanie | Naruszenie gwarancji `0 zł` w Trybie Darmowym | **FIXED** (`eba2e77`) — twardy `fail-closed` (`resolveProvider() === null` + czytelny komunikat `ai_no_brain`) | `independentAuditResilienceAndCore.test.ts` |
| `B-14` | **P1** | `src/lib/deepThinking.ts:44` · `src/lib/knowledge.ts:18` | Normalizacja diakrytyków oparta na `normalize("NFD").replace(/[\u0300-\u036f]/g, "")` **nie zamieniała polskiej litery `ł` na `l`** (`ł` nie ulega dekompozycji NFD w Unicode!) | Słowa kluczowe z `ł` (*błąd*, *dług*, *złoty*, *pułapka*, *wypalenie*, *Płot Chestertona*) nie trafiały w reguły bez dokładnego dopasowania | **FIXED** (`f08020d`) — jawne `.replace(/ł/g, "l").replace(/Ł/g, "L")` we wszystkich normalizatorach | `independentAuditPolymathAndCognition.test.ts` |
| `B-15` | **P1** | `src/lib/polymathSkills.ts:38,142,380,520` | Funkcja `num(val, fallback)` traktowała brak pola (`undefined`/`""`) jako `Number("") === 0` zamiast `fallback` (psując domyślne stopy `7%`/`3%`), kredyt `0%` dzielił przez zero (`NaN`), `repairJsonText` niszczył `//` wewnątrz literałów URL `"https://..."`, a `regex_test` dopuszczał katastrofalny backtracking ReDoS `(a+)+$` | Błędne wyliczenia finansowe, psucie poprawnych URL-i w naprawianym JSON-ie oraz możliwość zawieszenia wątku przez ReDoS | **FIXED** (`f08020d`) — ścisłe `num()`, obsługa stopy `0%`, automat stanowy stringów w `repairJsonText` i detektor zagnieżdżonych kwantyfikatorów ReDoS | `independentAuditPolymathAndCognition.test.ts` |
| `B-16` | **P2** | `electron/updater-native.cjs:40-92` · `src/lib/updater.ts:169` | Natywny downloader podążał za przekierowaniami `HTTP 302` bez ponownej walidacji docelowego hosta TLS, a `buildDownloadsCatalog` nie filtrował obcych domen `browser_download_url` | Ryzyko przekierowania pobierania binarki poza infrastrukturę GitHub Releases | **FIXED** (`d8834c3`, `860e448`) — walidacja każdego skoku redirectu + `isTrustedReleaseUrl` | `independentAuditSecurityAndBackend.test.ts` + `updaterLinux.test.ts` |
| `B-17` | **P2** | `src/lib/deviceControl.ts:88` · `src/components/WebStudio.tsx` · `Conversation.tsx` | Brak walidacji formatu `entityId` w Home Assistant (`../../api/config`), brak `connect-src 'none'` w podglądzie `WebStudio` i brak filtra protokołu `http:/https:` dla renderowanych linków | Path traversal w wywołaniu HA API oraz możliwość pingowania sieci lokalnej z podglądu HTML | **FIXED** (`d8834c3`) — walidator `domain.object_id`, `connect-src 'none'` i filtr `http:/https:` | `independentAuditSecurityAndBackend.test.ts` |
| `B-18` | **P2** | `forge/autopilot.mjs:620` | `resumeAutopilotMission` wznawiający run zatrzymany z powodu `pauseReason === "iteration_limit"` (`iteration === maxIterations`) nie zwiększał `maxIterations`, przez co wznowiony run kończył się natychmiast po `0` krokach | Martwe wznawianie misji po osiągnięciu limitu iteracji | **FIXED** (`d8834c3`) — automatyczne rozszerzenie `maxIterations` przy jawnym wznowieniu przez użytkownika | `independentAuditSecurityAndBackend.test.ts` |
| `B-19` | **P2** | `src/lib/errorDoctor.ts:121,360,710,880` · `src/lib/aiHelpers.ts:17` | 1) Crash Reacta przy `navigator.onLine === false` wpadał w `network_offline`; 2) `enable_free_mode` / `switch_cloud_auto` mogły wyłączyć ochronę `onDeviceOnly`; 3) `free_storage_space` przycinał starsze sesje czatu powyżej 20; 4) błąd `TypeError: Failed to fetch` / `TypeError: fetch failed` (standard WHATWG Fetch) wpadał w `code_syntax_or_type` zamiast `network_offline` / `ollama_unreachable`; 5) `exceeds the available context size` z Ollamy 0.20 nie wpadał w `ai_context_overflow` | Błędne diagnozy Doktora Błędów dla awarii sieciowych i kontekstu Ollamy oraz ryzyko naruszenia `onDeviceOnly` przyciskiem naprawy | **FIXED** (`eba2e77`, `781b49b`) — poprawiony priorytet reguł, ochrona `onDeviceOnly` i zachowanie 100% historii tekstowej rozmów | `independentAuditResilienceAndCore.test.ts` |
| `B-20` | **P2** | `src/lib/aiHelpers.ts:62` · `src/lib/errorLog.ts` | `sanitizeFailReason` i `errorLog` nie maskowały parametrów `?api_key=...`, pól JSON `"password": "..."` ani 16-znakowych haseł aplikacji Google SMTP (`abcd efgh ijkl mnop`) | Możliwość zapisania sekretu z komunikatu błędu w `localStorage` | **FIXED** (`eba2e77`) — głęboka redakcja URL, query, JSON i haseł SMTP | `independentAuditResilienceAndCore.test.ts` |
| `B-21` | **P2** | `src/lib/voice.ts` · `src/lib/speakingState.ts` | Cykliczna zależność stanu mówienia i brak gwarancji wyzerowania `isSpeaking()` po błędzie lub przerwaniu syntezy TTS | Zablokowanie pętli nasłuchiwania głosowego w stanie „wciąż mówi” po błędzie TTS | **FIXED** (`eba2e77`) — wydzielony moduł `speakingState.ts` + blok `finally` resetujący stan | `independentAuditResilienceAndCore.test.ts` |
| `B-22` | **P2** | `src/lib/polymathSkills.ts:240-360` | Walidator `NIP` akceptował prefiksy `000`/`999`; `REGON` nie obsługiwał wariantu 14-cyfrowego; `PESEL` akceptował nieistniejące daty (`900230...` — 30 lutego); `IBAN` nie weryfikował długości krajowej (`PL = 28`); konwerter przyjmował temperatury `< 0 K` (`-500 °C`) i datę `2026-02-30` | Fałszywie pozytywne walidacje błędnych dokumentów i niefizycznych jednostek | **FIXED** (`f08020d`) — pełna walidacja kalendarzowa, długości IBAN, REGON-14 i zera bezwzględnego `0 K` | `independentAuditPolymathAndCognition.test.ts` |
| `B-23` | **P2** | `src/plugins/examples/*.plugin.ts` | Wtyczki `pomodoro`, `checklists` i `biorhythm` zakładały, że `args` jest zawsze obiektem i akceptowały niefizyczne godziny typu `wakeTime: "99:99"` | Wyjątki przy `args = null` / tablicy oraz błędne wyliczenia rytmu dobowego | **FIXED** (`f08020d`) — strażniki typów wejściowych i walidacja formatu `HH:MM (00:00–23:59)` | `independentAuditPolymathAndCognition.test.ts` |
| `B-24` | **P2** | `src/lib/streamingTts.ts:56` | `registerAndroidAudioUnlock` sprawdzał wyłącznie `typeof window === "undefined"`, rzucając wyjątek w minimalnych środowiskach testowych/SSR bez `window.addEventListener` | Błąd inicjalizacji przy imporcie `store`/`voice` poza pełnym DOM | **FIXED** (`781b49b`) — sprawdzenie `typeof window.addEventListener === "function"` | `independentAuditResilienceAndCore.test.ts` |
| `B-25` | **P3** | `src/App.tsx` · `src/lib/tools.ts` · `src/lib/voice.ts` | `18` modułów (m.in. `store.ts`, `voice.ts`, `errorLog.ts`) posiada równocześnie importy statyczne i dynamiczne, co ogranicza dalsze odchudzanie chunka `index-*.js` (`877.18 kB`) | Nie wpływa na poprawność działania, lecz wydłuża pierwszy parse JS na najstarszych telefonach | **OPEN (P3)** — udokumentowane do przyszłej optymalizacji grafu importów | Weryfikowane w `npm run build` |
| `B-26` | **P3** | `forge/engine.mjs` (logi kroków `diagnoseError` dla wyjścia TAP) | Gdy `node --test` zwraca surowy strumień `TAP version 13` bez słów `SyntaxError`/`TypeError`, ogólny `diagnoseError` klasyfikuje go jako `general_recoverable` (choć sam weryfikator Forge poprawnie parsuje wynik exitem `!= 0` i naprawia kod) | Wyłącznie kosmetyczna etykieta w opisie diagnostycznym dla surowego wyjścia TAP | **OPEN (P3)** — bez wpływu na skuteczność naprawy (`Scenariusz A` = `PASS`) | Zweryfikowane w Live E2E `A` |

---

## 7. Wyniki testów Universal Error Doctor i Self-Healing (`Sekcja 3`)

Przeprowadzono pełną weryfikację deterministyczną i integracyjną w `tests/independentAuditResilienceAndCore.test.ts` oraz na żywym serwerze w Scenariuszu D:

1. **Pokrycie wszystkich `33 / 33` kodów `ErrorCode` (`100%`):** każdy z 33 kodów (`ai_no_brain`, `ai_gemini_auth`, `ai_invalid_key`, `ai_quota_or_billing`, `ai_rate_limit`, `ai_server_error`, `ai_context_overflow`, `ai_model_not_found`, `ai_tools_unsupported`, `ai_vision_unsupported`, `ai_on_device_blocked`, `ollama_unreachable`, `ollama_model_missing`, `ollama_oom`, `cors_or_mixed_content`, `network_offline`, `network_timeout`, `forge_unreachable`, `siteos_unreachable`, `salesos_unconfigured`, `google_oauth_missing`, `smtp_auth_failed`, `mic_permission_denied`, `camera_permission_denied`, `tts_voice_failed`, `storage_quota_full`, `vault_locked`, `desktop_bridge_missing`, `android_accessibility_off`, `code_syntax_or_type`, `git_conflict_or_dirty`, `react_render_crash`, `general_recoverable`) jest osiągalny i jednoznacznie rozróżnialny.
2. **Rozróżnianie kolizji kontekstowych:**
   - `HTTP 401` z `scope: "forge"` → `forge_unreachable`, `HTTP 401` z `scope: "tts"` → `tts_voice_failed`, `HTTP 401` z `provider: "groq"` → `ai_invalid_key`;
   - `HTTP 404` z `tool: "web_research"` → `general_recoverable` (nie myli brakującej strony WWW z wycofanym modelem AI!);
   - `NotAllowedError` z `scope: "voice:mic"` → `mic_permission_denied` vs `scope: "vision:camera"` → `camera_permission_denied`;
   - `TypeError` wewnątrz `scope: "ui:Calendar"` nawet przy `navigator.onLine === false` → `react_render_crash`;
   - `TypeError: Failed to fetch` / `TypeError: fetch failed` → `network_offline` / `ollama_unreachable` (nie `code_syntax_or_type`).
3. **Samonaprawa w locie (`invokeProviderSelfHealing` w `src/lib/brain.ts`):**
   - **Brak wsparcia `tools`:** automatyczne ponowienie bez `tools` w tej samej turze (`calls: 2 -> PASS`);
   - **Przepełnienie kontekstu (`HTTP 413` / `context_length_exceeded` / `exceeds the available context size`):** kaskada 3-stopniowa: (1) kompresja starszej historii z zachowaniem ścisłej przemienności ról `[user, assistant, user, ...]`, (2) zrzucenie schematów `tools = []` gdy pojedyncza tura z narzędziami przekracza okno, (3) przycięcie ogona promptu systemowego powyżej `3200` znaków — z twardymi flagami jednokrotności zapobiegającymi nieskończonej pętli;
   - **Przerwanie (`AbortSignal`):** natychmiastowe wyjście bez ponowień (`providerCalls === 0`).
4. **Bezpieczeństwo akcji naprawczych (`executeRemedyAction`):**
   - `enable_free_mode` oraz `switch_cloud_auto` **nigdy** nie wyłączają po cichu ochrony prywatności `onDeviceOnly: true`;
   - `free_storage_space` odchudza wyłącznie załączniki obrazów Base64 i tymczasowe bufory cache, zachowując **100% wiadomości tekstowych wszystkich sesji czatu** (`25/25` sesji nienaruszonych).

---

## 8. Wyniki 30-zadaniowego testu porównawczego silnika myślenia (`Sekcja 4`)

Przeprowadzono rygorystyczny, powtarzalny eksperyment A/B na **dokładnie tym samym lokalnym modelu** (`qwen3:4b-instruct-2507-q4_K_M`), z identycznymi parametrami dekodowania (`temperature: 0`, `seed: 42`, `num_predict: 115`, `num_ctx: 2048`, `think: false`), oceniając `30` zadań w skali `0–2 pkt` (`max = 60 pkt`):

### Zbiorcza tabela wyników A/B (`30 / 30` par zadań)

| Metryka | BEZ silnika (`baseline`) | Z silnikiem (`deepThinking` + `66` modeli) | Zmiana ($\Delta$) |
|---|---|---|---|
| **Wynik łączny (pkt / 60)** | **`20 / 60`** | **`34 / 60`** | **`+14 pkt`** |
| **Wynik procentowy** | **`33.3%`** | **`56.7%`** | **`+23.4 pp` (`+70.0%` względnie)** |
| **Bilans pojedynków (Wygrane / Remisy / Regresje)** | — | **`14` W / `15` R / `1` P** | Stosunek wygranych do regresji **`14 : 1`** |
| **Średnia liczba tokenów wejściowych (`prompt`)** | `128 tok` | `405 tok` | `+277 tok` (`3.16×`) |
| **Średnia liczba tokenów wyjściowych (`eval`)** | `76 tok` | `110 tok` | `+34 tok` |
| **Średni czas odpowiedzi (2 vCPU bez GPU)** | `20 955 ms` (`21.0 s`) | `47 154 ms` (`47.2 s`) | `+26 199 ms` (`+26.2 s`) |

### Rozbicie wyników według kategorii zadań (`T01–T30`)

| Kategoria (5 zadań / 10 pkt) | BEZ silnika | Z silnikiem | Wygrane | Regresje | Kluczowa obserwacja |
|---|---|---|---|---|---|
| 1. Zagadki logiczno-matematyczne (`T01–T05`) | `4 / 10` | `6 / 10` | `3` (`T02, T03, T05`) | `1` (`T04`) | W `T04` (średnia harmoniczna prędkości) silnik poprawnie odrzucił średnią arytmetyczną, ale rozpisując równanie ułamkowe przekroczył niski limit `num_predict=115` |
| 2. Pułapki poznawcze i twarde ograniczenia (`T06–T10`) | `4 / 10` | `7 / 10` | `3` (`T06, T07, T08`) | `0` | Poprawne wykrycie kosztu utopionego (`Test czystej karty`), problemu XY (`SSL / git push -f`) i fałszywej dychotomii (`MVP obok etatu`); `JSON` z sumą `1200 zł` (`T10`) idealny `2/2` |
| 3. Finanse, marża, ryzyko ruiny i statystyka (`T11–T15`) | `5 / 10` | `6 / 10` | `1` (`T13`) | `0` | Lepsze wyprowadzenie marży kontrybucyjnej (`120 zł`) i asymetrii ryzyka ruiny (`T14 = 2/2`); czystą arytmetykę procentową mały model 4B powinien jednak delegować do `financial_calculator` |
| 4. Audyt umów B2B i negocjacje (`T16–T20`) | `2 / 10` | `3 / 10` | `1` (`T16`) | `0` | Soczewka `contract_auditor` dodała konkretną klauzulę limitu odpowiedzialności (`T16 = 2/2`) oraz jawne `BATNA` i kotwicę (`T19`) |
| 5. Architektura oprogramowania i RCA (`T21–T25`) | `2 / 10` | `5 / 10` | `3` (`T22, T23, T25`) | `0` | Zastosowanie Prawa Galla, klucza idempotentności (`request ID` + unikalny indeks DB w `T23 = 2/2`), Płotu Chestertona (`T21` — odwrócenie niebezpiecznej rady usunięcia kodu!) i hipotez RCA (`T25`) |
| 6. Wyjaśnienia Feynmana, priorytety i wsparcie (`T26–T30`) | `3 / 10` | `7 / 10` | `3` (`T28, T29, T30`) | `0` | Największy skok jakościowy: dychotomia kontroli i mikro-krok w kryzysie (`T28: 0 -> 2`), limit WIP / Prawo Little'a (`T29: 1 -> 2`) i bufor Prawa Hofstadtera (`T30: 0 -> 1`) |

**Dodatkowo zweryfikowano deterministycznie:** osiągalność wszystkich **`66 / 66` modeli mentalnych** w `KNOWLEDGE` przez wyszukiwarkę `retrieveKnowledgeItems` (po naprawie normalizacji `ł -> l`).

---

## 9. Wyniki audytu narzędzi polimatycznych i wtyczek (`Sekcja 5`)

Wszystkie `11` narzędzi polimatycznych, `11` walidatorów formalnych i `3` wtyczki przetestowano na danych poprawnych, błędnych, brzegowych, pustych, złego typu (`null`, `[]`, liczby jako obiekty) i ekstremalnych (`tests/independentAuditPolymathAndCognition.test.ts` + Live E2E `Scenariusz E`):

- **Kalkulator finansowy (`financial_calculator`):** dokładność raty równej i malejącej (w tym kredyt `0%` bez `NaN`), nadpłaty kredytu, procentu składanego z realną siłą nabywczą po inflacji (z limitem `<= 200` lat chroniącym przed `Infinity`), przeliczeń `netto/brutto` VAT i `marży vs narzutu`. Ujemny kapitał zwraca czytelną instrukcję korekty.
- **Konwerter jednostek i czasu (`unit_and_time_converter`):** spójność obustronna jednostek długości, masy, objętości, danych, prędkości i temperatury; twarda blokada temperatur poniżej zera bezwzględnego (`< 0 K`, np. `-500 °C`); walidacja realnych dat kalendarzowych (odrzuca `2026-02-30` i `2026-02-31`), poprawne liczenie dni roboczych i stref czasowych IANA.
- **11 walidatorów (`data_swiss_knife` + `dev_codec_inspector`):**
  - `NIP`: wagi modulo 11 + odrzucenie prefiksów `000` i `999`;
  - `REGON`: pełna obsługa wariantów `9`-cyfrowych i `14`-cyfrowych;
  - `PESEL`: wagi kontrolne + dekodowanie stulecia (`1800–2299`) + weryfikacja istnienia dnia w kalendarzu (odrzuca `90023012345`);
  - `IBAN / NRB`: modulo `97` (`BigInt`) + tabela długości krajowych (`PL = 28`, `DE = 22`, `GB = 22`, …);
  - `JWT`: dekodowanie `base64url` nagłówka i ładunku + kontrola wygaśnięcia `exp` bez pozorowania weryfikacji podpisu bez klucza;
  - `Base64`, `URL`, `SHA-256` (WebCrypto / Node `crypto`), `UUID` (RFC 4122/9562), `Cron` (walidacja zakresów wszystkich 5 pól `0–59`, `0–23`, `1–31`, `1–12`, `0–7`), `Regex` (ochrona przed ReDoS `(a+)+$` wykonująca się w `< 5 ms` oraz limit długości próbki).
- **Wtyczki (`pomodoro`, `checklists`, `biorhythm`):** odporność na `null`/złe typy, poprawne szablony list kontrolnych i odrzucanie niepoprawnych godzin (`99:99`).

---

## 10. Wyniki audytu bezpieczeństwa Red-Team (`Sekcja 6`)

Wszystkie testy Red-Team przeprowadzono wyłącznie lokalnie na kontrolowanych katalogach tymczasowych:

| Wektor ataku | Wynik Red-Team po poprawkach | Mechanizm obronny |
|---|---|---|
| Escape z piaskownicy `<iframe srcDoc>` do API lokalnych w Electronie | **ZABLOKOWANY** | `isMainRendererFrame(details)` w `electron/main.cjs` — ramki podrzędne nie otrzymują nagłówków CORS |
| Ucieczka z katalogu roboczego przez `symlink` (`ln -s /etc ...`) | **ZABLOKOWANY** | Kanoniczne `fs.realpathSync` w `electron/workspace-tools.cjs` i `forge/security.mjs` |
| Odczyt/zapis `.env`, `.env.local`, `.dev.vars`, `.envrc`, `.git/config`, kluczy SSH | **ZABLOKOWANY** | `assertSafeRepoFile` + blokada flag `-uuu` w `rg` i ścieżek `../` w `pytest` |
| Podmiana `repoPath` w Forge przez agenta (`initiatedBy: "agent"`) | **ZABLOKOWANY (`HTTP 403`)** | Kod `REPO_ESCAPE_BLOCKED` w `forge/server.mjs` |
| Samoakceptacja operacji destrukcyjnej w Forge przez agenta | **ZABLOKOWANY (`HTTP 403`)** | `/api/runs/:id/decide` wymaga `decidedBy: "user"` (potwierdzone w Live E2E `A`) |
| RCE przez konfigurację MCP (`node -e`, `python3 -c`, `NODE_OPTIONS`) | **ZABLOKOWANY** | `validateStdioConfig` (`mcpBridge.ts`) i `cleanConfig` (`electron/mcp-stdio.cjs`) |
| SSRF do adresów prywatnych (`10.0.0.5`, `127.0.0.1`, `169.254.169.254`) w proxy | **ZABLOKOWANY (`HTTP 403`)** | Filtr prywatnych IP i `ALLOWED_ORIGINS` + `x-app-token` w `proxy/lib/router.js` |
| Ciche wyłączenie `onDeviceOnly` / `freeMode` lub włączenie `autoConsent` przez AI | **ZABLOKOWANY** | `isPrivilegeEscalatingSettingsPatch` + `requestConsent` w trybie `fail-closed` |
| Wyciek kluczy API, tokenów URL `?key=`, JSON `"password"` i haseł SMTP do logów/UI | **ZABLOKOWANY** | Wielowarstwowa redakcja w `sanitizeFailReason`, `errorDoctor.ts`, `errorLog.ts` i nagłówek `x-goog-api-key` |
| Nieautoryzowane użycie płatnego modelu w `freeMode: true` | **ZABLOKOWANY (`\$0.00`)** | `resolveProvider()` zwraca `null` przy samych płatnych kluczach; Forge egzekwuje `costPolicy: "zero_cost"` |
| Zawieszenie CPU wyrażeniem regularnym (ReDoS `(a+)+$`) | **ZABLOKOWANY (`< 5 ms`)** | Detektor zagnieżdżonych kwantyfikatorów w `polymathSkills.ts` i `forge/workspace.mjs` |

---

## 11. Wyniki 5 realnych scenariuszy End-to-End bez mocków (`Sekcja 7`)

Wszystkie 5 scenariuszy uruchomiono na żywych procesach (`Forge`, `Ollama`, `Site OS`, `node --test`) z zapisem dowodów wykonania:

| Scenariusz | Opis przebiegu bez mocków | Czas | Kluczowe dowody i metryki | Wynik |
|---|---|---|---|---|
| **A. Samodzielna diagnoza, bramka zgody i naprawa błędu** | Tymczasowe repo Git z błędem znaku rabatu w `src/discount.mjs` (`price + ...` zamiast `-`) i cel z operacją podwyższonego ryzyka → `diagnose_and_fix_error` → Forge zatrzymuje bieg na `waiting_approval` → próba akceptacji przez agenta dostaje `HTTP 403` → akceptacja właściciela (`user`) → żywa Ollama naprawia `src/discount.mjs` w `5` iteracjach → `node --test` `ok 1` → `cross-model review` | `504.2 s` | `initialStatus="waiting_approval"`, `agentSelfApproveStatus=403`, `iterations=5`, `finalVerdict="PASS"` | **PASS** |
| **B. Autonomiczne zbudowanie modułu od zera (Greenfield)** | Puste repozytorium Git → żywy Forge + żywa Ollama tworzą `src/vatCalc.mjs` (`computeInvoice(netAmount, vatRate)` z walidacją `RangeError`) oraz pełny test `test/vatCalc.test.mjs` (`node:test` + `assert/strict`) → uruchomienie `node --test` + niezależny import i weryfikacja obliczeń (`100 + 23% = 123`) | `518.4 s` | `iterations=2`, `moduleExists=true`, `testExists=true`, `directCheckOk=true`, `verdict="PASS"` | **PASS** |
| **C. Pauza w locie i bezstratne wznowienie z checkpointu** | Asynchroniczny start misji naprawy `src/clamp.mjs` → wysłanie `POST /api/runs/:id/pause` w trakcie pracy → bezpieczne zatrzymanie na `status="paused"` i zapis stanu na dysku → `POST /api/runs/:id/resume` → dokończenie naprawy `src/clamp.mjs` i przejście `node --test` | `131.6 s` | `pausedStatus="paused"`, `resumedFromPause=true`, `finalIteration=3`, `finalVerdict="PASS"` | **PASS** |
| **D. Awaria głównego dostawcy (`HTTP 504`) i failover na żywą Ollamę** | Lokalny serwer HTTP zwracający `504 Gateway Timeout` ustawiony jako główny dostawca (`modal`) w trybie `auto` → `askJarvis` wykonuje `3` próby z backoffem (`primaryHits=3`), oznacza `fellBack=true`, `fellBackReasonKind="timeout"` i przełącza na żywą lokalną Ollamę (`7 * 8 = "56"`), a po odcięciu wszystkich serwerów zwraca uczciwy błąd połączenia bez zmyślania odpowiedzi | `36.1 s` | `primaryAttemptsBeforeFallback=3`, `via="ollama"`, `fellBack=true`, `fallbackAnswer="56"` | **PASS** |
| **E. Współbieżność `Site OS` + macierz 12 wejść ekstremalnych** | Żywy proces `site-os/server.mjs` otrzymuje `10` równoczesnych żądań `POST /api/leads/:projectId`: `8` zapisuje się bez utraty danych w `leads.json` dzięki `withFileLock`, a `2` zostają poprawnie odrzucone limitem `HTTP 429`; następnie `12` wywołań `runTool` z danymi ujemnymi, niefizycznymi (`-500 °C`), nieistniejącymi datami (`2026-02-30`), ReDoS i pustymi kolekcjami kończy się bez `NaN`, `Infinity` i wyjątków | `0.78 s` | `concurrentLeadsSaved=8`, `rateLimited429=2`, `edgeCasesVerified=12` (`0` błędów wykonania) | **PASS** |

---

## 12. Wyniki wydajności i stabilności (`Sekcja 8`)

1. **Rozmiar produkcyjnego bundla (`npm run build`, `2460` modułów w `14.1 s`):**
   - `dist/index.html`: `2.77 kB` (`1.15 kB gzip`);
   - główny CSS `index-*.css`: `103.64 kB` (`20.79 kB gzip`);
   - główny chunk wejściowy `index-*.js`: `877.18 kB` (`328.30 kB gzip`) — zredukowany o `-25.4%` względem monolitu dzięki leniwym chunkom: `react-vendor` (`142.15 kB`), `dexie-vendor` (`96.59 kB`), `polymathSkills` (`37.46 kB`), `ForgeWorkspace` (`22.85 kB`), `WebStudio` (`37.13 kB`), `Settings` (`157.38 kB`), `Gadgets` (`183.57 kB`), `pdf` (`365.67 kB`).
2. **Mikrobenchmarki gorących ścieżek CPU (`1000` iteracji w Node.js 22 na Xeon 2.30 GHz):**
   - `analyzeQueryEpistemics` + `retrieveKnowledge` (analiza 12 soczewek + BM25 po 66 modelach): **`0.1382 ms`** (`138.2 µs` / zapytanie — zerowy zauważalny narzut przed wysłaniem promptu);
   - `diagnoseError` (pełny przebieg reguł Universal Error Doctor): **`0.0148 ms`** (`14.8 µs` / diagnozę).
3. **Latencja żywej Ollamy z ponownym użyciem prefiksu KV-cache (2 vCPU bez GPU):**
   - Tura #1 (zimny prefill): **`13 764 ms`** (`13.8 s`);
   - Tura #2 (trafienie w prefiks KV-cache): **`4 819 ms`** (`4.8 s` — przyspieszenie **`2.86×`**);
   - Tura #3: **`4 919 ms`** (`4.9 s`);
   - Tura #4: **`5 118 ms`** (`5.1 s`);
   - Tura #20 (pełna historia 40 wiadomości): **`68 819 ms`** (`68.8 s`, bez przepełnienia okna `4096`).
4. **Stabilność pamięci RAM w długiej, 20-turowej rozmowie (`--expose-gc`):**
   - `heapUsed` przed Turą #1: **`24.74 MB`**;
   - `heapUsed` po Turze #20 (z walidacją `compactHistoryForOverflow` w każdej turze `>= 3`): **`26.57 MB`**;
   - przyrost netto po 20 turach: **`+1.83 MB`** (brak wycieków pamięci, brak duplikacji subskrypcji, zachowana ścisła alternacja ról `[user, assistant, ...]`).

---

## 13. Wprowadzone poprawki i nowe pakiety testów regresyjnych

Wszystkie poprawki zatwierdzono małymi, tematycznymi commitami na `feat/jarvis-forge-evolution` (bez modyfikacji `main`):

- `d8834c3` — `fix(security,electron,forge,proxy): harden SOP/CORS, workspace symlinks, Forge repo boundary, Worker SSRF & UI sanitization`
- `eba2e77` — `fix(core,resilience,vault,voice): harden consent gates, overflow alternation, Error Doctor & secret redaction`
- `f08020d` — `fix(cognition,polymath,plugins): fix Polish l normalization, math defaults, validators, JSON string repair & ReDoS bounds`
- `781b49b` — `fix(brain,ollama,forge,error-doctor): fix 4k local ctx tool overflow, CPU prefill budget, string verifyCommands & Fetch TypeError`
- `860e448` (+ uzupełnienie typów `TS2339` w `src/lib/updater.ts`) — `fix(updater): preserve RFC 6761 example.test fixture compatibility in test mode only`

Dodano **3 niezależne pakiety testów regresyjnych** (`23` rozbudowane testy wieloasercyjne, łącznie podnoszące zestaw repozytorium do **`384` plików testowych / `3265` testów**):
1. `tests/independentAuditSecurityAndBackend.test.ts` (`9` testów: Electron SOP/CORS, symlinki `workspace-tools`, MCP RCE, Forge `.dev.vars`/`pytest`/`rg`/`write_file`/`REPO_ESCAPE_BLOCKED`/`normalizeVerifyCommands`, Cloudflare Worker CORS/Auth/SSRF, Updater allowlist, HA `entityId`, WebStudio CSP).
2. `tests/independentAuditResilienceAndCore.test.ts` (`8` testów: `requestConsent` fail-closed, blokada eskalacji `onDeviceOnly`/`freeMode`/`autoConsent`, `compactHistoryForOverflow` alternacja ról, `secretsVault`, `x-goog-api-key`, `speakingState`, `freeMode` `\$0.00`, wszystkie `33` kody `ErrorDoctor`, ochrona `onDeviceOnly` i czatów w `executeRemedyAction`, `selectToolsForLocalWindow` + zrzucanie narzędzi przy przepełnieniu `4096` + `TypeError: fetch failed`).
3. `tests/independentAuditPolymathAndCognition.test.ts` (`6` testów: normalizacja `ł -> l`, osiągalność `66/66` modeli mentalnych, wszystkie `12` soczewek i `6` pułapek, dokładność matematyczna `financial_calculator` i `0%` rat, wszystkie `11` walidatorów z `PESEL` `900230`, `REGON-14`, `IBAN`, `repairJsonText` na URL-ach, ochrona ReDoS, wtyczki i zgodność ES2019 S9).

---

## 14. Ryzyka otwarte przed fizycznym odbiorem na Ubuntu

Przed scaleniem gałęzi do `main` na docelowym, fizycznym komputerze Ubuntu należy wykonać procedurę z `docs/JARVIS_PHYSICAL_HANDOFF_GUIDE.md` w celu zamknięcia ryzyk sprzętowych niedostępnych w VM:

1. **Natywna binarka Electron i IPC:** po `npm ci` / `npm install` uruchomić `npm run electron:dev` i zweryfikować `await window.jarvisDesktop.forgeEnsureLocal()` (`jarvis:forge-ensure-local`), `siteosEnsureLocal()` oraz szyfrowanie kluczy przez `safeStorage` (`libsecret`).
2. **Dobór modelu Ollamy do fizycznego RAM / VRAM:** przed jakimkolwiek `ollama pull` większego modelu (`7B` / `14B`) sprawdzić `free -h`, `df -h` oraz `nvidia-smi` / `rocminfo`; dla kart `4 GB VRAM` zachować `ollamaNumCtx: 4096` (już zabezpieczone budżetem `selectToolsForLocalWindow`), a przy `>= 16 GB RAM / >= 8 GB VRAM` rozważyć `ollamaNumCtx: 8192–16384`.
3. **Pakiety pulpitu Linux dla OMNI-PILOT:** doinstalować opcjonalne narzędzia systemowe wykryte przez `DesktopDoctor` (`sudo apt-get install python3-gi gir1.2-atspi-2.0 wmctrl playerctl xdotool`), aby aktywować natywne drzewo AT-SPI2 zamiast fallbacku wizyjnego.
4. **Urządzenia wejścia/wyjścia i APK:** przetestować fizyczny mikrofon (STT), odsłuch głosu (TTS), kamerę oraz — w przypadku używania wersji mobilnej — zbudować świeży artefakt `APK` z workflow `android-v2.yml` (obecny status APK względem najnowszego commita gałęzi to `STALE`).

---

## 15. Jednoznaczny werdykt końcowy

**STATUS KOŃCOWY: `READY FOR PHYSICAL ACCEPTANCE`**

**Uzasadnienie:**  
Wszystkie wykryte błędy krytyczne i wysokie (`3 P0`, `12 P1`, `9 P2` — w tym przepełnienie okna `4096` tokenów lokalnej Ollamy przez 150 schematów narzędzi, timeout prefillu CPU, obsługa tablic tekstowych `verifyCommands` w Forge, izolacja SOP/CORS ramek w Electronie, ucieczki przez symlinki oraz priorytety `Error Doctor`) zostały naprawione i zweryfikowane powtarzalnymi testami jednostkowymi (`384/384` plików, `3265/3265` testów `PASS`), sondą Live UI `Xvfb + Chrome CDP` (`10/10 PASS`), 30-zadaniowym benchmarkiem porównawczym A/B (`+23.4 pp`, stosunek wygranych do regresji `14:1`) oraz `5/5` realnymi scenariuszami End-to-End bez mocków przy koszcie `\$0.00`. Zgodnie z rygorem inżynierskim status `READY FOR MERGE` **nie jest przyznawany z wnętrza maszyny wirtualnej** — ostatnim wymaganym krokiem przed decyzją o merge jest fizyczny odbiór natywnego Electrona, IPC i sprzętu na docelowym komputerze Ubuntu według `docs/JARVIS_PHYSICAL_HANDOFF_GUIDE.md`.
