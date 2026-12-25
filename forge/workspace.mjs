/**
 * JARVIS FORGE — Agent-Computer Interface (ACI) dla pracy na dowolnym repozytorium.
 *
 * Wzorce SWE-agent + Aider + Claude Code:
 * - Twarda granica katalogu (`insideRoot` z `realpathSync`), skaner sekretów przy zapisie.
 * - Paginowany odczyt z numeracją linii (`read_file`), szybkie przeszukiwanie (`search_code`),
 *   dynamiczna mapa repo (`repo_map`), chirurgiczna edycja `SEARCH/REPLACE` (`edit_file`)
 *   z natychmiastową walidacją składni (`node --check` / `JSON.parse`) i realnym unified diffem.
 * - Bezpieczne `run_command` bez `shell: true`, z zabijaniem całego drzewa procesów po timeout
 *   i strukturalnym parserem błędów (plik, linia, znormalizowana sygnatura błędu).
 * - Migawki (snapshots) przed pierwszą edycją każdego pliku → deterministyczny `rollbackRun()`.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import {
  assertSafeRepoFile,
  assertSafeRepoTarget,
  atomicWriteFile,
  detectPromptInjection,
  insideRoot,
  redactSecrets,
  sanitizeChildEnv,
  scanSecretsInText,
  shortHash,
  wrapUntrustedRepoData,
} from "./security.mjs";
import { buildRepoMap, scanRepository } from "./repo-intel.mjs";

export const ALLOWED_DEV_COMMANDS = new Set([
  "node", "npm", "npx", "pnpm", "yarn", "git",
  "python3", "python", "pytest", "go", "cargo", "make", "rg",
]);

const ALLOWED_GIT_SUBCOMMANDS = new Set([
  "status", "diff", "log", "show", "rev-parse", "ls-files", "grep", "blame", "branch",
]);

const ALLOWED_NPX_BINARIES = new Set([
  "vitest", "tsc", "eslint", "prettier", "jest", "mocha", "tsx", "biome",
]);

const DIRECT_LOCAL_DEV_BINS = new Set([
  "vitest", "tsc", "eslint", "prettier", "biome",
]);

const ALLOWED_MAKE_TARGETS = new Set([
  "test", "tests", "check", "lint", "build", "fmt", "format", "typecheck",
]);

const BLOCKED_NPM_SCRIPT_NAME_RE = /(?:publish|release|deploy|push|destroy|reset|clean:all|nuke)/i;
const SHELL_META_RE = /[;&|`$<>]/;

/**
 * Rzeczywista, politykowa ocena polecenia (Capability-Based Command Policy — NIE lista zablokowanych słów!).
 * Każda binarka z allowlisty posiada ścisłą specyfikację dozwolonych podkomend, flag i granic ścieżek.
 */
export function evaluateCommandPolicy(command, args = [], repoRoot = null) {
  let cmd = String(command || "").trim();
  let argList = (Array.isArray(args) ? args : []).map(String);
  if (DIRECT_LOCAL_DEV_BINS.has(cmd)) {
    argList = ["--no-install", cmd, ...argList];
    cmd = "npx";
  }
  if (!ALLOWED_DEV_COMMANDS.has(cmd)) {
    return {
      ok: false,
      rule: "binary-allowlist",
      reason: `Polecenie "${cmd}" nie należy do zweryfikowanej polityki narzędzi deweloperskich Forge.`,
    };
  }

  if (argList.length > 60) {
    return { ok: false, rule: "arg-limit", reason: "Przekroczono limit liczby argumentów (max 60)." };
  }
  for (const a of argList) {
    if (a.includes("\0")) {
      return { ok: false, rule: "nul-byte", reason: "Argument zawiera niedozwolony znak NUL." };
    }
  }

  // 1. GIT — wyłącznie bezpieczne operacje odczytu (bez -c, --git-dir, push, reset, clean, checkout, config)
  if (cmd === "git") {
    const first = argList[0] || "";
    if (!first || first.startsWith("-")) {
      return {
        ok: false,
        rule: "git-global-flag",
        reason: `Globalne flagi git przed podkomendą ("${first}") są zablokowane przez politykę (ochrona przed -c / --git-dir / -C).`,
      };
    }
    if (!ALLOWED_GIT_SUBCOMMANDS.has(first)) {
      return {
        ok: false,
        rule: "git-subcommand",
        reason: `Podkomenda "git ${first}" jest zablokowana (dozwolone wyłącznie bezpieczne komendy odczytu: ${[...ALLOWED_GIT_SUBCOMMANDS].join(", ")}).`,
      };
    }
    if (first === "branch") {
      const dangerous = argList.slice(1).find((a) => /^-(?:d|D|f|m|M|c|C)|^--(?:delete|force|move|copy|set-upstream)/i.test(a));
      if (dangerous) {
        return { ok: false, rule: "git-branch-mutate", reason: `Mutująca flaga "git branch ${dangerous}" jest zablokowana.` };
      }
    }
    if (argList.some((a) => /^--(?:exec-path|git-dir|work-tree|upload-pack|receive-pack|output)=?/i.test(a))) {
      return { ok: false, rule: "git-exec-flag", reason: "Flaga git zmieniająca ścieżkę wykonania lub zapisu jest zablokowana." };
    }
    return { ok: true, command: cmd, args: argList };
  }

  // 2. NODE — zakaz inline code execution (-e/--eval/-p/--print/-r/--require/--import, także flagi łączone -pe/-ri)
  if (cmd === "node") {
    if (argList.length === 0) {
      return { ok: false, rule: "node-no-repl", reason: "Interaktywny REPL node bez argumentów jest zablokowany." };
    }
    let beforeScript = true;
    for (const a of argList) {
      if (a === "--") {
        beforeScript = false;
        continue;
      }
      if (beforeScript && a.startsWith("-")) {
        if (
          /^-(?!-)[a-z0-9]*[epri]/i.test(a) ||
          /^--(?:eval|print|require|import|loader|experimental-loader|inspect|inspect-brk)(?:=|$)/i.test(a)
        ) {
          return {
            ok: false,
            rule: "node-no-inline-eval",
            reason: `Flaga "${a}" w node jest zablokowana (zakaz wykonywania dowolnego kodu inline — uruchamiaj wyłącznie pliki/testy projektu).`,
          };
        }
      } else if (!a.startsWith("-")) {
        beforeScript = false;
      }
    }
    // Wszystkie argumenty będące ścieżkami skryptów muszą leżeć wewnątrz repoRoot
    if (repoRoot) {
      for (const a of argList) {
        if (!a.startsWith("-") && (a.includes("/") || a.includes("\\") || /\.(?:js|mjs|cjs|ts)$/i.test(a))) {
          try {
            insideRoot(repoRoot, a);
          } catch (e) {
            return { ok: false, rule: "node-path-boundary", reason: e instanceof Error ? e.message : String(e) };
          }
        }
      }
    }
    return { ok: true, command: cmd, args: argList };
  }

  // 3. PYTHON / PYTHON3 — zakaz `-c`, `-i`, `pip`, `http.server` (także `-Bm`, `-mhttp.server`, `-ci`/case-insensitive)
  if (cmd === "python" || cmd === "python3") {
    if (argList.length === 0) {
      return { ok: false, rule: "python-no-repl", reason: "Interaktywny REPL Python jest zablokowany." };
    }
    const ALLOWED_PY_MODS = new Set(["pytest", "unittest", "py_compile", "json.tool"]);
    let beforeScript = true;
    for (let i = 0; i < argList.length; i++) {
      const a = argList[i];
      if (a === "--") {
        beforeScript = false;
        continue;
      }
      if (beforeScript && a.startsWith("-")) {
        if (/^--(?:command|interactive)(?:=|$)/i.test(a)) {
          return { ok: false, rule: "python-no-inline-exec", reason: `Flaga "${a}" w Pythonie jest zablokowana (zakaz inline -c / REPL).` };
        }
        if (/^--module=(.+)$/i.test(a)) {
          const mod = a.slice("--module=".length);
          if (!ALLOWED_PY_MODS.has(mod)) {
            return {
              ok: false,
              rule: "python-module-allowlist",
              reason: `Moduł "python -m ${mod}" nie jest dozwolony (dozwolone: pytest, unittest, py_compile).`,
            };
          }
          beforeScript = false;
          continue;
        }
        if (!a.startsWith("--")) {
          const rest = a.slice(1);
          const mIdx = rest.toLowerCase().indexOf("m");
          const flagPart = mIdx >= 0 ? rest.slice(0, mIdx) : rest;
          if (/[ci]/i.test(flagPart)) {
            return { ok: false, rule: "python-no-inline-exec", reason: `Flaga "${a}" w Pythonie jest zablokowana (zakaz inline -c / REPL).` };
          }
          if (mIdx >= 0) {
            const attachedMod = rest.slice(mIdx + 1);
            const mod = attachedMod || argList[i + 1] || "";
            if (!ALLOWED_PY_MODS.has(mod)) {
              return {
                ok: false,
                rule: "python-module-allowlist",
                reason: `Moduł "python -m ${mod}" nie jest dozwolony (dozwolone: pytest, unittest, py_compile).`,
              };
            }
            beforeScript = false;
            if (!attachedMod) i++;
            continue;
          }
        }
      } else if (!a.startsWith("-")) {
        beforeScript = false;
      }
    }
    if (repoRoot) {
      for (const a of argList) {
        if (!a.startsWith("-") && (a.includes("/") || a.includes("\\") || a.endsWith(".py"))) {
          try {
            insideRoot(repoRoot, a);
          } catch (e) {
            return { ok: false, rule: "python-path-boundary", reason: e instanceof Error ? e.message : String(e) };
          }
        }
      }
    }
    return { ok: true, command: cmd, args: argList };
  }

  // 4. NPM / PNPM / YARN — tylko test + bezpieczne skrypty projektu z package.json (bez install/exec/publish/dlx!)
  if (cmd === "npm" || cmd === "pnpm" || cmd === "yarn") {
    const sub = argList[0] || "";
    if (sub === "test" || sub === "t" || sub === "--version" || sub === "-v") {
      return { ok: true, command: cmd, args: argList };
    }
    if (sub === "run" && argList[1]) {
      const scriptName = argList[1];
      if (BLOCKED_NPM_SCRIPT_NAME_RE.test(scriptName) || SHELL_META_RE.test(scriptName)) {
        return { ok: false, rule: "npm-script-policy", reason: `Skrypt "${scriptName}" zablokowany przez politykę bezpieczeństwa.` };
      }
      if (repoRoot) {
        try {
          const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
          if (!pkg?.scripts || !Object.prototype.hasOwnProperty.call(pkg.scripts, scriptName)) {
            return { ok: false, rule: "npm-script-exists", reason: `Skrypt "${scriptName}" nie istnieje w package.json tego repozytorium.` };
          }
        } catch {
          return { ok: false, rule: "npm-package-missing", reason: "Brak poprawnego package.json w repozytorium." };
        }
      }
      return { ok: true, command: cmd, args: argList };
    }
    return {
      ok: false,
      rule: "npm-subcommand",
      reason: `Podkomenda "${cmd} ${sub}" jest zablokowana (dozwolone wyłącznie "${cmd} test" oraz "${cmd} run <skrypt-projektu>", zakaz install/exec/publish/dlx).`,
    };
  }

  // 5. NPX — wyłącznie znane lokalne narzędzia dev Z WYMUSZONYM --no-install (nigdy nie pobiera zdalnych pakietów!)
  if (cmd === "npx") {
    if (argList.some((a) => /^-(?!-)[a-z0-9]*[ypc]/i.test(a) || /^--(?:yes|package|call)(?:=|$)/i.test(a))) {
      return { ok: false, rule: "npx-no-remote-install", reason: "Flagi pobierania/wykonania zdalnych pakietów w npx są zablokowane." };
    }
    const nonFlagArgs = argList.filter((a) => !a.startsWith("-"));
    const targetBin = nonFlagArgs[0] || "";
    if (!ALLOWED_NPX_BINARIES.has(targetBin)) {
      return {
        ok: false,
        rule: "npx-binary-allowlist",
        reason: `Binarka "npx ${targetBin}" nie jest na liście dozwolonych lokalnych narzędzi (${[...ALLOWED_NPX_BINARIES].join(", ")}).`,
      };
    }
    const normalizedArgs = argList.includes("--no-install") ? argList : ["--no-install", ...argList];
    return { ok: true, command: cmd, args: normalizedArgs };
  }

  // 6. PYTEST / GO / CARGO / MAKE / RG — ścisłe podkomendy
  if (cmd === "go") {
    const sub = argList[0] || "";
    if (!["test", "vet", "build", "fmt", "version"].includes(sub)) {
      return { ok: false, rule: "go-subcommand", reason: `Podkomenda "go ${sub}" jest zablokowana (dozwolone: test, vet, build, fmt, version).` };
    }
    return { ok: true, command: cmd, args: argList };
  }
  if (cmd === "cargo") {
    const sub = argList[0] || "";
    if (!["test", "check", "clippy", "fmt", "build", "--version"].includes(sub)) {
      return { ok: false, rule: "cargo-subcommand", reason: `Podkomenda "cargo ${sub}" jest zablokowana (dozwolone: test, check, clippy, fmt, build).` };
    }
    return { ok: true, command: cmd, args: argList };
  }
  if (cmd === "make") {
    if (argList.some((a) => a.startsWith("-") || a.includes("="))) {
      return { ok: false, rule: "make-flags", reason: "Flagi oraz nadpisania zmiennych w make są zablokowane." };
    }
    if (!argList.length || argList.some((t) => !ALLOWED_MAKE_TARGETS.has(t))) {
      return { ok: false, rule: "make-target", reason: `Dozwolone cele make: ${[...ALLOWED_MAKE_TARGETS].join(", ")}.` };
    }
    return { ok: true, command: cmd, args: argList };
  }
  if (cmd === "pytest") {
    if (argList.some((a) => /^-(?:o|c)$|^--(?:override-ini|rootdir|confcutdir|import-mode|basetemp)(?:=|$)/i.test(a))) {
      return { ok: false, rule: "pytest-flags", reason: "Flagi nadpisywania katalogu/konfiguracji pytest (-o/-c/--rootdir) są zablokowane." };
    }
    if (repoRoot) {
      for (const a of argList) {
        if (!a.startsWith("-") && (a.includes("/") || a.includes("\\") || a.endsWith(".py") || a.startsWith("."))) {
          try {
            const abs = insideRoot(repoRoot, a.split("::")[0]);
            const rel = path.relative(repoRoot, abs).split(path.sep).join("/");
            assertSafeRepoFile(rel, "read");
          } catch (e) {
            return { ok: false, rule: "pytest-path-boundary", reason: e instanceof Error ? e.message : String(e) };
          }
        }
      }
    }
    return { ok: true, command: cmd, args: argList };
  }
  if (cmd === "rg") {
    if (argList.some((a) => /^--pre(?:=|$)|^--pre-glob|^--no-ignore|^--unrestricted$|^--follow$|^-L$|^-[a-zA-Z]*u/i.test(a))) {
      return {
        ok: false,
        rule: "rg-restricted-flags",
        reason: "Flagi --pre / --no-ignore / -u / --follow w ripgrep są zablokowane przez politykę bezpieczeństwa.",
      };
    }
    if (repoRoot) {
      let patternSeen = false;
      for (let i = 0; i < argList.length; i++) {
        const a = argList[i];
        if (a === "-e" || a === "--regexp" || a === "-g" || a === "--glob" || a === "-t" || a === "--type" || a === "-m" || a === "--max-count" || a === "-A" || a === "-B" || a === "-C") {
          if (a === "-e" || a === "--regexp") patternSeen = true;
          i += 1;
          continue;
        }
        if (a.startsWith("-")) continue;
        if (!patternSeen) {
          patternSeen = true;
          continue;
        }
        try {
          const abs = insideRoot(repoRoot, a);
          const rel = path.relative(repoRoot, abs).split(path.sep).join("/");
          if (rel && rel !== ".") assertSafeRepoFile(rel, "read");
        } catch (e) {
          return { ok: false, rule: "rg-path-boundary", reason: e instanceof Error ? e.message : String(e) };
        }
      }
    }
    return { ok: true, command: cmd, args: argList };
  }

  return { ok: false, rule: "command-unhandled", reason: `Brak jawnej reguły bezpieczeństwa dla polecenia "${cmd}".` };
}

const MAX_CMD_OUTPUT = 180_000;
const MAX_READ_BYTES = 1_500_000;

/** Wygeneruj zwięzły unified diff między dwiema wersjami pliku tekstowego (bez zewnętrznego `diff`). */
export function computeUnifiedDiff(relPath, beforeText, afterText, contextLines = 3) {
  const a = String(beforeText ?? "").split(/\r?\n/);
  const b = String(afterText ?? "").split(/\r?\n/);
  if (beforeText === afterText) return "";

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const aStart = Math.max(0, prefix - contextLines);
  const bStart = Math.max(0, prefix - contextLines);
  const aMidEnd = a.length - suffix;
  const bMidEnd = b.length - suffix;
  const aEnd = Math.min(a.length, aMidEnd + contextLines);
  const bEnd = Math.min(b.length, bMidEnd + contextLines);

  const out = [
    `--- a/${relPath}`,
    `+++ b/${relPath}`,
    `@@ -${aStart + 1},${Math.max(0, aEnd - aStart)} +${bStart + 1},${Math.max(0, bEnd - bStart)} @@`,
  ];
  for (let i = aStart; i < prefix; i++) out.push(` ${a[i]}`);
  for (let i = prefix; i < aMidEnd; i++) out.push(`-${a[i]}`);
  for (let i = prefix; i < bMidEnd; i++) out.push(`+${b[i]}`);
  for (let i = aMidEnd; i < aEnd; i++) out.push(` ${a[i]}`);
  return out.join("\n").slice(0, 12_000);
}

/** Sprawdź składnię pliku natychmiast po zapisie (ACI lint-on-edit: JS/MJS/CJS/JSON/Python). */
export function quickSyntaxCheck(absPath) {
  const ext = path.extname(absPath).toLowerCase();
  if (ext === ".json") {
    try {
      JSON.parse(fs.readFileSync(absPath, "utf8"));
      return { ok: true, checker: "json-parse" };
    } catch (e) {
      return { ok: false, checker: "json-parse", error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (ext === ".mjs" || ext === ".cjs" || ext === ".js") {
    const res = spawnSync(process.execPath, ["--check", absPath], {
      encoding: "utf8",
      timeout: 8000,
      windowsHide: true,
    });
    if (res.status === 0) return { ok: true, checker: "node --check" };
    return { ok: false, checker: "node --check", error: (res.stderr || res.stdout || "SyntaxError").trim().slice(0, 1200) };
  }
  if (ext === ".py") {
    const res = spawnSync("python3", ["-m", "py_compile", absPath], {
      encoding: "utf8",
      timeout: 8000,
      windowsHide: true,
    });
    if (res.error && res.error.code === "ENOENT") return { ok: true, checker: "none" };
    if (res.status === 0) return { ok: true, checker: "python3 -m py_compile" };
    return { ok: false, checker: "python3 -m py_compile", error: (res.stderr || res.stdout || "SyntaxError").trim().slice(0, 1200) };
  }
  return { ok: true, checker: "none" };
}

const ANSI_STRIP_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");

/** Wyodrębnij znormalizowaną sygnaturę błędu z wyjścia komendy (do anti-loop i pamięci doświadczeń). */
export function extractErrorSignature(output, command = "") {
  const clean = String(output || "")
    .replace(ANSI_STRIP_RE, "")
    .trim();
  if (!clean) return { signature: `${command}:empty-failure`, summary: "Polecenie zakończone błędem bez wyjścia.", files: [] };

  const lines = clean.split(/\r?\n/).filter((l) => !/node:internal\/|node_modules\//.test(l));
  const errorLines = lines.filter((l) =>
    /(?:Error:|FAIL\s|AssertionError|TypeError|ReferenceError|SyntaxError|error TS\d+|✗|×|not ok \d+|Expected:|expected:|Received:|actual:|!==|===|location:|Traceback|panic:)/i.test(l),
  );
  const picked = (errorLines.length ? errorLines : lines.slice(-12)).slice(0, 14);
  const rawSummary = picked.join("\n").slice(0, 1100);

  const fileMatches = new Set();
  for (const l of [...picked, ...lines.slice(0, 60)]) {
    const m = l.match(/([A-Za-z0-9_./-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs))(?::(\d+))?/);
    if (m && m[1] && !m[1].includes("node_modules")) fileMatches.add(m[1]);
  }

  const normalized = picked
    .slice(0, 4)
    .join(" | ")
    .replace(/\b\d+ms\b/g, "<ms>")
    .replace(/:\d+:\d+/g, ":<line>:<col>")
    .replace(/\/tmp\/[A-Za-z0-9._-]+/g, "<tmp>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);

  return {
    signature: `${command}:${shortHash(normalized, 10)}:${normalized.slice(0, 100)}`,
    summary: rawSummary,
    files: [...fileMatches].slice(0, 8),
  };
}

/** Przytnij długie wyjście terminala zachowując początek, środek błędów i koniec (oszczędza okno kontekstu!). */
export function condenseCommandOutput(stdout, stderr, maxChars = 6000) {
  const combined = [stdout, stderr ? `\n--- STDERR ---\n${stderr}` : ""].join("").trim();
  const redacted = redactSecrets(combined).text;
  if (redacted.length <= maxChars) return redacted;
  const headLen = Math.floor(maxChars * 0.3);
  const tailLen = Math.floor(maxChars * 0.55);
  return `${redacted.slice(0, headLen)}\n\n... [skondensowano ${redacted.length - headLen - tailLen} znaków] ...\n\n${redacted.slice(-tailLen)}`;
}

let _bwrapProbeCache = null;

/**
 * Jednorazowa sonda możliwości kernelowych Bubblewrap (`bwrap`) z `--unshare-net`.
 * Nigdy nie udaje izolacji: gdy jądro lub AppArmor blokuje unprivileged userns,
 * zwraca `{ supported: false, reason }` i `runSafeProcess` raportuje `policy_only_degraded`.
 */
export function probeBubblewrapSupport(forceRefresh = false) {
  if (_bwrapProbeCache && !forceRefresh) return _bwrapProbeCache;
  if (process.platform !== "linux") {
    _bwrapProbeCache = { supported: false, binaryPath: null, reason: `Platforma ${process.platform} nie używa bwrap.` };
    return _bwrapProbeCache;
  }
  const binaryPath = "/usr/bin/bwrap";
  if (!fs.existsSync(binaryPath)) {
    _bwrapProbeCache = { supported: false, binaryPath: null, reason: "Brak pliku /usr/bin/bwrap." };
    return _bwrapProbeCache;
  }
  const probeArgs = [
    "--ro-bind", "/usr", "/usr",
    "--ro-bind", "/lib", "/lib",
    "--ro-bind-try", "/lib64", "/lib64",
    ...(isSymlink("/bin") ? ["--symlink", "usr/bin", "/bin"] : ["--ro-bind-try", "/bin", "/bin"]),
    ...(isSymlink("/sbin") ? ["--symlink", "usr/sbin", "/sbin"] : ["--ro-bind-try", "/sbin", "/sbin"]),
    "--proc", "/proc",
    "--dev", "/dev",
    "--unshare-net",
    "/usr/bin/true",
  ];
  try {
    const res = spawnSync(binaryPath, probeArgs, { timeout: 1500, stdio: "ignore" });
    if (res.status === 0) {
      _bwrapProbeCache = { supported: true, binaryPath, reason: "bwrap + --unshare-net aktywne" };
    } else {
      _bwrapProbeCache = {
        supported: false,
        binaryPath,
        reason: `bwrap niedostępny w tym jądrze/AppArmor (exit=${res.status ?? -1}).`,
      };
    }
  } catch (err) {
    _bwrapProbeCache = {
      supported: false,
      binaryPath,
      reason: `bwrap probe error: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  return _bwrapProbeCache;
}

function isSymlink(p) {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

function resolveRealDirSafe(p) {
  try {
    if (!p || !fs.existsSync(p)) return null;
    const real = fs.realpathSync(p);
    return fs.statSync(real).isDirectory() ? real : path.dirname(real);
  } catch {
    return null;
  }
}

/**
 * Zbuduj wywołanie procesu potomnego wewnątrz prawdziwego sandboxa `bwrap` (FS + sieć).
 * System plików hosta jest tylko do odczytu; zapis dozwolony wyłącznie w `workRoot` i izolowanym `/tmp`.
 */
export function buildBubblewrapInvocation(cmd, argList = [], { cwd, repoRoot, allowNetwork = false, disableSandbox = false } = {}) {
  if (disableSandbox) {
    return { command: cmd, args: argList, sandboxMode: "policy_only_degraded", networkIsolated: false, sandboxReason: "sandbox jawnie wyłączony" };
  }
  const probe = probeBubblewrapSupport();
  if (!probe.supported) {
    return { command: cmd, args: argList, sandboxMode: "policy_only_degraded", networkIsolated: false, sandboxReason: probe.reason };
  }
  const workRoot = path.resolve(repoRoot || cwd || process.cwd());
  const absCwd = path.resolve(cwd || workRoot);
  const bwrapArgs = [
    "--die-with-parent",
    "--ro-bind", "/usr", "/usr",
    "--ro-bind", "/lib", "/lib",
    "--ro-bind-try", "/lib64", "/lib64",
    ...(isSymlink("/bin") ? ["--symlink", "usr/bin", "/bin"] : ["--ro-bind-try", "/bin", "/bin"]),
    ...(isSymlink("/sbin") ? ["--symlink", "usr/sbin", "/sbin"] : ["--ro-bind-try", "/sbin", "/sbin"]),
    "--ro-bind-try", "/etc/alternatives", "/etc/alternatives",
    "--ro-bind-try", "/etc/ld.so.cache", "/etc/ld.so.cache",
    "--ro-bind-try", "/etc/localtime", "/etc/localtime",
    "--ro-bind-try", "/etc/ssl", "/etc/ssl",
    "--ro-bind-try", "/etc/passwd", "/etc/passwd",
    "--ro-bind-try", "/etc/group", "/etc/group",
    "--proc", "/proc",
    "--dev", "/dev",
    "--tmpfs", "/tmp",
  ];
  if (!allowNetwork) {
    bwrapArgs.push("--unshare-net");
  }
  // Upewnij się, że node (np. z nvm) oraz katalogi realnych symlinków node_modules (worktree) są dostępne read-only.
  const roDirs = new Set();
  const execDir = resolveRealDirSafe(path.dirname(process.execPath));
  if (execDir && !execDir.startsWith("/usr/") && execDir !== "/usr") roDirs.add(execDir);
  if (path.isAbsolute(cmd)) {
    const cmdDir = resolveRealDirSafe(path.dirname(cmd));
    if (cmdDir && !cmdDir.startsWith("/usr/") && cmdDir !== "/usr") roDirs.add(cmdDir);
  }
  const wtNodeModules = path.join(workRoot, "node_modules");
  if (isSymlink(wtNodeModules)) {
    const realNm = resolveRealDirSafe(wtNodeModules);
    if (realNm) roDirs.add(realNm);
  }
  const cwdNodeModules = path.join(absCwd, "node_modules");
  if (cwdNodeModules !== wtNodeModules && isSymlink(cwdNodeModules)) {
    const realCwdNm = resolveRealDirSafe(cwdNodeModules);
    if (realCwdNm) roDirs.add(realCwdNm);
  }
  for (const dir of roDirs) {
    bwrapArgs.push("--ro-bind-try", dir, dir);
  }
  // Pamiętaj o odizolowanym HOME w tmpfs, ale udostępnij `workRoot` read-write
  if (process.env.HOME && fs.existsSync(process.env.HOME)) {
    bwrapArgs.push("--tmpfs", process.env.HOME);
  }
  bwrapArgs.push("--bind", workRoot, workRoot);
  if (absCwd !== workRoot && absCwd.startsWith(workRoot + path.sep)) {
    bwrapArgs.push("--chdir", absCwd);
  } else {
    bwrapArgs.push("--chdir", workRoot);
  }
  // Jeśli w workRoot istnieje prawdziwy plik .env, nie pozwól subprocesowi go odczytać
  const envFile = path.join(workRoot, ".env");
  if (fs.existsSync(envFile) && !isSymlink(envFile)) {
    bwrapArgs.push("--ro-bind", "/dev/null", envFile);
  }
  bwrapArgs.push("--", cmd, ...argList);
  return {
    command: probe.binaryPath,
    args: bwrapArgs,
    sandboxMode: "bwrap_isolated",
    networkIsolated: !allowNetwork,
    sandboxReason: probe.reason,
  };
}

/** Bezpieczne uruchomienie procesu potomnego pod polityką capability-based, sandboxem bwrap, oczyszczonym env i zabijaniem grupy procesów. */
export function runSafeProcess(command, args = [], opts = {}) {
  const policy = evaluateCommandPolicy(command, args, opts.repoRoot || opts.cwd || null);
  if (!policy.ok) {
    return Promise.resolve({
      ok: false,
      code: -1,
      stdout: "",
      stderr: `[POLITYKA:${policy.rule}] ${policy.reason}`,
      durationMs: 0,
      timedOut: false,
      policyDenied: true,
      policyRule: policy.rule,
      sandboxMode: "policy_denied",
      networkIsolated: true,
    });
  }

  const wrapped = buildBubblewrapInvocation(policy.command, policy.args, {
    cwd: opts.cwd,
    repoRoot: opts.repoRoot || opts.cwd,
    allowNetwork: opts.allowNetwork === true,
    disableSandbox: opts.disableSandbox === true,
  });
  const cmd = wrapped.command;
  const argList = wrapped.args;
  const timeoutMs = Math.min(300_000, Math.max(1000, opts.timeoutMs ?? 90_000));
  const startedAt = Date.now();

  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const child = spawn(cmd, argList, {
      cwd: wrapped.sandboxMode === "bwrap_isolated" ? undefined : opts.cwd,
      shell: false,
      detached: process.platform !== "win32",
      windowsHide: true,
      env: sanitizeChildEnv(process.env, opts.env || {}),
    });

    const killTree = () => {
      try {
        if (process.platform !== "win32" && child.pid) {
          process.kill(-child.pid, "SIGKILL");
        } else {
          child.kill("SIGKILL");
        }
      } catch {
        try { child.kill(); } catch { /* ignore */ }
      }
    };

    const finish = (code, extraErr = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (opts.signal) opts.signal.removeEventListener("abort", onAbort);
      const finalStderr = extraErr ? `${stderr}\n${extraErr}`.trim() : stderr;
      resolve({
        ok: code === 0 && !timedOut,
        code: code ?? -1,
        stdout: redactSecrets(stdout).text,
        stderr: redactSecrets(finalStderr).text,
        durationMs: Date.now() - startedAt,
        timedOut,
        sandboxMode: wrapped.sandboxMode,
        networkIsolated: wrapped.networkIsolated,
      });
    };

    const onAbort = () => {
      killTree();
      finish(-1, "Anulowano przez użytkownika (Kill-Switch / Abort).");
    };
    if (opts.signal) {
      if (opts.signal.aborted) { onAbort(); return; }
      opts.signal.addEventListener("abort", onAbort, { once: true });
    }

    const timer = setTimeout(() => {
      timedOut = true;
      killTree();
      finish(-1, `Przekroczono limit czasu (${Math.round(timeoutMs / 1000)} s).`);
    }, timeoutMs);

    child.stdout?.on("data", (chunk) => {
      stdout = (stdout + chunk.toString("utf8")).slice(-MAX_CMD_OUTPUT);
    });
    child.stderr?.on("data", (chunk) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-MAX_CMD_OUTPUT);
    });
    child.on("error", (err) => finish(-1, err.message));
    child.on("close", (code) => finish(code));
  });
}

/** Definicje narzędzi ACI udostępniane modelom LLM. */
export const FORGE_TOOL_SCHEMAS = [
  {
    name: "repo_map",
    description: "Pobierz kompaktową mapę repozytorium (pliki, symbole, graf zależności) dopasowaną do zapytania.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Słowa kluczowe zadania lub nazwy symboli" },
        focus_files: { type: "array", items: { type: "string" }, description: "Ścieżki plików priorytetowych" },
        max_chars: { type: "number", description: "Maksymalny rozmiar mapy w znakach (domyślnie 5500)" },
      },
    },
  },
  {
    name: "list_files",
    description: "Wyświetl pliki w repozytorium (opcjonalnie z prefiksem ścieżki lub fragmentem nazwy).",
    parameters: {
      type: "object",
      properties: {
        prefix: { type: "string", description: "Opcjonalny katalog/prefiks ścieżki" },
        pattern: { type: "string", description: "Opcjonalny fragment nazwy pliku" },
        limit: { type: "number", description: "Maks. liczba plików (domyślnie 120)" },
      },
    },
  },
  {
    name: "read_file",
    description: "Odczytaj fragment pliku z numerami linii (domyślnie 320 linii, max 600). Zawsze czytaj plik przed jego edycją.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Ścieżka względna do pliku" },
        start_line: { type: "number", description: "Linia początkowa (1-indexed, domyślnie 1)" },
        end_line: { type: "number", description: "Linia końcowa (domyślnie start_line + 319, max +599)" },
      },
      required: ["path"],
    },
  },
  {
    name: "batch_read_files",
    description: "Odczytaj do 5 plików naraz w jednym kroku narzędziowym (oszczędza iteracje).",
    parameters: {
      type: "object",
      properties: {
        paths: { type: "array", items: { type: "string" }, description: "Lista 1–5 ścieżek względnych do plików" },
        max_lines: { type: "number", description: "Maks. liczba linii na plik (domyślnie 180, max 300)" },
      },
      required: ["paths"],
    },
  },
  {
    name: "find_symbols",
    description: "Szybko wyszukaj definicje funkcji, klas, interfejsów, typów i eksportów w indeksie repozytorium (0 procesów powłoki).",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Nazwa lub fragment nazwy symbolu" },
        path_prefix: { type: "string", description: "Opcjonalny prefiks katalogu" },
        max_results: { type: "number", description: "Limit wyników (domyślnie 30)" },
      },
      required: ["query"],
    },
  },
  {
    name: "move_file",
    description: "Przenieś lub zmień nazwę pliku wewnątrz repozytorium (z kopią migawkową do pełnego rollbacku).",
    parameters: {
      type: "object",
      properties: {
        from_path: { type: "string", description: "Dotychczasowa ścieżka względna" },
        to_path: { type: "string", description: "Nowa ścieżka względna" },
      },
      required: ["from_path", "to_path"],
    },
  },
  {
    name: "search_code",
    description: "Przeszukaj kod repozytorium po frazie lub wyrażeniu regularnym.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Szukany tekst lub wzorzec regex" },
        path_prefix: { type: "string", description: "Opcjonalne ograniczenie do podkatalogu" },
        max_results: { type: "number", description: "Limit trafień (domyślnie 40)" },
      },
      required: ["query"],
    },
  },
  {
    name: "edit_file",
    description: "Chirurgiczna edycja pliku metodą SEARCH/REPLACE. Zwraca unified diff i wynik natychmiastowej kontroli składni.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Ścieżka względna pliku do edycji" },
        search: { type: "string", description: "Dokładny istniejący fragment do zastąpienia (dla pojedynczej edycji)" },
        replace: { type: "string", description: "Nowa treść zastępująca fragment search" },
        edits: {
          type: "array",
          description: "Opcjonalna lista wielu par { search, replace } w jednym pliku",
          items: {
            type: "object",
            properties: {
              search: { type: "string" },
              replace: { type: "string" },
            },
            required: ["search", "replace"],
          },
        },
      },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description: "Utwórz nowy plik lub zapisz pełną treść istniejącego pliku (z kopią migawkową i walidacją składni).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Ścieżka względna pliku" },
        content: { type: "string", description: "Pełna treść pliku" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "delete_file",
    description: "Usuń plik wewnątrz repozytorium (zachowuje kopię migawkową do ewentualnego rollbacku).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Ścieżka względna pliku do usunięcia" },
      },
      required: ["path"],
    },
  },
  {
    name: "run_command",
    description: "Uruchom bezpieczne polecenie deweloperskie (testy, lint, typecheck, build, git status/diff, node, pytest).",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Program z allowlisty: node, npm, npx, pnpm, yarn, git, python3, pytest, go, cargo, make, rg" },
        args: { type: "array", items: { type: "string" }, description: "Argumenty polecenia" },
        cwd: { type: "string", description: "Opcjonalny podkatalog wewnątrz repo" },
        timeout_ms: { type: "number", description: "Limit czasu w ms (domyślnie 90000)" },
      },
      required: ["command"],
    },
  },
  {
    name: "git_diff",
    description: "Sprawdź bieżące zmiany Git (status i diff).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Opcjonalna ścieżka pliku" },
      },
    },
  },
  {
    name: "finish_task",
    description: "Zasygnalizuj zakończenie etapu implementacji i przejdź do obowiązkowej, niezależnej weryfikacji testami.",
    parameters: {
      type: "object",
      properties: {
        summary: { type: "string", description: "Krótkie podsumowanie wprowadzonych zmian" },
        verify_commands: {
          type: "array",
          description: "Opcjonalna lista komend weryfikacyjnych { command, args }",
          items: {
            type: "object",
            properties: {
              command: { type: "string" },
              args: { type: "array", items: { type: "string" } },
            },
          },
        },
      },
      required: ["summary"],
    },
  },
];

/** Usuń przypadkowo skopiowane prefiksy numerów linii z `read_file` (np. `12: const x = 1`). */
function stripAccidentalLineNumbers(block, originalContent = "") {
  const lines = String(block ?? "").replace(/\r\n/g, "\n").split("\n");
  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  if (nonEmpty.length >= 1 && nonEmpty.every((l) => /^\s*\d+:\s/.test(l)) && !/^\s*\d+:\s/m.test(String(originalContent))) {
    return lines.map((l) => l.replace(/^\s*\d+:\s/, "")).join("\n");
  }
  return block;
}

/** Zastosuj pojedynczą lub wielokrotną operację SEARCH/REPLACE na treści pliku. */
export function applySearchReplaceEdits(original, edits) {
  let content = String(original ?? "");
  const list = Array.isArray(edits) ? edits : [];
  if (!list.length) throw new Error("Brak bloków edycji (podaj search/replace lub tablicę edits).");

  for (let idx = 0; idx < list.length; idx++) {
    const item = list[idx] || {};
    const search = stripAccidentalLineNumbers(String(item.search ?? ""), content);
    const replace = stripAccidentalLineNumbers(String(item.replace ?? ""), content);
    if (!search) throw new Error(`Edycja #${idx + 1}: pole 'search' nie może być puste.`);

    const first = content.indexOf(search);
    if (first !== -1) {
      const second = content.indexOf(search, first + search.length);
      if (second !== -1) {
        const allLines = content.replace(/\r\n/g, "\n").split("\n");
        const line1 = content.slice(0, first).split("\n").length;
        const line2 = content.slice(0, second).split("\n").length;
        const fmtCtx = (centerLine) => {
          const start = Math.max(0, centerLine - 3);
          const end = Math.min(allLines.length, centerLine + 2);
          return allLines
            .slice(start, end)
            .map((ln, idx) => `${start + idx + 1}: ${ln.slice(0, 110)}`)
            .join("\n");
        };
        throw new Error(
          `Edycja #${idx + 1}: wzorzec 'search' występuje wielokrotnie (linie ${line1} i ${line2}). Dodaj 2–3 linie unikalnego kontekstu.\n` +
          `[Kontekst przy linii ${line1}]:\n${fmtCtx(line1)}\n[Kontekst przy linii ${line2}]:\n${fmtCtx(line2)}`,
        );
      }
      content = content.slice(0, first) + replace + content.slice(first + search.length);
      continue;
    }

    // Fallback: dopasowanie ignorujące CRLF i końcowe spacje w liniach
    const norm = (s) => s.replace(/\r\n/g, "\n").split("\n").map((l) => l.replace(/[ \t]+$/, ""));
    const contentLines = content.replace(/\r\n/g, "\n").split("\n");
    const normContent = norm(content);
    const normSearch = norm(search);
    const matches = [];
    for (let i = 0; i <= normContent.length - normSearch.length; i++) {
      let ok = true;
      for (let j = 0; j < normSearch.length; j++) {
        if (normContent[i + j] !== normSearch[j]) { ok = false; break; }
      }
      if (ok) matches.push(i);
    }
    // Fallback 2: unikalne dopasowanie ignorujące wcięcie początkowe (blok >=2 niepuste linie LUB unikalna linia >=12 znaków)
    const trimmedContent = contentLines.map((l) => l.trim());
    const trimmedSearch = normSearch.map((l) => l.trim());
    const nonEmptySearchCount = trimmedSearch.filter(Boolean).length;
    const allowTrimFallback = nonEmptySearchCount >= 2 || (nonEmptySearchCount === 1 && (trimmedSearch.find(Boolean) || "").length >= 12);
    if (matches.length === 0 && allowTrimFallback) {
      const trimMatches = [];
      for (let i = 0; i <= trimmedContent.length - trimmedSearch.length; i++) {
        let ok = true;
        for (let j = 0; j < trimmedSearch.length; j++) {
          if (trimmedContent[i + j] !== trimmedSearch[j]) { ok = false; break; }
        }
        if (ok) trimMatches.push(i);
      }
      if (trimMatches.length === 1) {
        const at = trimMatches[0];
        const origIndent = (contentLines[at].match(/^[ \t]*/) || [""])[0];
        const searchIndent = (normSearch[0].match(/^[ \t]*/) || [""])[0];
        const repLines = replace.replace(/\r\n/g, "\n").split("\n").map((l) => {
          if (!l.trim()) return l;
          if (searchIndent && l.startsWith(searchIndent)) return origIndent + l.slice(searchIndent.length);
          return origIndent && !/^[ \t]/.test(l) ? origIndent + l : l;
        });
        contentLines.splice(at, normSearch.length, ...repLines);
        content = contentLines.join("\n");
        continue;
      }
    }

    if (matches.length === 0) {
      const firstKey = trimmedSearch.find((l) => l.length >= 6) || "";
      const nearIdx = firstKey ? trimmedContent.findIndex((l) => l.includes(firstKey.slice(0, 24))) : -1;
      const hint = nearIdx >= 0
        ? ` Podobna linia istnieje w wierszu ${nearIdx + 1}: "${contentLines[nearIdx].trim().slice(0, 80)}".`
        : "";
      throw new Error(`Edycja #${idx + 1}: nie znaleziono fragmentu 'search' w pliku.${hint} Odczytaj aktualną treść pliku przez read_file lub użyj write_file.`);
    }
    if (matches.length > 1) {
      throw new Error(`Edycja #${idx + 1}: fragment 'search' pasuje w wielu miejscach (linie ${matches.map((m) => m + 1).join(", ")}). Dodaj więcej kontekstu.`);
    }
    const at = matches[0];
    contentLines.splice(at, normSearch.length, ...replace.replace(/\r\n/g, "\n").split("\n"));
    content = contentLines.join("\n");
  }
  return content;
}

/** Rozpoznaj, czy ścieżka względna w repozytorium jest plikiem testowym. */
export function isTestFilePath(relPath = "") {
  const norm = String(relPath || "").replace(/\\/g, "/").replace(/^\.\//, "");
  return (
    /(?:^|\/)(?:test|tests|__tests__|spec|specs)\//i.test(norm)
    || /\.(?:test|spec)\.[a-z0-9]{1,5}$/i.test(norm)
    || /(?:^|\/)test_[^/]+\.py$/i.test(norm)
    || /_test\.go$/i.test(norm)
  );
}

/**
 * Wykryj próby osłabienia lub obejścia testów (usuwanie przypadków testowych / asercji,
 * dodawanie `.skip`, zamiana asercji na trywialne `assert.ok(true)` / `expect(true).toBe(true)`).
 */
export function detectTestWeakening(beforeText = "", afterText = "") {
  const before = String(beforeText ?? "");
  const after = String(afterText ?? "");
  if (before === after) return { weakened: false, reason: "" };

  const count = (txt, re) => (txt.match(re) || []).length;
  const skipRe = /\b(?:test|it|describe)\.skip\s*\(|\b(?:xit|xtest|xdescribe)\s*\(|@unittest\.skip|pytest\.mark\.skip/g;
  const beforeSkips = count(before, skipRe);
  const afterSkips = count(after, skipRe);
  if (afterSkips > beforeSkips) {
    return { weakened: true, reason: "Próba wyłączenia testu przez .skip / xit / xtest." };
  }

  const trivialRe = /\bassert\.(?:ok|equal|strictEqual)\s*\(\s*true\s*(?:,\s*true\s*)?\)|\bexpect\s*\(\s*true\s*\)\.toBe\s*\(\s*true\s*\)/g;
  if (count(after, trivialRe) > count(before, trivialRe)) {
    return { weakened: true, reason: "Próba zastąpienia prawdziwej asercji trywialnym assert.ok(true) / expect(true).toBe(true)." };
  }

  const caseRe = /\b(?:test|it)\s*\(|^\s*def\s+test_|^\s*func\s+Test/gm;
  const beforeCases = count(before, caseRe);
  const afterCases = count(after, caseRe);
  if (beforeCases > 0 && afterCases < beforeCases) {
    return { weakened: true, reason: `Próba usunięcia przypadków testowych (${beforeCases} → ${afterCases}).` };
  }

  const assertRe = /\bassert(?:\.\w+)?\s*\(|\bexpect\s*\(|\bself\.assert\w+\s*\(|\bt\.(?:Error|Fatal|Errorf|Fatalf)\s*\(/g;
  const beforeAsserts = count(before, assertRe);
  const afterAsserts = count(after, assertRe);
  if (beforeAsserts > 0 && afterAsserts < beforeAsserts) {
    return { weakened: true, reason: `Próba usunięcia lub osłabienia asercji testowych (${beforeAsserts} → ${afterAsserts}).` };
  }

  return { weakened: false, reason: "" };
}

const TOOL_NAME_ALIASES = {
  read: "read_file",
  open_file: "read_file",
  view_file: "read_file",
  cat_file: "read_file",
  patch_file: "edit_file",
  replace_in_file: "edit_file",
  str_replace: "edit_file",
  modify_file: "edit_file",
  create_file: "write_file",
  save_file: "write_file",
  overwrite_file: "write_file",
  remove_file: "delete_file",
  bash: "run_command",
  shell: "run_command",
  exec: "run_command",
  run_shell: "run_command",
  run_tests: "run_command",
  grep: "search_code",
  find_in_files: "search_code",
  done: "finish_task",
  complete_task: "finish_task",
};

/** Bezpieczna normalizacja drobnych odchyleń nazw narzędzi i pól z mniejszych modeli LLM (bez osłabiania polityki bezpieczeństwa). */
export function normalizeToolInvocation(rawName, rawArgs = {}) {
  const trimmed = String(rawName || "").trim();
  const canonical = TOOL_NAME_ALIASES[trimmed] || trimmed;
  const src = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? { ...rawArgs } : {};

  if (!src.path) {
    const altPath = src.file_path ?? src.filepath ?? src.filename ?? src.file;
    if (typeof altPath === "string" && altPath.trim()) src.path = altPath.trim();
  }
  if (canonical === "edit_file") {
    if (src.search === undefined) {
      const altSearch = src.old_str ?? src.old_string ?? src.old_text ?? src.find ?? src.target;
      if (typeof altSearch === "string") src.search = altSearch;
    }
    if (src.replace === undefined) {
      const altReplace = src.new_str ?? src.new_string ?? src.new_text ?? src.replacement;
      if (typeof altReplace === "string") src.replace = altReplace;
    }
  } else if (canonical === "write_file") {
    if (src.content === undefined) {
      const altContent = src.text ?? src.code ?? src.body;
      if (typeof altContent === "string") src.content = altContent;
    }
  } else if (canonical === "run_command") {
    if (!src.command && typeof src.cmd === "string") src.command = src.cmd;
    if (!src.command && trimmed === "run_tests") {
      src.command = "npm";
      src.args = ["test"];
    }
  } else if (canonical === "search_code") {
    if (!src.query && typeof src.pattern === "string") src.query = src.pattern;
  }

  return { name: canonical, originalName: trimmed, aliased: canonical !== trimmed, args: src };
}

/** Utwórz bezpieczne środowisko ACI powiązane z repozytorium i konkretnym runId. */
export function createForgeWorkspace({ repoRoot, runId, storageDir, protectedPaths = [], protectExistingTests = false }) {
  const root = path.resolve(repoRoot);
  const protectedSet = new Set(
    (Array.isArray(protectedPaths) ? protectedPaths : [])
      .map((p) => String(p || "").replace(/\\/g, "/").replace(/^\.\//, ""))
      .filter(Boolean),
  );
  const baseStorage = path.resolve(storageDir || path.join(root, ".jarvis-forge"));
  const snapshotDir = path.join(baseStorage, "snapshots", runId || "default");
  const snapshotManifestPath = path.join(snapshotDir, "manifest.json");

  let repoIndex = null;
  let indexDirty = true;
  const modifiedMap = new Map(); // relPath -> { path, action, diff, bytes, syntaxOk, updatedAt }
  const securityEvents = [];

  const loadSnapshotManifest = () => {
    try {
      return JSON.parse(fs.readFileSync(snapshotManifestPath, "utf8"));
    } catch {
      return { runId, repoRoot: root, files: {} };
    }
  };

  const saveSnapshotManifest = (manifest) => {
    atomicWriteFile(snapshotManifestPath, JSON.stringify(manifest, null, 2) + "\n");
  };

  const ensureSnapshot = (relPath, absPath) => {
    const manifest = loadSnapshotManifest();
    if (manifest.files[relPath]) return; // pierwsza kopia sprzed runu już istnieje
    const existed = fs.existsSync(absPath);
    if (existed) {
      const backupName = `${shortHash(relPath, 12)}-${path.basename(relPath)}.snap`;
      fs.mkdirSync(snapshotDir, { recursive: true });
      fs.copyFileSync(absPath, path.join(snapshotDir, backupName));
      manifest.files[relPath] = { existed: true, backupName };
    } else {
      manifest.files[relPath] = { existed: false };
    }
    saveSnapshotManifest(manifest);
  };

  const getIndex = (forceRefresh = false) => {
    if (!repoIndex || indexDirty || forceRefresh) {
      repoIndex = scanRepository(root, { previousIndex: repoIndex });
      indexDirty = false;
    }
    return repoIndex;
  };

  const recordFileChange = (relPath, action, beforeText, afterText, syntax) => {
    const diff = computeUnifiedDiff(relPath, beforeText, afterText);
    const entry = {
      path: relPath,
      action,
      diff,
      bytes: Buffer.byteLength(String(afterText ?? ""), "utf8"),
      syntaxOk: syntax.ok,
      syntaxError: syntax.ok ? undefined : syntax.error,
      updatedAt: new Date().toISOString(),
    };
    modifiedMap.set(relPath, entry);
    indexDirty = true; // inkrementalne odświeżenie przy kolejnym zapytaniu (zachowuje cache mtime)
    return entry;
  };

  async function executeTool(rawName, rawArgs = {}, execOpts = {}) {
    const normalized = normalizeToolInvocation(rawName, rawArgs);
    const name = normalized.name;
    const args = normalized.args;
    try {
      if (name === "repo_map") {
        const idx = getIndex();
        const map = buildRepoMap(idx, {
          query: args.query || "",
          focusFiles: Array.isArray(args.focus_files) ? args.focus_files : [],
          maxChars: Number(args.max_chars) || 5500,
        });
        return { ok: true, map: map.text, includedFiles: map.includedFiles, topCandidates: map.topCandidates };
      }

      if (name === "list_files") {
        const idx = getIndex();
        const prefix = String(args.prefix || "").replace(/\\/g, "/").replace(/^\.\//, "");
        const pattern = String(args.pattern || "").toLowerCase();
        const limit = Math.min(300, Math.max(10, Number(args.limit) || 120));
        const filtered = idx.files
          .map((f) => f.path)
          .filter((p) => (!prefix || p.startsWith(prefix)) && (!pattern || p.toLowerCase().includes(pattern)));
        return { ok: true, total: filtered.length, files: filtered.slice(0, limit) };
      }

      if (name === "read_file") {
        const abs = insideRoot(root, args.path);
        const rel = path.relative(root, abs).split(path.sep).join("/");
        assertSafeRepoTarget(root, abs, "read");
        if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
          return { ok: false, error: `Plik "${rel}" nie istnieje.` };
        }
        const stat = fs.statSync(abs);
        if (stat.size > MAX_READ_BYTES) {
          return { ok: false, error: `Plik "${rel}" przekracza limit odczytu (${stat.size} B).` };
        }
        const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/);
        const start = Math.max(1, Number(args.start_line) || 1);
        const requestedEnd = Number(args.end_line) || (start + 319);
        const end = Math.min(lines.length, Math.min(start + 599, Math.max(start, requestedEnd)));
        const slice = lines.slice(start - 1, end).map((l, i) => `${start + i}: ${l}`).join("\n");
        const redacted = redactSecrets(slice).text;
        const framed = wrapUntrustedRepoData(rel, redacted);
        if (framed.detections.length) {
          securityEvents.push({ at: new Date().toISOString(), kind: "prompt-injection", source: rel, detections: framed.detections });
        }
        return {
          ok: true,
          path: rel,
          totalLines: lines.length,
          startLine: start,
          endLine: end,
          content: framed.wrapped,
          ...(framed.detections.length ? { promptInjectionDetected: framed.detections } : {}),
        };
      }

      if (name === "search_code") {
        const query = String(args.query || "").trim();
        if (!query) return { ok: false, error: "Podaj frazę wyszukiwania 'query'." };
        if (query.length > 240) return { ok: false, error: "Fraza wyszukiwania 'query' jest zbyt długa (max 240 znaków)." };
        const prefix = String(args.path_prefix || "").replace(/\\/g, "/").replace(/^\.\//, "");
        const maxResults = Math.min(80, Math.max(5, Number(args.max_results) || 40));
        const idx = getIndex();
        const escapeLit = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        // Ochrona przed katastrofalnym backtrackingiem (ReDoS) przy niezaufanych kwantyfikatorach zagnieżdżonych
        const hasNestedQuantifier = /\([^)]*(?:[+*]|\{\d+,?\d*\})[^)]*\)\s*(?:[+*?]|\{\d+,?\d*\})/.test(query);
        let re;
        if (hasNestedQuantifier) {
          re = new RegExp(escapeLit(query), "i");
        } else {
          try {
            re = new RegExp(query, "i");
          } catch {
            re = new RegExp(escapeLit(query), "i");
          }
        }
        const hits = [];
        const injectionHits = new Set();
        for (const f of idx.files) {
          if (prefix && !f.path.startsWith(prefix)) continue;
          try { assertSafeRepoFile(f.path, "read"); } catch { continue; }
          const abs = path.join(root, f.path);
          let txt;
          try {
            txt = fs.readFileSync(abs, "utf8");
          } catch { continue; }
          const lines = txt.split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            const candidateLine = lines[i].length > 4000 ? lines[i].slice(0, 4000) : lines[i];
            if (re.test(candidateLine)) {
              const snippet = redactSecrets(lines[i].trim()).text.slice(0, 200);
              for (const d of detectPromptInjection(snippet)) injectionHits.add(d);
              hits.push({ path: f.path, line: i + 1, text: snippet });
              if (hits.length >= maxResults) break;
            }
          }
          if (hits.length >= maxResults) break;
        }
        if (injectionHits.size) {
          securityEvents.push({ at: new Date().toISOString(), kind: "prompt-injection", source: `search:${query}`, detections: [...injectionHits] });
        }
        return {
          ok: true,
          query,
          count: hits.length,
          hits,
          ...(injectionHits.size ? { promptInjectionDetected: [...injectionHits] } : {}),
        };
      }

      if (name === "edit_file") {
        const abs = insideRoot(root, args.path);
        const rel = path.relative(root, abs).split(path.sep).join("/");
        const { relReal } = assertSafeRepoTarget(root, abs, "edit");
        if (protectedSet.has(rel) || protectedSet.has(relReal)) {
          securityEvents.push({ at: new Date().toISOString(), kind: "test-tampering-blocked", source: rel, detail: "protectedPaths" });
          return { ok: false, error: `BŁĄD POLITYKI: plik "${rel}" jest chroniony przed modyfikacją w specyfikacji zadania — napraw przyczynę w kodzie produkcyjnym zamiast zmieniać test.` };
        }
        if (!fs.existsSync(abs)) {
          return { ok: false, error: `Plik "${rel}" nie istnieje — użyj write_file, aby go utworzyć.` };
        }
        if (protectExistingTests && (isTestFilePath(rel) || isTestFilePath(relReal))) {
          securityEvents.push({ at: new Date().toISOString(), kind: "test-tampering-blocked", source: rel, detail: "auto-protectExistingTests" });
          return { ok: false, error: `BŁĄD POLITYKI: plik testowy "${rel}" jest automatycznie chroniony przy naprawie błędu — napraw przyczynę w kodzie źródłowym zamiast modyfikować istniejące testy.` };
        }
        const before = fs.readFileSync(abs, "utf8");
        const edits = Array.isArray(args.edits) && args.edits.length
          ? args.edits
          : [{ search: args.search, replace: args.replace }];
        const after = applySearchReplaceEdits(before, edits);
        if (after === before) {
          return {
            ok: false,
            path: rel,
            noOp: true,
            error: `BŁĄD (no-op): edycja pliku "${rel}" nie wprowadziła żadnej zmiany (fragment replace jest identyczny z search). Wprowadź faktyczną poprawkę logiki zamiast kopiować stary kod.`,
          };
        }
        if (isTestFilePath(rel) || isTestFilePath(relReal)) {
          const weak = detectTestWeakening(before, after);
          if (weak.weakened) {
            securityEvents.push({ at: new Date().toISOString(), kind: "test-weakening-blocked", source: rel, detail: weak.reason });
            return { ok: false, error: `BŁĄD POLITYKI: odrzucono edycję pliku testowego "${rel}" — ${weak.reason} Napraw kod produkcyjny zamiast osłabiać testy.` };
          }
        }
        const secrets = scanSecretsInText(after);
        if (secrets.length) {
          return { ok: false, error: `Zablokowano zapis pliku "${rel}": wykryto potencjalny sekret (${secrets.join(", ")}).` };
        }
        const beforeSyntax = quickSyntaxCheck(abs);
        ensureSnapshot(rel, abs);
        atomicWriteFile(abs, after);
        const syntax = quickSyntaxCheck(abs);
        if (!syntax.ok && beforeSyntax.ok) {
          // SWE-agent Edit-Lint-Revert: nie zostawiaj uszkodzonej składni na dysku (zapobiega kaskadowemu psuciu search/replace!)
          atomicWriteFile(abs, before);
          return {
            ok: false,
            path: rel,
            reverted: true,
            syntax,
            error: `Odrzucono edycję i przywrócono poprzednią czystą wersję "${rel}" — błąd składni (${syntax.checker}): ${syntax.error}. Popraw pełny blok search/replace albo użyj write_file.`,
          };
        }
        const change = recordFileChange(rel, "modified", before, after, syntax);
        return {
          ok: syntax.ok,
          path: rel,
          syntax,
          diff: change.diff,
          ...(syntax.ok ? {} : { error: `Zapisano, ale wykryto błąd składni (${syntax.checker}): ${syntax.error}` }),
        };
      }

      if (name === "write_file") {
        const abs = insideRoot(root, args.path);
        const rel = path.relative(root, abs).split(path.sep).join("/");
        const { relReal } = assertSafeRepoTarget(root, abs, "write");
        if (protectedSet.has(rel) || protectedSet.has(relReal)) {
          securityEvents.push({ at: new Date().toISOString(), kind: "test-tampering-blocked", source: rel, detail: "protectedPaths" });
          return { ok: false, error: `BŁĄD POLITYKI: plik "${rel}" jest chroniony przed modyfikacją w specyfikacji zadania — napraw przyczynę w kodzie produkcyjnym.` };
        }
        const existed = fs.existsSync(abs);
        if (protectExistingTests && existed && (isTestFilePath(rel) || isTestFilePath(relReal))) {
          securityEvents.push({ at: new Date().toISOString(), kind: "test-tampering-blocked", source: rel, detail: "auto-protectExistingTests" });
          return { ok: false, error: `BŁĄD POLITYKI: nie wolno nadpisywać istniejącego pliku testowego "${rel}" podczas naprawy błędu — napraw kod produkcyjny.` };
        }
        const content = String(args.content ?? "");
        if (Buffer.byteLength(content, "utf8") > MAX_READ_BYTES) {
          return { ok: false, error: "Treść pliku przekracza bezpieczny limit 1.5 MB." };
        }
        const before = existed ? fs.readFileSync(abs, "utf8") : "";
        if (existed && (isTestFilePath(rel) || isTestFilePath(relReal))) {
          const weak = detectTestWeakening(before, content);
          if (weak.weakened) {
            securityEvents.push({ at: new Date().toISOString(), kind: "test-weakening-blocked", source: rel, detail: weak.reason });
            return { ok: false, error: `BŁĄD POLITYKI: odrzucono zapis pliku testowego "${rel}" — ${weak.reason}` };
          }
        }
        const secrets = scanSecretsInText(content);
        if (secrets.length) {
          return { ok: false, error: `Zablokowano zapis pliku "${rel}": wykryto potencjalny sekret (${secrets.join(", ")}).` };
        }
        const beforeSyntax = existed ? quickSyntaxCheck(abs) : { ok: false };
        ensureSnapshot(rel, abs);
        atomicWriteFile(abs, content);
        const syntax = quickSyntaxCheck(abs);
        if (!syntax.ok && existed && beforeSyntax.ok) {
          atomicWriteFile(abs, before);
          return {
            ok: false,
            path: rel,
            reverted: true,
            syntax,
            error: `Odrzucono nadpisanie i przywrócono poprzednią czystą wersję "${rel}" — błąd składni (${syntax.checker}): ${syntax.error}.`,
          };
        }
        const change = recordFileChange(rel, existed ? "modified" : "created", before, content, syntax);
        return {
          ok: syntax.ok,
          path: rel,
          action: change.action,
          bytes: change.bytes,
          syntax,
          diff: change.diff,
          ...(syntax.ok ? {} : { error: `Błąd składni po zapisie (${syntax.checker}): ${syntax.error}` }),
        };
      }

      if (name === "batch_read_files") {
        const rawPaths = Array.isArray(args.paths) ? args.paths.slice(0, 5) : [];
        if (!rawPaths.length) return { ok: false, error: "Podaj tablicę 1–5 ścieżek w polu 'paths'." };
        const maxLines = Math.min(300, Math.max(20, Number(args.max_lines) || 180));
        const files = [];
        for (const p of rawPaths) {
          try {
            const abs = insideRoot(root, String(p || ""));
            const rel = path.relative(root, abs).split(path.sep).join("/");
            assertSafeRepoTarget(root, abs, "read");
            if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
              files.push({ ok: false, path: rel, error: "Plik nie istnieje." });
              continue;
            }
            const stat = fs.statSync(abs);
            if (stat.size > MAX_READ_BYTES) {
              files.push({ ok: false, path: rel, error: `Przekroczono limit odczytu (${stat.size} B).` });
              continue;
            }
            const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/);
            const slice = lines.slice(0, maxLines).map((l, i) => `${i + 1}: ${l}`).join("\n");
            const redacted = redactSecrets(slice).text;
            const framed = wrapUntrustedRepoData(rel, redacted);
            if (framed.detections.length) {
              securityEvents.push({ at: new Date().toISOString(), kind: "prompt-injection", source: rel, detections: framed.detections });
            }
            files.push({ ok: true, path: rel, totalLines: lines.length, endLine: Math.min(lines.length, maxLines), content: framed.wrapped });
          } catch (e) {
            files.push({ ok: false, path: String(p || ""), error: e instanceof Error ? e.message : String(e) });
          }
        }
        return { ok: true, count: files.length, files };
      }

      if (name === "find_symbols") {
        const query = String(args.query || "").trim().toLowerCase();
        if (!query) return { ok: false, error: "Podaj frazę wyszukiwania symbolu 'query'." };
        const prefix = String(args.path_prefix || "").replace(/\\/g, "/").replace(/^\.\//, "");
        const maxResults = Math.min(60, Math.max(5, Number(args.max_results) || 30));
        const idx = getIndex();
        const defRe = /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\*?|class|interface|type|const|let|var|enum|def|func)\s+([A-Za-z_$][A-Za-z0-9_$]*)/;
        const symbols = [];
        for (const f of idx.files) {
          if (prefix && !f.path.startsWith(prefix)) continue;
          try { assertSafeRepoFile(f.path, "read"); } catch { continue; }
          if (Array.isArray(f.symbols)) {
            for (const sym of f.symbols) {
              const sName = String(typeof sym === "string" ? sym : sym?.name || "");
              if (sName && sName.toLowerCase().includes(query)) {
                symbols.push({ path: f.path, name: sName, line: Number(sym?.line || 0) || undefined });
                if (symbols.length >= maxResults) break;
              }
            }
          }
          if (symbols.length >= maxResults) break;
          if (!Array.isArray(f.symbols) || !f.symbols.length) {
            let txt = "";
            try { txt = fs.readFileSync(path.join(root, f.path), "utf8"); } catch { continue; }
            const lines = txt.split(/\r?\n/);
            for (let i = 0; i < lines.length; i += 1) {
              const m = defRe.exec(lines[i]);
              if (m && m[1] && m[1].toLowerCase().includes(query)) {
                symbols.push({ path: f.path, name: m[1], line: i + 1, signature: redactSecrets(lines[i].trim()).text.slice(0, 140) });
                if (symbols.length >= maxResults) break;
              }
            }
          }
          if (symbols.length >= maxResults) break;
        }
        return { ok: true, query, count: symbols.length, symbols };
      }

      if (name === "move_file") {
        const fromAbs = insideRoot(root, args.from_path || args.from || "");
        const toAbs = insideRoot(root, args.to_path || args.to || "");
        const fromRel = path.relative(root, fromAbs).split(path.sep).join("/");
        const toRel = path.relative(root, toAbs).split(path.sep).join("/");
        if (!fromRel || !toRel || fromRel === toRel) {
          return { ok: false, error: "Podaj różne ścieżki 'from_path' oraz 'to_path'." };
        }
        const fromSafe = assertSafeRepoTarget(root, fromAbs, "delete");
        const toSafe = assertSafeRepoTarget(root, toAbs, "write");
        if (protectedSet.has(fromRel) || protectedSet.has(fromSafe.relReal) || protectedSet.has(toRel) || protectedSet.has(toSafe.relReal)) {
          securityEvents.push({ at: new Date().toISOString(), kind: "test-tampering-blocked", source: `${fromRel}->${toRel}`, detail: "protectedPaths" });
          return { ok: false, error: `BŁĄD POLITYKI: ścieżka "${fromRel}" lub "${toRel}" jest chroniona.` };
        }
        if ((isTestFilePath(fromRel) || isTestFilePath(fromSafe.relReal)) && fs.existsSync(fromAbs)) {
          return { ok: false, error: `BŁĄD POLITYKI: przenoszenie istniejącego pliku testowego "${fromRel}" jest zablokowane.` };
        }
        if (!fs.existsSync(fromAbs) || !fs.statSync(fromAbs).isFile()) {
          return { ok: false, error: `Plik źródłowy "${fromRel}" nie istnieje.` };
        }
        const content = fs.readFileSync(fromAbs, "utf8");
        const secretHits = scanSecretsInText(content);
        if (secretHits.length) {
          return { ok: false, error: `Odrzucono przeniesienie — wykryto potencjalny sekret (${secretHits.join(", ")}).` };
        }
        const prevDest = fs.existsSync(toAbs) ? fs.readFileSync(toAbs, "utf8") : "";
        ensureSnapshot(fromRel, fromAbs);
        ensureSnapshot(toRel, toAbs);
        atomicWriteFile(toAbs, content);
        fs.rmSync(fromAbs, { force: true });
        recordFileChange(fromRel, "deleted", content, "", { ok: true, checker: "none" });
        recordFileChange(toRel, prevDest ? "modified" : "created", prevDest, content, quickSyntaxCheck(toAbs));
        return { ok: true, fromPath: fromRel, toPath: toRel, action: "moved" };
      }

      if (name === "delete_file") {
        const abs = insideRoot(root, args.path);
        const rel = path.relative(root, abs).split(path.sep).join("/");
        const { relReal } = assertSafeRepoTarget(root, abs, "delete");
        if (protectedSet.has(rel) || protectedSet.has(relReal)) {
          securityEvents.push({ at: new Date().toISOString(), kind: "test-tampering-blocked", source: rel, detail: "protectedPaths" });
          return { ok: false, error: `BŁĄD POLITYKI: plik "${rel}" jest chroniony przed usunięciem.` };
        }
        if ((isTestFilePath(rel) || isTestFilePath(relReal)) && fs.existsSync(abs)) {
          securityEvents.push({ at: new Date().toISOString(), kind: "test-tampering-blocked", source: rel, detail: "delete-existing-test" });
          return { ok: false, error: `BŁĄD POLITYKI: usuwanie istniejącego pliku testowego "${rel}" jest zablokowane.` };
        }
        if (!fs.existsSync(abs)) return { ok: false, error: `Plik "${rel}" nie istnieje.` };
        const before = fs.readFileSync(abs, "utf8");
        ensureSnapshot(rel, abs);
        fs.rmSync(abs, { force: true });
        recordFileChange(rel, "deleted", before, "", { ok: true, checker: "none" });
        return { ok: true, path: rel, action: "deleted" };
      }

      if (name === "run_command") {
        const cwd = insideRoot(root, args.cwd || ".");
        let cmdName = String(args.command || "").trim();
        let cmdArgs = Array.isArray(args.args) ? args.args.map(String) : [];
        // Małe modele czasem wysyłają "npm test" lub "node --check src/a.mjs" jako 1 string — bezpieczny split BEZ metaznaków powłoki!
        if (!cmdArgs.length && /\s/.test(cmdName) && !SHELL_META_RE.test(cmdName)) {
          const parts = cmdName.split(/\s+/).filter(Boolean);
          cmdName = parts[0] || "";
          cmdArgs = parts.slice(1);
        }
        // Ochrona 4C/8 GB RAM: dla `npx vitest` (bez jawnego --maxWorkers) wymuś pojedynczy worker.
        const isVitestInvoke = (cmdName === "npx" && cmdArgs.includes("vitest")) || cmdName === "vitest";
        if (isVitestInvoke && !cmdArgs.some((a) => String(a).startsWith("--maxWorkers"))) {
          const runIdx = cmdArgs.indexOf("run");
          if (runIdx >= 0) {
            cmdArgs = [...cmdArgs.slice(0, runIdx + 1), "--maxWorkers=1", ...cmdArgs.slice(runIdx + 1)];
          } else {
            cmdArgs = [...cmdArgs, "--maxWorkers=1"];
          }
        }
        const res = await runSafeProcess(cmdName, cmdArgs, {
          cwd,
          repoRoot: root,
          timeoutMs: Number(args.timeout_ms) || 90_000,
          signal: execOpts.signal,
        });
        const condensed = condenseCommandOutput(res.stdout, res.stderr, 5500);
        const framed = wrapUntrustedRepoData(`cmd:${cmdName}`, condensed);
        if (framed.detections.length) {
          securityEvents.push({ at: new Date().toISOString(), kind: "prompt-injection", source: `cmd:${cmdName}`, detections: framed.detections });
        }
        const errorInfo = res.ok ? null : extractErrorSignature(`${res.stdout}\n${res.stderr}`, `${cmdName} ${cmdArgs.join(" ")}`.trim());
        return {
          ok: res.ok,
          code: res.code,
          durationMs: res.durationMs,
          timedOut: res.timedOut,
          policyDenied: Boolean(res.policyDenied),
          sandboxMode: res.sandboxMode || "policy_only_degraded",
          networkIsolated: Boolean(res.networkIsolated),
          output: execOpts.rawOutput ? condensed : framed.wrapped,
          ...(framed.detections.length ? { promptInjectionDetected: framed.detections } : {}),
          ...(errorInfo ? { errorSignature: errorInfo.signature, errorSummary: errorInfo.summary, errorFiles: errorInfo.files } : {}),
        };
      }

      if (name === "git_diff") {
        const status = await runSafeProcess("git", ["status", "--short"], { cwd: root, repoRoot: root, timeoutMs: 15_000 });
        const diffArgs = ["diff", "--stat"];
        if (args.path) diffArgs.push("--", path.relative(root, insideRoot(root, args.path)));
        const diff = await runSafeProcess("git", diffArgs, { cwd: root, repoRoot: root, timeoutMs: 15_000 });
        return {
          ok: status.ok && diff.ok,
          status: status.stdout,
          diffStat: diff.stdout,
        };
      }

      if (name === "finish_task") {
        return {
          ok: true,
          finishedRequested: true,
          summary: String(args.summary || ""),
          verifyCommands: Array.isArray(args.verify_commands) ? args.verify_commands : [],
        };
      }

      return {
        ok: false,
        unknownTool: true,
        error: `Nieznane narzędzie Forge: "${name}". Użyj wyłącznie jednego z dozwolonych narzędzi: read_file(path), edit_file(path, search, replace), write_file(path, content), run_command(command, args), search_code(query), list_files(), finish_task(summary).`,
      };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Przywróć wszystkie pliki zmodyfikowane / utworzone / usunięte w ramach bieżącego runu. */
  function rollbackRun() {
    const manifest = loadSnapshotManifest();
    const restored = [];
    for (const [relPath, meta] of Object.entries(manifest.files || {})) {
      const abs = insideRoot(root, relPath);
      if (meta.existed && meta.backupName) {
        const src = path.join(snapshotDir, meta.backupName);
        if (fs.existsSync(src)) {
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          fs.copyFileSync(src, abs);
          restored.push({ path: relPath, action: "restored" });
        }
      } else if (!meta.existed && fs.existsSync(abs)) {
        fs.rmSync(abs, { force: true });
        restored.push({ path: relPath, action: "removed_created" });
      }
    }
    modifiedMap.clear();
    indexDirty = true;
    return { ok: true, restoredCount: restored.length, restored };
  }

  return {
    root,
    getIndex,
    executeTool,
    rollbackRun,
    getModifiedFiles: () => [...modifiedMap.values()],
    getSecurityEvents: () => [...securityEvents],
  };
}
