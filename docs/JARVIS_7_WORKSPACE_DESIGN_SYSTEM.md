# JARVIS 7.0 — Design System: Obsidian Sovereign Studio 2.0 (P1)

## 1. Zestawienie tokenów projektowych (`src/styles/tokens.css`)

| Grupa | Token | Ciemny motyw (`:root`) | Jasny motyw (`body.theme-light`) | Rola |
|---|---|---|---|---|
| **Tła** | `--oss-bg-0` | `#060a12` | `#eef2f6` | Tło bazowe workspace’u |
| **Tła** | `--oss-bg-1` | `#0b1120` | `#f8fafc` | Główna przestrzeń robocza modułu |
| **Tła** | `--oss-bg-2` | `#111827` | `#ffffff` | Nagłówki, breadcrumbs, statusbar |
| **Powierzchnie** | `--oss-surface` | `#0f172a` | `#ffffff` | Panele boczne i karty |
| **Powierzchnie** | `--oss-surface-raised` | `#172136` | `#f1f5f9` | Hover kontrolek / podniesione karty |
| **Granice i tekst** | `--oss-line` / `--oss-line-strong` | `rgba(148,163,184,0.16)` / `rgba(56,189,248,0.34)` | `rgba(15,23,42,0.13)` / `rgba(13,148,136,0.38)` | Siatka podziału i fokus |
| **Tekst** | `--oss-text` / `--oss-text-dim` | `#f1f5f9` / `#94a3b8` | `#0f172a` / `#475569` | Czytelność główna i opisy |
| **Akcenty / Stany** | `--oss-accent` | `#2dd4bf` | `#0d9488` | Aktywne akcje i wskaźniki IDE |
| **Stany** | `--oss-success` / `warning` / `error` / `simulated` | `#34d399` / `#fbbf24` / `#f87171` / `#a78bfa` | `#059669` / `#d97706` / `#dc2626` / `#7c3aed` | Etykiety statusów i symulacji |
| **Siatka 4 px** | `--oss-sp-1` .. `--oss-sp-10` | `4px` .. `40px` | bez zmian | Spójny rytm odstępów |
| **Kontrolki** | `--oss-ctl-h-sm` / `md` / `lg` | `28px` / `32px` / `36px` | bez zmian | Wysokości przycisków i inputów |
| **Shell** | `--oss-rail-w` / `collapsed` | `228px` / `62px` | bez zmian | Szerokość paska `CommandRail` |
| **Shell** | `--oss-statusbar-h` | `26px` | bez zmian | Dolny globalny pasek stanu |
| **Warstwy (z-index)** | `workspace` / `rail` / `drawer` / `dialog` / `dock` | `50` / `55` / `65` / `90` / `140` | bez zmian | Hierarchia nakładania okien |

---

## 2. Reguły wydajności pod Intel HD Graphics 2500 i LXQt

1. **Zero `backdrop-filter: blur()` w nowym Shellu:** W trybie `body.ows-shell` tło modułów używa jednolitej powierzchni `--oss-bg-0` (`backdrop-filter: none`), odciążając iGPU Ivy Bridge.
2. **Brak animacji wejścia modułów w `ows-shell`:** Przełączanie modułów odbywa się natychmiastowo (`animation: none`) przy zachowaniu izolacji `contain: layout paint` na kontenerze `.ows-root` i panelach `.ows-pane`.
3. **Throttling zdarzeń zmiany rozmiaru:** `ResizablePane` korzysta z `requestAnimationFrame` wyłącznie w trakcie aktywnego przeciągania splittera (zero pętli rAF w spoczynku).
4. **Auto-zwijanie `CommandRail` `< 1440 px`:** Na laptopach/monitorach `1366×768` i `1280×720` pasek automatycznie zwija się do `62 px` (o ile użytkownik sam nie przypiął ustawienia), zostawiając `1218–1304 px` szerokości roboczej dla modułu.
5. **Małe dialogi vs pełne workspace’y:** `Modal.tsx` (`variant="dialog"`) oraz `PermissionDialog.tsx` dodają `data-dialog="true"`, dzięki czemu okna zgód, promptów, aktualizacji i błędów zachowują kompaktową formę wyśrodkowanego dialogu ponad aktywnym workspace’em.
