# Jarvis Cloud Desktop

Jarvis Cloud Desktop keeps the control plane on the Ubuntu laptop and treats Colab as an optional GPU worker. The laptop runs the existing Jarvis UI, Forge, and Live Voice services. Colab does not host the Forge server and is never started by the laptop launcher.

## Start locally

From the repository root:

```bash
npm ci
npm run jarvis:cloud-desktop -- start
npm run jarvis:cloud-desktop -- status
```

The launcher binds Forge, Live Voice, UI, and the optional private proxy to loopback. `start` is idempotent and reports a port conflict instead of replacing an unrelated process.

```bash
npm run jarvis:cloud-desktop -- doctor
npm run jarvis:cloud-desktop -- stop
npm run jarvis:cloud-desktop -- install-autostart
```

`install-autostart` creates a user systemd unit; it does not install system packages or enable root services. The watchdog retries a failed local service at most three times in five minutes. Logs and PID files are stored under `$XDG_STATE_HOME/jarvis-cloud-desktop/` (or `~/.local/state/jarvis-cloud-desktop/`).

### Plug-and-play build for this private desktop

The Cloud Desktop launcher uses the dedicated `build:cloud-desktop` mode. It produces `dist/cloud-desktop-build.json` with `licenseRequired: false`, so the local control panel does not require an activation key. The regular `npm run build` retains the project's existing licensing default; setting `JARVIS_LICENSE_REQUIRED=true` also explicitly enables the gate for a Cloud Desktop build. This does not embed, print, or remove signing secrets, and does not change the standard public application build. Keep the desktop UI on loopback or inside the private Tailscale tailnet.

On a prepared checkout, the one-command start is:

```bash
npm run jarvis:cloud-desktop -- start
```

The launcher builds the private desktop variant if its build marker is absent, then starts only its managed local services. Google and Tailscale still require their own account sign-in before those external integrations can connect.

## Optional private phone access

Install and sign in to Tailscale on the laptop and Galaxy S22, and ensure the tailnet ACL allows the phone to reach the laptop. Then run:

```bash
npm run jarvis:cloud-desktop -- serve-private
```

The launcher starts the loopback reverse proxy and asks Tailscale Serve to publish it over the tailnet with HTTPS. It refuses to replace an existing Serve configuration. The proxy maps `/api/forge/*` and `/api/live/*` to the corresponding loopback services and forwards the Live Voice WebSocket. The browser selects these same-origin paths only for a `*.ts.net` HTTPS address. Do not configure Tailscale Funnel or a public reverse proxy for this endpoint.

To stop private access:

```bash
npm run jarvis:cloud-desktop -- unserve-private
```

Tailscale Serve is designed for access within a tailnet; HTTPS certificate setup and client enrollment are controlled by the tailnet administrator. See [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) and its [CLI reference](https://tailscale.com/docs/reference/tailscale-cli/serve).

## Connect a Colab worker

1. Open `JARVIS_COLAB_LIVE_PHONE.ipynb` in the user's Google Colab account.
2. Select a runtime deliberately. Do not assume GPU type or availability. The notebook checks the actual GPU, VRAM, RAM, and workspace disk before loading a model. It does not keep a runtime alive to bypass Colab controls.
3. Set `MAX_CU_BUDGET` and a user-observed `CU_ESTIMATE_PER_HOUR`; the worker refuses to start its long-running GPU server if the CU estimate rate is unknown. The default session cap is 10 CU and 90 minutes. A limit is a local stop guard, not an account-balance reading.
4. Copy the `jarvis-colab://` pairing code into:

   ```bash
   npm run jarvis:cloud-desktop -- connect-colab
   ```

   Paste at the hidden prompt and enter a maximum session CU value. The token is stored outside Git under the user's config directory with mode `0600`; the directory is mode `0700`. Forge calls the worker only when a Forge run is explicitly authorized for the `allow_paid` policy and the worker confirms `/api/limits`.
5. In Forge, approve the paid provider/budget request when prompted. Colab availability or loss does not stop local UI, Forge, or Live Voice; provider selection can fall back to configured local/free providers.

The pairing file contains only the endpoint, session token, and explicit CU cap. It is parsed as data, never sourced as shell code. Remove it with `disconnect-colab`.

The UI distinguishes manually entered balance, local budget, and estimated/unknown session usage. The runtime endpoint cannot verify Google account balance. The official Colab CLI documents `colab usage` for account usage, but it requires Google authentication and is not run automatically by this project: [Colab CLI usage](https://github.com/googlecolab/google-colab-cli/blob/main/docs/04_automation_and_utility.md). Google also states that runtime availability and limits vary: [Colab FAQ](https://research.google.com/colaboratory/faq.html).

## Forge safety and tool calls

Forge remains the existing local engine, with its workspace policy, approvals, isolated worktrees, rollback, and verification steps. The Colab worker returns OpenAI-compatible `tool_calls`; it does not execute local tools. Forge validates and executes allowed tools locally, then sends their result back to Colab. Tool calling is non-streaming and supported only by Transformers chat templates that expose tools and compatible vLLM servers. GGUF/llama.cpp and models without tool-capable templates fail closed. A plain text answer is not treated as a tool call.

The provider is classified as paid and remains blocked under `zero_cost`. The local launcher does not start a GPU, buy compute, enable `allow_paid`, or approve Forge actions.

## Local services

| Service | Bind | Purpose |
| --- | --- | --- |
| UI | `127.0.0.1:4173` | Jarvis browser interface |
| Forge | `127.0.0.1:3220` | Local coding agent and approval gate |
| Live Voice | `127.0.0.1:3230` | Local conversation, audio, tools, and memory |
| Cloud Control / tailnet proxy | `127.0.0.1:4174` | Loopback UI/API proxy; Tailscale Serve is opt-in |
| Cloud Control API | `127.0.0.1:4175` | Paired local control service, telemetry, allowlisted operations |

Service logs may contain ordinary error diagnostics. Pairing tokens are not printed by the launcher or proxy.

## ARTUR CLOUD CONTROL

The panel is part of the existing Jarvis navigation (`Cloud Control` in the left rail and the command palette). It polls real local health checks and Linux telemetry every five seconds. Missing GPU, temperature sensors, Colab, or Tailscale are reported as unavailable/unknown; the UI does not fill them with sample values.

Install the separate control service without replacing an existing desktop unit:

```bash
npm run jarvis:cloud-desktop -- install-autostart
npm run jarvis:cloud-desktop -- start
```

Local app: `http://127.0.0.1:4173/`. Open **Cloud Control** from the navigation. Its one-time browser pairing code is printed only by this explicit local command:

```bash
npm run jarvis:cloud-desktop -- pair-code
```

The code expires after 10 minutes and is single-use. The resulting session cookie is HTTP-only, same-site, and valid for 24 hours. Pairing/session signing state is stored outside Git under `$XDG_STATE_HOME/jarvis-cloud-desktop/` with user-only permissions. The reverse proxy requires that session before it forwards Forge or Live Voice APIs. The panel and APIs bind only to loopback; remote access uses Tailscale Serve, never Funnel.

The controller exposes a fixed operation list (start/stop/restart, diagnostics, private Serve, Colab pairing/disconnect, stop remote runtime, safe power profile, and a short CPU microbenchmark). It never accepts a shell command from the browser. Colab pairing input is piped directly to the existing secure storage helper and is not included in operation logs.

**OPEN COLAB NOTEBOOK** opens Colab and downloads the current `JARVIS_COLAB_LIVE_PHONE.ipynb` from this laptop through the paired, authenticated loopback API. In Colab, choose **File → Upload notebook** and select that download. This avoids opening an older notebook from the public default branch while the working branch is still local.

Colab Connect stores a pairing code and the selected local session CU cap; it does not start a GPU runtime. Stopping remote jobs requires a deliberate confirmation in the panel. Google account CU balance remains unavailable through the worker API; reported worker usage is marked as estimated and the account balance remains unknown.

The power-profile buttons only use modes reported by `powerprofilesctl`. On this host the available modes are `balanced` and `power-saver`; `performance` is unavailable, so **MAX PERFORMANCE** is disabled and leaves the active profile untouched. No voltage, thermal, BIOS, or GRUB setting is changed.

## Voice model decision

Keep the current native Gemini Live path as the normal Polish voice conversation and keep Colab for optional deeper reasoning, vision, and controlled background work. A Colab round-trip adds worker/network latency and the open-weight Qwen3-Omni model's official README lists 19 speech input languages and 10 speech output languages, which do not include Polish; its README recommends vLLM for low latency and says Transformers can be much slower. Do not select it as a Polish live-voice replacement without a real microphone benchmark.

The stronger candidate to compare for Polish native speech is Alibaba's hosted `qwen3.8-omni-flash-realtime`: official documentation lists Polish among its speech output languages and supports WebSocket/WebRTC, but this is a separately billed Model Studio API, not a model that runs on a Colab GPU. It needs a region-matched API key and a measured Polish comparison before adding it. No such key, paid API, or GPU was configured here. The open Qwen Live Harness also currently documents macOS as its supported desktop platform and Linux as in progress, so it was not installed as a second voice application.

Sources and implementation references: [Qwen3-Omni model and runtime notes](https://github.com/QwenLM/Qwen3-Omni), [Qwen3.8 Omni voice languages](https://help.aliyun.com/en/model-studio/omni-voice-list), [Qwen realtime protocols](https://help.aliyun.com/en/model-studio/omni-realtime-api), [Qwen Live Harness platform status](https://github.com/QwenLM/Qwen-Live-Harness).
