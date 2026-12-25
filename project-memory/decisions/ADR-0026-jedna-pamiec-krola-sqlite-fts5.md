# ADR-0026: Jedna Pamięć Króla (SQLite WAL + FTS5, migracja kopiująca)

- **Data:** 2026-12-25
- **Status:** Accepted (gałąź `feat/krol-zjednoczenie`)
- **Problem:** Pamięć Jarvisa jest rozproszona w ponad 10 magazynach (`IndexedDB`, `localStorage`, `jarvis-live/memory.sqlite`, `jarvis_neg_knowledge.sqlite`, `doc-brain-fts5.db`, `Postgres :5432`, `.jarvis-forge/memory.sqlite`, `goals-v1.json`, `~/.openjarvis/MEMORY.md`) oraz 7 modułach TS (`coreMemory`, `episodicMemory`, `procedureMemory`, `bossMemory`, `autonomousDriveMemory`, `memoryService`, `memory.ts`).

## Decyzja
1. **Jeden kanoniczny skarbiec lokalny (`electron/king-memory-vault.cjs`):** SQLite WAL + FTS5 (`unicode61 remove_diacritics 2`, uprawnienia pliku `0o600`, automatyczny fallback do atomowego JSON).
2. **5 warstw logicznych** w jednej tabeli `king_entries`:
   - `facts` — fakty o użytkowniku i projektach,
   - `episodes` — wydarzenia i ustalenia sesyjne,
   - `procedures` — wyuczone procedury i nawyki,
   - `preferences` — preferencje i reguły zgody właściciela,
   - `neg_knowledge` — wiedza „czego nie wiem” (zapobiega konfabulacjom).
3. **Metadane każdego wpisu:** `source`, `createdAt`, `updatedAt`, `confidence` (`0..1`), `privacyFlag` (`local_only` | `cloud_safe`), `forever` (`0|1`), `contentHash` (SHA-256 do deduplikacji).
4. **Migracja WYŁĄCZNIE kopiująca:** źródłowe pliki/bazy są otwierane tylko do odczytu; nigdy nie są kasowane ani modyfikowane. Raport zwraca wyłącznie liczniki (`beforeCount`, `importedCount`, `deduplicatedCount`, `afterCount`, `perSourceCounts`), bez prywatnej treści.
5. **Prywatność i kontrola właściciela:** `whatDoYouKnowAboutMe({ allowCloudExport: true })` twardo wyklucza wpisy `local_only`. Komendy „zapamiętaj na zawsze”, „zapomnij”, „co o mnie wiesz?” operują na tym samym skarbcu.
6. **Kompatybilność wsteczna:** [kingMemoryBridge.ts](file:///home/qw/Jarvis-latest/src/lib/kingMemoryBridge.ts) dostarcza projekcje widokowe zgodne z istniejącymi modułami pamięci oraz bezpieczny wrapper na awarie IndexedDB (`< 150 ms`).

## Konsekwencje
- Zero utraty danych podczas zjednoczenia.
- Możliwość stopniowego przepinania kolejnych ekranów małymi nocnymi misjami Forge (`K1–K2`).
