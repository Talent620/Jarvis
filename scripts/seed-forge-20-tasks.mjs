#!/usr/bin/env node
/**
 * JARVIS Forge — Idempotentny importer Pakietu 20 Zadań Przyszłości (0,00 PLN).
 *
 * - Weryfikuje fizyczne istnienie wszystkich `targetFiles` i `verifyTestFile` przed wysłaniem.
 * - Zdejmuje bezpiecznik (`POST /api/nonstop-queue/reset-breaker`), jeśli kolejka utknęła po przerwaniu użytkownika.
 * - Tworzy zbiorczy projekt (`POST /api/projects`) i kolejkuje wszystkie 20 zadań na szczycie kolejki (`priorityFront: true`).
 * - Wymusza bezpieczny tryb Poczekalni (`autoApplyVerified: false`) — gotowe zmiany czekają na klik właściciela.
 * - NIGDY nie loguje tokenu Forge!
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const PACK_PATH = path.join(REPO_ROOT, "forge", "missions-20-future-pack.json");
const FORGE_URL = (process.env.FORGE_URL || "http://127.0.0.1:3220").replace(/\/+$/, "");

function readForgeToken() {
  const candidates = [
    path.join(REPO_ROOT, ".jarvis-forge", "runtime", "connection.json"),
    path.join(os.homedir(), ".config", "jarvis-ai-assistant", "jarvis-forge", "runtime", "connection.json"),
    path.join(os.homedir(), ".config", "jarvis-ai-assistant", "forge", "runtime", "connection.json"),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const obj = JSON.parse(fs.readFileSync(p, "utf8"));
        if (obj && typeof obj.token === "string" && obj.token.length > 10) {
          return obj.token;
        }
      }
    } catch {
      /* spróbuj kolejny plik */
    }
  }
  return "";
}

async function forgeFetch(pathname, { method = "GET", body, token } = {}) {
  const res = await fetch(`${FORGE_URL}${pathname}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { "x-forge-token": token, authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function main() {
  const pack = JSON.parse(fs.readFileSync(PACK_PATH, "utf8"));
  const tasks = Array.isArray(pack.tasks) ? pack.tasks : [];
  if (tasks.length !== 20) {
    throw new Error(`Oczekiwano dokładnie 20 zadań w pakiecie, znaleziono: ${tasks.length}`);
  }

  for (const t of tasks) {
    for (const f of t.targetFiles || []) {
      const abs = path.join(REPO_ROOT, f);
      if (!fs.existsSync(abs)) throw new Error(`Brak pliku docelowego dla ${t.id}: ${f}`);
    }
    if (!t.verifyTestFile || !fs.existsSync(path.join(REPO_ROOT, t.verifyTestFile))) {
      throw new Error(`Brak pliku testowego dla ${t.id}: ${t.verifyTestFile}`);
    }
  }

  const token = readForgeToken();
  if (!token) {
    throw new Error("Nie znaleziono tokenu uruchomionego Forge (.jarvis-forge/runtime/connection.json).");
  }

  // 1) Odblokuj bezpiecznik STOPPED_SAFE (po wcześniejszym zatrzymaniu użytkownika)
  const resetRes = await forgeFetch("/api/nonstop-queue/reset-breaker", { method: "POST", body: {}, token });
  console.log(`[seed-20] reset-breaker HTTP ${resetRes.status} ok=${Boolean(resetRes.data?.ok !== false)}`);

  // 2) Bezpieczny tryb Poczekalni (zero samowolnego nadpisywania main bez kliknięcia właściciela)
  const cfgRes = await forgeFetch("/api/nonstop-queue/config", {
    method: "POST",
    body: { autoApplyVerified: false, autoCommitVerified: false, enabled: true },
    token,
  });
  console.log(`[seed-20] config (Poczekalnia 0,00 PLN) HTTP ${cfgRes.status}`);

  // 3) Utwórz zbiorczy projekt (idempotentnie — pomiń jeśli już istnieje o tym tytule)
  const projListRes = await forgeFetch("/api/projects", { token });
  const existingProjects = Array.isArray(projListRes.data?.projects) ? projListRes.data.projects : [];
  const alreadyHasProject = existingProjects.some((p) => p.title === pack.projectTitle);
  if (!alreadyHasProject) {
    const pRes = await forgeFetch("/api/projects", {
      method: "POST",
      body: {
        title: pack.projectTitle,
        descriptionPl: pack.projectDescriptionPl,
        checklistItems: tasks.map((t) => ({
          titlePl: t.title,
          kind: "feature",
          prompt: t.prompt,
          targetFiles: t.targetFiles,
          verifyTestFile: t.verifyTestFile,
        })),
        targetFiles: [...new Set(tasks.flatMap((t) => t.targetFiles))],
        verifyTestFile: "tests/jarvisFutureUnifiedLiveAndTools.test.ts",
        autoEnqueue: false,
      },
      token,
    });
    console.log(`[seed-20] project created HTTP ${pRes.status} ok=${Boolean(pRes.data?.ok)}`);
  } else {
    console.log("[seed-20] project already exists — skipping duplicate project creation");
  }

  // 4) Dodaj wszystkie 20 zadań na szczyt kolejki (w kolejności 1..20, więc iterujemy od końca dla priorityFront)
  let added = 0;
  let dup = 0;
  for (let i = tasks.length - 1; i >= 0; i--) {
    const t = tasks[i];
    const enqRes = await forgeFetch("/api/nonstop-queue/enqueue", {
      method: "POST",
      body: {
        title: t.title,
        prompt: t.prompt,
        category: t.category || "future",
        targetFiles: t.targetFiles,
        verifyTestFile: t.verifyTestFile,
        priorityFront: true,
        allowDuplicate: false,
      },
      token,
    });
    if (enqRes.status === 201 && enqRes.data?.ok) {
      added += 1;
    } else if (enqRes.status === 409 || enqRes.data?.duplicateBlocked) {
      dup += 1;
    } else {
      console.warn(`[seed-20] WARN ${t.id}: HTTP ${enqRes.status} ${enqRes.data?.error || ""}`);
    }
  }

  // 5) Końcowy odczyt stanu Forge Beacon
  const beaconRes = await forgeFetch("/api/status/now", { token });
  const b = beaconRes.data || {};
  console.log(
    `[seed-20] DONE added=${added} duplicatesSkipped=${dup} total=${b.counts?.total ?? "?"} pending=${b.counts?.pending ?? "?"} state=${b.state} headline="${b.headlinePl}"`,
  );
}

main().catch((err) => {
  console.error("[seed-20] ERROR:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
