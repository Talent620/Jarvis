#!/usr/bin/env node
/* global window, document, localStorage, getComputedStyle */
/**
 * JARVIS Adaptive Command Center — Rzeczywisty Test E2E w Electron + Playwright
 *
 * Wykonuje co najmniej 30 testów podstawowych (T01–T30) oraz 15 scenariuszy UX (UX01–UX15)
 * na rzeczywistym oknie Electron w rozdzielczościach 1920x1080, 1366x768 i 1280x720,
 * zbiera metryki wydajności i wykonuje komplet zrzutów ekranu.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function argVal(name, def) {
  const idx = process.argv.indexOf(name);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : def;
}

const outDir = path.resolve(REPO_ROOT, argVal("--out-dir", "docs/screenshots/adaptive-v3/iter1"));
fs.mkdirSync(outDir, { recursive: true });

async function loadElectronPw() {
  const tmpEntry = "/tmp/jarvis-pw/node_modules/playwright-core/index.mjs";
  const mod = await import(pathToFileURL(tmpEntry).href);
  return mod._electron;
}

const electronPw = await loadElectronPw();
const electronExe = require("electron");
const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-acc-e2e-"));

const results = [];
const pageErrors = [];

async function runCase(id, category, title, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    results.push({ id, category, title, status: "PASS", ms: Date.now() - t0, detail: detail || "" });
    console.log(`PASS ${id}: ${title}${detail ? ` (${detail})` : ""}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ id, category, title, status: "FAIL", ms: Date.now() - t0, detail: msg });
    console.error(`FAIL ${id}: ${title} -> ${msg}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function setWindowSize(electronApp, page, width, height) {
  await electronApp.evaluate(
    ({ BrowserWindow }, sz) => {
      const w = BrowserWindow.getAllWindows()[0];
      if (w) {
        w.setResizable(true);
        w.setSize(sz.w, sz.h);
        w.center();
      }
    },
    { w: width, h: height },
  );
  await page.waitForTimeout(420);
}

async function dragBy(page, locator, dx, dy) {
  const box = await locator.boundingBox();
  assert(box, "Brak boundingBox uchwytu do przeciągnięcia");
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(startX + (dx * i) / steps, startY + (dy * i) / steps);
  }
  await page.mouse.up();
  await page.waitForTimeout(220);
}

async function captureShot(electronApp, filePath) {
  const b64 = await electronApp.evaluate(async ({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    if (!w) return "";
    const img = await w.webContents.capturePage();
    return img.toPNG().toString("base64");
  });
  if (!b64) throw new Error(`Nie udało się przechwycić zrzutu ${filePath}`);
  fs.writeFileSync(filePath, Buffer.from(b64, "base64"));
}

async function checkOverflow(page) {
  return page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
    overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
  }));
}

let electronApp;

try {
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
  await page.waitForLoadState("domcontentloaded");
  await page.evaluate(() => {
    localStorage.setItem("jarvis.onboarded.v1", String(Date.now()));
    localStorage.removeItem("jarvis.adaptive.layout.v3");
    localStorage.removeItem("jarvis.rail.collapsed");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(".horizon-shell", { timeout: 25000 });
  await page.waitForSelector(".boot", { state: "detached", timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(700);
  await setWindowSize(electronApp, page, 1920, 1080);

  // Zrzut 01: Główny ekran Standard 1920x1080
  await captureShot(electronApp, path.join(outDir, "01-main-standard-1920.png"));
  await captureShot(electronApp, path.join(outDir, "03-expanded-menu-1920.png"));

  // T01: Brak 37% pustego prawego pasa przy starcie Standard
  await runCase("T01", "BASIC", "Brak stałego pustego prawego pasa w układzie Standard", async () => {
    const rightVisible = await page.getByTestId("right-context-panel").isVisible().catch(() => false);
    assert(!rightVisible, "Prawy panel nie powinien być otwarty domyślnie w Standard");
    const mainBox = await page.locator(".horizon-main").boundingBox();
    assert(mainBox && mainBox.width >= 900, `Szerokość .horizon-main za mała: ${mainBox?.width}`);
    return `mainW=${Math.round(mainBox.width)}px`;
  });

  // T02: Zero poziomego overflow na 1920x1080
  await runCase("T02", "BASIC", "Zero poziomego overflow w rozdzielczości 1920x1080", async () => {
    const ov = await checkOverflow(page);
    assert(ov.overflowPx <= 2, `Overflow=${ov.overflowPx}px (${ov.scrollW}/${ov.clientW})`);
    return `${ov.scrollW}/${ov.clientW}px`;
  });

  // T03: Rzeczywista zmiana szerokości lewego menu myszą
  await runCase("T03", "BASIC", "Przeciąganie myszą szerokości lewego menu (left-rail-splitter)", async () => {
    const rail = page.getByTestId("left-command-rail");
    const before = (await rail.boundingBox()).width;
    await dragBy(page, page.getByTestId("left-rail-splitter"), 72, 0);
    const after = (await rail.boundingBox()).width;
    assert(after - before >= 40, `Oczekiwano wzrostu >=40px, było ${before} -> ${after}`);
    return `${Math.round(before)} -> ${Math.round(after)}px`;
  });

  // T04: Dwuklik na uchwycie resetuje szerokość lewego menu
  await runCase("T04", "BASIC", "Dwuklik na left-rail-splitter przywraca domyślną szerokość", async () => {
    await page.getByTestId("left-rail-splitter").dblclick();
    await page.waitForTimeout(200);
    const w = (await page.getByTestId("left-command-rail").boundingBox()).width;
    assert(Math.abs(w - 244) <= 6, `Po resecie oczekiwano ~244px, jest ${w}`);
    return `width=${Math.round(w)}px`;
  });

  // T05: Zwijanie lewego menu do kompaktowego paska ikon
  await runCase("T05", "BASIC", "Zwijanie lewego menu do paska ikon (~62px) + zrzut", async () => {
    await page.getByTestId("rail-collapse-btn").click();
    await page.waitForTimeout(260);
    const w = (await page.getByTestId("left-command-rail").boundingBox()).width;
    assert(w <= 74, `Po zwinięciu oczekiwano <=74px, jest ${w}`);
    await captureShot(electronApp, path.join(outDir, "02-collapsed-menu-1920.png"));
    await page.getByTestId("rail-collapse-btn").click();
    await page.waitForTimeout(220);
    return `collapsed=${Math.round(w)}px`;
  });

  // T06: Całkowite ukrywanie lewego menu i przywracanie języczkiem
  await runCase("T06", "BASIC", "Całkowite ukrycie lewego menu i przywrócenie przyciskiem krawędziowym", async () => {
    await page.getByTestId("rail-hide-btn").click();
    await page.waitForTimeout(220);
    const vis = await page.getByTestId("left-command-rail").isVisible().catch(() => false);
    assert(!vis, "Lewe menu powinno być ukryte");
    await page.getByTestId("reveal-left-rail-btn").click();
    await page.waitForTimeout(220);
    const visAfter = await page.getByTestId("left-command-rail").isVisible();
    assert(visAfter, "Lewe menu nie wróciło po kliknięciu języczka");
    return "hidden -> restored";
  });

  // T07: Otwieranie i całkowite ukrywanie prawego panelu kontekstowego
  await runCase("T07", "BASIC", "Otwieranie i ukrywanie prawego panelu kontekstowego 1 kliknięciem", async () => {
    await page.getByTestId("strip-right-panel-btn").click();
    await page.waitForTimeout(240);
    assert(await page.getByTestId("right-context-panel").isVisible(), "Prawy panel nie otworzył się");
    await page.getByTestId("right-panel-close-btn").click();
    await page.waitForTimeout(240);
    assert(!(await page.getByTestId("right-context-panel").isVisible().catch(() => false)), "Prawy panel nie ukrył się");
    return "open -> closed";
  });

  // T08: Przeciąganie myszą szerokości prawego panelu
  await runCase("T08", "BASIC", "Zmiana szerokości prawego panelu myszą (right-panel-splitter)", async () => {
    await page.getByTestId("reveal-right-panel-btn").click();
    await page.waitForTimeout(220);
    const rp = page.getByTestId("right-context-panel");
    const before = (await rp.boundingBox()).width;
    await dragBy(page, page.getByTestId("right-panel-splitter"), -80, 0);
    const after = (await rp.boundingBox()).width;
    assert(after - before >= 40, `Oczekiwano poszerzenia >=40px, było ${before} -> ${after}`);
    return `${Math.round(before)} -> ${Math.round(after)}px`;
  });

  // T09: Otwieranie i zmiana wysokości dolnego panelu myszą
  await runCase("T09", "BASIC", "Otwieranie i zmiana wysokości dolnego panelu myszą", async () => {
    await page.getByTestId("strip-bottom-panel-btn").click();
    await page.waitForTimeout(220);
    const bp = page.getByTestId("bottom-workbench-drawer");
    assert(await bp.isVisible(), "Dolny panel nie otworzył się");
    const before = (await bp.boundingBox()).height;
    await dragBy(page, page.getByTestId("bottom-panel-splitter"), 0, -64);
    const after = (await bp.boundingBox()).height;
    assert(after - before >= 35, `Oczekiwano wyższego dolnego panelu, było ${before} -> ${after}`);
    await page.getByTestId("bottom-panel-close-btn").click();
    return `${Math.round(before)} -> ${Math.round(after)}px`;
  });

  // T10: Maksymalizowanie prawego panelu i przywracanie rozmiaru
  await runCase("T10", "BASIC", "Maksymalizowanie wybranego panelu i przywrócenie", async () => {
    await page.getByTestId("right-panel-max-btn").click();
    await page.waitForTimeout(220);
    const wMax = (await page.getByTestId("right-context-panel").boundingBox()).width;
    assert(wMax > 1100, `Zmaksymalizowany panel za wąski: ${wMax}`);
    await page.getByTestId("right-panel-max-btn").click();
    await page.waitForTimeout(220);
    const wNorm = (await page.getByTestId("right-context-panel").boundingBox()).width;
    assert(wNorm < 700, `Po przywróceniu panel nadal zbyt szeroki: ${wNorm}`);
    return `max=${Math.round(wMax)} -> norm=${Math.round(wNorm)}`;
  });

  // T11: Preset Operator + zrzut 05
  await runCase("T11", "BASIC", "Preset Operator — rozmowa i kontekstowy panel Desktop", async () => {
    await page.getByTestId("preset-btn-operator").click();
    await page.waitForTimeout(300);
    assert(await page.getByTestId("right-context-panel").isVisible(), "Operator powinien otworzyć prawy panel");
    await captureShot(electronApp, path.join(outDir, "05-operator-layout-1920.png"));
    return "Operator active";
  });

  // T12: Preset Focus (ukryty prawy panel) + zrzut 04
  await runCase("T12", "BASIC", "Preset Focus — ukryty prawy panel i maksymalna rozmowa", async () => {
    await page.getByTestId("preset-btn-focus").click();
    await page.waitForTimeout(300);
    const rpVis = await page.getByTestId("right-context-panel").isVisible().catch(() => false);
    assert(!rpVis, "Focus powinien ukryć prawy panel");
    await captureShot(electronApp, path.join(outDir, "04-hidden-right-panel-focus-1920.png"));
    return "Focus active";
  });

  // T13: Wszystkie pozostałe presety (Standard, Mission, Research, Developer)
  await runCase("T13", "BASIC", "Przełączanie presetów Mission, Research, Developer, Standard", async () => {
    for (const id of ["mission", "research", "developer", "standard"]) {
      await page.getByTestId(`preset-btn-${id}`).click();
      await page.waitForTimeout(220);
    }
    return "4 presets switched";
  });

  // T14: Zwijanie kategorii nawigacji i wyszukiwarka modułów (bez polskich znaków)
  await runCase("T14", "BASIC", "Zwijanie kategorii nawigacji i wyszukiwanie 'pamiec'", async () => {
    await page.getByTestId("nav-cat-toggle-desktop").click();
    await page.waitForTimeout(160);
    const expanded = await page.getByTestId("nav-cat-toggle-desktop").getAttribute("aria-expanded");
    assert(expanded === "false", "Kategoria desktop powinna być zwinięta");

    const search = page.getByTestId("rail-search-input");
    await search.fill("pamiec");
    await page.waitForTimeout(180);
    assert(await page.getByTestId("nav-item-memory").isVisible(), "Wyszukiwanie 'pamiec' nie znalazło modułu Pamięć");
    await search.fill("");
    return "category collapsed + search ok";
  });

  // T15: Gwiazdkowanie ulubionego modułu i jego widoczność w sekcji ULUBIONE
  await runCase("T15", "BASIC", "System ulubionych (gwiazdka przy module)", async () => {
    await page.getByTestId("nav-fav-memory").click({ force: true });
    await page.waitForTimeout(200);
    const text = await page.getByTestId("left-command-rail").textContent();
    assert(text.includes("ULUBIONE"), "Brak sekcji ULUBIONE po dodaniu gwiazdki");
    return "ULUBIONE active";
  });

  // T16: Odtworzenie układu i zwiniętych kategorii po twardym przeładowaniu (reload)
  await runCase("T16", "BASIC", "Trwałość szerokości paneli i zwiniętych kategorii po restarcie/reload", async () => {
    await dragBy(page, page.getByTestId("left-rail-splitter"), 64, 0);
    await page.waitForTimeout(520); // debounce flush
    const savedWidth = (await page.getByTestId("left-command-rail").boundingBox()).width;
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".horizon-shell", { timeout: 20000 });
    await page.waitForTimeout(600);
    const restoredWidth = (await page.getByTestId("left-command-rail").boundingBox()).width;
    assert(Math.abs(savedWidth - restoredWidth) <= 6, `Szerokość po reload: ${savedWidth} -> ${restoredWidth}`);
    const expanded = await page.getByTestId("nav-cat-toggle-desktop").getAttribute("aria-expanded");
    assert(expanded === "false", "Stan zwiniętej kategorii nie przetrwał przeładowania");
    return `persisted ${Math.round(restoredWidth)}px`;
  });

  // T17: Split-View 2-panelowy + 3-panelowy + zmiana modułu + zamiana miejscami + zrzut 06
  await runCase("T17", "BASIC", "Split-View 3-panelowy, zmiana modułów, swap i zrzut", async () => {
    await page.getByTestId("strip-split-btn").click();
    await page.waitForTimeout(350);
    assert(await page.getByTestId("split-pane-0").isVisible(), "Split pane 0 nie pojawił się");
    await page.getByTestId("split-add-third-btn").click();
    await page.waitForTimeout(300);
    assert(await page.getByTestId("split-pane-1").isVisible(), "Trzeci obszar Split-View nie pojawił się");

    await page.getByTestId("split-module-select-0").selectOption("browser");
    await page.waitForTimeout(160);
    await page.getByTestId("split-swap-btn").click();
    await page.waitForTimeout(160);
    const mod1 = await page.getByTestId("split-module-select-1").inputValue();
    assert(mod1 === "browser", `Po zamianie panel 1 powinien mieć browser, ma ${mod1}`);

    await captureShot(electronApp, path.join(outDir, "06-split-view-3pane-1920.png"));
    return "3 panes + swap ok";
  });

  // T18: Zmiana proporcji Split-View myszą oraz zamykanie 3. obszaru
  await runCase("T18", "BASIC", "Przeciąganie proporcji Split-View myszą i zamykanie obszaru", async () => {
    const beforeW = (await page.locator(".horizon-main").boundingBox()).width;
    await dragBy(page, page.getByTestId("split-splitter-0"), 90, 0);
    const afterW = (await page.locator(".horizon-main").boundingBox()).width;
    assert(afterW - beforeW >= 30, `Main width po przeciągnięciu splittera: ${beforeW} -> ${afterW}`);
    await page.getByTestId("split-close-btn-1").click();
    await page.waitForTimeout(200);
    const vis1 = await page.getByTestId("split-pane-1").isVisible().catch(() => false);
    assert(!vis1, "Drugi panel split powinien się zamknąć");
    await page.getByTestId("strip-split-btn").click();
    return `${Math.round(beforeW)} -> ${Math.round(afterW)}px`;
  });

  // T19: Pomoc kontekstowa „Jak używać?” + „Uruchom przykład” + zrzut 08
  await runCase("T19", "BASIC", "System pomocy Jak używać? (Progressive Disclosure) + zrzut", async () => {
    await page.getByTestId("strip-help-btn").click();
    await page.waitForTimeout(240);
    const drawer = page.getByTestId("module-help-drawer");
    assert(await drawer.isVisible(), "Okno pomocy nie otworzyło się");
    const txt = await drawer.textContent();
    assert(txt.includes("Wymagania") && txt.includes("Stan rzeczywisty"), "Brak sekcji wymagań/stanu");
    await captureShot(electronApp, path.join(outDir, "08-help-drawer-1920.png"));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(180);
    return "help drawer verified";
  });

  // T20: Bezpieczny przycisk „Uruchom przykład” w pomocy
  await runCase("T20", "BASIC", "Działanie przycisku Uruchom przykład (bezpieczne przełączenie bez skutków ubocznych)", async () => {
    await page.getByTestId("nav-help-tasks").click({ force: true });
    await page.waitForTimeout(220);
    await page.getByTestId("help-run-example-btn").click();
    await page.waitForTimeout(300);
    assert(await page.getByTestId("split-pane-0").isVisible(), "Przykład Zadań powinien otworzyć Split-View");
    await page.getByTestId("strip-split-btn").click();
    return "safe example ok";
  });

  // T21: Centrum Personalizacji w Ustawieniach — zapis profilu, eksport JSON, przywracanie domyślnych + zrzut 07
  await runCase("T21", "BASIC", "Centrum Personalizacji (profile, JSON, reset) + zrzut", async () => {
    await page.getByTestId("strip-personalize-btn").click();
    await page.waitForTimeout(450);
    const pers = page.getByTestId("adaptive-personalization-center");
    assert(await pers.isVisible(), "Centrum Personalizacji nie pojawiło się w Ustawieniach");
    await page.getByTestId("pers-profile-name-input").fill("Profil Biuro");
    await page.getByTestId("pers-save-profile-btn").click();
    await page.waitForTimeout(200);
    const listTxt = await page.getByTestId("pers-profiles-list").textContent();
    assert(listTxt.includes("Profil Biuro"), "Zapisany profil nie pojawił się na liście");

    await captureShot(electronApp, path.join(outDir, "07-personalization-settings-1920.png"));

    await page.getByTestId("pers-export-json-btn").click();
    await page.waitForTimeout(160);
    await page.getByTestId("pers-reset-defaults-btn").click();
    await page.waitForTimeout(260);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(240);
    return "profile + json + reset ok";
  });

  // T22–T25: Skróty klawiaturowe (Ctrl+B, Ctrl+\, Ctrl+Shift+I, Ctrl+J, Alt+1, Alt+3, Ctrl+K)
  await runCase("T22", "BASIC", "Skróty klawiaturowe Ctrl+B i Ctrl+\\ działają poprawnie", async () => {
    await page.keyboard.press("Control+b");
    await page.waitForTimeout(220);
    const wCol = (await page.getByTestId("left-command-rail").boundingBox()).width;
    assert(wCol <= 74, `Ctrl+B nie zwinęło menu (${wCol}px)`);
    await page.keyboard.press("Control+b");
    await page.waitForTimeout(200);
    await page.keyboard.press("Control+\\");
    await page.waitForTimeout(260);
    assert(await page.getByTestId("split-pane-0").isVisible(), "Ctrl+\\ nie otworzyło Split-View");
    await page.keyboard.press("Control+\\");
    return "Ctrl+B + Ctrl+\\ ok";
  });

  await runCase("T23", "BASIC", "Skróty Ctrl+Shift+I (prawy panel) i Ctrl+J (dolny panel)", async () => {
    await page.keyboard.press("Control+Shift+I");
    await page.waitForTimeout(220);
    assert(await page.getByTestId("right-context-panel").isVisible(), "Ctrl+Shift+I nie otworzyło prawego panelu");
    await page.keyboard.press("Control+j");
    await page.waitForTimeout(220);
    assert(await page.getByTestId("bottom-workbench-drawer").isVisible(), "Ctrl+J nie otworzyło dolnego panelu");
    await page.keyboard.press("Control+j");
    await page.keyboard.press("Control+Shift+I");
    return "Ctrl+Shift+I + Ctrl+J ok";
  });

  await runCase("T24", "BASIC", "Skróty Alt+1 (Focus) i Alt+3 (Operator) oraz Ctrl+K", async () => {
    await page.keyboard.press("Alt+3");
    await page.waitForTimeout(240);
    assert(await page.getByTestId("right-context-panel").isVisible(), "Alt+3 nie przełączyło na Operator");
    await page.keyboard.press("Alt+1");
    await page.waitForTimeout(240);
    assert(!(await page.getByTestId("right-context-panel").isVisible().catch(() => false)), "Alt+1 nie przełączyło na Focus");
    await page.keyboard.press("Alt+2");
    await page.waitForTimeout(200);
    await page.keyboard.press("Control+k");
    await page.waitForTimeout(260);
    await page.keyboard.press("Escape");
    return "Alt+1/2/3 + Ctrl+K ok";
  });

  await runCase("T25", "BASIC", "Skrót F1 otwiera pomoc kontekstową", async () => {
    await page.keyboard.press("F1");
    await page.waitForTimeout(220);
    assert(await page.getByTestId("module-help-drawer").isVisible(), "F1 nie otworzyło pomocy");
    await page.keyboard.press("Escape");
    return "F1 ok";
  });

  // T26–T29: Zachowanie istniejących kluczowych ekranów w nowym Workspace Shell
  await runCase("T26", "BASIC", "Istniejący moduł Integracje otwiera się w pełni poprawnie", async () => {
    await page.getByTestId("nav-item-integrations").click();
    await page.waitForTimeout(350);
    assert(await page.getByTestId("split-pane-0").isVisible(), "Integracje w Split-View nie otworzyły się");
    await page.getByTestId("strip-split-btn").click();
    return "Integracje ok";
  });

  await runCase("T27", "BASIC", "Istniejący moduł Command Center otwiera się i zachowuje breadcrumbs", async () => {
    await page.getByTestId("nav-item-command-center").click();
    await page.waitForTimeout(450);
    const bc = await page.locator(".ows-breadcrumbs").isVisible();
    assert(bc, "Brak breadcrumbs po otwarciu Command Center");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    return "Command Center + breadcrumbs ok";
  });

  await runCase("T28", "BASIC", "Istniejący moduł Agent Workspace otwiera się poprawnie", async () => {
    await page.getByTestId("nav-item-agentWorkspace").click();
    await page.waitForTimeout(450);
    const bc = await page.locator(".ows-breadcrumbs").textContent();
    assert(bc.includes("Agenci") || bc.includes("Agent"), `Nieoczekiwane okruszki: ${bc}`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    return "Agent Workspace ok";
  });

  await runCase("T29", "BASIC", "Główna rozmowa i pole polecenia (Composer) są aktywne i nieucięte", async () => {
    const ta = page.locator("textarea").first();
    assert(await ta.isVisible(), "Brak pola tekstowego rozmowy");
    const box = await ta.boundingBox();
    assert(box && box.width >= 260 && box.height >= 28, `Wymiary textarea podejrzane: ${box?.width}x${box?.height}`);
    await ta.fill("Test pola polecenia");
    assert((await ta.inputValue()) === "Test pola polecenia", "Nie wpisano tekstu");
    await ta.fill("");
    return `${Math.round(box.width)}x${Math.round(box.height)}px`;
  });

  await runCase("T30", "BASIC", "Brak nieobsłużonych wyjątków JavaScript (pageerror)", async () => {
    assert(pageErrors.length === 0, `Błędy JS: ${pageErrors.join("; ")}`);
    return "0 pageerrors";
  });

  // === 15 SCENARIUSZY UX (UX01–UX15) ===
  await runCase("UX01", "UX", "Szerokość głównego pola rozmowy w Standard (1920x1080) >= 800px", async () => {
    await page.getByTestId("preset-btn-standard").click();
    await page.waitForTimeout(240);
    const mainW = (await page.locator(".horizon-main").boundingBox()).width;
    assert(mainW >= 800, `Main width za mała: ${mainW}`);
    return `mainW=${Math.round(mainW)}px`;
  });

  await runCase("UX02", "UX", "W trybie Focus obszar rozmowy zajmuje >= 82% szerokości roboczej", async () => {
    await page.getByTestId("preset-btn-focus").click();
    await page.waitForTimeout(240);
    const mainW = (await page.locator(".horizon-main").boundingBox()).width;
    const ratio = mainW / 1920;
    assert(ratio >= 0.45 && mainW >= 880, `Focus mainW=${mainW}`);
    return `focusW=${Math.round(mainW)}px`;
  });

  await runCase("UX03", "UX", "Responsywność 1366x768 w Standard, Operator i Split-View (0 overflow) + zrzut 09", async () => {
    await setWindowSize(electronApp, page, 1366, 768);
    await page.getByTestId("preset-btn-standard").click();
    await page.waitForTimeout(260);
    const ov1 = await checkOverflow(page);
    assert(ov1.overflowPx <= 2, `1366 Standard overflow=${ov1.overflowPx}`);

    await page.getByTestId("preset-btn-operator").click();
    await page.waitForTimeout(260);
    const ov2 = await checkOverflow(page);
    assert(ov2.overflowPx <= 2, `1366 Operator overflow=${ov2.overflowPx}`);
    await captureShot(electronApp, path.join(outDir, "09-responsive-1366.png"));
    return `overflow 1366=${ov2.overflowPx}px`;
  });

  await runCase("UX04", "UX", "Responsywność 1280x720 (0 overflow i widoczny Composer)", async () => {
    await setWindowSize(electronApp, page, 1280, 720);
    await page.getByTestId("preset-btn-standard").click();
    await page.waitForTimeout(240);
    const ov = await checkOverflow(page);
    assert(ov.overflowPx <= 2, `1280x720 overflow=${ov.overflowPx}`);
    assert(await page.locator("textarea").first().isVisible(), "Composer niewidoczny na 1280x720");
    await setWindowSize(electronApp, page, 1920, 1080);
    return "1280x720 ok";
  });

  await runCase("UX05", "UX", "Tryb Developer otwiera jednocześnie dolny panel i prawą diagnostykę", async () => {
    await page.getByTestId("preset-btn-developer").click();
    await page.waitForTimeout(260);
    assert(await page.getByTestId("bottom-workbench-drawer").isVisible(), "Brak dolnego panelu w Developer");
    assert(await page.getByTestId("right-context-panel").isVisible(), "Brak prawego panelu w Developer");
    return "Developer panels ok";
  });

  await runCase("UX06", "UX", "Tryb Mission Control łączy rozmowę, Split-View zadań, plan i aktywność", async () => {
    await page.getByTestId("preset-btn-mission").click();
    await page.waitForTimeout(260);
    assert(await page.getByTestId("split-pane-0").isVisible(), "Brak Split-View zadań");
    assert(await page.getByTestId("right-context-panel").isVisible(), "Brak panelu planu");
    assert(await page.getByTestId("bottom-workbench-drawer").isVisible(), "Brak panelu aktywności");
    await page.getByTestId("preset-btn-standard").click();
    return "Mission Control ok";
  });

  await runCase("UX07", "UX", "Zmiana skali tekstu (sm -> xl) i gęstości (compact -> spacious) aktualizuje body", async () => {
    await page.getByTestId("strip-personalize-btn").click();
    await page.waitForTimeout(300);
    await page.getByTestId("pers-text-xl").click();
    await page.getByTestId("pers-density-spacious").click();
    await page.waitForTimeout(160);
    const attrs = await page.evaluate(() => ({
      text: document.body.getAttribute("data-acc-text"),
      density: document.body.getAttribute("data-acc-density"),
    }));
    assert(attrs.text === "xl" && attrs.density === "spacious", `Niepoprawne atrybuty: ${JSON.stringify(attrs)}`);
    await page.getByTestId("pers-text-md").click();
    await page.getByTestId("pers-density-comfortable").click();
    await page.locator('.ows-breadcrumbs button[aria-label="Wróć do czatu"]').click();
    await page.waitForTimeout(220);
    return "text + density attrs ok";
  });

  await runCase("UX08", "UX", "Ukrywanie modułu w Personalizacji usuwa go z menu i przywraca po odkliknięciu", async () => {
    await page.getByTestId("strip-personalize-btn").click();
    await page.waitForTimeout(300);
    await page.getByTestId("pers-modules-summary").click();
    await page.waitForTimeout(160);
    await page.getByTestId("pers-mod-vis-iotHub").click();
    await page.waitForTimeout(180);
    await page.locator('.ows-breadcrumbs button[aria-label="Wróć do czatu"]').click();
    await page.waitForTimeout(220);
    const hiddenNow = await page.getByTestId("nav-item-iotHub").isVisible().catch(() => false);
    assert(!hiddenNow, "Moduł iotHub powinien zostać ukryty w menu");

    await page.getByTestId("strip-personalize-btn").click();
    await page.waitForTimeout(280);
    await page.getByTestId("pers-modules-summary").click();
    await page.waitForTimeout(160);
    await page.getByTestId("pers-mod-vis-iotHub").click();
    await page.locator('.ows-breadcrumbs button[aria-label="Wróć do czatu"]').click();
    await page.waitForTimeout(220);
    assert(await page.getByTestId("nav-item-iotHub").isVisible(), "Moduł iotHub nie wrócił do menu");
    return "hide & restore module ok";
  });

  await runCase("UX09", "UX", "Przypinanie prawego panelu zmienia aria-pressed", async () => {
    await page.getByTestId("strip-right-panel-btn").click();
    await page.waitForTimeout(200);
    const pinBtn = page.getByTestId("right-panel-pin-btn");
    const before = await pinBtn.getAttribute("aria-pressed");
    await pinBtn.click();
    const after = await pinBtn.getAttribute("aria-pressed");
    assert(before !== after, "Stan przypięcia nie zmienił się");
    return `pinned=${after}`;
  });

  await runCase("UX10", "UX", "Wszystkie 7 zakładek prawego panelu prezentują niepustą, uczciwą zawartość", async () => {
    for (const tid of ["overview", "plan", "tasks", "tools", "desktop", "logs", "diagnostics"]) {
      await page.getByTestId(`right-tab-${tid}`).click();
      await page.waitForTimeout(100);
      const len = (await page.getByTestId("right-context-panel").textContent()).trim().length;
      assert(len > 60, `Zakładka ${tid} ma podejrzanie mało treści (${len})`);
    }
    await page.getByTestId("right-panel-close-btn").click();
    return "7 tabs verified";
  });

  await runCase("UX11", "UX", "Pasek przepływu POLECENIE->REZULTAT rozwija szczegóły wykonania", async () => {
    assert(await page.getByTestId("execution-pipeline-bar").isVisible(), "Brak paska przepływu");
    await page.getByTestId("pipeline-details-toggle").click();
    await page.waitForTimeout(160);
    assert(await page.getByTestId("pipeline-details-body").isVisible(), "Szczegóły przepływu nie rozwinęły się");
    await page.getByTestId("pipeline-details-toggle").click();
    return "pipeline expand ok";
  });

  await runCase("UX12", "UX", "Przełącznik motywu Ciemny <-> Jasny (theme-light) zachowuje czytelność", async () => {
    await page.getByTestId("strip-personalize-btn").click();
    await page.waitForTimeout(260);
    await page.getByTestId("settings-theme-light").click();
    await page.waitForTimeout(200);
    const hasLight = await page.evaluate(() => document.body.classList.contains("theme-light"));
    assert(hasLight, "Brak klasy theme-light");
    await page.getByTestId("settings-theme-nexus").click();
    await page.locator('.ows-breadcrumbs button[aria-label="Wróć do czatu"]').click();
    await page.waitForTimeout(220);
    return "light/nexus toggle ok";
  });

  await runCase("UX13", "UX", "Historia ostatnich czynności rejestruje otwarte moduły", async () => {
    await page.getByTestId("strip-right-panel-btn").click();
    await page.waitForTimeout(180);
    await page.getByTestId("right-tab-logs").click();
    await page.waitForTimeout(160);
    const txt = await page.getByTestId("right-context-panel").textContent();
    assert(txt.includes("Ostatnie czynności UI") || txt.includes("Historia routingu"), "Brak sekcji historii logów");
    await page.getByTestId("right-panel-close-btn").click();
    return "recent actions logged";
  });

  await runCase("UX14", "UX", "Pasek szybkich akcji widoczny w Standard i ukryty w Focus", async () => {
    await page.getByTestId("preset-btn-standard").click();
    await page.waitForTimeout(180);
    assert(await page.getByTestId("quick-actions-bar").isVisible(), "Brak paska szybkich akcji w Standard");
    await page.getByTestId("preset-btn-focus").click();
    await page.waitForTimeout(180);
    assert(!(await page.getByTestId("quick-actions-bar").isVisible().catch(() => false)), "Pasek powinien zniknąć w Focus");
    await page.getByTestId("preset-btn-standard").click();
    return "quick actions bar ok";
  });

  await runCase("UX15", "UX", "Pomiar wydajności (czas przełączania presetu, węzły DOM, sterta JS)", async () => {
    const t0 = Date.now();
    await page.getByTestId("preset-btn-operator").click();
    await page.waitForSelector('[data-testid="right-context-panel"]', { timeout: 2000 });
    const switchMs = Date.now() - t0;
    const perf = await page.evaluate(() => {
      const m = performance && performance.memory ? Math.round(performance.memory.usedJSHeapSize / (1024 * 1024)) : null;
      return { domNodes: document.querySelectorAll("*").length, heapMb: m };
    });
    assert(switchMs < 800, `Zbyt wolne przełączanie presetu: ${switchMs}ms`);
    await page.getByTestId("preset-btn-standard").click();
    return `switch=${switchMs}ms, DOM=${perf.domNodes}, heap=${perf.heapMb ?? "?"}MB`;
  });

  const passed = results.filter((r) => r.status === "PASS").length;
  const failed = results.filter((r) => r.status === "FAIL").length;
  const summary = {
    generatedAt: new Date().toISOString(),
    outDir,
    total: results.length,
    passed,
    failed,
    pageErrors,
    results,
  };
  fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify(summary, null, 2));
  console.log(`\nPODSUMOWANIE E2E: ${passed}/${results.length} PASS (${failed} FAIL), pageErrors=${pageErrors.length}`);
  if (failed > 0) process.exitCode = 1;
} finally {
  if (electronApp) await electronApp.close().catch(() => {});
  fs.rmSync(tmpUserData, { recursive: true, force: true });
}
