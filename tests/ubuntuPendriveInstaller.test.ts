import { describe, it, expect } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "..");
const SCRIPT_PATH = path.join(REPO_ROOT, "scripts", "install-ubuntu-pendrive.sh");

const MOCK_LSBLK = {
  blockdevices: [
    {
      name: "nvme0n1",
      path: "/dev/nvme0n1",
      size: 512_110_190_592,
      rm: false,
      tran: "nvme",
      vendor: "",
      model: "Samsung SSD 980 PRO 500GB",
      serial: "NVME-001",
      type: "disk",
    },
    {
      name: "sda",
      path: "/dev/sda",
      size: 500_107_862_016,
      rm: false,
      tran: "sata",
      vendor: "ATA",
      model: "HGST HTS545050A7",
      serial: "SATA-001",
      type: "disk",
    },
    {
      name: "sdb",
      path: "/dev/sdb",
      size: 16_000_000_000,
      rm: true,
      tran: "usb",
      vendor: "SanDisk",
      model: "Cruzer Blade",
      serial: "USB-16G",
      type: "disk",
    },
    {
      name: "sdc",
      path: "/dev/sdc",
      size: 123_456_789_000,
      rm: true,
      tran: "usb",
      vendor: "Kingston",
      model: "DataTraveler Exodia 128GB",
      serial: "KT-128G-01",
      type: "disk",
    },
  ],
};

function runScript(args: string[], envExtra: Record<string, string> = {}) {
  return spawnSync("bash", [SCRIPT_PATH, ...args], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      ...envExtra,
    },
    encoding: "utf8",
  });
}

describe("scripts/install-ubuntu-pendrive.sh — Autonomiczny instalator Ubuntu + JARVIS na Kingston 128 GB", () => {
  it("przechodzi weryfikację składni bash -n bez błędów", () => {
    const out = execFileSync("bash", ["-n", SCRIPT_PATH], { encoding: "utf8" });
    expect(out).toBe("");
  });

  it("wybiera autonomicznie pendrive Kingston ~128 GB USB przy wpiętych dyskach NVMe/SATA/16GB USB", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "jarvis-usb-probe-"));
    try {
      const res = runScript(["--probe-json"], {
        JARVIS_USB_LSBLK_JSON: JSON.stringify(MOCK_LSBLK),
        JARVIS_USB_PROTECTED_PATHS: "nvme0n1,sda",
        JARVIS_USB_ISO_SEARCH_DIRS: tmp,
      });
      expect(res.status).toBe(0);
      const parsed = JSON.parse(res.stdout) as {
        ok: boolean;
        selected: { path: string; vendor: string; tran: string; is_kingston: boolean };
        protected: string[];
      };
      expect(parsed.ok).toBe(true);
      expect(parsed.selected.path).toBe("/dev/sdc");
      expect(parsed.selected.tran).toBe("usb");
      expect(parsed.selected.is_kingston).toBe(true);
      expect(parsed.protected).toContain("nvme0n1");
      expect(parsed.protected).toContain("sda");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("twardo blokuje dyski wewnętrzne SATA, NVMe oraz dyski chronione nawet przy jawnym --device", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "jarvis-usb-guard-"));
    try {
      const protectedRes = runScript(["--probe-json", "--device", "/dev/sda"], {
        JARVIS_USB_LSBLK_JSON: JSON.stringify(MOCK_LSBLK),
        JARVIS_USB_PROTECTED_PATHS: "nvme0n1,sda",
        JARVIS_USB_ISO_SEARCH_DIRS: tmp,
      });
      expect(protectedRes.status).not.toBe(0);
      expect(protectedRes.stderr).toContain("BLOKADA BEZPIECZEŃSTWA");

      // Nawet niezamontowany dysk SATA nie może zostać wybrany (brak magistrali USB)
      const unmountedSata = runScript(["--probe-json", "--device", "/dev/sda"], {
        JARVIS_USB_LSBLK_JSON: JSON.stringify(MOCK_LSBLK),
        JARVIS_USB_PROTECTED_PATHS: "nvme0n1",
        JARVIS_USB_ISO_SEARCH_DIRS: tmp,
      });
      expect(unmountedSata.status).not.toBe(0);
      expect(unmountedSata.stderr).toContain("NIE jest pendrive'em USB");

      const unmountedNvme = runScript(["--probe-json", "--device", "/dev/nvme0n1"], {
        JARVIS_USB_LSBLK_JSON: JSON.stringify(MOCK_LSBLK),
        JARVIS_USB_PROTECTED_PATHS: "sda",
        JARVIS_USB_ISO_SEARCH_DIRS: tmp,
      });
      expect(unmountedNvme.status).not.toBe(0);
      expect(unmountedNvme.stderr).toContain("NIE jest pendrive'em USB");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("odrzuca za mały pendrive USB (16 GB) oraz niejednoznaczne dwa pendrive'y Kingston 128 GB bez --device", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "jarvis-usb-ambig-"));
    try {
      const wrongSize = runScript(["--probe-json", "--device", "/dev/sdb"], {
        JARVIS_USB_LSBLK_JSON: JSON.stringify(MOCK_LSBLK),
        JARVIS_USB_PROTECTED_PATHS: "nvme0n1,sda",
        JARVIS_USB_ISO_SEARCH_DIRS: tmp,
      });
      expect(wrongSize.status).not.toBe(0);
      expect(wrongSize.stderr).toContain("poza oczekiwanym zakresem");

      const twoKingstons = {
        blockdevices: [
          ...MOCK_LSBLK.blockdevices,
          {
            name: "sdd",
            path: "/dev/sdd",
            size: 124_000_000_000,
            rm: true,
            tran: "usb",
            vendor: "Kingston",
            model: "DataTraveler 128GB #2",
            serial: "KT-128G-02",
            type: "disk",
          },
        ],
      };
      const ambig = runScript(["--probe-json"], {
        JARVIS_USB_LSBLK_JSON: JSON.stringify(twoKingstons),
        JARVIS_USB_PROTECTED_PATHS: "nvme0n1,sda",
        JARVIS_USB_ISO_SEARCH_DIRS: tmp,
      });
      expect(ambig.status).not.toBe(0);
      expect(ambig.stderr).toContain("wiele pendrive");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("odnajduje obraz ubuntu-24.04.3-desktop-amd64.iso w katalogu d/dow, ignorując małe uszkodzone pliki .iso", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "jarvis-usb-iso-"));
    try {
      const dowDir = path.join(tmp, "d", "dow");
      const otherDir = path.join(tmp, "Downloads");
      mkdirSync(dowDir, { recursive: true });
      mkdirSync(otherDir, { recursive: true });

      // Mały/niekompletny plik (< 1.5 GB) musi zostać zignorowany
      const tinyIso = path.join(otherDir, "ubuntu-24.04.3-desktop-amd64-partial.iso");
      writeFileSync(tinyIso, "partial");

      // Pełny obraz w d/dow (> 1.5 GB, rzadki plik bez zajmowania bloków na dysku)
      const validIso = path.join(dowDir, "ubuntu-24.04.3-desktop-amd64.iso");
      writeFileSync(validIso, "");
      truncateSync(validIso, 2 * 1024 * 1024 * 1024);

      const res = runScript(["--probe-json"], {
        JARVIS_USB_LSBLK_JSON: JSON.stringify(MOCK_LSBLK),
        JARVIS_USB_PROTECTED_PATHS: "nvme0n1,sda",
        JARVIS_USB_ISO_SEARCH_DIRS: `${dowDir}:${otherDir}`,
      });
      expect(res.status).toBe(0);
      const parsed = JSON.parse(res.stdout) as { ok: boolean; iso: string | null };
      expect(parsed.ok).toBe(true);
      expect(parsed.iso).toBe(validIso);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("spełnia kontrakt hybrydowego rozruchu BIOS+UEFI, ochrony flash, MojeDane oraz instalacji JARVIS v5.4.0", () => {
    const src = readFileSync(SCRIPT_PATH, "utf8");
    expect(src).toContain("grub-pc-bin");
    expect(src).toContain("grub-efi-amd64-bin");
    expect(src).toContain("--removable --no-nvram");
    expect(src).toContain("GRUB_DISABLE_OS_PROBER=true");
    expect(src).toContain("usbcore.autosuspend=-1");
    expect(src).toContain("cloud-init.disabled");
    expect(src).toContain("zram-tools");
    expect(src).toContain("MojeDane");
    expect(src).toContain("v5.4.0-modal-first-autonomy");
    expect(src).toContain("JARVIS.deb");
    expect(src).toContain("sha256sum");
    expect(src).toContain("minimal.squashfs");
    expect(src).toContain("filesystem.squashfs");
  });
});
