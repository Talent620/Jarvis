# JARVIS 7.0 — Raport Regresji Wizualnej i Jakości (BEFORE vs P1)

**Narzędzie pomiarowe:** `scripts/visual-snapshots.mjs` (`playwright-core@1.66.0` `_electron` na prawdziwej binarce Electrona 33.4.11 z izolowanym `JARVIS_USER_DATA_DIR`).

---

## 1. Porównanie wymiarów roboczych `BEFORE` (`0001ec1`) vs `P1`

| Ekran | Rozdzielczość | `BEFORE` Szer. × Wys. panelu | `P1` Szer. × Wys. panelu | Overflow (`P1`) | Status wizualny |
|---|---|---|---|---|---|
| `web` (Kreator Stron) | `1920×1080` | `920 × 1036 px` (modal) | **`1691 × 978 px`** (workspace) | `false` | `TESTED` |
| `forge` (Jarvis Forge) | `1920×1080` | `760 × 529 px` (mała karta) | **`1691 × 978 px`** (workspace) | `false` | `TESTED` |
| `goalStatus` (Autonomia) | `1920×1080` | `760 × 495.5 px` (mała karta) | **`1691 × 978 px`** (`WorkspaceLayout` 2 kol.) | `false` | `TESTED` |
| `sales` (CRM) | `1920×1080` | `920 × 1038 px` (modal) | **`1691 × 978 px`** (workspace) | `false` | `TESTED` |
| `impuls` (ImPULS CMS) | `1920×1080` | `1120 × 970.3 px` (modal) | **`1691 × 978 px`** (workspace) | `false` | `TESTED` |
| `settings` (Ustawienia) | `1920×1080` | `920 × 1036 px` (modal) | **`1691 × 978 px`** (workspace) | `false` | `TESTED` |
| `web` / `forge` / `goalStatus` / `sales` / `impuls` | `1366×768` | `760–920 px` (`railW: 228 px`) | **`1304 × 698 px`** (`railW: 62 px` auto) | `false` | `TESTED` |
| `web` / `forge` / `goalStatus` / `sales` / `impuls` | `1280×720` | `760–920 px` (`railW: 228 px`) | **`1218 × 650 px`** (`railW: 62 px` auto) | `false` | `TESTED` |
| `LiveDock` nad modułem (`Ctrl+Shift+L`) | `1280×720` | brak testu nad workspace | `300 × 153 px` widoczny (`x=964, y=479`) nad modułem `web` | `false` | `TESTED` |

---

## 2. Wybrane zrzuty dowodowe

- **Przed (`BEFORE`):** `docs/visual/before/web-1920x1080.png`, `docs/visual/before/forge-1920x1080.png`, `docs/visual/before/impuls-1920x1080.png`, `docs/visual/before/goalStatus-1920x1080.png`
- **Po P1 (`P1`):** `docs/visual/p1/web-1920x1080.png`, `docs/visual/p1/goalStatus-1920x1080.png`, `docs/visual/p1/impuls-1920x1080.png`, `docs/visual/p1/web-1280x720.png`, `docs/visual/p1/chat-1366x768.png`, `docs/visual/p1/live-dock-over-module.png`

---

## 3. Wyniki bramki testowej P1 (`maxWorkers: 2`)

- **Pełny baseline P0 (`scratch/iter2-baseline.txt`):** `7 failed | 446 passed (453 plików)`, `7 failed | 3995 passed (4002 testy)` w `223.64s`.
- **Pełny Vitest po P1 (`scratch/iter2-p1.txt`):** **`6 failed | 452 passed (458 plików)`**, **`6 failed | 4039 passed (4045 testów)`** w `214.88s` — **0 nowych regresji** (pozostałe 6 błędów to przedistniejące awarie z baseline: `colabModalParityAndPermissions`, `jarvisV633AsarPackaging`, `manual`, `modalMigrationGuard` [`ImpulsCenter.tsx`], `sheetFocusTrapAndToast` [`35 vs 34`], `trueDesktopAutonomyAudit` [`qterminal`]).
- **Nowe zestawy testów P1 (43 testy, 100% PASS):** `workspaceState.test.ts` (12/12), `workspaceNav.test.ts` (8/8), `capabilityGateway.test.ts` (12/12), `workspaceLayout.test.ts` (6/6), `workspaceShellCss.test.ts` (5/5).
- **Weryfikacja motywu jasnego (`body.theme-light`) w Electronie:** `PARTIAL` (tokeny i override CSS zweryfikowane testem `workspaceShellCss.test.ts`, bez osobnego zrzutu light-theme w tej bramce).
- **Uwaga kosmetyczna do kolejnego etapu (P2):** na zrzucie `chat-1366x768.png` pionowy pasek przewijania w zwiniętym `.cmd-rail-scroll` (62 px) ma domyślny jasny styl Chromia; warto zastosować dyskretny cienki scrollbar w P2.

---

## 4. Etap P2 — Przebudowa kluczowych środowisk pracy (`WorkspaceLayout`)

- **Zmierzone zrzuty (`docs/visual/p2/report.json`):** `24` zrzuty (`web`, `forge`, `goalStatus`, `tasks`, `projects`, `growthDay`, `sales`, `finance` w rozmiarach `1920×1080`, `1366×768`, `1280×720`).
- **Wyniki geometryczne:** `horizontalOverflow: false` (`0/24` przepełnień poziomych), wszystkie przebudowane moduły wypełniają cały obszar roboczy (`1691 × 978 px` na `1920×1080`, `1304 × 698 px` na `1366×768`, `1218 × 650 px` na `1280×720`).
- **Zweryfikowane zrzuty P2:** `docs/visual/p2/web-1920x1080.png`, `docs/visual/p2/forge-1920x1080.png`, `docs/visual/p2/finance-1920x1080.png`, `docs/visual/p2/web-1366x768.png`.
- **Poprawki wizualne wdrożone po przeglądzie PNG:** zastosowano cienki ciemny scrollbar również dla `.ows-main` i `.ows-pane` (zlikwidowano jasny pasek Chromium na `1366×768`), oraz rozdzielono przycisk `Puls Dnia` (`splitOpen`) w `visual-snapshots.mjs` od pełnego ekranu `growthDay`.
- **Testy bramki P2:** `webStudioIde.test.ts` (14/14 PASS), `p2Workspaces.test.ts` (11/11 PASS) oraz strażnicy (`webStudioFlow`, `interactiveSemantics`, `workspaceShellCss`, `horizonCommandCenterAndGalaxy`, `independentAuditSecurityAndBackend`, `ownerUnrestrictedAutonomy`) — łącznie `66/66 PASS`.

---

## 5. Etap P7 — Pełna weryfikacja wizualna `AFTER` i odbiór końcowy

- **Zakres zrzutów (`docs/visual/after/report.json`):** `72` unikalne widoki (`18` ekranów × `4` rozdzielczości: `1920×1080`, `1600×900`, `1366×768`, `1280×720`; `80` wpisów łącznie z powtórnymi zrzutami `agentWorkspace` i `impuls` po poprawkach stylistycznych) oraz `docs/visual/after/live-dock-over-module.png`.
- **Wyniki geometryczne:** `horizontalOverflow: false` (**`0` przepełnień poziomych** we wszystkich 80 pomiarach), `owsShell: true` na wszystkich ekranach.
- **Nowe moduły P3–P6 na zrzutach `AFTER` (`1920×1080`):**
  - `docs/visual/after/agentWorkspace-1920x1080.png` — 3-panelowy `Agent Workspace` (lista 10 ról z niezawijającymi się pigułkami profilu, graf DAG, inspektor modelu z `GPU MANUAL`).
  - `docs/visual/after/skillsManager-1920x1080.png` — katalog 13 domen `Skills Manager & MCP`, uprawnienia RiskGuard, dokumentacja `SKILL.md` i log weryfikacji.
  - `docs/visual/after/browserOperator-1920x1080.png` — izolowana sesja `persist:jarvis-operator`, pasek URL i selektorów semantycznych, `Accessibility Tree` i dziennik ochrony.
  - `docs/visual/after/electronicLab-1920x1080.png` — 12 kategorii magazynu po lewej, schemat PWM (SVG/KiCad) pośrodku, kalkulator strat i BOM vs magazyn po prawej.
  - `docs/visual/after/iotHub-1920x1080.png` — symulator warsztatowy jawnie oznaczony `SIMULATED`, profil `Anycubic Chiron (400×400×450 mm)` i zasady `Closed-Loop STATE ACK`.
  - `docs/visual/after/impuls-1920x1080.png` — `ImpulsCenter` w `WorkspaceLayout` (9 obszarów ImPULS w lewym panelu `.ows-list-btn`, 9 zakładek i prawy `Inspector BI & Strażnik`).
  - `docs/visual/after/live-dock-over-module.png` — pływający `LiveDock` (`300 × 153 px`, `x=964, y=479`) nad modułem `WebStudio` bez zasłaniania kontrolek roboczych.
