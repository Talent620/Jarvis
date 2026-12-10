#!/usr/bin/env node
/**
 * JARVIS Laptop Control MCP Server (stdio JSON-RPC 2.0, zero external npm dependencies).
 * Exposes safe desktop pilot, UI tree, window management, audio/media, app launch,
 * and system diagnostics tools to Google Antigravity CLI (`agy`) running inside JARVIS.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveElectronHelpersDir() {
  const candidates = [
    path.resolve(__dirname, "..", "electron"),
    path.resolve(__dirname, "..", "laptop-bridge"),
    path.resolve(__dirname, "laptop-bridge"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "desktop-pilot.cjs"))) {
      return dir;
    }
  }
  throw new Error(`Nie znaleziono modułów sterowania pulpitem JARVIS (sprawdzono: ${candidates.join(", ")})`);
}

const helpersDir = resolveElectronHelpersDir();
const { launchLinux } = require(path.join(helpersDir, "launch-app.cjs"));
const { createLinuxKeyboard } = require(path.join(helpersDir, "linux-keyboard.cjs"));
const {
  linuxPower,
  linuxVolumeControl,
  linuxVolumeStatus,
  linuxMedia,
  linuxDiagnostics,
  linuxClipboardRead,
  linuxClipboardWrite,
} = require(path.join(helpersDir, "linux-system.cjs"));
const { listLocalDir, searchLocalFiles } = require(path.join(helpersDir, "linux-files.cjs"));
const { createDesktopPilot } = require(path.join(helpersDir, "desktop-pilot.cjs"));
const { createUiTreeInspector } = require(path.join(helpersDir, "ui-tree.cjs"));
const { createDesktopDoctor } = require(path.join(helpersDir, "desktop-doctor.cjs"));
const { createTmuxManager } = require(path.join(helpersDir, "tmux-manager.cjs"));
const { createContextEngine } = require(path.join(helpersDir, "context-engine.cjs"));

const keyboard = createLinuxKeyboard();
const pilot = createDesktopPilot({ env: process.env });
const uiTree = createUiTreeInspector({ env: process.env });
const doctor = createDesktopDoctor({ env: process.env });
const tmuxManager = createTmuxManager({ env: process.env });
const contextEngine = createContextEngine({
  pilot,
  tmux: tmuxManager,
  linuxVolumeStatus,
  env: process.env,
});

const ALLOW_POWER = process.env.JARVIS_MCP_ALLOW_POWER === "1";

const TOOLS = [
  {
    name: "laptop_diagnose",
    description: "Read-only diagnostics of the laptop (audio PipeWire/PulseAudio, disk space, CPU/RAM, display session X11/Wayland, OMNI-PILOT tools).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "laptop_system_stats",
    description: "Read detailed Linux/laptop telemetry (CPU load, RAM/swap, uptime, battery/power, top processes).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "laptop_windows_list",
    description: "List currently visible windows on the laptop desktop with their IDs and titles.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "laptop_window_focus",
    description: "Focus/activate an open window whose title matches the query (e.g. 'firefox', 'terminal', 'code').",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Substring of the window title to focus." } },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "laptop_ui_tree",
    description: "Inspect interactive UI controls of the active window via AT-SPI2 / Windows UIA (returns names, roles, pixel coordinates; masks password fields).",
    inputSchema: {
      type: "object",
      properties: { maxNodes: { type: "number", description: "Max UI nodes to inspect (default 140)." } },
      additionalProperties: false,
    },
  },
  {
    name: "laptop_launch_app",
    description: "Launch an allowed desktop application (e.g. 'firefox', 'chrome', 'terminal', 'files', 'code', 'calculator', 'vlc', 'spotify', 'libreoffice', 'settings', 'antigravity').",
    inputSchema: {
      type: "object",
      properties: { app: { type: "string", description: "Allowlisted application name." } },
      required: ["app"],
      additionalProperties: false,
    },
  },
  {
    name: "laptop_cursor_move",
    description: "Move the laptop mouse cursor smoothly (absolute x/y, relative dx/dy, or named preset: center, top-left, top-right, bottom-left, bottom-right, dock, topbar).",
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["absolute", "relative", "named"] },
        x: { type: "number" },
        y: { type: "number" },
        dx: { type: "number" },
        dy: { type: "number" },
        preset: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "laptop_mouse_action",
    description: "Click the mouse on the laptop screen ('left', 'double', 'right', 'middle'), optionally gliding to (x, y) first.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["click", "left", "double", "right", "middle"] },
        x: { type: "number" },
        y: { type: "number" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "laptop_scroll",
    description: "Scroll mouse wheel up, down, left, or right.",
    inputSchema: {
      type: "object",
      properties: {
        direction: { type: "string", enum: ["up", "down", "left", "right"] },
        amount: { type: "number", description: "Wheel ticks (1..20, default 5)." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "laptop_type_text",
    description: "Type text (supports UTF-8 Polish characters) into the currently focused window (or after focusing windowTitle).",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Text to type (max 4000 chars)." },
        windowTitle: { type: "string", description: "Optional window title to focus first." },
      },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "laptop_hotkey",
    description: "Send a keyboard shortcut (e.g. 'ctrl+c', 'ctrl+v', 'ctrl+l', 'ctrl+t', 'alt+tab', 'enter', 'escape', 'f11').",
    inputSchema: {
      type: "object",
      properties: {
        combo: { type: "string", description: "Keyboard shortcut combo." },
        windowTitle: { type: "string", description: "Optional window title to focus first." },
      },
      required: ["combo"],
      additionalProperties: false,
    },
  },
  {
    name: "laptop_volume",
    description: "Read or control laptop speaker volume with post-action verification ('get', 'up', 'down', 'mute', 'unmute', 'set').",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["get", "up", "down", "mute", "unmute", "set"] },
        level: { type: "number", description: "Volume 0-100 when action is 'set' or step." },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "laptop_media",
    description: "Control laptop media playback via MPRIS/playerctl ('play-pause', 'next', 'previous', 'stop').",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["play-pause", "next", "previous", "stop"] },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "laptop_power",
    description: "Power action on laptop ('lock', 'suspend', 'reboot', 'shutdown'). High-impact power actions require JARVIS_MCP_ALLOW_POWER=1.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["lock", "suspend", "reboot", "shutdown"] },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "laptop_context_snapshot",
    description: "Capture live situational snapshot of the laptop (display session X11/Wayland, active window, monitors, workspace, tmux sessions, audio, browser, Ollama, agent health, free disk).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "laptop_monitors_list",
    description: "List attached displays/monitors with bounds and primary monitor flag.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "laptop_window_manage",
    description: "Manage a window on X11 or Wayland (with JARVIS GNOME Bridge): focus, move_monitor, move_workspace, minimize, maximize, restore, close, fullscreen, unfullscreen, pin_top, unpin_top, snap_left/right/top/bottom and quarters, center, move_resize (x,y,width,height) or show_desktop. Returns verified geometry/state where possible.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "focus", "move_monitor", "move_workspace", "minimize", "maximize", "restore",
            "close", "fullscreen", "unfullscreen", "pin_top", "unpin_top",
            "snap_left", "snap_right", "snap_top", "snap_bottom",
            "snap_top_left", "snap_top_right", "snap_bottom_left", "snap_bottom_right",
            "center", "move_resize", "show_desktop",
          ],
        },
        query: { type: "string" },
        monitor: { type: "number" },
        workspace: { type: "number" },
        x: { type: "number" },
        y: { type: "number" },
        width: { type: "number" },
        height: { type: "number" },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "laptop_window_layout",
    description: "Arrange several windows at once: side_by_side, grid, columns, rows, cascade, focus (one maximized, others minimized) or spread_monitors. Each window is verified separately.",
    inputSchema: {
      type: "object",
      properties: {
        layout: { type: "string", enum: ["side_by_side", "grid", "columns", "rows", "cascade", "focus", "spread_monitors"] },
        queries: { type: "array", items: { type: "string" }, description: "Window title fragments, e.g. ['firefox','terminal']" },
        monitor: { type: "number" },
      },
      required: ["layout", "queries"],
      additionalProperties: false,
    },
  },
  {
    name: "laptop_workspace_switch",
    description: "Switch virtual desktop/workspace by index (0-based) or direction ('next', 'prev').",
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "Workspace index like '0', '1', or 'next' / 'prev'." },
      },
      required: ["target"],
      additionalProperties: false,
    },
  },
  {
    name: "laptop_files_list",
    description: "Read-only listing of directories/files inside user $HOME or XDG alias ('~', 'pobrane', 'dokumenty', 'pulpit'). Blocks symlink escapes and secrets.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        onlyDirs: { type: "boolean" },
        limit: { type: "number" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "laptop_files_search",
    description: "Read-only search for files or folders inside user $HOME or XDG directory.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        path: { type: "string" },
        onlyDirs: { type: "boolean" },
        maxDepth: { type: "number" },
        limit: { type: "number" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "laptop_clipboard",
    description: "Read (with automatic secret redaction) or write the Linux clipboard via wl-clipboard (Wayland) / xclip / xsel.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["read", "write"] },
        text: { type: "string", description: "Text to copy when action='write'." },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "laptop_tmux",
    description: "Manage persistent background terminal sessions in tmux ('list', 'create', 'send', 'exec_verified', 'interrupt', 'capture', 'kill'). Use 'exec_verified' to verify command exit code; 'send' is unverified.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "send", "exec_verified", "interrupt", "capture", "kill"] },
        name: { type: "string", description: "Session name (alphanumeric, '-', '_')." },
        cwd: { type: "string", description: "Working directory inside $HOME for 'create' or 'exec_verified'." },
        command: { type: "string", description: "Command to send or verify on 'create', 'send', or 'exec_verified'." },
        lines: { type: "number", description: "Number of lines for 'capture' (10-400)." },
        timeoutMs: { type: "number", description: "Timeout in ms for 'exec_verified' (default 8000)." },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
];

async function runToolCall(name, args = {}) {
  switch (name) {
    case "laptop_diagnose":
      return await doctor.diagnose();
    case "laptop_system_stats":
      return await linuxDiagnostics();
    case "laptop_windows_list":
      return await pilot.listWindows();
    case "laptop_window_focus":
      return await pilot.focusWindow(String(args.query || ""));
    case "laptop_ui_tree":
      return await uiTree.queryTree({ maxNodes: args.maxNodes });
    case "laptop_launch_app": {
      if (process.platform !== "linux") return { ok: false, error: "err:linux-only-helper" };
      const r = launchLinux(String(args.app || ""));
      return r.ok ? r : { ok: false, error: r.error || "err:launch-failed" };
    }
    case "laptop_cursor_move":
      return await pilot.moveCursor(args || {});
    case "laptop_mouse_action":
      return await pilot.mouseAction(args || {});
    case "laptop_scroll":
      return await pilot.scroll(args || {});
    case "laptop_type_text": {
      const text = String(args.text || "");
      if (args.windowTitle && process.platform === "linux") {
        return await keyboard.typeText(text, String(args.windowTitle));
      }
      return await pilot.typeUnicode(text);
    }
    case "laptop_hotkey": {
      const combo = String(args.combo || "");
      if (args.windowTitle && process.platform === "linux") {
        return await keyboard.sendHotkey(combo, String(args.windowTitle));
      }
      return await pilot.globalHotkey(combo);
    }
    case "laptop_volume":
      if (process.platform !== "linux") return { ok: false, error: "err:linux-only-helper" };
      return await linuxVolumeControl(String(args.action || "get"), args.level);
    case "laptop_media":
      if (process.platform !== "linux") return { ok: false, error: "err:linux-only-helper" };
      return await linuxMedia(String(args.action || "play-pause"));
    case "laptop_power": {
      const action = String(args.action || "");
      if (process.platform !== "linux") return { ok: false, error: "err:linux-only-helper" };
      if ((action === "shutdown" || action === "reboot" || action === "suspend") && !ALLOW_POWER) {
        return {
          ok: false,
          blocked: true,
          error: "Akcja zasilania (shutdown/reboot/suspend) wymaga włączenia JARVIS_MCP_ALLOW_POWER=1.",
        };
      }
      return await linuxPower(action);
    }
    case "laptop_context_snapshot":
      return await contextEngine.captureSnapshot();
    case "laptop_monitors_list":
      return await pilot.listMonitors();
    case "laptop_window_manage":
      return await pilot.manageWindow(args || {});
    case "laptop_window_layout":
      return await pilot.arrangeWindows(args || {});
    case "laptop_workspace_switch": {
      const raw = args.target;
      const parsed = raw === "next" || raw === "prev" ? raw : Number.isFinite(Number(raw)) ? Number(raw) : raw;
      return await pilot.switchWorkspace({ target: parsed });
    }
    case "laptop_files_list":
      return listLocalDir(args || {});
    case "laptop_files_search":
      return searchLocalFiles(args || {});
    case "laptop_clipboard": {
      if (process.platform !== "linux") return { ok: false, error: "err:linux-only-helper" };
      if (args.action === "write") return await linuxClipboardWrite(String(args.text || ""), { env: process.env });
      return await linuxClipboardRead({ env: process.env });
    }
    case "laptop_tmux": {
      const act = String(args.action || "list").toLowerCase();
      if (act === "list") return await tmuxManager.listSessions();
      if (act === "create") return await tmuxManager.createSession(args || {});
      if (act === "send") return await tmuxManager.sendKeys(args || {});
      if (act === "exec_verified") return await tmuxManager.runVerifiedCommand(args || {});
      if (act === "interrupt") return await tmuxManager.interruptSession(args || {});
      if (act === "capture") return await tmuxManager.capturePane(args || {});
      if (act === "kill") return await tmuxManager.killSession(args || {});
      return { ok: false, error: `Nieznana akcja laptop_tmux: ${act}` };
    }
    default:
      throw new Error(`Nieznane narzędzie laptop MCP: ${name}`);
  }
}

function sendJson(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

async function handleRequest(msg) {
  if (!msg || typeof msg !== "object") return;
  const { id, method, params } = msg;
  const hasId = id !== undefined && id !== null;

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return;
  }

  try {
    if (method === "initialize") {
      if (!hasId) return;
      sendJson({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "jarvis-laptop-control", version: "2.0.0" },
        },
      });
      return;
    }

    if (method === "ping") {
      if (hasId) sendJson({ jsonrpc: "2.0", id, result: {} });
      return;
    }

    if (method === "tools/list") {
      if (hasId) sendJson({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      return;
    }

    if (method === "tools/call") {
      const toolName = String((params && params.name) || "");
      const args = (params && params.arguments && typeof params.arguments === "object") ? params.arguments : {};
      const result = await runToolCall(toolName, args);
      if (hasId) {
        sendJson({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            isError: Boolean(result && result.ok === false),
          },
        });
      }
      return;
    }

    if (hasId) {
      sendJson({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${String(method)}` },
      });
    }
  } catch (err) {
    if (hasId) {
      sendJson({
        jsonrpc: "2.0",
        id,
        error: { code: -32000, message: err && err.message ? err.message : String(err) },
      });
    }
  }
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  while (true) {
    const idx = buffer.indexOf("\n");
    if (idx < 0) break;
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    try {
      const parsed = JSON.parse(line);
      void handleRequest(parsed);
    } catch {
      /* ignore malformed JSON line */
    }
  }
});
