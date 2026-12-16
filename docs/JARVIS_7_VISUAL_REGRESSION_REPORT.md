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
