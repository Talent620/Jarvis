MISSION: JARVIS COMMAND CENTER PREMIUM

Zbuduj kompletną aplikację desktopową Ubuntu dla początkującego użytkownika.

Katalog: ~/Jarvis/tools/agent-hub/
Technologie: Python 3, Tkinter/ttk, SQLite.
Komputer: AMD A6-3420M, Ubuntu 22.04, brak AVX.

WAŻNE:
Nie modyfikuj głównego projektu JARVIS.
Wszystkie pliki aplikacji umieszczaj w tym katalogu.
Nie twórz makiety. Buduj rzeczywiście działający program.

1. INTERFEJS PREMIUM
Ciemny, nowoczesny interfejs po polsku.
Lewy pasek nawigacji:
START, AGENTY AI, HISTORIA, ZADANIA,
MODELE I LIMITY, STAN KOMPUTERA,
PRZYSPIESZANIE, MINI CHAT, USTAWIENIA.

Duże przyciski, czytelne karty, ikony,
wykresy, powiadomienia i podpowiedzi.
Skalowanie do ekranu 1280x720.

2. AGENTY AI
Wykryj:
Codex, Claude Code, Gemini CLI,
Antigravity i Aider.

Pokazuj:
instalację, wersję, logowanie, model,
ostatnią aktywność i możliwość wznowienia.

Wykorzystuj oficjalne OAuth i zapisane sesje.
Nie kopiuj tokenów ani haseł.
Nie zapisuj sekretów w bazie.

Antigravity:
AMD A6-3420M nie obsługuje AVX.
Poprzedni CLI kończył się Illegal instruction.
Nie ponawiaj instalacji w nieskończoność.
Zapewnij oficjalny fallback internetowy.

3. HISTORIA AGENTÓW
Skanuj lokalne historie:
~/.codex/sessions/
~/.claude/projects/
~/.gemini/tmp/
historię Aidera w repozytorium.

Antigravity tylko poprzez oficjalnie dostępne metadane.

Wyświetl datę, agenta, projekt, temat,
ID sesji, ostatnią wiadomość i ostatnią aktywność.

Dodaj wyszukiwarkę, filtry i podgląd historii.
Nie modyfikuj historii.

4. NIEDOKOŃCZONE ZADANIA
Analizuj historie, Git, TODO, AGENTS.md,
project-memory i raporty.

Kategorie:
ACTIVE, POTENTIALLY_UNFINISHED,
BLOCKED, ERROR, COMPLETED, UNKNOWN.

Każdy status musi mieć uzasadnienie.
Dodaj przycisk WZNÓW.
Przed wznowieniem sprawdzaj Git status.

5. MODELE I LIMITY
Pobieraj katalogi modeli dynamicznie.
Rozdziel Gemini Ultra od Gemini API.
Rozdziel Codex, Claude, Antigravity i Aider.

Pokazuj:
model, dostępność, wykorzystanie, pozostały limit,
reset, źródło i ostatnią weryfikację.

Nie wymyślaj limitów.
Nie generuj zapytań AI w tle.

6. INTELIGENTNY FALLBACK
Przygotuj router modeli dla Aidera.

429: sprawdź Retry-After i zakres limitu.
503: jedno ponowienie, potem fallback.
400 API_KEY_INVALID: zatrzymaj i pokaż naprawę.
401/403: zatrzymaj i zgłoś autoryzację.
404: model niedostępny.
402: zablokuj płatne operacje.

Maksymalnie jedna próba na model.
Przed fallbackiem sprawdź Git diff.
Nie przełączaj po częściowych zmianach.
Nie twórz nieskończonych pętli.

7. WIDOK PRACY AGENTA
Pokaż na żywo:
- co agent robi;
- aktualny etap;
- analizowane i zmieniane pliki;
- ostatni komunikat;
- błędy;
- następny krok;
- wyniki testów.

Dodaj pasek postępu wyliczany z rzeczywistych etapów.
Etapy: ANALIZA, PLAN, EDYCJA, TESTY,
NAPRAWA, WERYFIKACJA, GOTOWE.

Dodaj STOP, PAUZA, WZNÓW i RAPORT.
Terminal integruj przez PTY.
Nie blokuj GUI.

8. STAN KOMPUTERA
Osobna zakładka:
CPU, temperatury, RAM, swap, dyski,
procesy, autostart, uptime, kernel, GPU i AVX.

Wykres CPU i RAM.
Odświeżanie co 5 sekund.
Bez używania AI do zwykłego monitorowania.

9. PRZYSPIESZANIE I CZYSZCZENIE
Wykrywaj cache pip, npm, miniatury,
stare logi, pliki tymczasowe, duże pliki
i obciążające procesy.

Pokazuj lokalizację, rozmiar i możliwy odzysk.
Wszystko domyślnie DRY-RUN.
Usuwanie tylko po potwierdzeniu.

Zakaz usuwania Windows, System32, WinSxS,
bootloadera, projektów, modeli i dokumentów.
Nie używaj sudo.

10. MINI CHAT
Polski pomocnik z dwoma trybami:

LOKALNY:
analiza błędów, logów, Git, historii,
CPU i RAM bez API.

AI:
po świadomym uruchomieniu, z wyborem agenta.

Przykłady:
"Znajdź ostatnią pracę Codex."
"Dlaczego Gemini nie odpowiada?"
"Napraw build."
"Co obciąża RAM?"
"Wznów ostatnią pracę Aidera."

Dodaj wysyłanie zadań do agentów,
podgląd logów, postępu i zmienianych plików.

11. ODPORNOŚĆ
SQLite WAL, checkpointy, rotacja logów,
obsługa wyjątków, timeouty i odzyskiwanie po awarii.

Po restarcie pokaż przerwane zadania.
Nie powtarzaj automatycznie operacji zapisujących.

12. STRUKTURA
main.py
README.md
run.sh
BUILD_STATUS.json
BUILD_PROGRESS.md
BUILD_LOG.md
hub/
  ui.py
  theme.py
  agents.py
  auth.py
  history.py
  tasks.py
  models.py
  model_router.py
  limits.py
  system_monitor.py
  cleanup.py
  mini_chat.py
  process_manager.py
  database.py
  recovery.py
tests/

Dane:
~/.local/share/jarvis-agent-hub/

Konfiguracja:
~/.config/jarvis-agent-hub/

13. REALIZACJA
Najpierw działające MVP:
A. GUI i nawigacja.
B. Karty agentów.
C. Historia.
D. Niedokończone zadania.
E. Modele i limity.
F. Stan komputera.
G. Czyszczenie DRY-RUN.
H. Mini Chat.
I. Testy i odzyskiwanie.

Po każdym etapie aktualizuj BUILD_STATUS.json.
Nie twórz wszystkiego w jednym pliku.

Uruchom:
python3 -m compileall -q .
python3 -m unittest discover -s tests -v
python3 main.py --self-test

Utwórz launcher GNOME:
~/.local/share/applications/jarvis-command-center.desktop

Aplikacja ma działać jako osobne okno Ubuntu, nie Firefox.

Nie używaj sudo.
Nie modyfikuj plików poza tools/agent-hub.
Nie usuwaj danych.
Nie publikuj na GitHub.

Nie kończ na planie ani makiecie.
Twórz kod, testuj, naprawiaj i uruchamiaj.

Wyjaśniaj początkującemu każdy problem prostym językiem.

ZACZNIJ OD DZIAŁAJĄCEGO GUI, NASTĘPNIE REALIZUJ KOLEJNE ETAPY.
