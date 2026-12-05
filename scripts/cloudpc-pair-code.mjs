#!/usr/bin/env node
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, writeFileSync } from "node:fs";

const root = process.env.CLOUDPC_STATE_ROOT || path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state"), "jarvis-cloud-desktop");
if (existsSync(root) && lstatSync(root).isSymbolicLink()) throw new Error("Cloud PC state directory cannot be a symlink");
mkdirSync(root, { recursive: true, mode: 0o700 });
chmodSync(root, 0o700);
const code = randomBytes(18).toString("base64url");
const record = { codeHash: createHash("sha256").update(code).digest("hex"), expiresAt: Date.now() + 10 * 60 * 1000 };
const target = path.join(root, "control-pairing.json");
if (existsSync(target) && lstatSync(target).isSymbolicLink()) throw new Error("Pairing state cannot be a symlink");
writeFileSync(target, `${JSON.stringify(record)}\n`, { mode: 0o600 });
chmodSync(target, 0o600);
process.stdout.write(`Jednorazowy kod parowania (ważny 10 minut): ${code}\n`);
