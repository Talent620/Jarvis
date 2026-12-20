/**
 * JARVIS 7.0 — Sovereign Action Ledger & Transactional Undo
 *
 * Tamper-evident dziennik akcji mutujących z łańcuchem hashów SHA-256
 * (`GENESIS -> prevHash -> entryHash`) oraz kompensacyjnym cofaniem `undo()`.
 * Czysta implementacja SHA-256 w TypeScript działa synchronicznie w Electronie,
 * przeglądarce oraz testach Node/Vitest (bez zależności od node:crypto ani crypto.subtle).
 *
 * 100% ES2019 safe — bez lookbehind, bez \p{...}, bez flagi /u, bez replaceAll ani at().
 */
import { isDesktop } from "./desktop";

export type SovereignExecutionOrigin = "LIVE_UBUNTU" | "TESTED_100%" | "SIMULATED_FALLBACK";

export type SovereignLedgerStatus = "EXECUTED" | "UNDONE" | "UNDO_FAILED";

export interface SovereignLedgerEntry {
  id: string;
  seq: number;
  at: number;
  actionId: string;
  label: string;
  origin: string;
  risk: string;
  executionOrigin: SovereignExecutionOrigin;
  status: SovereignLedgerStatus;
  prevHash: string;
  entryHash: string;
  undoable: boolean;
  summary?: string;
  undoneAt?: number;
}

export interface RecordSovereignActionParams {
  actionId: string;
  label?: string;
  origin: string;
  risk: string;
  executionOrigin?: SovereignExecutionOrigin;
  summary?: string;
  undo?: () => unknown | Promise<unknown>;
}

export interface UndoSovereignActionResult {
  ok: boolean;
  entry?: SovereignLedgerEntry;
  message: string;
  result?: unknown;
}

export interface SovereignLedgerChainReport {
  valid: boolean;
  checkedCount: number;
  brokenAtSeq?: number;
  headHash: string;
}

export const GENESIS_LEDGER_HASH = "GENESIS_JARVIS7_SOVEREIGN_LEDGER";
const MAX_LEDGER_ENTRIES = 250;

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(value: number, shift: number): number {
  return (value >>> shift) | (value << (32 - shift));
}

function utf8Bytes(str: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return bytes;
}

/**
 * Czysta, synchroniczna funkcja skrótu SHA-256 (hex, małe litery, 64 znaki).
 */
export function sha256Hex(input: string): string {
  const bytes = utf8Bytes(String(input || ""));
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) {
    bytes.push(0);
  }
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  bytes.push(
    (highBits >>> 24) & 0xff,
    (highBits >>> 16) & 0xff,
    (highBits >>> 8) & 0xff,
    highBits & 0xff,
    (lowBits >>> 24) & 0xff,
    (lowBits >>> 16) & 0xff,
    (lowBits >>> 8) & 0xff,
    lowBits & 0xff,
  );

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Array<number>(64);
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4;
      w[i] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const parts = [h0, h1, h2, h3, h4, h5, h6, h7];
  let hex = "";
  for (let i = 0; i < parts.length; i++) {
    hex += ("00000000" + (parts[i] >>> 0).toString(16)).slice(-8);
  }
  return hex;
}

function computeEntryHash(fields: {
  seq: number;
  at: number;
  actionId: string;
  origin: string;
  risk: string;
  executionOrigin: SovereignExecutionOrigin;
  prevHash: string;
  summary?: string;
}): string {
  const payload = [
    String(fields.seq),
    String(fields.at),
    fields.actionId,
    fields.origin,
    fields.risk,
    fields.executionOrigin,
    fields.prevHash,
    fields.summary || "",
  ].join("|");
  return sha256Hex(payload);
}

function isTestRuntime(): boolean {
  try {
    const g = globalThis as { process?: { env?: Record<string, string | undefined> } };
    if (g.process && g.process.env) {
      return Boolean(g.process.env.VITEST || g.process.env.NODE_ENV === "test");
    }
  } catch {
    /* ignore */
  }
  return false;
}

/**
 * Uczciwie wykrywa domyślne źródło wykonania na podstawie realnego środowiska.
 */
export function detectDefaultExecutionOrigin(): SovereignExecutionOrigin {
  if (isDesktop()) {
    const plat = typeof window !== "undefined" ? (window as { jarvisDesktop?: { platform?: string } }).jarvisDesktop?.platform : "";
    if (!plat || plat === "linux") return "LIVE_UBUNTU";
  }
  if (isTestRuntime()) return "TESTED_100%";
  return "SIMULATED_FALLBACK";
}

// Chronologiczna lista wpisów (od najstarszego do najnowszego) dla spójnej weryfikacji łańcucha SHA-256.
let ledgerEntries: SovereignLedgerEntry[] = [];
let seqCounter = 0;
let chainHeadHash = GENESIS_LEDGER_HASH;
const undoHandlers = new Map<string, () => unknown | Promise<unknown>>();

export function recordSovereignAction(params: RecordSovereignActionParams): SovereignLedgerEntry {
  seqCounter += 1;
  const seq = seqCounter;
  const at = Date.now();
  const prevHash = chainHeadHash;
  const executionOrigin = params.executionOrigin || detectDefaultExecutionOrigin();
  const summary = params.summary ? String(params.summary).slice(0, 240) : undefined;
  const entryHash = computeEntryHash({
    seq,
    at,
    actionId: params.actionId,
    origin: params.origin,
    risk: params.risk,
    executionOrigin,
    prevHash,
    summary,
  });
  const id = `sal_${seq}_${at.toString(36)}`;
  const undoable = typeof params.undo === "function";

  const entry: SovereignLedgerEntry = {
    id,
    seq,
    at,
    actionId: params.actionId,
    label: params.label || params.actionId,
    origin: params.origin,
    risk: params.risk,
    executionOrigin,
    status: "EXECUTED",
    prevHash,
    entryHash,
    undoable,
    ...(summary ? { summary } : {}),
  };

  if (undoable && params.undo) {
    undoHandlers.set(id, params.undo);
  }
  ledgerEntries.push(entry);
  chainHeadHash = entryHash;

  if (ledgerEntries.length > MAX_LEDGER_ENTRIES) {
    const removed = ledgerEntries.shift();
    if (removed) undoHandlers.delete(removed.id);
  }
  return entry;
}

/**
 * Cofa najnowszą odwracalną akcję ze statusem EXECUTED i dopisuje wpis kompensacyjny do łańcucha SHA-256.
 */
export async function undoLastSovereignAction(): Promise<UndoSovereignActionResult> {
  let target: SovereignLedgerEntry | null = null;
  for (let i = ledgerEntries.length - 1; i >= 0; i--) {
    const candidate = ledgerEntries[i];
    if (candidate.status === "EXECUTED" && candidate.undoable && undoHandlers.has(candidate.id)) {
      target = candidate;
      break;
    }
  }

  if (!target) {
    return {
      ok: false,
      message: "Brak odwracalnej akcji do cofnięcia w Sovereign Action Ledger.",
    };
  }

  const handler = undoHandlers.get(target.id);
  if (!handler) {
    return {
      ok: false,
      entry: { ...target },
      message: `Brak handlera cofania dla akcji „${target.actionId}”.`,
    };
  }

  try {
    const result = await handler();
    target.status = "UNDONE";
    target.undoneAt = Date.now();
    undoHandlers.delete(target.id);

    recordSovereignAction({
      actionId: `undo:${target.actionId}`,
      label: `Cofnięto: ${target.label}`,
      origin: "ledger_undo",
      risk: "LOCAL_REVERSIBLE",
      executionOrigin: target.executionOrigin,
      summary: `Kompensacja wpisu #${target.seq} (${target.id})`,
    });

    return {
      ok: true,
      entry: { ...target },
      result,
      message: `Cofnięto ostatnią akcję: „${target.label}” (${target.executionOrigin}).`,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err || "Błąd cofania");
    target.status = "UNDO_FAILED";
    undoHandlers.delete(target.id);
    return {
      ok: false,
      entry: { ...target },
      message: `Nie udało się cofnąć akcji „${target.label}”: ${reason}`,
    };
  }
}

/**
 * Weryfikuje integralność całego łańcucha hashów SHA-256 od GENESIS (lub pierwszego zachowanego wpisu po rotacji FIFO).
 */
export function verifySovereignLedgerChain(): SovereignLedgerChainReport {
  if (ledgerEntries.length === 0) {
    return { valid: true, checkedCount: 0, headHash: GENESIS_LEDGER_HASH };
  }

  let expectedPrev = ledgerEntries[0].seq === 1 ? GENESIS_LEDGER_HASH : ledgerEntries[0].prevHash;
  for (let i = 0; i < ledgerEntries.length; i++) {
    const e = ledgerEntries[i];
    if (e.prevHash !== expectedPrev) {
      return { valid: false, checkedCount: i + 1, brokenAtSeq: e.seq, headHash: chainHeadHash };
    }
    const recomputed = computeEntryHash({
      seq: e.seq,
      at: e.at,
      actionId: e.actionId,
      origin: e.origin,
      risk: e.risk,
      executionOrigin: e.executionOrigin,
      prevHash: e.prevHash,
      summary: e.summary,
    });
    if (recomputed !== e.entryHash) {
      return { valid: false, checkedCount: i + 1, brokenAtSeq: e.seq, headHash: chainHeadHash };
    }
    expectedPrev = e.entryHash;
  }

  return { valid: true, checkedCount: ledgerEntries.length, headHash: chainHeadHash };
}

/**
 * Zwraca listę wpisów od najnowszego do najstarszego.
 */
export function listSovereignLedgerEntries(limit = 50): SovereignLedgerEntry[] {
  const max = Math.max(1, Math.min(MAX_LEDGER_ENTRIES, Math.floor(limit) || 50));
  return ledgerEntries.slice(-max).reverse().map((e) => ({ ...e }));
}

export function clearSovereignLedgerForTests(): void {
  ledgerEntries = [];
  seqCounter = 0;
  chainHeadHash = GENESIS_LEDGER_HASH;
  undoHandlers.clear();
}
