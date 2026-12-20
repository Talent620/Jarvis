# Weryfikacja kopii nocnych i odtwarzania (RPO/RTO)

> Kategoria: `automation` | ID: `automation/nightly-backup-verify` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Potwierdzić, że kopie zapasowe repozytorium, pamięci SQLite i stanu JSON nie są puste, nie zawierają sekretów i dają się odtworzyć.

## Procedura krok po kroku
1. Sprawdź istnienie, datę modyfikacji (`mtime`) i rozmiar pliku kopii — odrzuć pliki `< 128 B` lub starsze niż założone RPO (24 h).
2. Zweryfikuj sumę kontrolną `SHA-256` oraz integralność bazy SQLite (`PRAGMA integrity_check;`).
3. Przeskanuj zawartość archiwum na obecność sekretów (prefiksy `nvapi-`, `xai-`, `csk-`, `AIza`, `ya29.` oraz dokładne wartości z `.env`).
4. Wykonaj próbny `pull` / rozpakowanie do izolowanego katalogu w RAM (`/dev/shm/jarvis-runtime/restore-test`) i porównaj liczbę rekordów.
5. Usuń tymczasowe dane po teście, aby nie zapełniać `/dev/shm` ani nie mielić pendrive'a USB 3.0.

## Kluczowe wzory i parametry graniczne
RPO = maksymalna utrata danych w czasie (`t_now - t_last_verified_backup`); RTO = czas od startu odtwarzania do gotowości usługi.

## Komendy / narzędzia
Test SQLite: `sqlite3 .jarvis-live/memory.sqlite "PRAGMA integrity_check;"`
Sprawdzenie Drive: `gdrive readonly ls 1mNx7nf3VqScYbsIj_NVSFAE0X47zcy4n --quota_project_id quantum-flow-497601-p7`

## Bezpieczeństwo i RiskGuard
Nigdy nie nadpisuj działającej bazy produkcyjnej podczas testu odtwarzania; testuj wyłącznie w `/dev/shm` lub osobnym katalogu roboczym.

## Kryteria odbioru (Definition of Done)
- `integrity_check = ok`, 0 sekretów w kopii, udane odtworzenie testowe, świeży timestamp na Google Drive.
