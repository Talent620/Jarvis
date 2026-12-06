/**
 * JARVIS Google Drive Knowledge Base — prywatna baza wiedzy użytkownika z Dysku Google.
 *
 * Pozwala JARVIS-owi przeglądać, wyszukiwać i czytać dokumenty użytkownika (Google Docs,
 * Google Sheets, Google Slides, TXT, Markdown, JSON, CSV — domyślnie preferując folder
 * `JARVIS_Wiedza` lub `JARVIS`) oraz utrzymywać lokalny cache RAG dla czatu i Live Voice.
 *
 * Bezpieczeństwo & kompatybilność:
 * - 100% ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 * - Odczyt wyłącznie przez istniejące połączenie Google OAuth (drive.readonly); zero sekretów w repo.
 */
import { resolveColabAccessToken } from "./colabAutoLauncher";

export const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
export const DRIVE_KNOWLEDGE_CACHE_KEY = "jarvis.drive.knowledge.v1";

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
}

export interface DriveListResult {
  ok: boolean;
  files: DriveFileMeta[];
  folderName?: string;
  scopeMissing?: boolean;
  message: string;
}

export interface DriveReadResult {
  ok: boolean;
  file?: DriveFileMeta;
  content?: string;
  truncated?: boolean;
  scopeMissing?: boolean;
  message: string;
}

export interface DriveCachedDoc {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  excerpt: string;
}

export interface DriveKnowledgeCache {
  updatedAt: number;
  folderName: string;
  docs: DriveCachedDoc[];
}

export interface DriveSyncResult {
  ok: boolean;
  count: number;
  folderName: string;
  scopeMissing?: boolean;
  message: string;
}

const MAX_READ_CHARS = 24_000;
const MAX_CACHED_DOCS = 12;
const MAX_CACHED_EXCERPT = 3000;
const DRIVE_TIMEOUT_MS = 15_000;

export function isDriveScopeMissing(status: number, bodyText: string): boolean {
  const txt = String(bodyText || "");
  if (status === 401) return true;
  if (status === 403 && /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient authentication scopes|drive\.googleapis\.com/i.test(txt)) {
    return true;
  }
  return false;
}

function normalizeText(s: string): string {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/[^a-z0-9 ]/g, " ");
}

function escapeDriveQueryLiteral(raw: string): string {
  return String(raw || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function driveFetch(
  url: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; text: string; data: Record<string, unknown> }> {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), DRIVE_TIMEOUT_MS) : null;
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      data = {};
    }
    return { ok: res.ok, status: res.status, text, data };
  } catch (e) {
    return { ok: false, status: 0, text: e instanceof Error ? e.message : String(e), data: {} };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function findKnowledgeFolder(
  accessToken: string,
  preferredFolder: string | undefined,
  fetchImpl: typeof fetch,
): Promise<{ id: string; name: string } | null> {
  const names = preferredFolder?.trim()
    ? [preferredFolder.trim()]
    : ["JARVIS_Wiedza", "JARVIS"];
  for (const name of names) {
    const q = `mimeType = 'application/vnd.google-apps.folder' and name = '${escapeDriveQueryLiteral(name)}' and trashed = false`;
    const u = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent("files(id,name)")}&pageSize=5`;
    const r = await driveFetch(u, accessToken, fetchImpl);
    if (!r.ok) {
      if (isDriveScopeMissing(r.status, r.text)) {
        throw Object.assign(new Error("DRIVE_SCOPE_MISSING"), { scopeMissing: true });
      }
      continue;
    }
    const files = Array.isArray(r.data.files) ? (r.data.files as Array<Record<string, unknown>>) : [];
    const hit = files[0];
    if (hit && typeof hit.id === "string") {
      return { id: hit.id, name: String(hit.name || name) };
    }
  }
  return null;
}

function isReadableFileMime(mimeType: string, name: string): boolean {
  const m = (mimeType || "").toLowerCase();
  const n = (name || "").toLowerCase();
  if (
    m === "application/vnd.google-apps.document" ||
    m === "application/vnd.google-apps.spreadsheet" ||
    m === "application/vnd.google-apps.presentation" ||
    m.startsWith("text/") ||
    m === "application/json"
  ) {
    return true;
  }
  return /\.(txt|md|markdown|json|csv|yaml|yml|log)$/i.test(n);
}

/**
 * Listuj pliki / notatki z Dysku Google (opcjonalnie z filtrem `query` lub `folderName`).
 */
export async function driveListFiles(opts: {
  query?: string;
  folderName?: string;
  pageSize?: number;
  fetchImpl?: typeof fetch;
} = {}): Promise<DriveListResult> {
  const doFetch = opts.fetchImpl || fetch;
  let accessToken = "";
  try {
    accessToken = (await resolveColabAccessToken()).accessToken;
  } catch (e) {
    return {
      ok: false,
      files: [],
      message: e instanceof Error ? e.message : "Połącz konto Google w Ustawieniach → Integracje.",
    };
  }

  let folder: { id: string; name: string } | null = null;
  if (opts.folderName || !opts.query) {
    try {
      folder = await findKnowledgeFolder(accessToken, opts.folderName, doFetch);
    } catch (e) {
      if ((e as { scopeMissing?: boolean })?.scopeMissing) {
        return {
          ok: false,
          files: [],
          scopeMissing: true,
          message: "Obecny token Google nie ma zgody na Dysk Google (drive.readonly). Kliknij „Połącz / Odśwież zgodę Dysku” w Ustawieniach → Integracje.",
        };
      }
    }
  }

  const parts: string[] = ["trashed = false", "mimeType != 'application/vnd.google-apps.folder'"];
  if (folder?.id) parts.push(`'${escapeDriveQueryLiteral(folder.id)}' in parents`);
  const qRaw = String(opts.query || "").trim();
  if (qRaw) {
    const esc = escapeDriveQueryLiteral(qRaw);
    parts.push(`(name contains '${esc}' or fullText contains '${esc}')`);
  }
  const pageSize = Math.max(1, Math.min(30, Number(opts.pageSize) || 15));
  const fields = "files(id,name,mimeType,modifiedTime,size)";
  const url =
    `${DRIVE_API_BASE}/files?q=${encodeURIComponent(parts.join(" and "))}` +
    `&orderBy=modifiedTime%20desc&pageSize=${pageSize}&fields=${encodeURIComponent(fields)}`;

  const res = await driveFetch(url, accessToken, doFetch);
  if (!res.ok) {
    if (isDriveScopeMissing(res.status, res.text)) {
      return {
        ok: false,
        files: [],
        scopeMissing: true,
        message: "Token Google wymaga nowej zgody do odczytu Dysku Google (drive.readonly). Kliknij „Połącz / Odśwież zgodę Dysku” w Ustawieniach.",
      };
    }
    return { ok: false, files: [], message: `Błąd Dysku Google (HTTP ${res.status}): ${res.text.slice(0, 180)}` };
  }

  const rawFiles = Array.isArray(res.data.files) ? (res.data.files as Array<Record<string, unknown>>) : [];
  const files: DriveFileMeta[] = rawFiles
    .filter((f) => typeof f?.id === "string" && typeof f?.name === "string")
    .map((f) => ({
      id: String(f.id),
      name: String(f.name),
      mimeType: String(f.mimeType || "application/octet-stream"),
      modifiedTime: typeof f.modifiedTime === "string" ? f.modifiedTime : undefined,
      size: typeof f.size === "string" ? f.size : undefined,
    }));

  return {
    ok: true,
    files,
    folderName: folder?.name,
    message: files.length
      ? `Znaleziono ${files.length} plików${folder ? ` w folderze „${folder.name}”` : " na Dysku Google"}.`
      : `Brak plików${folder ? ` w folderze „${folder.name}”` : ""} pasujących do zapytania.`,
  };
}

/**
 * Odczytaj pełną treść dokumentu z Dysku Google (Docs, Sheets, Slides, TXT, MD, JSON, CSV).
 */
export async function driveReadFile(
  fileIdOrName: string,
  opts: { mimeType?: string; maxChars?: number; fetchImpl?: typeof fetch } = {},
): Promise<DriveReadResult> {
  const target = String(fileIdOrName || "").trim();
  if (!target) {
    return { ok: false, message: "Podaj ID pliku lub nazwę dokumentu na Dysku Google." };
  }
  const doFetch = opts.fetchImpl || fetch;
  let accessToken = "";
  try {
    accessToken = (await resolveColabAccessToken()).accessToken;
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message : "Połącz konto Google w Ustawieniach → Integracje.",
    };
  }

  let fileMeta: DriveFileMeta | undefined;
  const looksLikeId = /^[A-Za-z0-9_-]{18,}$/.test(target);
  if (looksLikeId) {
    const metaUrl = `${DRIVE_API_BASE}/files/${encodeURIComponent(target)}?fields=${encodeURIComponent("id,name,mimeType,modifiedTime,size")}`;
    const mr = await driveFetch(metaUrl, accessToken, doFetch);
    if (!mr.ok) {
      if (isDriveScopeMissing(mr.status, mr.text)) {
        return {
          ok: false,
          scopeMissing: true,
          message: "Brak zgody na odczyt Dysku Google (drive.readonly). Odśwież zgodę Google w Ustawieniach.",
        };
      }
      if (mr.status !== 404) {
        return { ok: false, message: `Nie udało się pobrać metadanych pliku (HTTP ${mr.status}).` };
      }
    } else if (typeof mr.data.id === "string") {
      fileMeta = {
        id: String(mr.data.id),
        name: String(mr.data.name || target),
        mimeType: String(mr.data.mimeType || opts.mimeType || "text/plain"),
        modifiedTime: typeof mr.data.modifiedTime === "string" ? mr.data.modifiedTime : undefined,
        size: typeof mr.data.size === "string" ? mr.data.size : undefined,
      };
    }
  }

  if (!fileMeta) {
    const listed = await driveListFiles({ query: target, pageSize: 5, fetchImpl: doFetch });
    if (!listed.ok) {
      return { ok: false, scopeMissing: listed.scopeMissing, message: listed.message };
    }
    fileMeta = listed.files[0];
    if (!fileMeta) {
      return { ok: false, message: `Nie znaleziono na Dysku Google pliku „${target}”.` };
    }
  }

  const mime = (fileMeta.mimeType || "").toLowerCase();
  if (!isReadableFileMime(mime, fileMeta.name)) {
    return {
      ok: false,
      file: fileMeta,
      message: `Plik „${fileMeta.name}” (${fileMeta.mimeType}) ma format binarny — obsługuję Dokumenty Google, Arkusze, Prezentacje, TXT, Markdown, JSON i CSV.`,
    };
  }

  let contentUrl = "";
  if (mime === "application/vnd.google-apps.document" || mime === "application/vnd.google-apps.presentation") {
    contentUrl = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileMeta.id)}/export?mimeType=text%2Fplain`;
  } else if (mime === "application/vnd.google-apps.spreadsheet") {
    contentUrl = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileMeta.id)}/export?mimeType=text%2Fcsv`;
  } else {
    contentUrl = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileMeta.id)}?alt=media`;
  }

  const r = await driveFetch(contentUrl, accessToken, doFetch);
  if (!r.ok) {
    if (isDriveScopeMissing(r.status, r.text)) {
      return {
        ok: false,
        file: fileMeta,
        scopeMissing: true,
        message: "Brak zgody na odczyt Dysku Google (drive.readonly). Odśwież zgodę Google w Ustawieniach.",
      };
    }
    return { ok: false, file: fileMeta, message: `Błąd odczytu pliku „${fileMeta.name}” (HTTP ${r.status}).` };
  }

  const cap = Math.max(500, Math.min(MAX_READ_CHARS, opts.maxChars || MAX_READ_CHARS));
  const rawContent = (r.text || "").trim();
  const truncated = rawContent.length > cap;
  const content = truncated ? rawContent.slice(0, cap) + "\n…[przycięto treść dokumentu]" : rawContent;

  return {
    ok: true,
    file: fileMeta,
    content,
    truncated,
    message: `Odczytano „${fileMeta.name}” (${content.length} zn.).`,
  };
}

export function loadDriveKnowledgeCache(): DriveKnowledgeCache {
  try {
    if (typeof localStorage === "undefined") return { updatedAt: 0, folderName: "", docs: [] };
    const raw = localStorage.getItem(DRIVE_KNOWLEDGE_CACHE_KEY);
    if (!raw) return { updatedAt: 0, folderName: "", docs: [] };
    const parsed = JSON.parse(raw) as Partial<DriveKnowledgeCache>;
    return {
      updatedAt: Number(parsed.updatedAt || 0),
      folderName: String(parsed.folderName || ""),
      docs: Array.isArray(parsed.docs) ? parsed.docs : [],
    };
  } catch {
    return { updatedAt: 0, folderName: "", docs: [] };
  }
}

function saveDriveKnowledgeCache(cache: DriveKnowledgeCache): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(DRIVE_KNOWLEDGE_CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* ignore quota */
  }
}

export function clearDriveKnowledgeCache(): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(DRIVE_KNOWLEDGE_CACHE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Zsynchronizuj najważniejsze dokumenty z folderu `JARVIS_Wiedza` / `JARVIS` (lub ostatnich plików na Dysku)
 * do lokalnej pamięci podręcznej RAG, żeby JARVIS znał je w czacie i w rozmowie na żywo w < 1 ms.
 */
export async function syncDriveKnowledgeCache(opts: {
  folderName?: string;
  maxFiles?: number;
  fetchImpl?: typeof fetch;
} = {}): Promise<DriveSyncResult> {
  const maxFiles = Math.max(1, Math.min(MAX_CACHED_DOCS, Number(opts.maxFiles) || MAX_CACHED_DOCS));
  const listed = await driveListFiles({
    folderName: opts.folderName,
    pageSize: Math.max(maxFiles, 16),
    fetchImpl: opts.fetchImpl,
  });
  if (!listed.ok) {
    return {
      ok: false,
      count: 0,
      folderName: opts.folderName || "",
      scopeMissing: listed.scopeMissing,
      message: listed.message,
    };
  }

  const readable = listed.files.filter((f) => isReadableFileMime(f.mimeType, f.name)).slice(0, maxFiles);
  const docs: DriveCachedDoc[] = [];
  for (const f of readable) {
    const readRes = await driveReadFile(f.id, {
      mimeType: f.mimeType,
      maxChars: MAX_CACHED_EXCERPT,
      fetchImpl: opts.fetchImpl,
    });
    if (readRes.ok && readRes.content) {
      docs.push({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        modifiedTime: f.modifiedTime,
        excerpt: readRes.content.slice(0, MAX_CACHED_EXCERPT),
      });
    }
  }

  const folderName = listed.folderName || opts.folderName || "Mój Dysk Google";
  saveDriveKnowledgeCache({
    updatedAt: Date.now(),
    folderName,
    docs,
  });

  return {
    ok: true,
    count: docs.length,
    folderName,
    message: docs.length
      ? `✅ Zsynchronizowano ${docs.length} dokumentów z Dysku Google (${folderName}) do pamięci JARVIS-a.`
      : `ℹ️ Połączono z Dyskiem Google, ale nie znaleziono dokumentów tekstowych${listed.folderName ? ` w folderze „${listed.folderName}”` : ""}. Utwórz folder „JARVIS_Wiedza” i wrzuć tam swoje notatki!`,
  };
}

/**
 * Pure (< 1 ms, offline): wybiera najlepiej dopasowane dokumenty z zsynchronizowanego Dysku Google
 * i zwraca zwarty blok kontekstowy do wstrzyknięcia w prompt `askJarvis`.
 */
export function buildDriveKnowledgeContextBlock(query: string, maxChars = 1500): string {
  const cache = loadDriveKnowledgeCache();
  if (!cache.docs.length) return "";
  const qTokens = normalizeText(query)
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .map((w) => (w.length >= 4 ? w.slice(0, 4) : w));

  const ranked = cache.docs
    .map((doc) => {
      const hay = normalizeText(`${doc.name} ${doc.excerpt}`);
      let score = 0;
      for (const t of qTokens) {
        if (hay.includes(t)) score += 1;
      }
      return { doc, score };
    })
    .sort((a, b) => b.score - a.score);

  const picked = ranked.some((r) => r.score > 0)
    ? ranked.filter((r) => r.score > 0).slice(0, 3).map((r) => r.doc)
    : cache.docs.slice(0, 2);

  let used = 0;
  const lines: string[] = [];
  for (const d of picked) {
    const budgetLeft = maxChars - used;
    if (budgetLeft < 120) break;
    const snipLen = Math.min(d.excerpt.length, Math.max(120, budgetLeft - d.name.length - 20));
    const snippet = d.excerpt.slice(0, snipLen).replace(/\s+/g, " ").trim();
    const row = `- [${d.name}]: ${snippet}`;
    lines.push(row);
    used += row.length;
  }
  if (!lines.length) return "";
  return `\n\nWiedza z Dysku Google użytkownika (${cache.folderName || "Dysk Google"}):\n${lines.join("\n")}`;
}
