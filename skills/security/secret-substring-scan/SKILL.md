# Głębokie skanowanie dokładnych podciągów sekretów

> Kategoria: `security` | ID: `security/secret-substring-scan` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Wykryć zarówno znane prefiksy kluczy API, jak i bezprefiksowe sekrety produkcyjne (np. Mistral/Cohere) w repozytorium, diffie i eksportach.

## Procedura krok po kroku
1. Uruchom standardowy skaner wzorców repozytorium: `npm run scan:secrets`.
2. Wczytaj dokładne wartości zmiennych sekretnych (`>= 10` znaków) z `~/.config/jarvis/.env` wyłącznie w pamięci RAM procesu.
3. Przeszukaj `git diff`, katalog docelowy eksportu oraz wnętrze wygenerowanego archiwum `.zip` pod kątem dosłownego wystąpienia któregokolwiek podciągu.
4. Pamiętaj: nigdy nie wypisuj znalezionego sekretu w logach — raportuj wyłącznie nazwę klucza, ścieżkę pliku i numer linii!
5. W przypadku wycieku: usuń sekret, wyczyść kopię, wykonaj rotację klucza u dostawcy i sprawdź `scrubLeakedKeys()`.

## Kluczowe wzory i parametry graniczne
Pokrycie: `match(regex_prefixes) OR match(exact_substring_len >= 10)`.

## Komendy / narzędzia
`npm run scan:secrets`

## Bezpieczeństwo i RiskGuard
Surowe sekrety z `.env` nie mogą trafić do Renderera Electrona, `localStorage`, Google Drive ani rozmowy.

## Kryteria odbioru (Definition of Done)
- `0` trafień prefiksowych oraz `0` dokładnych podciągów sekretów z `.env`.
