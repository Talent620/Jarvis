# JARVIS GNOME Bridge (Ubuntu 24.04 GNOME 45+ Wayland)

Bezpieczne, ograniczone rozszerzenie GNOME Shell wystawiające wyłącznie interfejs D-Bus `org.jarvis.GnomeBridge` (bez `Eval` i bez wykonywania arbitralnego kodu JS):

- `GetWindows()`, `GetMonitors()`, `GetWorkspaces()`
- `ActivateWindow(id)`, `MoveWindowToMonitor(id, monitorIndex)`, `MoveWindowToWorkspace(id, workspaceIndex)`
- `SwitchWorkspace(workspaceIndex)`, `MinimizeWindow(id)`, `MaximizeWindow(id, maximize)`
- Wbudowany `RiskGuard` blokuje operacje na oknach haseł, kluczy (`keyring`) i `Polkit`.

## Instalacja w przestrzeni użytkownika

```bash
bash scripts/jarvis-gnome-bridge/install.sh
```

Po pierwszej instalacji na sesji Wayland może być potrzebne przelogowanie GNOME, aby powłoka wykryła nowy katalog w `~/.local/share/gnome-shell/extensions/`.
