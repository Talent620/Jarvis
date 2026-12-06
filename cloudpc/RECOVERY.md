# Recovery and restart

## Local laptop

```bash
npm run jarvis:cloud-desktop -- status
npm run jarvis:cloud-desktop -- doctor
npm run jarvis:cloud-desktop -- logs
```

`logs` accepts an optional service name (`ui`, `forge`, `live`, or `private`) and follows the launcher-owned log file. If a port is already in use, inspect that process before changing anything; the launcher will not terminate it.

Restart only launcher-managed services:

```bash
npm run jarvis:cloud-desktop -- stop
npm run jarvis:cloud-desktop -- start
npm run jarvis:cloud-desktop -- status
npm run jarvis:cloud-desktop -- doctor
```

The systemd start command can return while the launcher is still bringing services up. Wait until `status` reports Forge, Live, UI, private proxy, and control API online before running `doctor` or opening the panel. The separate `jarvis-cloud-control.service` remains running when Cloud Desktop is stopped.

For user systemd autostart:

```bash
systemctl --user status jarvis-cloud-desktop.service
systemctl --user restart jarvis-cloud-desktop.service
journalctl --user -u jarvis-cloud-desktop.service -f
```

If the watchdog reaches three failures within five minutes, inspect the service logs and correct the failing dependency before restarting. No Git reset or workspace cleanup is part of recovery.

## Colab disconnected

The laptop remains usable. Check `status` and Forge's provider matrix. Reopen the notebook, inspect its runtime cell and current GPU resources, then copy the new pairing code with `connect-colab`. The temporary Cloudflare URL can change after a runtime restart. If a paid run is blocked, verify the Forge approval, explicit CU cap, token file permissions, and the notebook's `/api/limits` response. Do not raise a limit unless the user has budget for it.

Use `disconnect-colab` to remove local pairing. Stop the Colab runtime in the Colab UI when its task is finished; disconnecting the laptop does not stop the Google runtime.

## Phone access

```bash
npm run jarvis:cloud-desktop -- serve-private
npm run jarvis:cloud-desktop -- status
npm run jarvis:cloud-desktop -- unserve-private
```

Both devices must be enrolled in the same allowed tailnet. If Serve refuses to start because a route already exists, preserve that existing configuration and resolve the path/port conflict manually. If HTTPS setup asks for tailnet administrator approval, complete it in the official Tailscale flow; do not enable Funnel.

After the laptop is connected to its tailnet, run `npm run jarvis:cloud-desktop -- serve-private`, then open the HTTPS MagicDNS address printed by the command on the S22. Open **Cloud Control** and pair the phone browser using a code printed locally on the laptop:

```bash
npm run jarvis:cloud-desktop -- pair-code
```

Enter the code before its 10-minute expiry. It is one-use; each additional browser needs a new code. A 24-hour HTTP-only session cookie protects the control API and proxied Forge/Live APIs. If the Tailscale login or Serve configuration is missing, complete login in the official Tailscale client first; do not substitute a public tunnel.

## Data and secrets

- Colab pairing is outside the repository at `$XDG_CONFIG_HOME/jarvis/cloud-desktop-colab.env`, mode `0600`.
- Launcher logs and PIDs are outside the repository under `$XDG_STATE_HOME/jarvis-cloud-desktop/`.
- Cloud Control uses a separate `jarvis-cloud-control.service` user unit, a 0600 session signing key, and one-time pairing state under that same private state directory. `install-autostart` preserves any pre-existing unit files.
- The Forge state and memory locations are the existing project defaults; do not remove them during recovery.
- No GitHub token is used by this integration. If a previously exposed GitHub token exists, revoke it at GitHub and use a newly scoped credential only after review.
