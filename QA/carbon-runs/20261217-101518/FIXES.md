# REJESTR NAPRAW (PĘTLA NAPRAWCZA CARBON)

Wszystkie poprawki wykonano wyłącznie w izolowanym worktree [`/tmp/jarvis-carbon-fix`](file:///tmp/jarvis-carbon-fix) na gałęzi **`fix/carbon-desktop-operator-v2`** w atomowym commicie `efe9d32dc5696721af18588a1626a64dad5b3b4c` (**8 plików zmienionych, +654/-53 linie**; główny katalog [`/home/ubuntu/Jarvis-latest`](file:///home/ubuntu/Jarvis-latest) pozostał nietknięty na gałęzi `feat/jarvis-sovereign-nexus-v5`).

Pełny plik diffu znajduje się w [`evidence/worktree-fixes.patch`](file:///home/ubuntu/Jarvis-latest/QA/carbon-runs/20261217-101518/evidence/worktree-fixes.patch).

---

## Naprawa 1 — Stabilny start i pełna obsługa Playwright w `electron/browser-operator.cjs` (`+154/-3`)
- **Symptom (`T11`, `T13`, `T18`, `T30`):**
  1. Pierwsze uruchomienie `BrowserOperator` kończyło się błędem `electron.launch: Timeout 20000ms exceeded` ([`evidence/t11-browser-op-pre-fix.json`](file:///home/ubuntu/Jarvis-latest/QA/carbon-runs/20261217-101518/evidence/t11-browser-op-pre-fix.json)).
  2. `openTab()` rzucało nieobsłużony `TimeoutError` z `waitForEvent("window")` podczas ładowania wolniejszych stron (`T13`), gdy `await win.loadURL(targetUrl)` blokowało `app.evaluate`.
  3. `downloadResource()` zawsze nadawało nazwę `dl_<timestamp>.txt` i nie liczyło sumy kontrolnej `SHA-256` (`T18`).
  4. `fillSemantic()` używało `loc.fill()` dla elementów `<select>`, co kończyło się błędem w `T30`.
  5. `getPageContent()` ucinało linki do pierwszych 80 elementów DOM, pomijając zewnętrzne linki z artykułów Wikipedii (`T11`), i brakowało `findInPage()`.
- **Root cause:** Brak `--no-sandbox`, `--disable-gpu` i `app.disableHardwareAcceleration()` w hostcie Playwrighta na Linuxie (Intel HD 2500), wyścig `loadURL` przed złapaniem zdarzenia `window`, brak detekcji `<select>` w `fillSemantic` oraz brak pełnej obsługi pobierania i odczytu DOM.
- **Zmiana (skrót diffu):**
```diff
+if (typeof app.disableHardwareAcceleration === "function") app.disableHardwareAcceleration();
+app.commandLine.appendSwitch("no-sandbox");
+app.commandLine.appendSwitch("disable-gpu");
...
+    const [page] = await Promise.all([
+      this.app.waitForEvent("window", { timeout: 15000 }),
+      this.app.evaluate(async () => { await global.__jarvisOpenOperatorTab(); }),
+    ]);
+    if (url && url !== "about:blank") {
+      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
+    }
...
+    if (tag === "select") await loc.selectOption(String(value ?? ""), { timeout: 8000 });
+    else await loc.fill(String(value ?? ""), { timeout: 8000 });
```
- **Test regresji i powtórka:** `tests/browserOperator.test.ts` (14/14 PASS) oraz ponowne wykonanie testów `11–30` i `41–50` na żywym `BrowserOperator` (`PASS`).

---

## Naprawa 2 — Polskie UTF-8 (`xclip` fallback) i fokus po `WM_CLASS` (`wmctrl -lx`) w `electron/desktop-pilot.cjs` (`+57/-5`)
- **Symptom (`T04`, `T43`):**
  1. `focusWindow("featherpad")` zwracało `err:window-not-found`, ponieważ okno `FeatherPad` ma tytuł `"Bez tytułu"`, a `listWindows()` odpytywało wyłącznie `wmctrl -l` (bez `wmClass`).
  2. `typeUnicode()` bez przekazanego obiektu `clipboard` spadało do `xdotool type`, co na X11 gubiło polskie znaki i znaki specjalne (`"Zażółć gęślą jaźń — ąćęłńóśźż, €"` zamieniało się w `"Zaę gźl jaćł  , "`).
  3. Pod Openbox/LXQt samo `wmctrl -ia` nie zawsze gwarantowało synchronicznego aktywowania okna bez `xdotool windowraise` + `windowactivate --sync`.
- **Root cause:** Brak odczytu `wmClass` z `wmctrl -lx`, zbyt krótki czas oczekiwania (`120 ms`) przy wklejaniu X11 oraz użycie `xdotool type` zamiast bezpiecznego schowka `xclip` (ze `stdio: ["pipe","ignore","ignore"]`).
- **Ważna uwaga kontraktowa (`electron/linux-keyboard.cjs`):** Sprawdzenie `tests/linuxKeyboard.test.ts` wykazało, że test bezpieczeństwa w linii 35 celowo wymaga odrzucania znaków spoza ASCII na kanale `createLinuxKeyboard().type` (`err:linux-text-unsupported`). Kontrakt ten celowo zachowano; pełny zapis UTF-8 w desktopie JARVIS-a realizuje `desktop-pilot.cjs` `typeUnicode()`.
- **Test regresji i powtórka:** `tests/desktopPilot.test.ts` (6/6 PASS), `tests/linuxKeyboard.test.ts` (8/8 PASS), nowy test w `tests/carbonOperatorRegressions.test.ts` oraz powtórka na żywym `DISPLAY=:0` (`T04-afterfix` oraz `T43-retry` -> oba `PASS`).

---

## Naprawa 3 — Ścisłe, jednorazowe zatwierdzenia głosowe wiązane z akcją (`src/lib/voiceConsent.ts` `+326/-1`, `src/lib/browserOperator.ts` `+33/-8`, `src/components/PermissionDialog.tsx` `+15/-4`)
- **Symptom (`T24`, `T25`, `T28`, `T32`, `T34`):**
  - Przed naprawą `parseVoiceConsent("tak")` i `parseVoiceConsent("okej")` zwracały `"yes"` bez wiązania zgody z konkretną akcją/domeną/kontem/treścią ([`evidence/t24-voice-consent-pre-fix.json`](file:///home/ubuntu/Jarvis-latest/QA/carbon-runs/20261217-101518/evidence/t24-voice-consent-pre-fix.json)).
  - Brakowało automatycznego unieważniania zgody po edycji komentarza, limitu TTL/jednorazowości oraz progu pewności STT (`confidence < 0.72`).
- **Root cause:** Jeden wspólny, uproszczony parser `"tak"/"okej"` był używany zarówno do lekkich zapytań lokalnych, jak i do akcji o skutkach zewnętrznych.
- **Zmiana:** Zachowano `parseVoiceConsent()` dla lekkich dialogów UI (`tests/voiceConsent.test.ts` 6/6 PASS) i dodano `parseStrictActionVoiceConsent()`, `createPendingActionApproval()`, `evaluateVoiceApprovalAttempt()`, `invalidateApprovalIfChanged()` i `consumeVerifiedApproval()` oraz integrację z `guardAndExecuteBrowserClick()` i komunikatem w `PermissionDialog.tsx`.
- **Test regresji i powtórka:** `tests/carbonOperatorRegressions.test.ts` (4/4 PASS), `tests/voiceConsent.test.ts` (6/6 PASS) oraz testy `T23, T24, T25, T28, T30, T32, T34` (`PASS`).

---

## Naprawa 4 — Włączenie wsparcia dostępności AT-SPI2 w Electronie (`electron/main.cjs` `+3`)
- **Symptom (`T01`, `T03`):** `ui-tree.cjs` zwracało `0` węzłów dla głównego okna Electron `JARVIS · AI Assistant`, mimo że dla natywnego okna Qt (`FeatherPad`) zwracało `17` węzłów.
- **Root cause:** Renderer Chromium w Electronie pod X11 nie eksportuje drzewa AT-SPI2 bez wywołania `app.setAccessibilitySupportEnabled(true)`.
- **Zmiana:** Dodano `if (typeof app.setAccessibilitySupportEnabled === "function") app.setAccessibilitySupportEnabled(true);` w `app.whenReady()` w worktree (`electron/main.cjs`).
- **Status po naprawie:** Zmiana w worktree przechodzi `npm run build`; wymaga przełączenia uruchomionej instancji desktopowej JARVIS-a na kod z worktree, aby zweryfikować węzły AT-SPI2 w żywym głównym oknie (dlatego `T01` i `T03` pozostawiono uczciwie jako `PARTIAL`).

---

## Naprawa 5 — Brakujące polskie frazy głosowe w `src/lib/omniReflex.ts` (`+11/-3`)
- **Symptom (`T31`):** 4 z 12 testowych komend (`"otwórz przeglądarkę"`, `"pokaż listę okien"`, `"wróć"`, `"zatrzymaj"`) zwracały `null` zamiast szybkiej ścieżki lokalnego refleksu.
- **Zmiana:** Rozszerzono reguły w `parseOmniVoiceCommand()` dla fraz `"zatrzymaj"`, `"pokaż listę okien"`, `"wróć"` (`alt+left`) oraz `"otwórz <znana aplikacja>"` bez wymagania słowa `"program"`.
- **Test regresji i powtórka:** `tests/omniPilot.test.ts` (12/12 PASS), `tests/carbonOperatorRegressions.test.ts` oraz ponowne sprawdzenie `T31-after-fix` (`12/12` fraz rozpoznanych).

---

## Zbiorcza weryfikacja po ostatniej edycji w worktree (`/tmp/jarvis-carbon-fix`)
- **Vitest (`--maxWorkers=1`):** `Test Files 6 passed (6)`, `Tests 50 passed (50)` (`omniPilot.test.ts`, `desktopPilot.test.ts`, `linuxKeyboard.test.ts`, `carbonOperatorRegressions.test.ts`, `voiceConsent.test.ts`, `browserOperator.test.ts`).
- **Build (`tsc -b && vite build`):** `✓ built in 17.90s` (`2738 modules`, `0 errors`).
- **Nierozwiązane / zatrzymane po 3 próbach:** `Test 07` (`FAIL` — `Ctrl+S` i zapis w Qt dialogu `FeatherPad` bez dodatkowej nawigacji po drzewie pól `QFileDialog`).
