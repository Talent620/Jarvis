# JARVIS Omni-Owner v3.0 — Zamrożone kontrakty (P0)

Autor: Orchestrator (Claude Opus 5.5 High). Dokument wiążący dla podagentów. Zmiana kontraktu wymaga zgody Orchestratora.

## 0. Fakty środowiskowe z audytu P0 (zmierzone 2026-12-17)

| Fakt | Wartość | Konsekwencja |
|---|---|---|
| Nośnik systemu | `/dev/sda` (TRAN=`usb`, RM=1), `/dev/sda3` ext4 `rw,noatime` montowany jako `/` | Cały system Ubuntu działa z pendrive'a USB 3.0 — `JARVIS_PORTABLE_ROOT` leży na USB |
| Electron | 33.4.11 (Node 20.18.3) — **brak `node:sqlite`** | Bazy SQLite obsługuje wyłącznie proces potomny na systemowym Node |
| Systemowy Node | 22.23.5, `node:sqlite` → SQLite **3.54.1** (> próg poprawki WAL-reset 3.51.3), FTS5 z `tokenchars '-_./+'` działa, `backup()` działa, `VACUUM INTO` działa | Wzorzec jak `electron/local-live.cjs`: serwis potomny `portable/omni-service.mjs` |
| CPU | i5-3570S, 4 wątki, **brak AVX2** | Zero zależności od AVX2 (wektory = feature hashing `Float32Array`) |
| RAM | 7,6 GiB + zram 3,8 GiB | `maxWorkers ≤ 2`, ciężkie procesy serializowane przez `flock /tmp/jarvis-heavy.lock` |
| Narzędzia | `git`, `ollama` (0 modeli), `xdotool`, `wmctrl`, `pkexec`, `qrencode`, `gdbus`, `busctl`, `ffmpeg`, `python3`, `gnome-keyring-daemon`; **brak** `gh`, `docker`, `openscad`, `rclone`, `mosquitto`, `secret-tool` | Generator STL w TS; MQTT/ESP32 → `SIMULATED` dopóki brak brokera/portu |
| Porty szeregowe | brak `/dev/ttyUSB*`, `/dev/ttyACM*` | ESP32 i drukarka → `SIMULATED` / `PRINTER_OFFLINE` |
| Klucze API w środowisku | brak | Dostawcy chmurowi → `NEEDS_AUTHORIZATION` do czasu wklejenia klucza w `API Provider Center` |
| Google Drive | plugin `gdrive` połączony (OAuth, konto właściciela) | P10 wykonalny przez autoryzowane narzędzie |

## 1. Zasady wspólne

- **Backend portable** (`portable/**/*.mjs`, `launcher/**/*.mjs`): czyste ESM dla systemowego Node ≥ 22.5, **bez importu `electron`**. Każda funkcja przyjmuje jawny `root` (testowalność). Brak globalnych singletonów poza rejestrem otwartych baz.
- **Renderer** (`src/lib/omni/*.ts`, `src/components/*.tsx`): 100% ES2019 — zakaz lookbehind `(?<=`/`(?<!`, `\p{…}`, `.replaceAll(`, `.at(` (także w komentarzach).
- **Testy**: `tests/portable/*.test.ts` (backend) i `tests/omni/*.test.ts` (renderer). Każdy ciężki proces uruchamiany przez `flock /tmp/jarvis-heavy.lock npx vitest run <pliki> --maxWorkers=1`. Zakaz uruchamiania `tsc -b`, `vite build`, `npm run build`, pełnego `vitest run` i `playwright` przez podagentów.
- **Sekrety**: żadna wartość sekretu nie trafia do logów, wyjątków, zwracanych obiektów diagnostycznych ani rendererа.
- **Uczciwość**: symulacja zawsze oznaczona `SIMULATED`; brak sprzętu/klucza = jawny status, nigdy fikcyjny sukces.
- Komentarze i komunikaty po polsku.

## 2. Układ katalogu przenośnego (`JARVIS_PORTABLE_ROOT`)

```
<root>/.jarvis-portable-root      # znacznik (JSON: { v, ownerProfileId, createdAt })
<root>/launcher/  app/  releases/  # kod aktualizowany (A/B)
<root>/profile/  vault/  tasks/  rollback/  logs/  cache/   # trwały profil właściciela
```

Rozstrzyganie: `env.JARVIS_PORTABLE_ROOT` → najbliższy przodek z markerem → fallback `~/.jarvis-portable` (tylko po jawnym `initPortableRoot`). `ensureLayout(root)` **odmawia** (`PORTABLE_ROOT_MISSING`) gdy brak markera — ochrona przed tworzeniem pustego profilu po wyjęciu USB.

## 3. Kontrakty backendu (podagent A — fala 1)

| Moduł | Eksporty (minimum) |
|---|---|
| `portable/core/paths.mjs` | `MARKER_FILE`, `LAYOUT_DIRS`, `detectPortableRoot({startDir, env})`, `initPortableRoot(root, {ownerProfileId})`, `ensureLayout(root)`, `toJarvisUri(root, abs)`, `resolveJarvisUri(root, uri)` (błędy `PATH_TRAVERSAL_BLOCKED`, `SYMLINK_ESCAPE_BLOCKED`, `INVALID_JARVIS_URI`), `hostUri(hostId, abs)`, `parseHostUri(uri)`, `computeHostId({machineId, hostname})`, `probeMount(dir)`, `runCapabilityProbe(dir)` |
| `portable/core/lease.mjs` | `acquireLease(root, {ownerProfileId, hostId, sessionId})`, `heartbeatLease`, `releaseLease`, `inspectLease(root)` → `FREE` / `HELD_BY_SELF` / `HELD_LIVE` / `STALE_VERIFIED` / `UNCERTAIN`, `recoverLease(root, {ownerConfirmed})` |
| `portable/core/sqliteQueue.mjs` | `openSerializedDb(file, {fsType})` → `{ run, get, all, exec, transaction, backupTo, close, journalMode }` (Single-Writer Queue, `WAL` zabroniony na `nfs/cifs/smb3/fuse.sshfs`, brak zmiany `journal_mode` po otwarciu), `closeAllDbs()` |
| `portable/core/migrations.mjs` | `PROFILE_SCHEMA_VERSION`, `applyMigrations(db, migrations, {appVersion, backupDir})`, `checkCompatibility(meta, appVersion)` |
| `portable/core/unplugGuard.mjs` | `createUnplugGuard({root, intervalMs, onUnplug, hooks})` → `{ start, stop, check, state }` |
| `portable/core/vault.mjs` | `createVault(root)` → `{ status, initialize, unlock, lock, panicLock, setSecret, getSecretForUse, listSecretNames, hasSecret, deleteSecret, registerAbortable }` (AES-256-GCM, async `crypto.scrypt`, kolejka KDF) |
| `portable/core/jvault.mjs` | `exportCapsule({root, dbFiles, extraFiles, password, outPath})`, `restoreCapsule({capsulePath, password, targetDir})`, `verifyCapsuleRestore({capsulePath, password})` |
| `portable/brain/worldGraph.mjs` | `SOURCE_TIERS`, `createWorldGraph(db)` → `{ init, upsertEntity, relate, assert, currentFacts, factsAt, neighbors, retractFact, explainFact }` |
| `portable/brain/experienceMemory.mjs` | `symptomSignature(text)`, `createExperienceMemory(db)` → `{ init, recordScar, findScars, markApplied, listScars }` |
| `portable/brain/knowledgeVault.mjs` | `embedText(text)` (Float32Array 256, feature hashing), `createKnowledgeVault(db)` → `{ init, indexText, indexDirectory, search, stats, removeUri }` |
| `portable/brain/contextAssembler.mjs` | `estimateTokens`, `assembleHotContext`, `assembleDeepContext`, `parseMemoryCommand(text)` |
| `portable/brain/insightWorker.mjs` | `runIdleInsights({isIdle, inventory, scars, graph})` |

## 4. Kontrakty renderera (podagent B — fala 1, `src/lib/omni/`)

| Moduł | Eksporty (minimum) |
|---|---|
| `freeApiNetwork.ts` | `MAX_AUTONOMOUS_SPEND = 0`, `PROVIDER_CATALOG`, `ROUTER_PROFILES` (11), `classifyData`, `maskSensitive`, `TokenBucket`, `routeRequest`, `assertZeroSpend` |
| `humanCore.ts` | `BOT_BLACKLIST`, `sanitizeBotPhrases`, `RHYTHM_MODES` (6), `detectRhythm`, `buildPersonaPrompt`, `buildWarmHandoff`, `createRelationalMemory`, `assessStewardship` |
| `jarvisCritic.ts` | `critiquePlan(plan, ctx)` → `{ verdict: "APPROVE" \| "OBJECT" \| "BLOCK", findings, betterAlternative }` |
| `expertCalc.ts` | kalkulatory deterministyczne (Ohm, moc, dzielnik, LED, MOSFET, PWM, buck/boost, pakiet Li-ion/BMS, przekrój przewodu, bilans silnika) |
| `stlGenerator.ts` | `generateEnclosure(params)`, `meshToBinaryStl`, `meshToAsciiStl`, `validateMesh`, `parseBinaryStl` |
| `splitBrainVoice.ts` | `SplitBrainCoordinator`, `rewriteForSpeech`, `separateOutputs` |
| `voiceConsent.ts` | `hashParams`, `createConsentLedger` (jednorazowe zgody `action_id` + `params_hash`, TTL) |
| `ownerAccess.ts` | `OWNER_RISK_TIERS` (R0–R4), `mapGatewayRisk`, `decideOwnerAutonomy`, `taint`, `isTainted`, `assertNotTaintedForPrivileged`, `classifyPathEdit` (czyta `portable/protected-kernel-paths.json`) |

## 5. Fala 2 i integracja (Orchestrator + podagenci)

- Fala 2 / backend: `portable/selfdev/*` (Mission Control, Token-Miser, worktree, Thin A/B, Boot Watchdog), `portable/host/*` (FAST START + BACKGROUND DISCOVERY), `portable/showcase/qrBridge.mjs`, `launcher/`.
- Fala 2 / UI: `PortableProfileCenter`, `ApiProviderCenter` (w `IntegrationsHub`), `WorldBrainWorkspace`, `MissionControlWorkspace`, `ShowcaseWorkspace`.
- Orchestrator: `electron/main.cjs` (per-host `userData` + `sessionData` przed `ready`, serwis `omni-service.mjs`, IPC `SecretIngestor`, `Ctrl+Shift+K`), `capabilityGateway`, nawigacja, narzędzia i komendy głosowe.
