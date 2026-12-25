# ADR-0024: Misja M9 — Mapa odpowiedzialności i plan odchudzania `App.tsx` oraz `main.cjs`

- **Data:** 2026-12-25
- **Status:** Accepted (plan rundowy Strażnika — maks. 1 wydzielenie na noc)
- **Zmierzony stan bazowy (2026-12-25):**
  - `src/App.tsx`: `5956` linii
  - `electron/main.cjs`: `4108` linii

## Zasada bezpieczeństwa
Każdy krok M9 to ściśle 3 fazy: **(1) test charakteryzujący → (2) czyste wydzielenie bez zmiany zachowania → (3) te same testy + build + lint zielone**. Jeśli smoke test padnie, commit zostaje natychmiast cofnięty.

## Mapa odpowiedzialności — proponowane rundy wydzieleń
### `src/App.tsx` (`5956` → cel `< 3000`)
1. Runda 1: stałe pomocnicze, formatowanie czasu i proste selektory statusu → `src/lib/appShellHelpers.ts` (zero JSX/efektów).
2. Runda 2: obsługa skrótów klawiaturowych okna głównego → `src/hooks/useAppKeyboardShortcuts.ts`.
3. Runda 3: panel powiadomień / toastów statusowych → `src/components/AppToastLayer.tsx`.
4. Runda 4: sekcja dialogów potwierdzeń i modali ustawień → `src/components/AppModalsHost.tsx`.

### `electron/main.cjs` (`4108` → cel `< 2200`)
1. Runda 1: funkcje narzędziowe ścieżek i sanitizacji argumentów IPC → `electron/ipc-guards.cjs`.
2. Runda 2: handlery IPC odczytu stanu systemu / RAM / dysku → `electron/ipc-system-info.cjs`.
3. Runda 3: handlery IPC cyklu życia Forge (`forge:*`) → `electron/ipc-forge-bridge.cjs`.
4. Runda 4: handlery IPC eksportu i kopii zapasowych → `electron/ipc-backup.cjs`.

## Kryterium akceptacji każdej rundy
- Liczba linii pliku-giganta spada.
- Liczba testów nie maleje i istniejące testy charakteryzujące (`tests/giantExtractionCharacterization.test.ts`) przechodzą bez modyfikacji.
- Zgodność ES2019 w `src/` i brak nowych zależności npm.
