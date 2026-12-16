// Lokalny silnik dokumentów, mediów i profilu stacji roboczej dla Linux/Ubuntu (bez zależności npm, zero shell injection).
const { execFileSync } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { resolveSafeHomePath, resolveSafeHomeWriteTarget } = require("./linux-files.cjs");

const TEXT_EXT_RE = /\.(txt|md|markdown|csv|tsv|json|yaml|yml|log|xml|html|htm|ini|conf|sh|py|ts|tsx|js|jsx|sql)$/i;

const PY_READ_DOCX = [
  "import sys, zipfile, xml.etree.ElementTree as ET",
  "p = sys.argv[1]",
  "with zipfile.ZipFile(p) as z:",
  "    names = z.namelist()",
  "    if 'word/document.xml' not in names:",
  "        raise RuntimeError('Brak word/document.xml w pliku DOCX')",
  "    root = ET.fromstring(z.read('word/document.xml'))",
  "ns = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}",
  "lines = []",
  "for para in root.findall('.//w:p', ns):",
  "    texts = [t.text for t in para.findall('.//w:t', ns) if t.text]",
  "    if texts:",
  "        lines.append(''.join(texts))",
  "print('\\n'.join(lines))",
].join("\n");

const PY_READ_XLSX = [
  "import sys, json, zipfile, xml.etree.ElementTree as ET",
  "p = sys.argv[1]",
  "req_sheet = sys.argv[2] if len(sys.argv) > 2 else ''",
  "max_rows = int(sys.argv[3]) if len(sys.argv) > 3 else 120",
  "def col_idx(ref):",
  "    letters = ''.join(ch for ch in ref if ch.isalpha())",
  "    n = 0",
  "    for ch in letters.upper():",
  "        n = n * 26 + (ord(ch) - 64)",
  "    return max(0, n - 1)",
  "with zipfile.ZipFile(p) as z:",
  "    names = set(z.namelist())",
  "    shared = []",
  "    if 'xl/sharedStrings.xml' in names:",
  "        sr = ET.fromstring(z.read('xl/sharedStrings.xml'))",
  "        for si in sr:",
  "            parts = [el.text or '' for el in si.iter() if el.tag.endswith('}t') or el.tag == 't']",
  "            shared.append(''.join(parts))",
  "    wb_sheets = []",
  "    if 'xl/workbook.xml' in names:",
  "        wb = ET.fromstring(z.read('xl/workbook.xml'))",
  "        rels_map = {}",
  "        if 'xl/_rels/workbook.xml.rels' in names:",
  "            rr = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))",
  "            for rel in rr:",
  "                rid = rel.attrib.get('Id', '')",
  "                tgt = rel.attrib.get('Target', '').lstrip('/')",
  "                if tgt and not tgt.startswith('xl/'):",
  "                    tgt = 'xl/' + tgt",
  "                rels_map[rid] = tgt",
  "        for idx, sh in enumerate(wb.iter()):",
  "            if sh.tag.endswith('}sheet') or sh.tag == 'sheet':",
  "                name = sh.attrib.get('name', f'Arkusz{idx+1}')",
  "                rid = ''",
  "                for k, v in sh.attrib.items():",
  "                    if k.endswith('}id') or k == 'r:id':",
  "                        rid = v",
  "                tgt = rels_map.get(rid, f'xl/worksheets/sheet{idx+1}.xml')",
  "                wb_sheets.append({'name': name, 'path': tgt})",
  "    if not wb_sheets:",
  "        ws_files = sorted([n for n in names if n.startswith('xl/worksheets/sheet') and n.endswith('.xml')])",
  "        wb_sheets = [{'name': f'Arkusz{i+1}', 'path': n} for i, n in enumerate(ws_files)]",
  "    chosen = wb_sheets[0] if wb_sheets else None",
  "    if req_sheet:",
  "        for s in wb_sheets:",
  "            if s['name'].lower() == req_sheet.lower():",
  "                chosen = s",
  "                break",
  "    rows_out = []",
  "    if chosen and chosen['path'] in names:",
  "        ws = ET.fromstring(z.read(chosen['path']))",
  "        for row_el in ws.iter():",
  "            if not (row_el.tag.endswith('}row') or row_el.tag == 'row'):",
  "                continue",
  "            cells = {}",
  "            max_c = 0",
  "            for c in row_el:",
  "                if not (c.tag.endswith('}c') or c.tag == 'c'):",
  "                    continue",
  "                ref = c.attrib.get('r', '')",
  "                ci = col_idx(ref) if ref else len(cells)",
  "                max_c = max(max_c, ci)",
  "                ctype = c.attrib.get('t', '')",
  "                val = ''",
  "                for child in c:",
  "                    if child.tag.endswith('}v') or child.tag == 'v':",
  "                        raw_v = child.text or ''",
  "                        if ctype == 's':",
  "                            try:",
  "                                val = shared[int(raw_v)]",
  "                            except Exception:",
  "                                val = raw_v",
  "                        elif ctype == 'b':",
  "                            val = 'TRUE' if raw_v == '1' else 'FALSE'",
  "                        else:",
  "                            val = raw_v",
  "                    elif child.tag.endswith('}is') or child.tag == 'is':",
  "                        parts = [el.text or '' for el in child.iter() if el.tag.endswith('}t') or el.tag == 't']",
  "                        val = ''.join(parts)",
  "                cells[ci] = str(val).replace('\\n', ' ').strip()",
  "            row_arr = [cells.get(i, '') for i in range(max_c + 1)]",
  "            if any(x != '' for x in row_arr):",
  "                rows_out.append(row_arr)",
  "            if len(rows_out) >= max_rows:",
  "                break",
  "    print(json.dumps({'sheets': [s['name'] for s in wb_sheets], 'activeSheet': chosen['name'] if chosen else '', 'rows': rows_out}, ensure_ascii=False))",
].join("\n");

function findBin(name, runSync = execFileSync) {
  try {
    const out = String(
      runSync("which", [name], { timeout: 1200, encoding: "utf8", windowsHide: true }) || "",
    ).trim();
    return out.split(/\r?\n/)[0] || "";
  } catch {
    return "";
  }
}

function formatXlsxRowsMarkdown(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return "(Arkusz jest pusty)";
  const header = rows[0].map((c) => String(c || "").replace(/\|/g, "\\|"));
  const sep = header.map(() => "---");
  const lines = [`| ${header.join(" | ")} |`, `| ${sep.join(" | ")} |`];
  for (let i = 1; i < rows.length; i++) {
    const row = header.map((_, idx) => String(rows[i][idx] ?? "").replace(/\|/g, "\\|"));
    lines.push(`| ${row.join(" | ")} |`);
  }
  return lines.join("\n");
}

function readLocalDocument(params = {}, opts = {}) {
  const safe = resolveSafeHomePath(params.path, opts);
  if (!safe.ok) return safe;

  const fsImpl = opts.fsImpl || fs;
  const runSync = opts.execFileSync || execFileSync;
  const maxChars = Math.max(500, Math.min(60000, Number(params.maxChars || 16000)));
  const maxRows = Math.max(5, Math.min(500, Number(params.maxRows || 120)));

  let stat;
  try {
    stat = fsImpl.statSync(safe.realTarget);
  } catch (err) {
    return {
      ok: false,
      status: "FAILED",
      channel: "desktop-docs",
      error: err && err.message ? err.message : "Nie udało się odczytać metadanych pliku.",
    };
  }
  if (!stat.isFile()) {
    return { ok: false, status: "FAILED", channel: "desktop-docs", error: "Wskazana ścieżka nie jest plikiem." };
  }

  const ext = path.extname(safe.realTarget).toLowerCase();
  try {
    if (ext === ".pdf") {
      const text = String(
        runSync("pdftotext", ["-layout", safe.realTarget, "-"], {
          timeout: 15000,
          encoding: "utf8",
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true,
        }) || "",
      );
      const trimmed = text.trim();
      const truncated = trimmed.length > maxChars;
      return {
        ok: true,
        status: "SUCCESS",
        channel: "desktop-docs",
        verified: true,
        format: "pdf",
        path: safe.realTarget,
        relPath: safe.relPath,
        bytes: stat.size,
        totalChars: trimmed.length,
        truncated,
        content: truncated ? trimmed.slice(0, maxChars) : trimmed,
        detail: `Odczytano PDF ${safe.relPath} (${trimmed.length} znaków${truncated ? `, ucięto do ${maxChars}` : ""}).`,
      };
    }

    if (ext === ".docx") {
      const text = String(
        runSync("python3", ["-c", PY_READ_DOCX, safe.realTarget], {
          timeout: 12000,
          encoding: "utf8",
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true,
        }) || "",
      ).trim();
      const truncated = text.length > maxChars;
      return {
        ok: true,
        status: "SUCCESS",
        channel: "desktop-docs",
        verified: true,
        format: "docx",
        path: safe.realTarget,
        relPath: safe.relPath,
        bytes: stat.size,
        totalChars: text.length,
        truncated,
        content: truncated ? text.slice(0, maxChars) : text,
        detail: `Odczytano DOCX ${safe.relPath} (${text.length} znaków).`,
      };
    }

    if (ext === ".xlsx") {
      const sheetArg = String(params.sheet || "");
      const rawJson = String(
        runSync("python3", ["-c", PY_READ_XLSX, safe.realTarget, sheetArg, String(maxRows)], {
          timeout: 12000,
          encoding: "utf8",
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true,
        }) || "{}",
      );
      const parsed = JSON.parse(rawJson);
      const md = formatXlsxRowsMarkdown(parsed.rows || []);
      const truncated = md.length > maxChars;
      return {
        ok: true,
        status: "SUCCESS",
        channel: "desktop-docs",
        verified: true,
        format: "xlsx",
        path: safe.realTarget,
        relPath: safe.relPath,
        bytes: stat.size,
        sheets: parsed.sheets || [],
        activeSheet: parsed.activeSheet || "",
        rowCount: Array.isArray(parsed.rows) ? parsed.rows.length : 0,
        truncated,
        content: truncated ? md.slice(0, maxChars) : md,
        detail: `Odczytano arkusz „${parsed.activeSheet || "?"}” z ${safe.relPath} (${Array.isArray(parsed.rows) ? parsed.rows.length : 0} wierszy).`,
      };
    }

    if (TEXT_EXT_RE.test(ext) || ext === "") {
      const raw = fsImpl.readFileSync(safe.realTarget, "utf8");
      const truncated = raw.length > maxChars;
      return {
        ok: true,
        status: "SUCCESS",
        channel: "desktop-docs",
        verified: true,
        format: ext ? ext.slice(1) : "text",
        path: safe.realTarget,
        relPath: safe.relPath,
        bytes: stat.size,
        totalChars: raw.length,
        truncated,
        content: truncated ? raw.slice(0, maxChars) : raw,
        detail: `Odczytano plik tekstowy ${safe.relPath} (${raw.length} znaków).`,
      };
    }

    return {
      ok: false,
      status: "FAILED",
      channel: "desktop-docs",
      error: `Nieobsługiwany format dokumentu „${ext}”. Obsługiwane: .pdf, .docx, .xlsx, .csv, .txt, .md, .json.`,
    };
  } catch (err) {
    return {
      ok: false,
      status: "FAILED",
      channel: "desktop-docs",
      error: err && err.message ? err.message : "Nie udało się odczytać dokumentu.",
    };
  }
}

function convertLocalDocument(params = {}, opts = {}) {
  const fsImpl = opts.fsImpl || fs;
  const runSync = opts.execFileSync || execFileSync;
  const action = String(params.outputFormat || params.action || "pdf").trim().toLowerCase();

  try {
    if (action === "pdf_merge") {
      const list = Array.isArray(params.inputPaths) ? params.inputPaths : [];
      if (list.length < 2) {
        return { ok: false, status: "FAILED", channel: "desktop-docs", error: "Podaj co najmniej 2 pliki PDF w inputPaths." };
      }
      const safeInputs = [];
      for (const p of list) {
        const s = resolveSafeHomePath(p, opts);
        if (!s.ok) return s;
        safeInputs.push(s.realTarget);
      }
      const defaultOut = path.join(path.dirname(safeInputs[0]), `polaczone-${Date.now()}.pdf`);
      const outTarget = resolveSafeHomeWriteTarget(params.outputPath || defaultOut, opts);
      if (!outTarget.ok) return outTarget;
      const outParent = path.dirname(outTarget.realTarget);
      if (!fsImpl.existsSync(outParent)) fsImpl.mkdirSync(outParent, { recursive: true });

      runSync(
        "gs",
        ["-dBATCH", "-dNOPAUSE", "-q", "-sDEVICE=pdfwrite", `-sOutputFile=${outTarget.realTarget}`, ...safeInputs],
        { timeout: 30000, encoding: "utf8", windowsHide: true },
      );
      const exists = fsImpl.existsSync(outTarget.realTarget);
      const outSize = exists ? fsImpl.statSync(outTarget.realTarget).size : 0;
      return {
        ok: exists,
        status: exists ? "SUCCESS" : "FAILED",
        channel: "desktop-docs",
        verified: exists,
        action: "pdf_merge",
        outputPath: outTarget.realTarget,
        relPath: outTarget.relPath,
        bytes: outSize,
        detail: exists
          ? `Połączono ${safeInputs.length} pliki PDF → ${outTarget.relPath} (${Math.round(outSize / 1024)} KB).`
          : "Ghostscript nie utworzył pliku wynikowego.",
      };
    }

    const src = resolveSafeHomePath(params.inputPath || params.path, opts);
    if (!src.ok) return src;
    const outDirRaw = params.outputDir ? String(params.outputDir).trim() : path.dirname(src.realTarget);
    const safeOutDir = resolveSafeHomeWriteTarget(outDirRaw, opts);
    if (!safeOutDir.ok) return safeOutDir;
    if (!fsImpl.existsSync(safeOutDir.realTarget)) fsImpl.mkdirSync(safeOutDir.realTarget, { recursive: true });

    if (action === "pdf_compress") {
      const qualityRaw = String(params.pdfQuality || "ebook").toLowerCase();
      const preset = ["screen", "ebook", "printer", "prepress"].includes(qualityRaw) ? qualityRaw : "ebook";
      const base = path.basename(src.realTarget, path.extname(src.realTarget));
      const defaultOut = path.join(safeOutDir.realTarget, `${base}-compressed.pdf`);
      const outTarget = resolveSafeHomeWriteTarget(params.outputPath || defaultOut, opts);
      if (!outTarget.ok) return outTarget;
      const beforeBytes = fsImpl.statSync(src.realTarget).size;
      runSync(
        "gs",
        [
          "-sDEVICE=pdfwrite",
          "-dCompatibilityLevel=1.4",
          `-dPDFSETTINGS=/${preset}`,
          "-dNOPAUSE",
          "-dQUIET",
          "-dBATCH",
          `-sOutputFile=${outTarget.realTarget}`,
          src.realTarget,
        ],
        { timeout: 35000, encoding: "utf8", windowsHide: true },
      );
      const exists = fsImpl.existsSync(outTarget.realTarget);
      const afterBytes = exists ? fsImpl.statSync(outTarget.realTarget).size : 0;
      return {
        ok: exists,
        status: exists ? "SUCCESS" : "FAILED",
        channel: "desktop-docs",
        verified: exists,
        action: "pdf_compress",
        outputPath: outTarget.realTarget,
        relPath: outTarget.relPath,
        beforeBytes,
        afterBytes,
        detail: exists
          ? `Skompresowano PDF (${Math.round(beforeBytes / 1024)} KB → ${Math.round(afterBytes / 1024)} KB): ${outTarget.relPath}`
          : "Nie udało się skompresować PDF.",
      };
    }

    // Domyślna konwersja biurowa przez LibreOffice headless (docx/xlsx/pptx/odt/ods/rtf/txt → pdf)
    const targetFmt = ["pdf", "docx", "xlsx", "txt", "html"].includes(action) ? action : "pdf";
    const loProfile = `file://${path.join(os.tmpdir(), "lo-jarvis-headless")}`;
    runSync(
      "libreoffice",
      [
        "--headless",
        "--nologo",
        "--nodefault",
        "--nofirststartwizard",
        `-env:UserInstallation=${loProfile}`,
        "--convert-to",
        targetFmt,
        "--outdir",
        safeOutDir.realTarget,
        src.realTarget,
      ],
      { timeout: 45000, encoding: "utf8", windowsHide: true },
    );
    const expectedOut = path.join(
      safeOutDir.realTarget,
      `${path.basename(src.realTarget, path.extname(src.realTarget))}.${targetFmt}`,
    );
    const exists = fsImpl.existsSync(expectedOut);
    const outBytes = exists ? fsImpl.statSync(expectedOut).size : 0;
    return {
      ok: exists,
      status: exists ? "SUCCESS" : "FAILED",
      channel: "desktop-docs",
      verified: exists,
      action: `convert_${targetFmt}`,
      outputPath: expectedOut,
      bytes: outBytes,
      detail: exists
        ? `Przekonwertowano ${src.relPath} → ${path.basename(expectedOut)} (${Math.round(outBytes / 1024)} KB).`
        : "LibreOffice nie utworzył pliku wynikowego.",
    };
  } catch (err) {
    return {
      ok: false,
      status: "FAILED",
      channel: "desktop-docs",
      error: err && err.message ? err.message : "Konwersja dokumentu nie powiodła się.",
    };
  }
}

function convertLocalMedia(params = {}, opts = {}) {
  const fsImpl = opts.fsImpl || fs;
  const runSync = opts.execFileSync || execFileSync;
  const src = resolveSafeHomePath(params.inputPath || params.path, opts);
  if (!src.ok) return src;

  const action = String(params.action || "resize").trim().toLowerCase();
  const extIn = path.extname(src.realTarget);
  const base = path.basename(src.realTarget, extIn);
  const dir = path.dirname(src.realTarget);

  try {
    if (action === "resize" || action === "compress" || action === "convert_image") {
      const targetExt = params.format ? `.${String(params.format).replace(/^\./, "").toLowerCase()}` : extIn || ".jpg";
      const defaultOut = path.join(dir, `${base}-${action}${targetExt}`);
      const outTarget = resolveSafeHomeWriteTarget(params.outputPath || defaultOut, opts);
      if (!outTarget.ok) return outTarget;
      const outParent = path.dirname(outTarget.realTarget);
      if (!fsImpl.existsSync(outParent)) fsImpl.mkdirSync(outParent, { recursive: true });

      const args = [src.realTarget, "-auto-orient"];
      const width = Number(params.width || 0);
      if (Number.isFinite(width) && width > 0 && width <= 10000) {
        args.push("-resize", `${Math.round(width)}x>`);
      }
      const quality = Number(params.quality || (action === "compress" ? 82 : 90));
      if (Number.isFinite(quality) && quality >= 10 && quality <= 100) {
        args.push("-quality", String(Math.round(quality)));
      }
      args.push("-strip", outTarget.realTarget);

      runSync("convert", args, { timeout: 25000, encoding: "utf8", windowsHide: true });
      const exists = fsImpl.existsSync(outTarget.realTarget);
      const outBytes = exists ? fsImpl.statSync(outTarget.realTarget).size : 0;
      return {
        ok: exists,
        status: exists ? "SUCCESS" : "FAILED",
        channel: "desktop-media",
        verified: exists,
        action,
        outputPath: outTarget.realTarget,
        relPath: outTarget.relPath,
        bytes: outBytes,
        detail: exists
          ? `Przetworzono obraz ${src.relPath} → ${outTarget.relPath} (${Math.round(outBytes / 1024)} KB).`
          : "ImageMagick nie utworzył pliku wynikowego.",
      };
    }

    if (action === "extract_audio" || action === "trim" || action === "convert_media") {
      const fmt = params.format
        ? String(params.format).replace(/^\./, "").toLowerCase()
        : action === "extract_audio"
          ? "mp3"
          : extIn.replace(/^\./, "") || "mp4";
      const defaultOut = path.join(dir, `${base}-${action}.${fmt}`);
      const outTarget = resolveSafeHomeWriteTarget(params.outputPath || defaultOut, opts);
      if (!outTarget.ok) return outTarget;
      const outParent = path.dirname(outTarget.realTarget);
      if (!fsImpl.existsSync(outParent)) fsImpl.mkdirSync(outParent, { recursive: true });

      const args = ["-y", "-i", src.realTarget];
      if (params.startSec != null && Number.isFinite(Number(params.startSec)) && Number(params.startSec) >= 0) {
        args.push("-ss", String(Number(params.startSec)));
      }
      if (params.durationSec != null && Number.isFinite(Number(params.durationSec)) && Number(params.durationSec) > 0) {
        args.push("-t", String(Number(params.durationSec)));
      }
      if (action === "extract_audio") {
        args.push("-vn");
      }
      args.push(outTarget.realTarget);

      runSync("ffmpeg", args, { timeout: 60000, encoding: "utf8", windowsHide: true });
      const exists = fsImpl.existsSync(outTarget.realTarget);
      const outBytes = exists ? fsImpl.statSync(outTarget.realTarget).size : 0;
      return {
        ok: exists,
        status: exists ? "SUCCESS" : "FAILED",
        channel: "desktop-media",
        verified: exists,
        action,
        outputPath: outTarget.realTarget,
        relPath: outTarget.relPath,
        bytes: outBytes,
        detail: exists
          ? `Przetworzono multimedia ${src.relPath} → ${outTarget.relPath} (${Math.round(outBytes / 1024)} KB).`
          : "FFmpeg nie utworzył pliku wynikowego.",
      };
    }

    return {
      ok: false,
      status: "FAILED",
      channel: "desktop-media",
      error: `Nieznana akcja multimedialna „${action}”. Dostępne: resize, compress, convert_image, extract_audio, trim, convert_media.`,
    };
  } catch (err) {
    return {
      ok: false,
      status: "FAILED",
      channel: "desktop-media",
      error: err && err.message ? err.message : "Przetwarzanie multimediów nie powiodło się.",
    };
  }
}

function queryLocalOllamaModels(timeoutMs = 1000) {
  return new Promise((resolve) => {
    const req = http.get("http://127.0.0.1:11434/api/tags", { timeout: timeoutMs }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        if (body.length < 256_000) body += chunk;
      });
      res.on("end", () => {
        try {
          const parsed = JSON.parse(body);
          const models = Array.isArray(parsed.models) ? parsed.models.map((m) => String(m.name || m.model || "")).filter(Boolean) : [];
          resolve({ running: true, models });
        } catch {
          resolve({ running: true, models: [] });
        }
      });
    });
    req.on("error", () => resolve({ running: false, models: [] }));
    req.on("timeout", () => {
      try { req.destroy(); } catch {}
      resolve({ running: false, models: [] });
    });
  });
}

async function getWorkstationProfile(opts = {}) {
  const runSync = opts.execFileSync || execFileSync;
  const cpus = os.cpus();
  const cpuModel = (cpus && cpus[0] && cpus[0].model) || "CPU Linux";
  const ramTotalGb = Math.round((os.totalmem() / (1024 * 1024 * 1024)) * 10) / 10;
  const ramFreeGb = Math.round((os.freemem() / (1024 * 1024 * 1024)) * 10) / 10;

  const toolNames = [
    "pdftotext",
    "libreoffice",
    "ffmpeg",
    "convert",
    "gs",
    "tesseract",
    "sqlite3",
    "python3",
    "ollama",
    "firefox",
    "xdotool",
    "wmctrl",
  ];
  const tools = {};
  for (const name of toolNames) {
    tools[name] = Boolean(findBin(name, runSync));
  }

  let diskFree = "";
  try {
    diskFree = String(
      runSync("df", ["-h", os.homedir()], { timeout: 1000, encoding: "utf8", windowsHide: true }) || "",
    ).trim();
  } catch {
    diskFree = "";
  }

  const ollama = opts.ollamaInfo || (await queryLocalOllamaModels(1000));

  return {
    ok: true,
    channel: "workstation-profile",
    platform: process.platform,
    arch: process.arch,
    hostname: os.hostname(),
    cpuModel,
    cpuCores: cpus.length,
    ramTotalGb,
    ramFreeGb,
    tools,
    ollama,
    diskSummary: diskFree.split(/\r?\n/)[1] || "",
    recommendedOllamaModels: [
      { id: "qwen2.5:3b", ramGb: 2.6, role: "Najlepszy lekki model PL/narzędzia/kod pod 8 GB RAM CPU-only" },
      { id: "llama3.2:3b", ramGb: 2.4, role: "Szybka konwersacja i podsumowania offline (0 zł)" },
      { id: "nomic-embed-text", ramGb: 0.4, role: "Lokalne wektory/pamięć semantyczna RAG offline" },
    ],
  };
}

module.exports = {
  readLocalDocument,
  convertLocalDocument,
  convertLocalMedia,
  getWorkstationProfile,
};
