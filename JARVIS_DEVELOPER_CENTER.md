# JARVIS DEVELOPER CENTER — RAPORT WARSZTATU DEWELOPERSKIEGO

## 1. Status Agenta i Narzędzi AI (ASUS K53, AMD A6-3420M)

| Narzędzie | Status w systemie | Kompatybilność z AMD A6 | Typ uruchomienia | Skrót Docka |
| :--- | :--- | :--- | :--- | :--- |
| **OpenAI Codex** | Gotowy skrót (wymaga CLI w PATH) | Kompatybilny (Node.js/Python) | Terminal w `~/Jarvis` | `jarvis-codex.desktop` |
| **Google Antigravity** | **CLI 1.5.25 NIEKOMPATYBILNE (Brak AVX)** | Niezgodne binarnie (Illegal instruction) | **Oficjalny Web Fallback** | `jarvis-antigravity.desktop` |
| **Claude Code** | Gotowy skrót (instalacja przez npm) | Kompatybilny (Node.js runtime) | Terminal w `~/Jarvis` | `jarvis-claude.desktop` |
| **Gemini AI Studio** | Zapewnione przez przeglądarkę | Niezależne od architektury | Web URL (`aistudio.google.com`) | `jarvis-gemini.desktop` |
| **Aider** | Gotowy (instalacja w ~/.local/bin + Gemini API) | Pełna zgodność (Python) | CLI `--yes-always --no-auto-commits` | `jarvis-aider.desktop` |

## 2. Rejestracja w GNOME Dock
- Skróty umieszczono w `~/.local/share/applications/`.
- Wykonano kopię zapasową listy `org.gnome.shell favorite-apps`.
- Skróty zachowują istniejące programy użytkownika i dodają pozycje deweloperskie JARVIS.

## 3. Bezpieczeństwo i Polityka Akceptacji
- **Aider**: Uruchamiany z parametrami `--yes-always` (dla płynnej pracy nad kodem) oraz `--no-auto-commits` (kontrola historii w git).
- **Zarządzanie kluczem API**: Wprowadzanie klucza w launcherze Aider odbywa się przez ukryte wejście (`read -rsp`), zapobiegając ujawnieniu wartości na ekranie lub zapisaniu w historii shella.
- **Operacje krytyczne**: Zmiany w partycjach, kasowanie danych i polecenia `sudo` są zablokowane przed automatycznym wykonaniem.
