# JARVIS GNOME Bridge (Ubuntu 24.04 GNOME 45+ Wayland)

Bezpieczne, ograniczone rozszerzenie GNOME Shell wystawiające wyłącznie interfejs D-Bus `org.jarvis.GnomeBridge` (bez `Eval` i bez wykonywania arbitralnego kodu JS):

- `GetWindows()`, `GetMonitors()`, `GetWorkspaces()`
- `ActivateWindow(id)`, `MoveWindowToMonitor(id, monitorIndex)`, `MoveWindowToWorkspace(id, workspaceIndex)`
- `SwitchWorkspace(workspaceIndex)`, `MinimizeWindow(id)`, `MaximizeWindow(id, maximize)`
- **v2 (JARVIS 6.3.2):** `CloseWindow(id)` (grzeczne zamknięcie, aplikacja może zapytać o zapis), `SetFullscreen(id, on)`,
  `SetAbove(id, on)` (zawsze na wierzchu), `MoveResizeWindow(id, x, y, w, h)` (przyciąganie/siatki okien) i `ShowDesktop()`;
  `GetMonitors()` zwraca też obszar roboczy bez górnego paska (`workX/workY/workWidth/workHeight`). Wspiera GNOME 45–49.
- Wbudowany `RiskGuard` blokuje operacje na oknach haseł, kluczy (`keyring`) i `Polkit`.
- Gdy zainstalowana jest starsza wersja (v1), JARVIS używa skrótów GNOME (Super+←/→, Alt+F4, F11, Super+D) i zwraca
  uczciwy status `UNVERIFIED`. Aktualizacja = ponowne uruchomienie `install.sh` i przelogowanie.

## Instalacja w przestrzeni użytkownika

```bash
bash scripts/jarvis-gnome-bridge/install.sh
```

Po pierwszej instalacji na sesji Wayland może być potrzebne przelogowanie GNOME, aby powłoka wykryła nowy katalog w `~/.local/share/gnome-shell/extensions/`.
