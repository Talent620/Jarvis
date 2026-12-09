// Natywny most Google Colab dla aplikacji Ubuntu/Desktop (Electron main process).
// Obsługuje:
//  1) Bezpieczne proxy HTTPS dla oficjalnego Google Colab MCP Endpoint (https://colaboratory.googleapis.com/mcp)
//     i Google OAuth2 (https://oauth2.googleapis.com/token) — ZERO problemów z CORS w Electronie.
//  2) Automatyczny odczyt lokalnych tokenów z google-colab-cli (~/.config/colab-cli/token.json)
//     lub gcloud ADC (~/.config/gcloud/application_default_credentials.json).
//  3) Sterowanie oficjalnym `google-colab-cli` (colab new / colab exec / colab stop / colab sessions)
//     wyłącznie przez execFile z twardą allowlistą parametrów (zero shell injection).

const fs = require("fs");
const os = require("os");
const path = require("path");
const https = require("https");
const { execFile, spawn } = require("child_process");

const ALLOWED_MCP_URL = "https://colaboratory.googleapis.com/mcp";
const ALLOWED_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const ALLOWED_GPUS = new Set(["AUTO", "T4", "L4", "A100", "H100", "G4"]);
const SAFE_SESSION_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/i;

function sanitizeGpu(raw) {
  const g = String(raw || "L4").trim().toUpperCase();
  return ALLOWED_GPUS.has(g) ? g : "L4";
}

function resolveColabCliGpuOrder(raw) {
  const g = sanitizeGpu(raw);
  if (g === "AUTO") return ["A100", "L4", "T4"];
  return [g];
}

function sanitizeSessionName(raw) {
  const s = String(raw || "jarvis").trim();
  return SAFE_SESSION_RE.test(s) ? s : "jarvis";
}

function runExecFile(cmd, args, { timeoutMs = 45000, env } = {}) {
  return new Promise((resolve) => {
    const child = execFile(
      cmd,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        env: env || {
          ...process.env,
          PATH: [
            path.join(os.homedir(), ".local", "bin"),
            path.join(os.homedir(), ".cargo", "bin"),
            process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
          ].join(":"),
        },
        windowsHide: true,
      },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          code: err && typeof err.code === "number" ? err.code : err ? 1 : 0,
          stdout: String(stdout || ""),
          stderr: String(stderr || ""),
          error: err ? err.message : "",
        });
      },
    );
    try { child?.stdin?.end?.(); } catch { /* ignore */ }
  });
}

/** Znajdź lokalny plik binarny `colab` (google-colab-cli). */
async function findColabCliCommand() {
  const candidates = [
    path.join(os.homedir(), ".local", "bin", "colab"),
    "/usr/local/bin/colab",
    "colab",
  ];
  for (const bin of candidates) {
    if (bin.includes(path.sep) && !fs.existsSync(bin)) continue;
    const probe = await runExecFile(bin, ["version"], { timeoutMs: 8000 });
    if (probe.ok || /colab/i.test(probe.stdout + probe.stderr)) {
      return { cmd: bin, prefixArgs: [] };
    }
  }
  const pyProbe = await runExecFile("python3", ["-m", "colab_cli", "version"], { timeoutMs: 8000 });
  if (pyProbe.ok) {
    return { cmd: "python3", prefixArgs: ["-m", "colab_cli"] };
  }
  return null;
}

/** Odczytuje lokalny plik token.json z colab-cli lub application_default_credentials.json (read-only). */
function readLocalGoogleColabToken() {
  const home = os.homedir();
  const candidates = [
    { source: "colab-cli", file: path.join(home, ".config", "colab-cli", "token.json") },
    { source: "gcloud-adc", file: path.join(home, ".config", "gcloud", "application_default_credentials.json") },
  ];
  for (const c of candidates) {
    try {
      if (!fs.existsSync(c.file)) continue;
      const raw = JSON.parse(fs.readFileSync(c.file, "utf8"));
      if (raw && raw.refresh_token && raw.client_id) {
        return {
          ok: true,
          source: c.source,
          clientId: String(raw.client_id),
          clientSecret: String(raw.client_secret || ""),
          refreshToken: String(raw.refresh_token),
          quotaProject: String(raw.quota_project_id || ""),
        };
      }
    } catch {
      /* spróbuj kolejnego pliku */
    }
  }
  return { ok: false, error: "Nie znaleziono lokalnego token.json (colab-cli / gcloud)." };
}

/** Bezpieczne proxy POST wyłącznie do oficjalnego Google Colab MCP Endpoint. */
function colabMcpCall({ url, headers = {}, body = "", timeoutMs = 120000 }) {
  return new Promise((resolve) => {
    if (String(url || "").trim() !== ALLOWED_MCP_URL) {
      return resolve({ ok: false, status: 403, text: "", error: "Niedozwolony endpoint Colab MCP." });
    }
    const u = new URL(ALLOWED_MCP_URL);
    const buf = Buffer.from(String(body || ""), "utf8");
    const safeHeaders = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "Content-Length": buf.length,
    };
    if (headers.Authorization || headers.authorization) {
      safeHeaders.Authorization = String(headers.Authorization || headers.authorization);
    }
    if (headers["x-goog-user-project"]) {
      safeHeaders["x-goog-user-project"] = String(headers["x-goog-user-project"]);
    }

    const req = https.request(
      {
        method: "POST",
        hostname: u.hostname,
        path: u.pathname + u.search,
        headers: safeHeaders,
        timeout: Math.max(5000, Math.min(300000, Number(timeoutMs) || 120000)),
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          const status = res.statusCode || 0;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            contentType: String(res.headers["content-type"] || ""),
            text,
          });
        });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, status: 504, text: "", error: "DEADLINE_EXCEEDED: przekroczono czas odpowiedzi Colab API." });
    });
    req.on("error", (err) => {
      resolve({ ok: false, status: 0, text: "", error: err && err.message ? err.message : String(err) });
    });
    req.write(buf);
    req.end();
  });
}

/** Bezpieczna wymiana/odświeżanie tokenu wyłącznie pod https://oauth2.googleapis.com/token. */
function colabOAuthTokenExchange(params = {}) {
  return new Promise((resolve) => {
    const u = new URL(ALLOWED_OAUTH_TOKEN_URL);
    const formBody = new URLSearchParams(params).toString();
    const buf = Buffer.from(formBody, "utf8");
    const req = https.request(
      {
        method: "POST",
        hostname: u.hostname,
        path: u.pathname,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Content-Length": buf.length,
        },
        timeout: 20000,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          let data = {};
          try {
            data = raw ? JSON.parse(raw) : {};
          } catch {
            data = {};
          }
          const status = res.statusCode || 0;
          if (status >= 200 && status < 300) {
            resolve({ ok: true, status, data });
          } else {
            resolve({
              ok: false,
              status,
              data,
              error: String(data.error_description || data.error || `Google OAuth HTTP ${status}`),
            });
          }
        });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, status: 504, error: "Timeout połączenia z oauth2.googleapis.com." });
    });
    req.on("error", (err) => {
      resolve({ ok: false, status: 0, error: err && err.message ? err.message : String(err) });
    });
    req.write(buf);
    req.end();
  });
}

/** Sprawdza instalację i stan logowania oficjalnego `google-colab-cli` na Ubuntu. */
async function colabCliStatus() {
  const localTok = readLocalGoogleColabToken();
  const found = await findColabCliCommand();
  if (!found) {
    return {
      ok: true,
      installed: false,
      signedIn: false,
      tokenDetected: localTok.ok,
      tokenPath: localTok.source || "",
    };
  }
  const sess = await runExecFile(found.cmd, [...found.prefixArgs, "sessions"], { timeoutMs: 12000 });
  const combined = `${sess.stdout}\n${sess.stderr}`;
  const needsLogin = /enter the authorization code|visit this url|no valid default credentials|not authenticated/i.test(combined);
  return {
    ok: true,
    installed: true,
    signedIn: sess.ok && !needsLogin,
    command: found.cmd,
    tokenDetected: localTok.ok,
    tokenPath: localTok.source || "",
    usage: sess.ok ? sess.stdout.trim().slice(0, 300) : "",
  };
}

/** Instaluje oficjalny `google-colab-cli` (Apache-2.0) przez `uv` albo `pip3 --user`. */
async function colabCliInstall() {
  const hasUv = await runExecFile("uv", ["--version"], { timeoutMs: 5000 });
  if (hasUv.ok) {
    const r = await runExecFile("uv", ["tool", "install", "google-colab-cli"], { timeoutMs: 180000 });
    return { ok: r.ok, output: (r.stdout + "\n" + r.stderr).trim().slice(-600), error: r.ok ? "" : r.stderr || r.error };
  }
  const r = await runExecFile("pip3", ["install", "--user", "--upgrade", "google-colab-cli"], { timeoutMs: 180000 });
  return { ok: r.ok, output: (r.stdout + "\n" + r.stderr).trim().slice(-600), error: r.ok ? "" : r.stderr || r.error };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Uruchamia Google Colab GPU na Ubuntu bezpośrednio przez oficjalny `google-colab-cli`:
 *  1) Sprawdza/alokuje sesję GPU (`colab new -s jarvis --gpu <GPU>`),
 *  2) Wgrywa i uruchamia serwer JARVIS AI + głos PL + tunel w tle (`colab exec`),
 *  3) Czeka na `/tmp/jarvis_colab_ready.json` i zwraca gotowe `{ url, token, pairingCode, gpu, model }`.
 */
async function colabCliStart(opts = {}, repoRoot = "") {
  const found = await findColabCliCommand();
  if (!found) {
    return { ok: false, error: "Brak zainstalowanego google-colab-cli (kliknij „Zainstaluj Colab CLI”)." };
  }
  const gpuCandidates = resolveColabCliGpuOrder(opts.gpu);
  let gpu = gpuCandidates[0];
  const sessionName = sanitizeSessionName(opts.sessionName);
  const model = String(opts.model || "AUTO (najmocniejszy dopasowany do GPU)").slice(0, 140);
  const idleStop = Math.max(0, Math.min(180, Number(opts.idleStopMinutes ?? 45) || 45));
  const ttsVoice = String(opts.ttsVoice || "pl-PL-MarekNeural").slice(0, 64);

  // 1) Sprawdź czy sesja już istnieje; jeśli nie — zaalokuj GPU (dla AUTO: A100 → L4 → T4)
  const st = await runExecFile(found.cmd, [...found.prefixArgs, "status", "-s", sessionName], { timeoutMs: 15000 });
  if (!st.ok) {
    let created = { ok: false, stderr: "", stdout: "", error: "" };
    const allocErrors = [];
    for (const cand of gpuCandidates) {
      gpu = cand;
      created = await runExecFile(
        found.cmd,
        [...found.prefixArgs, "new", "-s", sessionName, "--gpu", cand],
        { timeoutMs: 120000 },
      );
      if (created.ok) break;
      allocErrors.push(`${cand}: ${(created.stderr || created.stdout || created.error).slice(0, 120)}`);
    }
    if (!created.ok) {
      return {
        ok: false,
        error: `colab new --gpu ${gpuCandidates.join("/")} nie powiódł się: ${allocErrors.join(" | ").slice(0, 320)}`,
      };
    }
  }

  // 2) Jeśli mamy lokalny JARVIS_COLAB_LIVE_PHONE.ipynb w pakiecie aplikacji, wgraj Cell 1 albo pobierz z GitHub
  const uniq = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tmpBoot = path.join(os.tmpdir(), `jarvis-colab-boot-${uniq}.py`);
  const tmpPoll = path.join(os.tmpdir(), `jarvis-colab-poll-${uniq}.py`);
  const localNb = repoRoot ? path.join(repoRoot, "JARVIS_COLAB_LIVE_PHONE.ipynb") : "";
  if (localNb && fs.existsSync(localNb)) {
    await runExecFile(found.cmd, [...found.prefixArgs, "upload", "-s", sessionName, localNb, "/tmp/jarvis_phone.ipynb"], {
      timeoutMs: 30000,
    });
  }

  const cuEstimatePerHour = Number(opts.cuEstimatePerHour || 0);
  const boundedTestSession = Boolean(opts.boundedTestSession) && !(cuEstimatePerHour > 0);
  const cuBudget = Math.max(1, Number(opts.cuBudget ?? opts.sessionLimitCu ?? 10) || 10);
  const sessionMaxMinutes = Math.max(15, Math.min(180, Math.round(Number(opts.sessionMaxMinutes ?? 45) || 45)));

  const cfgJson = JSON.stringify({
    model,
    idle_stop_min: idleStop,
    tts_voice: ttsVoice,
    cu_estimate_per_hour: cuEstimatePerHour > 0 ? cuEstimatePerHour : 0,
    cu_budget: cuBudget,
    session_max_min: sessionMaxMinutes,
    bounded_test_session: boundedTestSession ? "1" : "0",
    nb_urls: [
      "https://raw.githubusercontent.com/Talent620/Jarvis/main/JARVIS_COLAB_LIVE_PHONE.ipynb",
    ],
  });

  const bootScript = [
    "import json, os, subprocess, sys, time, urllib.request",
    `CFG = json.loads(${JSON.stringify(cfgJson)})`,
    "READY = '/tmp/jarvis_colab_ready.json'",
    "SCRIPT = '/tmp/jarvis_colab_server.py'",
    "LOG = '/tmp/jarvis_colab_boot.log'",
    "def _jarvis_cli_boot():",
    "    if os.path.exists(READY):",
    "        try:",
    "            with open(READY, encoding='utf-8') as fh:",
    "                d = json.load(fh)",
    "            if d.get('status') == 'ready' and d.get('url') and d.get('token'):",
    "                req = urllib.request.Request('http://127.0.0.1:8765/health', headers={'Authorization': 'Bearer ' + d['token']})",
    "                with urllib.request.urlopen(req, timeout=2.5) as r:",
    "                    if r.status == 200:",
    "                        print('JARVIS_CLI_READY:' + json.dumps(d))",
    "                        return",
    "        except Exception:",
    "            pass",
    "    nb_raw = None",
    "    if os.path.exists('/tmp/jarvis_phone.ipynb'):",
    "        with open('/tmp/jarvis_phone.ipynb', encoding='utf-8') as nf:",
    "            nb_raw = nf.read()",
    "    if not nb_raw:",
    "        for u in CFG['nb_urls']:",
    "            try:",
    "                req = urllib.request.Request(u, headers={'User-Agent': 'JARVIS-Colab-Boot/1.0'})",
    "                with urllib.request.urlopen(req, timeout=25) as r:",
    "                    nb_raw = r.read().decode('utf-8')",
    "                    break",
    "            except Exception:",
    "                pass",
    "    if not nb_raw:",
    "        raise RuntimeError('Brak notebooka JARVIS_COLAB_LIVE_PHONE.ipynb')",
    "    nb = json.loads(nb_raw)",
    "    src = ''.join([c for c in nb['cells'] if c.get('cell_type') == 'code'][0]['source'])",
    "    if 'ALLOW_BOUNDED_TEST_SESSION' not in src:",
    "        src = src.replace(",
    "            'if cu_per_hour is None:',",
    "            \"if cu_per_hour is None and str(os.environ.get('JARVIS_BOUNDED_TEST_SESSION', '')).strip().lower() not in ('1', 'true', 'yes'):\",",
    "        )",
    "        src = src.replace(",
    "            'hard_stop_cu = max(1.0, float(MAX_CU_BUDGET) - CU_SAFETY_MARGIN)',",
    "            'hard_stop_cu = max(1.0, float(MAX_CU_BUDGET) - CU_SAFETY_MARGIN) if cu_per_hour is not None else 999999.0',",
    "        )",
    "        src = src.replace(",
    "            'return round(((time.monotonic() - session_t0) / 3600.0) * cu_per_hour, 3)',",
    "            'return 0.0 if cu_per_hour is None else round(((time.monotonic() - session_t0) / 3600.0) * cu_per_hour, 3)',",
    "        )",
    "        src = src.replace(",
    "            '\"cu_rate_per_hour_estimated\": round(cu_per_hour, 2),',",
    "            '\"cu_rate_per_hour_estimated\": (round(cu_per_hour, 2) if cu_per_hour is not None else None),',",
    "        )",
    "    with open(SCRIPT, 'w', encoding='utf-8') as sf:",
    "        sf.write(src)",
    "    env = os.environ.copy()",
    "    env['JARVIS_HEADLESS'] = '1'",
    "    env['JARVIS_READY_FILE'] = READY",
    "    env['JARVIS_MODEL_CHOICE'] = CFG['model']",
    "    env['JARVIS_IDLE_STOP_MIN'] = str(CFG['idle_stop_min'])",
    "    env['JARVIS_TTS_VOICE'] = CFG['tts_voice']",
    "    env['JARVIS_ENABLE_IMAGE_GEN'] = '0'",
    "    env['JARVIS_CU_BUDGET'] = str(CFG['cu_budget'])",
    "    env['JARVIS_SESSION_MAX_MIN'] = str(CFG['session_max_min'])",
    "    env['JARVIS_BOUNDED_TEST_SESSION'] = str(CFG['bounded_test_session'])",
    "    if CFG['cu_estimate_per_hour'] > 0:",
    "        env['JARVIS_CU_ESTIMATE_PER_HOUR'] = str(CFG['cu_estimate_per_hour'])",
    "    env['PYTHONUNBUFFERED'] = '1'",
    "    with open(LOG, 'wb') as lf:",
    "        p = subprocess.Popen([sys.executable, '-u', SCRIPT], env=env, stdin=subprocess.DEVNULL, stdout=lf, stderr=subprocess.STDOUT, start_new_session=True)",
    "    with open(READY, 'w', encoding='utf-8') as rf:",
    "        json.dump({'status': 'booting', 'pid': p.pid, 'updated_at': int(time.time())}, rf)",
    "    print('JARVIS_CLI_STARTED:' + str(p.pid))",
    "_jarvis_cli_boot()",
  ].join("\n");

  const pollScript = [
    "import json, os",
    "p = '/tmp/jarvis_colab_ready.json'",
    "d = {'status': 'booting'}",
    "if os.path.exists(p):",
    "    try:",
    "        with open(p, encoding='utf-8') as f:",
    "            d = json.load(f)",
    "    except Exception:",
    "        d = {'status': 'booting'}",
    "pid = d.get('pid')",
    "alive = None",
    "if isinstance(pid, int) and pid > 1:",
    "    try:",
    "        os.kill(pid, 0)",
    "        alive = True",
    "    except Exception:",
    "        alive = False",
    "d['alive'] = alive",
    "if alive is False and d.get('status') != 'ready':",
    "    for _lp in ('/tmp/jarvis_colab_boot.log', '/tmp/jarvis_colab.log'):",
    "        if os.path.exists(_lp):",
    "            try:",
    "                with open(_lp, encoding='utf-8', errors='replace') as lf:",
    "                    d['tail'] = lf.read()[-400:]",
    "                break",
    "            except Exception:",
    "                pass",
    "print('JARVIS_CLI_POLL:' + json.dumps(d))",
  ].join("\n");

  try {
    fs.writeFileSync(tmpBoot, bootScript, "utf8");
    fs.writeFileSync(tmpPoll, pollScript, "utf8");

    const bootExec = await runExecFile(found.cmd, [...found.prefixArgs, "exec", "-s", sessionName, "-f", tmpBoot], {
      timeoutMs: 90000,
    });
    if (!bootExec.ok) {
      return { ok: false, error: `Błąd startu serwera w Colab CLI: ${(bootExec.stderr || bootExec.stdout).slice(0, 320)}` };
    }

    const extractPrefixed = (out, prefix) => {
      for (const line of String(out || "").split(/\r?\n/).reverse()) {
        const i = line.indexOf(prefix);
        if (i >= 0) {
          try {
            return JSON.parse(line.slice(i + prefix.length).trim());
          } catch {
            /* continue */
          }
        }
      }
      return null;
    };

    let ready = extractPrefixed(bootExec.stdout, "JARVIS_CLI_READY:");
    let deadline = Date.now() + 480000;
    let lastAlive = true;
    let cliExtensions = 0;
    while (!ready) {
      if (Date.now() >= deadline) {
        if (lastAlive && cliExtensions < 2) {
          cliExtensions++;
          deadline = Date.now() + 180000;
        } else {
          break;
        }
      }
      await sleep(4500);
      const pr = await runExecFile(found.cmd, [...found.prefixArgs, "exec", "-s", sessionName, "-f", tmpPoll], {
        timeoutMs: 30000,
      });
      const stObj = extractPrefixed(pr.stdout, "JARVIS_CLI_POLL:");
      if (stObj && typeof stObj.alive === "boolean") {
        lastAlive = stObj.alive;
      }
      if (stObj && stObj.status === "ready" && (stObj.pairing_code || (stObj.url && stObj.token))) {
        ready = stObj;
        break;
      }
      if (stObj && stObj.status === "error") {
        return { ok: false, error: String(stObj.error || "Błąd serwera na Colabie.") };
      }
      if (stObj && stObj.alive === false && stObj.status !== "ready") {
        return {
          ok: false,
          error: `Proces serwera Colab CLI zatrzymał się przed otwarciem tunelu${stObj.tail ? `: ${String(stObj.tail).slice(-200)}` : "."}`,
        };
      }
    }

    if (!ready) {
      return { ok: false, error: "Upłynął czas uruchamiania modelu w Colab CLI — spróbuj ponownie lub przełącz na tryb MCP." };
    }

    return {
      ok: true,
      url: String(ready.url || ""),
      token: String(ready.token || ""),
      pairingCode: String(ready.pairing_code || ""),
      model: String(ready.model || ""),
      gpu: String(ready.gpu || gpu),
      sessionName,
    };
  } finally {
    try { fs.unlinkSync(tmpBoot); } catch { /* ignore */ }
    try { fs.unlinkSync(tmpPoll); } catch { /* ignore */ }
  }
}

const ANSI_CSI_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, "g");

function stripAnsiCodes(raw) {
  return String(raw || "").replace(ANSI_CSI_RE, "");
}

function redactColabSecrets(raw) {
  return stripAnsiCodes(raw)
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi, "Bearer [REDACTED]")
    .replace(/ya29\.[0-9A-Za-z._~+/-]{10,}/g, "ya29.[REDACTED]")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED:google]");
}

/**
 * Parsuje wyjście oficjalnego polecenia `colab usage` (`google-colab-cli`, GET /tun/m/ccu-info).
 * Obsługuje zarówno format tekstowy CLI (`Current balance: ... compute units`, `Usage rate: .../hr`,
 * `Active assignments: N`), jak i ewentualny JSON. Nigdy nie zmyśla wartości ani stawek GPU.
 */
function parseColabUsageOutput(rawStdout, rawStderr = "") {
  const cleanOut = redactColabSecrets(rawStdout).trim();
  const cleanErr = redactColabSecrets(rawStderr).trim();
  const combined = `${cleanOut}\n${cleanErr}`.trim();
  const authExpired = /not logged in|colab auth login|enter the authorization code|visit this url|no valid default credentials|not authenticated|unauthenticated|\bunauthorized\b|\b401\b|invalid_grant|token.*expired/i.test(
    combined,
  );
  if (authExpired) {
    return {
      ok: false,
      signedIn: false,
      authExpired: true,
      status: "UNKNOWN",
      balanceCu: null,
      burnRateCuPerHour: null,
      activeAssignments: null,
      error: "Google Colab CLI wymaga ponownego logowania (`colab auth login`).",
    };
  }

  // 1) Próba parsowania JSON (gdy future CLI / proxy zwróci JSON)
  if (cleanOut.startsWith("{") && cleanOut.endsWith("}")) {
    try {
      const j = JSON.parse(cleanOut);
      if (j && typeof j === "object" && !Array.isArray(j)) {
        const rawBal = j.balance ?? j.current_balance ?? j.currentBalance ?? j.paid_balance ?? j.compute_units ?? j.computeUnits;
        const balNum = typeof rawBal === "number" ? rawBal : Number(rawBal);
        if (Number.isFinite(balNum) && balNum >= 0) {
          const rawRate = j.usage_rate ?? j.usageRate ?? j.burn_rate ?? j.burnRate ?? j.usage_rate_cu_hr;
          const rateNum = rawRate === undefined || rawRate === null ? null : Number(rawRate);
          const rawAct = j.active_assignments ?? j.activeAssignments ?? j.active_runtimes ?? j.activeRuntimes;
          const actNum = rawAct === undefined || rawAct === null ? null : Number(rawAct);
          return {
            ok: true,
            signedIn: true,
            authExpired: false,
            status: "REAL",
            balanceCu: Math.round(balNum * 100) / 100,
            burnRateCuPerHour: rateNum !== null && Number.isFinite(rateNum) && rateNum >= 0 ? Math.round(rateNum * 100) / 100 : null,
            activeAssignments: actNum !== null && Number.isFinite(actNum) && actNum >= 0 ? Math.trunc(actNum) : null,
            error: "",
          };
        }
      }
    } catch {
      /* przejdź do parsera tekstowego CLI */
    }
  }

  // 2) Oficjalny tekstowy format `colab usage`
  const balMatch = cleanOut.match(
    /(?:current\s+balance|compute\s+units?\s+balance|balance|saldo)\s*:\s*([0-9]+(?:[.,][0-9]+)?)(?:\s*(?:compute\s+units?|cu\b))?/i,
  );
  if (!balMatch) {
    return {
      ok: false,
      signedIn: cleanOut.length > 0 && !/error|failed|exception/i.test(cleanErr),
      authExpired: false,
      status: "UNKNOWN",
      balanceCu: null,
      burnRateCuPerHour: null,
      activeAssignments: null,
      error: (cleanErr || cleanOut || "Nie udało się odczytać salda z `colab usage`.").slice(0, 260),
    };
  }

  const balanceCu = Number(balMatch[1].replace(",", "."));
  if (!Number.isFinite(balanceCu) || balanceCu < 0) {
    return {
      ok: false,
      signedIn: false,
      authExpired: false,
      status: "UNKNOWN",
      balanceCu: null,
      burnRateCuPerHour: null,
      activeAssignments: null,
      error: "Nieprawidłowa wartość salda Compute Units z CLI.",
    };
  }

  const rateMatch = cleanOut.match(
    /(?:usage\s+rate|burn\s+rate|zu[żz]ycie)\s*:\s*([0-9]+(?:[.,][0-9]+)?)\s*(?:(?:compute\s+units?|cu)\s*)?\/\s*h(?:r|our)?/i,
  );
  const assignMatch = cleanOut.match(
    /(?:active\s+assignments?|active\s+runtimes?|active\s+sessions?)\s*:\s*(\d+)/i,
  );

  const burnRateCuPerHour = rateMatch ? Number(rateMatch[1].replace(",", ".")) : null;
  const activeAssignments = assignMatch ? Number(assignMatch[1]) : null;

  return {
    ok: true,
    signedIn: true,
    authExpired: false,
    status: "REAL",
    balanceCu: Math.round(balanceCu * 100) / 100,
    burnRateCuPerHour: burnRateCuPerHour !== null && Number.isFinite(burnRateCuPerHour) && burnRateCuPerHour >= 0
      ? Math.round(burnRateCuPerHour * 100) / 100
      : null,
    activeAssignments: activeAssignments !== null && Number.isFinite(activeAssignments) && activeAssignments >= 0
      ? Math.trunc(activeAssignments)
      : null,
    error: "",
  };
}

/** Odczytuje prawdziwe saldo Compute Units z konta Google przez `colab usage` (`execFile`, bez powłoki). */
async function colabCliUsage(opts = {}) {
  const syncedAt = Date.now();
  const found = opts && opts.cliCommand && opts.cliCommand.cmd
    ? { cmd: String(opts.cliCommand.cmd), prefixArgs: Array.isArray(opts.cliCommand.prefixArgs) ? opts.cliCommand.prefixArgs.map(String) : [] }
    : await findColabCliCommand();

  if (!found) {
    return {
      ok: false,
      installed: false,
      signedIn: false,
      authExpired: false,
      status: "UNKNOWN",
      balanceCu: null,
      burnRateCuPerHour: null,
      activeAssignments: null,
      syncedAt,
      error: "Brak zainstalowanego Google Colab CLI (`colab`).",
    };
  }

  const res = await runExecFile(found.cmd, [...found.prefixArgs, "usage"], {
    timeoutMs: Number(opts.timeoutMs) || 15000,
    env: opts.env,
  });
  const parsed = parseColabUsageOutput(res.stdout, res.stderr || res.error);
  if (!res.ok && !parsed.ok) {
    return {
      ok: false,
      installed: true,
      signedIn: parsed.signedIn,
      authExpired: parsed.authExpired,
      status: "UNKNOWN",
      balanceCu: null,
      burnRateCuPerHour: null,
      activeAssignments: null,
      syncedAt,
      error: parsed.error || redactColabSecrets(res.stderr || res.error || "Błąd wykonania `colab usage`.").slice(0, 260),
    };
  }

  return {
    ok: parsed.ok,
    installed: true,
    signedIn: parsed.signedIn,
    authExpired: parsed.authExpired,
    status: parsed.ok ? "REAL" : "UNKNOWN",
    balanceCu: parsed.balanceCu,
    burnRateCuPerHour: parsed.burnRateCuPerHour,
    activeAssignments: parsed.activeAssignments,
    syncedAt,
    error: parsed.error,
  };
}

/** Pobiera listę aktywnych sesji z `colab sessions` (do ponownego użycia bez tworzenia duplikatów). */
async function colabCliListSessions(opts = {}) {
  const found = opts && opts.cliCommand && opts.cliCommand.cmd
    ? { cmd: String(opts.cliCommand.cmd), prefixArgs: Array.isArray(opts.cliCommand.prefixArgs) ? opts.cliCommand.prefixArgs.map(String) : [] }
    : await findColabCliCommand();
  if (!found) {
    return { ok: false, installed: false, sessions: [], error: "Brak zainstalowanego Google Colab CLI." };
  }
  const res = await runExecFile(found.cmd, [...found.prefixArgs, "sessions"], {
    timeoutMs: Number(opts.timeoutMs) || 12000,
    env: opts.env,
  });
  const cleanOut = redactColabSecrets(res.stdout).trim();
  const combined = `${cleanOut}\n${redactColabSecrets(res.stderr)}`;
  const authExpired = /not logged in|auth login|enter the authorization code|visit this url|no valid default credentials|not authenticated|unauthorized|\b401\b/i.test(combined);
  if (authExpired) {
    return { ok: false, installed: true, authExpired: true, sessions: [], error: "Sesja Google Colab CLI wygasła." };
  }
  const sessions = [];
  if (cleanOut.startsWith("[") || cleanOut.startsWith("{")) {
    try {
      const j = JSON.parse(cleanOut);
      const arr = Array.isArray(j) ? j : Array.isArray(j?.sessions) ? j.sessions : [];
      for (const item of arr) {
        if (item && typeof item === "object") {
          const id = String(item.name || item.session || item.id || "").trim();
          if (id) {
            sessions.push({
              id,
              gpu: item.gpu ? String(item.gpu) : undefined,
              status: item.status ? String(item.status) : "running",
            });
          }
        }
      }
      return { ok: true, installed: true, sessions };
    } catch {
      /* fallback tekstowy */
    }
  }
  for (const line of cleanOut.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || /^[-=\s]+$/.test(t) || /^(name|session|id)\b/i.test(t) || /no active/i.test(t)) continue;
    const cols = t.split(/\s{2,}|\t|\|/).map((x) => x.trim()).filter(Boolean);
    const id = cols[0] || "";
    if (!id) continue;
    const gpuHit = t.match(/\b(A100|L4|T4|H100|G4)\b/i);
    sessions.push({
      id,
      gpu: gpuHit ? gpuHit[1].toUpperCase() : undefined,
      status: /stop|term|dead/i.test(t) ? "stopped" : "running",
    });
  }
  return { ok: res.ok, installed: true, sessions, error: res.ok ? "" : redactColabSecrets(res.stderr || res.error).slice(0, 220) };
}

async function colabCliStop(sessionName) {
  const found = await findColabCliCommand();
  if (!found) return { ok: false, error: "google-colab-cli nie jest zainstalowany." };
  const s = sanitizeSessionName(sessionName);
  const r = await runExecFile(found.cmd, [...found.prefixArgs, "stop", "-s", s], { timeoutMs: 30000 });
  return { ok: r.ok, error: r.ok ? "" : redactColabSecrets(r.stderr || r.error).slice(0, 200) };
}

async function findTerminalEmulator() {
  const candidates = [
    { bin: "x-terminal-emulator", args: ["-e"] },
    { bin: "gnome-terminal", args: ["--"] },
    { bin: "konsole", args: ["-e"] },
    { bin: "xfce4-terminal", args: ["-x"] },
    { bin: "xterm", args: ["-e"] },
  ];
  for (const c of candidates) {
    const r = await runExecFile("which", [c.bin], { timeoutMs: 2000 });
    if (r.ok && String(r.stdout || "").trim()) {
      return { bin: String(r.stdout || c.bin).trim().split(/\s+/)[0], args: c.args };
    }
  }
  return null;
}

/**
 * Jednoklikowe logowanie Google dla Google Colab na Ubuntu Desktop bez ręcznego Client ID:
 * automatycznie instaluje `google-colab-cli` (jeśli brak), otwiera OAuth w przeglądarce
 * i odpytuje lokalny `token.json` aż użytkownik potwierdzi logowanie.
 */
async function colabCliLogin(opts = {}) {
  const readToken = typeof opts.readTokenFn === "function" ? opts.readTokenFn : readLocalGoogleColabToken;
  const existing = readToken();
  if (existing && existing.ok && existing.refreshToken && existing.clientId) {
    return { ok: true, alreadySignedIn: true, ...existing };
  }

  let found = opts && opts.cliCommand && opts.cliCommand.cmd
    ? { cmd: String(opts.cliCommand.cmd), prefixArgs: Array.isArray(opts.cliCommand.prefixArgs) ? opts.cliCommand.prefixArgs.map(String) : [] }
    : await findColabCliCommand();
  if (!found) {
    await colabCliInstall();
    found = await findColabCliCommand();
  }
  if (!found) {
    return { ok: false, error: "Nie udało się zainstalować google-colab-cli (wymagany Python/pip3 lub uv)." };
  }

  const hasDisplay = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  const term = hasDisplay && !opts.noTerminal ? await findTerminalEmulator() : null;

  const spawnOAuthStep = (cliArgs) => {
    const cmd = term ? term.bin : found.cmd;
    const fullArgs = term ? [...term.args, found.cmd, ...cliArgs] : cliArgs;
    const child = spawn(cmd, fullArgs, {
      detached: true,
      stdio: "ignore",
      env: opts.env || process.env,
    });
    child.unref();
    return child;
  };

  let exitedNonZeroEarly = false;
  let launched = false;
  try {
    const first = spawnOAuthStep([...found.prefixArgs, "auth", "login"]);
    launched = true;
    first.once("exit", (code) => {
      if (code && code !== 0) {
        exitedNonZeroEarly = true;
      }
    });
  } catch {
    try {
      spawnOAuthStep([...found.prefixArgs, "sessions"]);
      launched = true;
    } catch {
      launched = false;
    }
  }

  if (!launched) {
    return { ok: false, error: "Nie udało się uruchomić logowania Google Colab CLI." };
  }

  const timeoutMs = Math.max(400, Math.min(180000, Number(opts.timeoutMs) || 75000));
  const pollIntervalMs = Math.max(100, Math.min(5000, Number(opts.pollIntervalMs) || 1500));
  const deadline = Date.now() + timeoutMs;
  let fallbackSpawned = false;

  while (Date.now() < deadline) {
    await sleep(pollIntervalMs);
    const tok = readToken();
    if (tok && tok.ok && tok.refreshToken && tok.clientId) {
      return { ok: true, alreadySignedIn: false, ...tok };
    }
    if (exitedNonZeroEarly && !fallbackSpawned) {
      fallbackSpawned = true;
      try {
        spawnOAuthStep([...found.prefixArgs, "sessions"]);
      } catch {
        /* ignore */
      }
    }
  }

  return {
    ok: false,
    error: "Nie wykryto ukończenia logowania Google w oknie przeglądarki (limit czasu 75s). Dokończ logowanie w przeglądarce i spróbuj ponownie.",
  };
}

module.exports = {
  ALLOWED_MCP_URL,
  ALLOWED_OAUTH_TOKEN_URL,
  sanitizeGpu,
  resolveColabCliGpuOrder,
  sanitizeSessionName,
  stripAnsiCodes,
  redactColabSecrets,
  parseColabUsageOutput,
  readLocalGoogleColabToken,
  colabMcpCall,
  colabOAuthTokenExchange,
  colabCliStatus,
  colabCliUsage,
  colabCliListSessions,
  colabCliInstall,
  colabCliLogin,
  colabCliStart,
  colabCliStop,
};
