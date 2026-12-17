#!/usr/bin/env node
/* global window, document, localStorage */
/**
 * JARVIS WOW Edition — Prawdziwy test narzędzi Linux/MCP + okno Electron E2E (Playwright)
 *
 * Część A: Prawdziwy sprzęt Dell OptiPlex / Linux + serwer MCP (laptop-mcp-server.mjs)
 * Część B: Okno Electron + Playwright na DISPLAY=:0 (komendy 0 ms w czacie + 5-Aktowy Pokaz WOW + Scena 3-Panelowa)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.resolve(REPO_ROOT, "docs/screenshots/wow-v1");
fs.mkdirSync(OUT_DIR, { recursive: true });

const results = [];
const pageErrors = [];

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function runCase(id, area, title, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    results.push({ id, area, title, status: "PASS", ms: Date.now() - t0, detail: detail || "" });
    console.log(`PASS ${id} [${area}]: ${title}${detail ? ` (${detail})` : ""}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ id, area, title, status: "FAIL", ms: Date.now() - t0, detail: msg });
    console.error(`FAIL ${id} [${area}]: ${title} -> ${msg}`);
  }
}

async function captureShot(electronApp, filePath) {
  const b64 = await electronApp.evaluate(async ({ BrowserWindow }) => {
    const wins = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
    const mainWin =
      wins.find((w) => {
        const u = String(w.webContents.getURL() || "");
        return u.indexOf("ghost-overlay") === -1 && u.indexOf("secret-ingest") === -1;
      }) || wins[0];
    if (!mainWin) return "";
    const img = await mainWin.webContents.capturePage();
    return img.toPNG().toString("base64");
  });
  assert(Boolean(b64), `Nie udało się zapisać zrzutu ${filePath}`);
  fs.writeFileSync(filePath, Buffer.from(b64, "base64"));
}

async function testMcpServerStdio() {
  return new Promise((resolve, reject) => {
    const child = spawn("node", [path.join(REPO_ROOT, "scripts/laptop-mcp-server.mjs")], {
      cwd: REPO_ROOT,
      env: { ...process.env, DISPLAY: process.env.DISPLAY || ":0" },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdoutBuf = "";
    const responses = new Map();
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill("SIGKILL");
        reject(new Error("Timeout komunikacji JSON-RPC z laptop-mcp-server.mjs"));
      }
    }, 15000);

    const finish = (err, data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.stdin.end();
      } catch {
        /* ignore */
      }
      try {
        child.kill("SIGTERM");
      } catch {
        /* ignore */
      }
      if (err) reject(err);
      else resolve(data);
    };

    child.stderr.on("data", (chunk) => {
      const s = String(chunk || "").trim();
      if (s) console.warn("[MCP stderr]", s);
    });

    child.on("error", (err) => finish(err));

    child.stdout.on("data", (chunk) => {
      stdoutBuf += String(chunk);
      while (true) {
        const idx = stdoutBuf.indexOf("\n");
        if (idx < 0) break;
        const line = stdoutBuf.slice(0, idx).trim();
        stdoutBuf = stdoutBuf.slice(idx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id !== undefined) {
            responses.set(msg.id, msg);
          }
          if (responses.has(1) && responses.has(2) && responses.has(3)) {
            finish(null, {
              init: responses.get(1),
              list: responses.get(2),
              diag: responses.get(3),
            });
          }
        } catch {
          /* ignore non-json line */
        }
      }
    });

    const send = (obj) => child.stdin.write(`${JSON.stringify(obj)}\n`);
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05", clientInfo: { name: "jarvis-qa", version: "1.0" }, capabilities: {} },
    });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "laptop_diagnose", arguments: {} } });
  });
}

// =========================================================================
// CZĘŚĆ A — RZECZYWISTY SPRZĘT LINUX + SERWER MCP
// =========================================================================

await runCase("HW01", "LINUX", "Odczyt parametrów sprzętu linuxHardwareHealth()", async () => {
  const sysMod = require(path.join(REPO_ROOT, "electron/linux-system.cjs"));
  const hw = await sysMod.linuxHardwareHealth();
  assert(hw && hw.ok !== false, `linuxHardwareHealth zwróciło błąd: ${JSON.stringify(hw)}`);
  const rawStr = JSON.stringify(hw);
  assert(/ram|cpu|intel|mem/i.test(rawStr), "Brak realnych pól CPU/RAM w linuxHardwareHealth");
  return `pola=${Object.keys(hw).join(",")}`;
});

await runCase("HW02", "LINUX", "Odczyt głośności i urządzeń audio PipeWire/PulseAudio", async () => {
  const sysMod = require(path.join(REPO_ROOT, "electron/linux-system.cjs"));
  const vol = await sysMod.linuxVolumeStatus();
  const devs = await sysMod.linuxAudioDevices();
  assert(vol && vol.ok, `linuxVolumeStatus nie powiodło się: ${JSON.stringify(vol)}`);
  assert(devs && devs.ok, `linuxAudioDevices nie powiodło się: ${JSON.stringify(devs)}`);
  return `vol=${vol.percent ?? "?"}% muted=${Boolean(vol.muted)} sinks=${Array.isArray(devs.sinks) ? devs.sinks.length : "?"}`;
});

await runCase("HW03", "LINUX", "Lista okien X11 (wmctrl -lx) i generator kodów QR (qrencode)", async () => {
  const winOut = execFileSync("wmctrl", ["-lx"], {
    env: { ...process.env, DISPLAY: process.env.DISPLAY || ":0" },
    encoding: "utf8",
    timeout: 5000,
  });
  const qrOut = execFileSync("qrencode", ["-t", "UTF8", "JARVIS-WOW"], {
    encoding: "utf8",
    timeout: 5000,
  });
  assert(qrOut.trim().length > 20, "qrencode nie zwrócił kodu QR");
  const lines = winOut.trim().split("\n").filter(Boolean).length;
  return `okien=${lines}, qrChars=${qrOut.trim().length}`;
});

await runCase("MCP01", "MCP", "Prawdziwy handshake JSON-RPC (initialize, tools/list, laptop_diagnose)", async () => {
  const res = await testMcpServerStdio();
  assert(res.init?.result?.serverInfo?.name === "jarvis-laptop-control", "Niepoprawny serverInfo z MCP");
  const tools = res.list?.result?.tools || [];
  assert(tools.length >= 10, `Za mało narzędzi MCP: ${tools.length}`);
  const diagText = res.diag?.result?.content?.[0]?.text || "";
  assert(diagText.length > 20, "Pusta odpowiedź z laptop_diagnose");
  return `server=${res.init.result.serverInfo.name}@${res.init.result.serverInfo.version}, tools=${tools.length}`;
});

// =========================================================================
// CZĘŚĆ B — PRAWDZIWE OKNO ELECTRON + PLAYWRIGHT E2E
// =========================================================================

const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-wow-e2e-"));
let electronApp;

try {
  const pwMod = await import(pathToFileURL("/tmp/jarvis-pw/node_modules/playwright-core/index.mjs").href);
  const electronPw = pwMod._electron;
  const electronExe = require("electron");

  electronApp = await electronPw.launch({
    executablePath: electronExe,
    args: [".", "--no-sandbox", "--disable-gpu"],
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      DISPLAY: process.env.DISPLAY || ":0",
      JARVIS_USER_DATA_DIR: tmpUserData,
      JARVIS_LICENSE_REQUIRED: "false",
    },
    timeout: 60000,
  });

  const page = await electronApp.firstWindow({ timeout: 60000 });
  page.on("pageerror", (e) => pageErrors.push(String(e?.message || e)));

  const installPollinationsStub = () => {
    if (window.__jarvisPollinationsStubbed) return;
    window.__jarvisPollinationsStubbed = true;
    const origFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : (input && input.url) || String(input);
      if (url.indexOf("text.pollinations.ai") >= 0) {
        return new Response(
          JSON.stringify({ choices: [{ message: { role: "assistant", content: "OK" } }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return origFetch(input, init);
    };
  };

  await page.addInitScript(installPollinationsStub);
  await page.waitForLoadState("domcontentloaded");
  await page.evaluate(() => {
    localStorage.setItem("jarvis.onboarded.v1", String(Date.now()));
    localStorage.removeItem("jarvis.adaptive.layout.v3");
    localStorage.removeItem("jarvis.rail.collapsed");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(".horizon-shell", { timeout: 25000 });
  await page.evaluate(installPollinationsStub);
  await page.waitForSelector(".boot", { state: "detached", timeout: 10000 }).catch(() => {});

  await electronApp.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) {
      w.setResizable(true);
      w.setSize(1920, 1080);
      w.center();
    }
  });
  await page.waitForTimeout(600);

  async function sendChatCommand(cmd, expectedRegex, timeoutMs = 8000) {
    const ta = page.locator(".composer textarea");
    await ta.waitFor({ state: "visible", timeout: 8000 });
    assert(!(await ta.isDisabled()), "Pole czatu jest nadal zablokowane");
    await ta.fill(cmd);
    await ta.press("Enter");
    if (expectedRegex) {
      await page.waitForFunction(
        (patternSource) => {
          const re = new RegExp(patternSource, "i");
          const nodes = Array.from(document.querySelectorAll(".horizon-main, .chat-scroll, .messages, .msg, .acc-panel-body"));
          return nodes.some((n) => re.test(n.textContent || ""));
        },
        expectedRegex.source,
        { timeout: timeoutMs },
      );
    } else {
      await page.waitForTimeout(300);
    }
  }

  await runCase("E2E01", "GATE", "Odblokowanie ReadinessGate i gotowość pola czatu", async () => {
    const ta = page.locator(".composer textarea");
    await ta.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(1200);
    const startPlaceholder = await ta.getAttribute("placeholder");
    if (await ta.isDisabled()) {
      const cardText = await page.locator(".readiness-gate-card").textContent().catch(() => "(brak karty)");
      const btn = page
        .locator(".readiness-gate-card button")
        .filter({ hasText: /Włącz wbudowane AI|Przełącz na wbudowane AI|włącz teraz szybkie wbudowane AI|Spróbuj ponownie/i })
        .first();
      const btnCount = await btn.count();
      if (btnCount === 0) {
        throw new Error(`Brak przycisku wbudowanego AI. placeholder="${startPlaceholder}" card="${(cardText || "").slice(0, 260)}"`);
      }
      await btn.click();
      await page.waitForFunction(() => {
        const el = document.querySelector(".composer textarea");
        return Boolean(el && !el.disabled);
      }, { timeout: 15000 }).catch(async () => {
        const afterCard = await page.locator(".readiness-gate-card").textContent().catch(() => "");
        throw new Error(`Nadal disabled po kliknięciu. card="${(afterCard || "").slice(0, 260)}"`);
      });
    }
    return `Czat odblokowany (startPlaceholder="${startPlaceholder}")`;
  });

  if (results.find((r) => r.id === "E2E01")?.status !== "PASS") {
    throw new Error("E2E01 (odblokowanie ReadinessGate) nie powiodło się — przerywam E2E02–E2E11 (fail-fast).");
  }

  await runCase("E2E02", "CMD", "Komenda 1/8: włącz pełną autonomię", async () => {
    await sendChatCommand("włącz pełną autonomię", /UNRESTRICTED|autonomi/i);
    return "autonomia włączona";
  });

  await runCase("E2E03", "CMD", "Komenda 2/8: która godzina?", async () => {
    await sendChatCommand("która godzina?", /Jest teraz.*\d{1,2}:\d{2}/i);
    return "czas offline OK";
  });

  await runCase("E2E04", "CMD", "Komenda 3/8: policz 125 * 48", async () => {
    await sendChatCommand("policz 125 * 48", /6\s?000/);
    return "6000 OK";
  });

  await runCase("E2E05", "CMD", "Komenda 4/8: sprawdź komputer", async () => {
    await sendChatCommand("sprawdź komputer", /Intel|CPU|RAM|OptiPlex|DDR|MHz|GiB|GB/i, 12000);
    return "telemetria CPU/RAM OK";
  });

  await runCase("E2E06", "CMD", "Komenda 5/8: jakie mam otwarte okna?", async () => {
    await sendChatCommand("jakie mam otwarte okna?", /okn|JARVIS|Electron|okien/i, 10000);
    return "lista okien X11 OK";
  });

  await runCase("E2E07", "CMD", "Komenda 6/8: dodaj zadanie: Pokazać JARVIS-a koledze", async () => {
    await sendChatCommand("dodaj zadanie: Pokazać JARVIS-a koledze", /Pokazać JARVIS-a koledze/i);
    return "zadanie zapisane";
  });

  await runCase("E2E08", "CMD", "Komenda 7/8: opowiedz ciekawostkę", async () => {
    await sendChatCommand("opowiedz ciekawostkę", /ciekawost|pytanie|wiesz|nauka|kosmos|historia|psychologia|technologia/i);
    return "ciekawostka dostarczona";
  });

  await runCase("E2E09", "CMD", "Komenda 8/8: tryb operatora + otwarcie prawego i dolnego panelu", async () => {
    await sendChatCommand("tryb operatora", /OPERATOR/i);
    await page.getByTestId("right-context-panel").waitFor({ state: "visible", timeout: 5000 });
    await sendChatCommand("pokaż dolny panel", /Dolny Panel/i);
    await page.getByTestId("bottom-workbench-drawer").waitFor({ state: "visible", timeout: 5000 });
    await page.waitForTimeout(300);
    await captureShot(electronApp, path.join(OUT_DIR, "01-commands-chat-verified.png"));
    return "Operator + Right + Bottom Drawer widoczne";
  });

  await runCase("E2E10", "WOW", "Komenda 'pokaz dla gościa' -> 5-Aktowy Pokaz Live Director + QR + .STL + Zagadka", async () => {
    await sendChatCommand("pokaz dla gościa", /Live Director/i);
    await page.getByTestId("live-director-controls").waitFor({ state: "visible", timeout: 10000 });

    for (const n of [1, 2, 3, 4, 5]) {
      const card = page.getByTestId(`director-act-${n}`);
      await card.waitFor({ state: "visible", timeout: 15000 });
      await page.waitForFunction(
        (actNum) => {
          const el = document.querySelector(`[data-testid="director-act-${actNum}"]`);
          const txt = el ? el.textContent || "" : "";
          return /WYKONANO|SIMULATED/.test(txt);
        },
        n,
        { timeout: 25000 },
      );
    }

    const qrImg = page.getByTestId("showcase-qr-image");
    await qrImg.waitFor({ state: "visible", timeout: 10000 });
    const qrSrc = await qrImg.getAttribute("src");
    assert(qrSrc && qrSrc.startsWith("data:image/png;base64,"), "Obrazek QR nie ma poprawnego PNG DataURL");

    await page.getByTestId("showcase-download-stl-btn").waitFor({ state: "visible", timeout: 8000 });
    await page.getByTestId("showcase-riddle-card").waitFor({ state: "visible", timeout: 8000 });
    await page.waitForTimeout(350);
    await captureShot(electronApp, path.join(OUT_DIR, "02-live-director-5acts-qr.png"));
    return "5/5 aktów + QR PNG + .STL + Zagadka";
  });

  await runCase("E2E11", "WOW", "Przejście z pokazu na 'Scena 3-Panelowa' + zero overflow i zero błędów JS", async () => {
    const stageBtn = page.locator("button").filter({ hasText: /Scena 3-Panelowa/i }).first();
    await stageBtn.click();
    await page.waitForTimeout(450);

    const modalGone = await page.getByTestId("live-director-controls").isVisible().catch(() => false);
    assert(!modalGone, "Modal Live Director powinien zamknąć się po wyborze Sceny 3-Panelowej");

    await page.getByTestId("split-workspace-cluster").waitFor({ state: "visible", timeout: 6000 });
    await page.getByTestId("right-context-panel").waitFor({ state: "visible", timeout: 6000 });

    const ov = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    }));
    assert(ov.overflowPx <= 2, `Poziomy overflow za duży: ${ov.overflowPx}px`);
    assert(pageErrors.length === 0, `Wystąpiły błędy JS na stronie: ${pageErrors.join(" | ")}`);

    await page.waitForTimeout(400);
    await captureShot(electronApp, path.join(OUT_DIR, "03-galaxy-3pane-wow-stage.png"));
    return `split+right widoczne, overflow=${ov.overflowPx}px, pageErrors=0`;
  });
} finally {
  if (electronApp) {
    await Promise.race([
      electronApp.close().catch(() => {}),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
    try {
      electronApp.process()?.kill("SIGKILL");
    } catch {
      /* ignore */
    }
  }
  fs.rmSync(tmpUserData, { recursive: true, force: true });
}

const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
console.log(`\nPODSUMOWANIE QA WOW: ${passed}/${results.length} PASS, ${failed} FAIL, pageErrors=${pageErrors.length}`);
process.exit(failed > 0 || pageErrors.length > 0 ? 1 : 0);
