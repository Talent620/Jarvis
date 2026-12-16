#!/usr/bin/env node
/* global window, document, localStorage, KeyboardEvent */
/**
 * JARVIS 7.0 — Generator zrzutów ekranu i raportu layoutu (Playwright _electron)
 *
 * Użycie:
 *   node scripts/visual-snapshots.mjs --stage before --sizes 1920x1080 --screens chat,web,forge,...
 *
 * Korzysta z wbudowanej binarki Electrona i izolowanego katalogu JARVIS_USER_DATA_DIR w /tmp,
 * aby nie zakłócać uruchomionej w tle instancji użytkownika.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

async function loadPlaywrightElectron() {
  try {
    const mod = await import("playwright-core");
    return mod._electron;
  } catch {
    const tmpEntry = "/tmp/jarvis-pw/node_modules/playwright-core/index.mjs";
    if (!fs.existsSync(tmpEntry)) {
      execSync(
        "PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm i --prefix /tmp/jarvis-pw --no-audit --no-fund playwright-core@1.66.0",
        { stdio: "inherit" },
      );
    }
    const mod = await import(pathToFileURL(tmpEntry).href);
    return mod._electron;
  }
}

const electron = await loadPlaywrightElectron();

function argVal(name, def) {
  const idx = process.argv.indexOf(name);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return def;
}

const hasFlag = (name) => process.argv.includes(name);

const stage = argVal("--stage", "before");
const sizesRaw = argVal("--sizes", "1920x1080,1600x900,1366x768,1280x720");
const screensRaw = argVal(
  "--screens",
  "chat,growthDay,goalStatus,tasks,projects,agentWorkspace,skillsManager,browserOperator,electronicLab,iotHub,forge,sales,finance,impuls,web,integrations,settings,command-center",
);
const testLiveDock = hasFlag("--live-dock-test");
const appendReport = hasFlag("--append");

const sizes = sizesRaw.split(",").map((s) => {
  const [w, h] = s.trim().split("x").map(Number);
  return { label: `${w}x${h}`, w: w || 1920, h: h || 1080 };
});
const screens = screensRaw.split(",").map((s) => s.trim()).filter(Boolean);

// Etykiety przycisków w CommandRail (do próby naturalnej nawigacji kliknięciem)
const RAIL_LABELS = {
  goalStatus: /Autonomia/i,
  tasks: /Zadania/i,
  projects: /Projekty/i,
  agentWorkspace: /Agent Workspace|Zespół Agentów/i,
  skillsManager: /Skills Manager|Umiejętności/i,
  browserOperator: /Browser Operator/i,
  electronicLab: /Electronic Lab/i,
  iotHub: /IoT Hub/i,
  forge: /Jarvis Forge/i,
  sales: /Klienci|CRM/i,
  finance: /Finanse/i,
  impuls: /ImPULS/i,
  web: /Kreator Stron/i,
  integrations: /Integracje/i,
  settings: /Ustawienia/i,
  "command-center": /Command Center/i,
};

const outDir = path.join(REPO_ROOT, "docs", "visual", stage);
fs.mkdirSync(outDir, { recursive: true });

const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-snap-"));
const electronExe = require("electron");

const report = {
  stage,
  capturedAt: new Date().toISOString(),
  sizes: sizes.map((s) => s.label),
  screens,
  results: [],
};

let electronApp;

try {
  electronApp = await electron.launch({
    executablePath: electronExe,
    args: [".", "--no-sandbox", "--disable-gpu"],
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      DISPLAY: process.env.DISPLAY || ":0",
      JARVIS_USER_DATA_DIR: tmpUserData,
      JARVIS_LICENSE_REQUIRED: "false",
    },
    timeout: 60_000,
  });

  const page = await electronApp.firstWindow({ timeout: 60_000 });
  await page.waitForLoadState("domcontentloaded");

  // Mostek E2E + ominięcie pierwszego onboardingu wyłącznie dla profilu testowego
  await page.addInitScript(() => {
    window.__JARVIS_E2E__ = true;
    try {
      localStorage.setItem("jarvis.onboarded.v1", String(Date.now()));
    } catch {
      /* ignore */
    }
  });
  await page.evaluate(() => {
    window.__JARVIS_E2E__ = true;
    try {
      localStorage.setItem("jarvis.onboarded.v1", String(Date.now()));
    } catch {
      /* ignore */
    }
  });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(".horizon-shell, .app", { timeout: 25_000 });
  await page.waitForTimeout(1200);

  for (const sz of sizes) {
    await electronApp.evaluate(
      ({ BrowserWindow }, targetSize) => {
        const win = BrowserWindow.getAllWindows()[0];
        if (win) {
          win.setResizable(true);
          win.setSize(targetSize.w, targetSize.h);
          win.center();
        }
      },
      sz,
    );
    await page.waitForTimeout(450);

    for (const scr of screens) {
      let openedBy = "chat-base";
      if (scr === "chat") {
        // Powrót do głównego czatu (przycisk w CommandRail działa zarówno rozwinięty, jak i zwinięty)
        const railChat = page.locator('.cmd-rail button[title="Czat główny"]').first();
        if (await railChat.isVisible().catch(() => false)) {
          await railChat.click({ timeout: 2000 }).catch(() => {});
        } else {
          await page.evaluate(() => {
            window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          });
        }
        await page.waitForTimeout(350);
      } else {
        // 1) Najpierw próba kliknięcia w CommandRail
        let clicked = false;
        const rx = RAIL_LABELS[scr];
        if (rx) {
          const btn = page.locator(".cmd-rail button").filter({ hasText: rx }).first();
          if (await btn.isVisible().catch(() => false)) {
            await btn.click({ timeout: 2500 }).catch(() => {});
            clicked = true;
            openedBy = "rail";
          }
        }
        // 2) Fallback: mostek testowy navIntent (aktywny wyłącznie przy __JARVIS_E2E__)
        if (!clicked) {
          const ok = await page.evaluate((id) => {
            if (typeof window.__jarvisOpenScreen === "function") {
              window.__jarvisOpenScreen(id);
              return true;
            }
            return false;
          }, scr);
          if (ok) openedBy = "e2e-bridge";
        }
        // Poczekaj na lazy chunk / szkielet
        await page.waitForTimeout(750);
      }

      const metrics = await page.evaluate(() => {
        const doc = document.documentElement;
        const winW = window.innerWidth;
        const winH = window.innerHeight;
        const rail = document.querySelector(".cmd-rail");
        const panel = document.querySelector(".sheet:not(.live):not(.hud) .panel");
        const sheet = document.querySelector(".sheet:not(.live):not(.hud)");
        return {
          winW,
          winH,
          scrollW: doc.scrollWidth,
          horizontalOverflow: doc.scrollWidth > winW,
          owsShell: document.body.classList.contains("ows-shell"),
          railRect: rail ? rail.getBoundingClientRect().toJSON() : null,
          sheetRect: sheet ? sheet.getBoundingClientRect().toJSON() : null,
          panelRect: panel ? panel.getBoundingClientRect().toJSON() : null,
          liveDockVisible: Boolean(document.querySelector(".jld-root")),
        };
      });

      const fileName = `${scr}-${sz.label}.png`;
      const shotPath = path.join(outDir, fileName);
      await page.screenshot({ path: shotPath });

      report.results.push({
        screen: scr,
        size: sz.label,
        openedBy,
        file: path.relative(REPO_ROOT, shotPath),
        ...metrics,
      });
    }
  }

  if (testLiveDock) {
    // Otwórz moduł i włącz Live Dock skrótem Ctrl+Shift+L
    await page.evaluate(() => {
      if (typeof window.__jarvisOpenScreen === "function") window.__jarvisOpenScreen("web");
    });
    await page.waitForTimeout(600);
    await page.keyboard.press("Control+Shift+L");
    await page.waitForTimeout(1600);
    const dockMetrics = await page.evaluate(() => ({
      liveDockVisible: Boolean(document.querySelector(".jld-root")),
      dockRect: document.querySelector(".jld-root")?.getBoundingClientRect().toJSON() || null,
      panelVisible: Boolean(document.querySelector(".sheet:not(.live) .panel")),
    }));
    const dockPath = path.join(outDir, "live-dock-over-module.png");
    await page.screenshot({ path: dockPath });
    report.liveDockCheck = { file: path.relative(REPO_ROOT, dockPath), ...dockMetrics };
    // Wyłącz Live przed zamknięciem
    await page.keyboard.press("Control+Shift+L");
    await page.waitForTimeout(600);
  }

  const reportFile = path.join(outDir, "report.json");
  let finalReport = report;
  if (appendReport && fs.existsSync(reportFile)) {
    try {
      const prev = JSON.parse(fs.readFileSync(reportFile, "utf8"));
      finalReport = {
        ...report,
        sizes: Array.from(new Set([...(prev.sizes || []), ...report.sizes])),
        screens: Array.from(new Set([...(prev.screens || []), ...report.screens])),
        results: [...(prev.results || []), ...report.results],
        liveDockCheck: report.liveDockCheck || prev.liveDockCheck,
      };
    } catch {
      finalReport = report;
    }
  }
  fs.writeFileSync(reportFile, JSON.stringify(finalReport, null, 2), "utf8");
  console.log(`Zapisano ${report.results.length} zrzutów w ${outDir}`);
} finally {
  if (electronApp) {
    await electronApp.close().catch(() => {});
  }
  fs.rmSync(tmpUserData, { recursive: true, force: true });
}
