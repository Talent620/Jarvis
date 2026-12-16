import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
import { isClassified, riskOf } from "../src/lib/permissions";
import { LIVE_VOICE_CORE_TOOLS, LIVE_VOICE_DESKTOP_TOOLS } from "../src/lib/liveVoice";
import { matchedGroups, selectToolsForIntent } from "../src/lib/toolSelector";
import { toolDefs } from "../src/lib/tools";
import { buildWorkstationKnowledgeBlock, WORKSTATION_ANTI_REFUSAL_RULE } from "../src/lib/workstationKnowledge";

const req = createRequire(import.meta.url);
const {
  readLocalDocument,
  convertLocalDocument,
  convertLocalMedia,
  getWorkstationProfile,
} = req("../electron/linux-docs.cjs") as typeof import("../electron/linux-docs.cjs");

describe("Lokalne skille dokumentów/mediów i wiedza o stacji roboczej", () => {
  const testDir = path.join(os.homedir(), ".cache", `jarvis-test-docs-${process.pid}`);
  const xlsxPath = path.join(testDir, "budzet.xlsx");
  const docxPath = path.join(testDir, "raport.docx");
  const imgPath = path.join(testDir, "sample.png");

  beforeAll(() => {
    fs.mkdirSync(testDir, { recursive: true });
    // Utwórz prawdziwy plik XLSX przez stdlib Pythona
    execFileSync("python3", [
      "-c",
      [
        "import sys, zipfile",
        "p = sys.argv[1]",
        "with zipfile.ZipFile(p, 'w') as z:",
        "    z.writestr('[Content_Types].xml', '<?xml version=\"1.0\" encoding=\"UTF-8\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/><Override PartName=\"/xl/sharedStrings.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml\"/></Types>')",
        "    z.writestr('_rels/.rels', '<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>')",
        "    z.writestr('xl/workbook.xml', '<?xml version=\"1.0\" encoding=\"UTF-8\"?><workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"Sprzedaz\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>')",
        "    z.writestr('xl/_rels/workbook.xml.rels', '<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet1.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings\" Target=\"sharedStrings.xml\"/></Relationships>')",
        "    z.writestr('xl/sharedStrings.xml', '<?xml version=\"1.0\" encoding=\"UTF-8\"?><sst xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" count=\"2\" uniqueCount=\"2\"><si><t>Produkt</t></si><si><t>ImPULS KSeF</t></si></sst>')",
        "    z.writestr('xl/worksheets/sheet1.xml', '<?xml version=\"1.0\" encoding=\"UTF-8\"?><worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData><row r=\"1\"><c r=\"A1\" t=\"s\"><v>0</v></c><c r=\"B1\"><v>100</v></c></row><row r=\"2\"><c r=\"A2\" t=\"s\"><v>1</v></c><c r=\"B2\"><v>1490</v></c></row></sheetData></worksheet>')",
      ].join("\n"),
      xlsxPath,
    ]);

    // Utwórz prawdziwy plik DOCX przez stdlib Pythona
    execFileSync("python3", [
      "-c",
      [
        "import sys, zipfile",
        "p = sys.argv[1]",
        "with zipfile.ZipFile(p, 'w') as z:",
        "    z.writestr('[Content_Types].xml', '<?xml version=\"1.0\" encoding=\"UTF-8\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>')",
        "    z.writestr('_rels/.rels', '<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>')",
        "    z.writestr('word/document.xml', '<?xml version=\"1.0\" encoding=\"UTF-8\"?><w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body><w:p><w:r><w:t>Raport testowy ImPULS Akademia</w:t></w:r></w:p></w:body></w:document>')",
      ].join("\n"),
      docxPath,
    ]);

    // Utwórz obraz testowy PNG (ImageMagick)
    execFileSync("convert", ["-size", "200x100", "xc:navy", imgPath]);
  });

  afterAll(() => {
    try {
      fs.rmSync(testDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  it("odczytuje prawdziwe pliki XLSX i DOCX w granicach $HOME", () => {
    const xRes = readLocalDocument({ path: xlsxPath });
    expect(xRes.ok).toBe(true);
    expect(xRes.format).toBe("xlsx");
    expect(xRes.sheets).toContain("Sprzedaz");
    expect(xRes.content).toContain("ImPULS KSeF");
    expect(xRes.content).toContain("1490");

    const dRes = readLocalDocument({ path: docxPath });
    expect(dRes.ok).toBe(true);
    expect(dRes.format).toBe("docx");
    expect(dRes.content).toContain("Raport testowy ImPULS Akademia");
  });

  it("konwertuje DOCX → PDF przez LibreOffice i odczytuje wygenerowany PDF przez pdftotext", () => {
    const conv = convertLocalDocument({ inputPath: docxPath, outputFormat: "pdf", outputDir: testDir });
    expect(conv.ok).toBe(true);
    expect(conv.outputPath).toBe(path.join(testDir, "raport.pdf"));
    expect(fs.existsSync(conv.outputPath!)).toBe(true);

    const pdfRead = readLocalDocument({ path: conv.outputPath! });
    expect(pdfRead.ok).toBe(true);
    expect(pdfRead.format).toBe("pdf");
    expect(pdfRead.content).toContain("Raport testowy ImPULS Akademia");
  });

  it("przetwarza obrazy przez ImageMagick i zwraca realny profil stacji roboczej", async () => {
    const mRes = convertLocalMedia({
      inputPath: imgPath,
      action: "resize",
      width: 100,
      format: "jpg",
      outputPath: path.join(testDir, "thumb.jpg"),
    });
    expect(mRes.ok).toBe(true);
    expect(fs.existsSync(mRes.outputPath!)).toBe(true);

    const prof = await getWorkstationProfile();
    expect(prof.ok).toBe(true);
    expect(prof.tools.pdftotext).toBe(true);
    expect(prof.tools.libreoffice).toBe(true);
    expect(prof.tools.ffmpeg).toBe(true);
    expect(prof.tools.convert).toBe(true);
    expect(prof.tools.gs).toBe(true);
    expect(prof.ramTotalGb).toBeGreaterThan(2);
  });

  it("blokuje próby odczytu spoza $HOME oraz wrażliwych ścieżek (.ssh)", () => {
    const etcRes = readLocalDocument({ path: "/etc/passwd" });
    expect(etcRes.ok).toBe(false);

    const sshRes = readLocalDocument({ path: "~/.ssh/id_rsa" });
    expect(sshRes.ok).toBe(false);
  });

  it("nowe narzędzia są poprawnie sklasyfikowane w permissions, toolSelector, LiveVoice i wiedzy PC", () => {
    const newTools = ["desktop_doc_read", "desktop_doc_convert", "desktop_media_convert", "workstation_profile"];
    for (const name of newTools) {
      expect(isClassified(name)).toBe(true);
      expect(["read", "write"]).toContain(riskOf(name));
      expect(LIVE_VOICE_DESKTOP_TOOLS.has(name)).toBe(true);
      expect(LIVE_VOICE_CORE_TOOLS.has(name)).toBe(false);
    }
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("desktop_power")).toBe(false);

    expect(matchedGroups("Odczytaj arkusz xlsx i przekonwertuj dokument do pdf")).toContain("desktop");
    const picked = selectToolsForIntent("Odczytaj dokument PDF i sprawdź możliwości pc", toolDefs).map((d) => d.name);
    expect(picked).toContain("desktop_doc_read");
    expect(picked).toContain("workstation_profile");

    const fullKnowledge = buildWorkstationKnowledgeBlock({ compact: false });
    expect(fullKnowledge).toContain("Dell OptiPlex 7010");
    expect(fullKnowledge).toContain("desktop_doc_read");
    expect(fullKnowledge).toContain(WORKSTATION_ANTI_REFUSAL_RULE);
  });
});
