/**
 * JARVIS Omni-Owner Edition — Owner Access R0-R4, CaMeL Taint & Atomic Rollback (Etap P5).
 *
 * Chroni jądro systemu (PROTECTED_KERNEL_PATHS) przed modyfikacją przez agentów lub skażone
 * wejścia z zewnątrz (CaMeL EXTERNAL_UNTRUSTED), a także izoluje sesję gościa QR (R4).
 * 100% ES2019.
 */

export type AccessRing =
  | "R0_KERNEL_LOCKED"
  | "R1_OWNER_SUPERVISED"
  | "R2_AUTONOMOUS_SAFE"
  | "R3_READ_ONLY"
  | "R4_GUEST_SHOWCASE";

export type TaintLabel = "TRUSTED_OWNER" | "INTERNAL_COMPUTED" | "EXTERNAL_UNTRUSTED";

/** Kanoniczna lista ścieżek jądra chronionego — musi odpowiadać portable/protected-kernel-paths.json. */
export const PROTECTED_KERNEL_PATHS: string[] = [
  "portable/protected-kernel-paths.json",
  "portable/core/vault.mjs",
  "portable/core/lease.mjs",
  "portable/core/paths.mjs",
  "portable/core/jvault.mjs",
  "portable/selfdev/releases.mjs",
  "portable/selfdev/protectedPaths.mjs",
  "launcher/",
  "src/lib/capabilityGateway.ts",
  "src/lib/permissions.ts",
  "src/lib/computerUseShield.ts",
  "src/lib/omni/ownerAccess.ts",
  "src/lib/iotHub.ts",
  "src/lib/printer3dManager.ts",
  "electron/preload.cjs",
  ".githooks/",
  "scripts/secret-scan.mjs",
];

export function normalizeRepoPath(inputPath: string): string {
  const s = String(inputPath || "").replace(/\\/g, "/").trim();
  const stripped = s.replace(/^\.\/+/, "").replace(/^\/+/, "");
  return stripped.replace(/\/{2,}/g, "/");
}

/** Sprawdza, czy ścieżka należy do PROTECTED_KERNEL_PATHS (lub zawiera wyjście poza katalog '..'). */
export function isProtectedKernelPath(targetPath: string): boolean {
  const norm = normalizeRepoPath(targetPath);
  if (!norm) return true;
  const parts = norm.split("/");
  if (parts.indexOf("..") >= 0) return true;
  for (let i = 0; i < PROTECTED_KERNEL_PATHS.length; i++) {
    const rule = PROTECTED_KERNEL_PATHS[i];
    if (rule.charAt(rule.length - 1) === "/") {
      if (norm === rule.slice(0, -1) || norm.indexOf(rule) === 0) return true;
    } else if (norm === rule) {
      return true;
    }
  }
  return false;
}

export interface AccessCheckRequest {
  ring: AccessRing;
  action: "read" | "write_workspace" | "write_kernel" | "secret_access" | "system_exec" | "showcase_run";
  targetPath?: string;
  taint?: TaintLabel;
  ownerApproved?: boolean;
}

export interface AccessDecision {
  allowed: boolean;
  code:
    | "ALLOWED"
    | "KERNEL_PATH_PROTECTED"
    | "GUEST_R4_FORBIDDEN"
    | "TAINTED_WRITE_BLOCKED"
    | "RING_INSUFFICIENT"
    | "OWNER_APPROVAL_REQUIRED";
  reason: string;
}

/** Ocenia żądanie w modelu pierścieni R0-R4 + propagacji skażenia CaMeL. */
export function evaluateAccessDecision(req: AccessCheckRequest): AccessDecision {
  const taint: TaintLabel = req.taint || "TRUSTED_OWNER";

  // 1. Gość QR (R4) ma dostęp wyłącznie do bezpiecznego odczytu lub samego potoku showcase_run.
  if (req.ring === "R4_GUEST_SHOWCASE") {
    if (req.action === "showcase_run") {
      return { allowed: true, code: "ALLOWED", reason: "Wyzwanie gościa R4 dozwolone w piaskownicy Showcase." };
    }
    return {
      allowed: false,
      code: "GUEST_R4_FORBIDDEN",
      reason: "Pierścień R4_GUEST_SHOWCASE blokuje dostęp do sekretów, jądra, zapisu i powłoki.",
    };
  }

  // 2. Skażone wejście EXTERNAL_UNTRUSTED nigdy nie może pisać ani dotykać sekretów/systemu bez wyraźnego oczyszczenia i zgody właściciela.
  if (taint === "EXTERNAL_UNTRUSTED" && req.action !== "read" && req.action !== "showcase_run") {
    return {
      allowed: false,
      code: "TAINTED_WRITE_BLOCKED",
      reason: "Zablokowano operację zapisu/sekretu/systemową pochodzącą ze skażonego źródła EXTERNAL_UNTRUSTED (ochrona CaMeL).",
    };
  }

  // 3. Ochrona ścieżek jądra (PROTECTED_KERNEL_PATHS).
  if (req.targetPath && isProtectedKernelPath(req.targetPath) && req.action !== "read") {
    if (req.ring === "R0_KERNEL_LOCKED" && req.ownerApproved === true && taint === "TRUSTED_OWNER") {
      return { allowed: true, code: "ALLOWED", reason: "Zatwierdzona lokalnie przez właściciela modyfikacja jądra R0." };
    }
    return {
      allowed: false,
      code: "KERNEL_PATH_PROTECTED",
      reason: "Ścieżka należy do PROTECTED_KERNEL_PATHS — wymaga R0_KERNEL_LOCKED + lokalnej zgody właściciela.",
    };
  }

  if (req.action === "write_kernel") {
    if (req.ring === "R0_KERNEL_LOCKED" && req.ownerApproved === true && taint === "TRUSTED_OWNER") {
      return { allowed: true, code: "ALLOWED", reason: "Zapis jądra R0 zatwierdzony." };
    }
    return { allowed: false, code: "KERNEL_PATH_PROTECTED", reason: "Zapis jądra zablokowany bez lokalnego R0 + zgody właściciela." };
  }

  if (req.ring === "R3_READ_ONLY" && req.action !== "read") {
    return { allowed: false, code: "RING_INSUFFICIENT", reason: "Pierścień R3_READ_ONLY dopuszcza wyłącznie odczyt." };
  }

  if ((req.action === "secret_access" || req.action === "system_exec") && req.ring === "R2_AUTONOMOUS_SAFE") {
    return {
      allowed: false,
      code: "RING_INSUFFICIENT",
      reason: "R2_AUTONOMOUS_SAFE nie może sięgać po sekrety ani polecenia systemowe.",
    };
  }

  if ((req.action === "secret_access" || req.action === "system_exec") && req.ownerApproved !== true) {
    return {
      allowed: false,
      code: "OWNER_APPROVAL_REQUIRED",
      reason: "Dostęp do sekretów/systemu wymaga jawnej zgody właściciela.",
    };
  }

  return { allowed: true, code: "ALLOWED", reason: "Operacja dozwolona w bieżącym pierścieniu." };
}

export interface RollbackEntry {
  key: string;
  previousValue: string | null;
}

/** Prosty dziennik atomowego rollbacku zmian stanu/plików przy awarii transakcji. */
export class AtomicRollbackJournal {
  private entries: RollbackEntry[] = [];

  recordBackup(key: string, previousValue: string | null): void {
    this.entries.push({ key, previousValue });
  }

  rollback(applyRestore: (key: string, value: string | null) => void): number {
    let count = 0;
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const e = this.entries[i];
      applyRestore(e.key, e.previousValue);
      count += 1;
    }
    this.entries = [];
    return count;
  }

  size(): number {
    return this.entries.length;
  }
}
