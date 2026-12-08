#!/usr/bin/env bash
# ==============================================================================
# JARVIS OS BUILDER — Autonomiczny instalator pełnego Ubuntu Desktop + JARVIS v5.4.0
# na pendrive Kingston 128 GB (system + główne miejsce na Twoje dane ~/MojeDane).
#
# Uruchomienie autonomiczne (na laptopie Ubuntu z podłączonym Kingston 128 GB):
#   curl -fsSL https://raw.githubusercontent.com/Talent620/Jarvis/main/scripts/install-ubuntu-pendrive.sh | sudo bash -s -- --yes
#
# Bezpieczny podgląd bez zapisu na dysk:
#   curl -fsSL https://raw.githubusercontent.com/Talent620/Jarvis/main/scripts/install-ubuntu-pendrive.sh | sudo bash -s -- --dry-run
# ==============================================================================
set -Eeuo pipefail

VERSION="5.4.0"
AUTO_YES=0
DRY_RUN=0
PROBE_JSON=0
EXPLICIT_DEVICE=""
EXPLICIT_ISO=""
TARGET_USER=""
TARGET_HOSTNAME="jarvis-kingston"
AUTOLOGIN=0
EXFAT_GB=0
MIN_GB=100
MAX_GB=145
ALLOW_GENERIC_128G_USB=0
JARVIS_RELEASE_BASE="${JARVIS_RELEASE_BASE:-https://github.com/Talent620/Jarvis/releases/download/v5.4.0-modal-first-autonomy}"
JARVIS_REPO_URL="${JARVIS_REPO_URL:-https://github.com/Talent620/Jarvis.git}"

usage() {
  cat <<'EOF'
JARVIS Kingston 128 GB — Autonomiczny instalator Ubuntu + JARVIS v5.4.0

Użycie:
  sudo bash scripts/install-ubuntu-pendrive.sh --yes [opcje]
  bash scripts/install-ubuntu-pendrive.sh --dry-run [opcje]

Opcje:
  --yes                     Praca w pełni autonomiczna (po 8 s ostrzeżenia przed formatem).
  --dry-run                 Tylko wykrywanie pendrive'a Kingston 128 GB i obrazu ISO (zero zapisu).
  --probe-json              Zwraca wykryty dysk/ISO w formacie JSON (diagnostyka i testy).
  --device /dev/sdX         Jawnie wskaż pendrive USB (nadal podlega twardej blokadzie SATA/NVMe/root).
  --iso /ścieżka/ubuntu.iso Jawnie wskaż obraz Ubuntu Desktop ISO.
  --user <nazwa>            Nazwa użytkownika na pendrive (domyślnie jak na obecnym Ubuntu).
  --hostname <nazwa>        Nazwa komputera dla systemu na USB (domyślnie: jarvis-kingston).
  --autologin               Włącz automatyczne logowanie użytkownika w GDM na pendrive.
  --exfat-gb <N>            Wydziel dodatkowe N GiB na partycję exFAT widoczną też pod Windows (domyślnie: 0).
  --min-gb <N>              Minimalny rozmiar pendrive'a w GB (domyślnie: 100).
  --max-gb <N>              Maksymalny rozmiar pendrive'a w GB (domyślnie: 145).
  --allow-generic-128g-usb  Akceptuj pojedynczy pendrive USB ~128 GB nawet bez ciągu „Kingston” w ID.
  -h, --help                Pokaż tę pomoc.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --yes) AUTO_YES=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --probe-json) PROBE_JSON=1; DRY_RUN=1; shift ;;
    --device) EXPLICIT_DEVICE="${2:?Brak ścieżki urządzenia dla --device}"; shift 2 ;;
    --iso) EXPLICIT_ISO="${2:?Brak ścieżki pliku ISO dla --iso}"; shift 2 ;;
    --user) TARGET_USER="${2:?Brak nazwy użytkownika dla --user}"; shift 2 ;;
    --hostname) TARGET_HOSTNAME="${2:?Brak nazwy hosta dla --hostname}"; shift 2 ;;
    --autologin) AUTOLOGIN=1; shift ;;
    --exfat-gb) EXFAT_GB="${2:?Brak liczby GB dla --exfat-gb}"; shift 2 ;;
    --min-gb) MIN_GB="${2:?Brak liczby GB dla --min-gb}"; shift 2 ;;
    --max-gb) MAX_GB="${2:?Brak liczby GB dla --max-gb}"; shift 2 ;;
    --allow-generic-128g-usb) ALLOW_GENERIC_128G_USB=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "❌ Nieznana opcja: $1" >&2
      usage
      exit 2
      ;;
  esac
done

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "❌ Ten instalator wymaga systemu Ubuntu / Linux." >&2
  exit 1
fi

for cmd in python3 awk sed grep; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "❌ Brak podstawowego narzędzia: $cmd" >&2
    exit 1
  fi
done

if ! [[ "$EXFAT_GB" =~ ^[0-9]+$ ]] || ! [[ "$MIN_GB" =~ ^[0-9]+$ ]] || ! [[ "$MAX_GB" =~ ^[0-9]+$ ]]; then
  echo "❌ Parametry --exfat-gb / --min-gb / --max-gb muszą być liczbami całkowitymi." >&2
  exit 2
fi

if [[ "$DRY_RUN" -eq 0 && "${EUID:-$(id -u)}" -ne 0 ]]; then
  if command -v sudo >/dev/null 2>&1; then
    echo "❌ Uruchom instalator z uprawnieniami administratora (sudo)." >&2
  else
    echo "❌ Wymagane uprawnienia root do formatowania pendrive'a." >&2
  fi
  exit 1
fi

# ------------------------------------------------------------------------------
# Sprzątanie bezpieczne (montowania, chroot, loop, tymczasowe odczyty partycji)
# ------------------------------------------------------------------------------
MOUNT_CLEANUP=()
LOOP_CLEANUP=()
TEMP_DIRS_CLEANUP=()

register_mount() {
  MOUNT_CLEANUP+=("$1")
}

cleanup() {
  local idx
  set +e
  for (( idx=${#MOUNT_CLEANUP[@]}-1; idx>=0; idx-- )); do
    local mp="${MOUNT_CLEANUP[$idx]}"
    if [[ -n "$mp" ]] && mountpoint -q "$mp" 2>/dev/null; then
      umount "$mp" 2>/dev/null || umount -lf "$mp" 2>/dev/null || true
    fi
  done
  for (( idx=${#LOOP_CLEANUP[@]}-1; idx>=0; idx-- )); do
    local lp="${LOOP_CLEANUP[$idx]}"
    if [[ -n "$lp" ]]; then
      losetup -d "$lp" 2>/dev/null || true
    fi
  done
  for d in "${TEMP_DIRS_CLEANUP[@]}"; do
    if [[ -n "$d" && -d "$d" ]]; then
      rmdir "$d" 2>/dev/null || rm -rf "$d" 2>/dev/null || true
    fi
  done
}
trap cleanup EXIT INT TERM

# ------------------------------------------------------------------------------
# Ustalenie rzeczywistego użytkownika desktopowego na hoście (nawet pod sudo)
# ------------------------------------------------------------------------------
resolve_host_user() {
  local cand="${SUDO_USER:-}"
  if [[ -z "$cand" || "$cand" == "root" ]]; then
    cand="$(logname 2>/dev/null || true)"
  fi
  if [[ -z "$cand" || "$cand" == "root" ]]; then
    cand="$(awk -F: '$3 >= 1000 && $3 < 65000 && $1 != "nobody" { print $1; exit }' /etc/passwd 2>/dev/null || true)"
  fi
  if [[ -z "$cand" || "$cand" == "root" ]]; then
    cand="jarvis"
  fi
  printf '%s' "$cand"
}

HOST_USER="$(resolve_host_user)"
HOST_HOME="$(getent passwd "$HOST_USER" 2>/dev/null | cut -d: -f6 || true)"
if [[ -z "$HOST_HOME" ]]; then
  HOST_HOME="${HOME:-/home/$HOST_USER}"
fi

if [[ -z "$TARGET_USER" ]]; then
  TARGET_USER="$HOST_USER"
fi
if ! [[ "$TARGET_USER" =~ ^[a-z_][a-z0-9_-]{0,30}$ ]]; then
  echo "❌ Nieprawidłowa nazwa użytkownika Linux: $TARGET_USER" >&2
  exit 2
fi
if ! [[ "$TARGET_HOSTNAME" =~ ^[a-zA-Z0-9][a-zA-Z0-9-]{0,62}$ ]]; then
  echo "❌ Nieprawidłowa nazwa komputera: $TARGET_HOSTNAME" >&2
  exit 2
fi

log_info() {
  if [[ "$PROBE_JSON" -eq 1 ]]; then
    echo "[INFO] $*" >&2
  else
    echo "$*"
  fi
}

# ------------------------------------------------------------------------------
# Zbieranie dysków chronionych (/, /boot, /boot/efi, /home, /var, swap, ISO)
# ------------------------------------------------------------------------------
parent_disk_for_dev() {
  local dev="$1"
  [[ -n "$dev" ]] || return 0
  local pk=""
  if command -v lsblk >/dev/null 2>&1; then
    pk="$(lsblk -ndo PKNAME "$dev" 2>/dev/null | head -n1 || true)"
    if [[ -n "$pk" ]]; then
      printf '%s\n' "$pk"
      return 0
    fi
  fi
  local base
  base="$(basename "$dev")"
  if [[ "$base" =~ ^(nvme[0-9]+n[0-9]+|mmcblk[0-9]+|loop[0-9]+)p[0-9]+$ ]]; then
    printf '%s\n' "${BASH_REMATCH[1]}"
  else
    printf '%s\n' "${base%%[0-9]*}"
  fi
}

collect_protected_disks_csv() {
  local -A seen=()
  local dev base pk mnt

  if [[ -n "${JARVIS_USB_PROTECTED_PATHS:-}" ]]; then
    local IFS=','
    for item in $JARVIS_USB_PROTECTED_PATHS; do
      item="$(basename "${item// /}")"
      [[ -n "$item" ]] && seen["$item"]=1
    done
  else
    for mnt in "/" "/boot" "/boot/efi" "/home" "/var"; do
      if mountpoint -q "$mnt" 2>/dev/null || [[ "$mnt" == "/" ]]; then
        dev="$(findmnt -n -o SOURCE "$mnt" 2>/dev/null | head -n1 || true)"
        dev="${dev%%\[*}"
        if [[ "$dev" == /dev/* ]]; then
          pk="$(parent_disk_for_dev "$dev")"
          [[ -n "$pk" ]] && seen["$pk"]=1
          base="$(basename "$dev")"
          [[ -n "$base" ]] && seen["$base"]=1
        fi
      fi
    done

    if [[ -r /proc/swaps ]]; then
      while read -r dev _; do
        [[ "$dev" == /dev/* ]] || continue
        pk="$(parent_disk_for_dev "$dev")"
        [[ -n "$pk" ]] && seen["$pk"]=1
      done < <(awk 'NR>1 {print $1, $2}' /proc/swaps 2>/dev/null || true)
    fi

    if [[ -n "${FOUND_ISO_PATH:-}" && -e "${FOUND_ISO_PATH:-}" ]]; then
      dev="$(df -P "$FOUND_ISO_PATH" 2>/dev/null | awk 'NR==2 {print $1}' || true)"
      if [[ "$dev" == /dev/* ]]; then
        pk="$(parent_disk_for_dev "$dev")"
        [[ -n "$pk" ]] && seen["$pk"]=1
      fi
    fi
  fi

  local out=""
  for pk in "${!seen[@]}"; do
    out+="${out:+,}$pk"
  done
  printf '%s' "$out"
}

# ------------------------------------------------------------------------------
# Autonomiczne wyszukiwanie obrazu ISO Ubuntu (najpierw d/dow, potem partycje, na końcu download)
# ------------------------------------------------------------------------------
FOUND_ISO_PATH=""
ISO_SOURCE_DESC=""

find_iso_in_roots_python() {
  python3 - "$@" <<'PY'
import os, re, sys

roots = sys.argv[1:]
min_size = int(os.environ.get("JARVIS_ISO_MIN_BYTES", str(1_500_000_000)))
best = None

def score_candidate(path, dir_idx):
    name = os.path.basename(path).lower()
    if not name.endswith(".iso") or "ubuntu" not in name:
        return None
    try:
        st = os.stat(path)
    except OSError:
        return None
    if not os.path.isfile(path) or st.st_size < min_size:
        return None
    is_desktop = 1 if "desktop" in name else 0
    is_amd64 = 1 if ("amd64" in name or "x86_64" in name) else 0
    is_server = 1 if "server" in name else 0
    in_dow = 1 if any(seg in path.lower() for seg in ("/dow", "/downloads", "/pobrane")) else 0
    ver = 0
    m = re.search(r"(\d{2})\.(\d{2})(?:\.(\d+))?", name)
    if m:
        ver = int(m.group(1)) * 10000 + int(m.group(2)) * 100 + int(m.group(3) or 0)
    return (is_desktop, is_amd64, 1 - is_server, in_dow, ver, -dir_idx, st.st_mtime, path, st.st_size)

seen_real = set()
for dir_idx, root in enumerate(roots):
    if not root or not os.path.isdir(root):
        continue
    root = os.path.abspath(root)
    base_depth = root.rstrip(os.sep).count(os.sep)
    for cur, dirs, files in os.walk(root):
        cur_depth = cur.rstrip(os.sep).count(os.sep) - base_depth
        if cur_depth >= 3:
            dirs[:] = []
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in ("Windows", "Program Files", "Program Files (x86)", "$RECYCLE.BIN", "System Volume Information")]
        for fn in files:
            if not fn.lower().endswith(".iso"):
                continue
            full = os.path.join(cur, fn)
            try:
                real = os.path.realpath(full)
            except OSError:
                real = full
            if real in seen_real:
                continue
            seen_real.add(real)
            sc = score_candidate(full, dir_idx)
            if sc is not None and (best is None or sc > best):
                best = sc

if best is not None:
    print(f"{best[7]}\t{best[8]}")
PY
}

build_iso_search_roots() {
  local -a raw=()
  local -a out=()
  local -A seen=()

  if [[ -n "${JARVIS_USB_ISO_SEARCH_DIRS:-}" ]]; then
    local IFS=':'
    for r in $JARVIS_USB_ISO_SEARCH_DIRS; do
      [[ -n "$r" ]] && raw+=("$r")
    done
  else
    shopt -s nullglob
    raw+=(
      "$HOST_HOME"/d/dow*
      "$HOST_HOME"/D/dow*
      "$HOST_HOME"/d/Dow*
      "$HOST_HOME"/D/Dow*
      /d/dow*
      /D/dow*
      /d/Dow*
      /D/Dow*
      /mnt/d/dow*
      /mnt/D/dow*
      /mnt/d/Dow*
      /mnt/D/Dow*
      /mnt/d/Downloads*
      /mnt/d/Pobrane*
      /mnt/d
      /mnt/D
      /media/"$HOST_USER"/*/dow*
      /media/"$HOST_USER"/*/Dow*
      /media/"$HOST_USER"/*/Downloads*
      /media/"$HOST_USER"/*/Pobrane*
      /media/"$HOST_USER"/*
      /media/*/dow*
      /media/*/Dow*
      /media/*/Downloads*
      /media/*/Pobrane*
      /run/media/"$HOST_USER"/*/dow*
      /run/media/"$HOST_USER"/*/Dow*
      /run/media/"$HOST_USER"/*/Downloads*
      /run/media/"$HOST_USER"/*
      "$HOST_HOME"/Downloads*
      "$HOST_HOME"/Pobrane*
      "$HOST_HOME"/dow*
      "$HOST_HOME"/Desktop
      "$HOST_HOME"/Pulpit
      "$HOST_HOME"/d
      "$HOST_HOME"/D
    )
    shopt -u nullglob
  fi

  local d
  for d in "${raw[@]}"; do
    [[ -d "$d" ]] || continue
    if [[ -z "${seen[$d]:-}" ]]; then
      seen["$d"]=1
      out+=("$d")
    fi
  done
  printf '%s\n' "${out[@]}"
}

probe_unmounted_partitions_for_iso() {
  [[ -z "${JARVIS_USB_ISO_SEARCH_DIRS:-}" ]] || return 1
  [[ "${EUID:-$(id -u)}" -eq 0 ]] || return 1
  command -v lsblk >/dev/null 2>&1 || return 1

  local probe_parts
  probe_parts="$(python3 - <<'PY'
import json, subprocess

raw = subprocess.check_output(
    ["lsblk", "-J", "-b", "-o", "NAME,PATH,FSTYPE,MOUNTPOINT,TYPE,TRAN,PKNAME,SIZE"],
    text=True,
)
data = json.loads(raw)

def walk(nodes, parent_tran=""):
    for n in nodes:
        tran = n.get("tran") or parent_tran
        typ = n.get("type")
        fstype = (n.get("fstype") or "").lower()
        mnt = n.get("mountpoint")
        path = n.get("path") or f"/dev/{n.get('name','')}"
        size = int(n.get("size") or 0)
        if typ == "part" and not mnt and tran != "usb" and fstype in ("ntfs", "fuseblk", "exfat", "vfat", "ext4", "xfs", "btrfs") and size >= 2_000_000_000:
            print(f"{path}\t{fstype}")
        if n.get("children"):
            walk(n["children"], tran)

walk(data.get("blockdevices", []))
PY
)"

  [[ -n "$probe_parts" ]] || return 1

  local idx=0
  while IFS=$'\t' read -r ppath pfstype; do
    [[ -n "$ppath" ]] || continue
    idx=$((idx + 1))
    local mp
    mp="$(mktemp -d /tmp/jarvis-iso-probe-XXXXXX)"
    TEMP_DIRS_CLEANUP+=("$mp")

    if mount -o ro "$ppath" "$mp" 2>/dev/null || mount -t "$pfstype" -o ro "$ppath" "$mp" 2>/dev/null; then
      local -a subroots=()
      shopt -s nullglob
      subroots=("$mp"/dow* "$mp"/Dow* "$mp"/Downloads* "$mp"/Pobrane* "$mp"/Users/*/Downloads "$mp")
      shopt -u nullglob
      local hit=""
      hit="$(find_iso_in_roots_python "${subroots[@]}" || true)"
      if [[ -n "$hit" ]]; then
        register_mount "$mp"
        FOUND_ISO_PATH="${hit%%$'\t'*}"
        ISO_SOURCE_DESC="lokalny dysk (${ppath} zamontowany wyłącznie do odczytu)"
        return 0
      fi
      umount "$mp" 2>/dev/null || umount -lf "$mp" 2>/dev/null || true
    fi
  done <<< "$probe_parts"

  return 1
}

download_fallback_ubuntu_iso() {
  local dl_dir="/var/tmp/jarvis-ubuntu-iso"
  mkdir -p "$dl_dir"
  log_info "🌐 Nie znaleziono lokalnego obrazu Ubuntu ISO — pobieram najnowszy Ubuntu 24.04 LTS Desktop..."
  local base_url="https://releases.ubuntu.com/24.04"
  local sums_file="$dl_dir/SHA256SUMS"
  curl -fsSL "$base_url/SHA256SUMS" -o "$sums_file"
  local iso_line
  iso_line="$(grep -E 'ubuntu-24\.04[^ ]*-desktop-amd64\.iso' "$sums_file" | sort -V | tail -n1 || true)"
  if [[ -z "$iso_line" ]]; then
    echo "❌ Nie udało się odczytać nazwy Ubuntu 24.04 Desktop ISO z $base_url/SHA256SUMS." >&2
    exit 1
  fi
  local expected_sha iso_name
  expected_sha="$(echo "$iso_line" | awk '{print $1}')"
  iso_name="$(echo "$iso_line" | awk '{print $2}' | sed 's/^\*//')"
  local dest="$dl_dir/$iso_name"
  curl -fL --retry 3 -C - "$base_url/$iso_name" -o "$dest"
  local actual_sha
  actual_sha="$(sha256sum "$dest" | awk '{print $1}')"
  if [[ "$actual_sha" != "$expected_sha" ]]; then
    echo "❌ Niezgodna suma SHA-256 pobranego obrazu ISO ($actual_sha != $expected_sha)" >&2
    exit 1
  fi
  FOUND_ISO_PATH="$dest"
  ISO_SOURCE_DESC="pobrany i zweryfikowany z oficjalnego releases.ubuntu.com ($iso_name)"
}

resolve_ubuntu_iso() {
  if [[ -n "$EXPLICIT_ISO" ]]; then
    if [[ ! -f "$EXPLICIT_ISO" ]]; then
      echo "❌ Wskazany plik ISO nie istnieje: $EXPLICIT_ISO" >&2
      exit 1
    fi
    FOUND_ISO_PATH="$(readlink -f "$EXPLICIT_ISO")"
    ISO_SOURCE_DESC="wskazany jawnie (--iso)"
    return 0
  fi

  local -a roots=()
  mapfile -t roots < <(build_iso_search_roots)
  local hit=""
  if [[ ${#roots[@]} -gt 0 ]]; then
    hit="$(find_iso_in_roots_python "${roots[@]}" || true)"
  fi

  if [[ -n "$hit" ]]; then
    FOUND_ISO_PATH="${hit%%$'\t'*}"
    ISO_SOURCE_DESC="lokalny katalog (${FOUND_ISO_PATH})"
    return 0
  fi

  if probe_unmounted_partitions_for_iso; then
    return 0
  fi

  if [[ "$PROBE_JSON" -eq 1 || "$DRY_RUN" -eq 1 ]]; then
    FOUND_ISO_PATH=""
    ISO_SOURCE_DESC="BRAK lokalnego ISO (w trybie --yes zostanie pobrany oficjalny Ubuntu 24.04 Desktop ISO)"
    return 0
  fi

  download_fallback_ubuntu_iso
}

# ------------------------------------------------------------------------------
# Wykrywanie pendrive'a Kingston 128 GB USB z twardą ochroną dysków wewnętrznych
# ------------------------------------------------------------------------------
select_usb_disk_json() {
  local protected_csv="$1"
  python3 - "$protected_csv" "$EXPLICIT_DEVICE" "$MIN_GB" "$MAX_GB" "$ALLOW_GENERIC_128G_USB" <<'PY'
import json, os, subprocess, sys

protected = set(x.strip() for x in sys.argv[1].split(",") if x.strip())
explicit = sys.argv[2].strip()
min_bytes = int(sys.argv[3]) * 1_000_000_000
max_bytes = int(sys.argv[4]) * 1_000_000_000
allow_generic = sys.argv[5] == "1"

raw_env = os.environ.get("JARVIS_USB_LSBLK_JSON", "").strip()
if raw_env:
    data = json.loads(raw_env)
    mock_mode = True
else:
    raw = subprocess.check_output(
        ["lsblk", "-J", "-b", "-d", "-o", "NAME,PATH,SIZE,RM,TRAN,VENDOR,MODEL,SERIAL,TYPE"],
        text=True,
    )
    data = json.loads(raw)
    mock_mode = False

def read_udev(path):
    if mock_mode:
        return ""
    try:
        return subprocess.check_output(
            ["udevadm", "info", "--query=property", f"--name={path}"],
            stderr=subprocess.DEVNULL,
            text=True,
        )
    except Exception:
        return ""

def sys_usb(name):
    if mock_mode:
        return False
    p = f"/sys/block/{name}"
    try:
        return "/usb" in os.path.realpath(p)
    except Exception:
        return False

candidates = []
all_disks = []

for dev in data.get("blockdevices", []):
    name = str(dev.get("name") or "").strip()
    path = str(dev.get("path") or f"/dev/{name}").strip()
    dtype = str(dev.get("type") or "").strip().lower()
    if not name or dtype not in ("disk", ""):
        continue
    if name.startswith("loop") or name.startswith("zram") or name.startswith("sr"):
        continue
    size = int(dev.get("size") or 0)
    tran = str(dev.get("tran") or "").strip().lower()
    vendor = str(dev.get("vendor") or "").strip()
    model = str(dev.get("model") or "").strip()
    serial = str(dev.get("serial") or "").strip()
    rm = bool(dev.get("rm"))
    udev_txt = read_udev(path)
    is_usb = (tran == "usb") or ("ID_BUS=usb" in udev_txt) or sys_usb(name)
    is_protected = (name in protected) or (path in protected)
    ident = " ".join([vendor, model, serial, udev_txt]).lower()
    is_kingston = ("kingston" in ident) or ("datatraveler" in ident)
    info = {
        "name": name,
        "path": path,
        "size": size,
        "size_gb": round(size / 1_000_000_000, 1),
        "tran": tran or ("usb" if is_usb else "unknown"),
        "rm": rm,
        "vendor": vendor,
        "model": model,
        "serial": serial,
        "is_usb": is_usb,
        "is_protected": is_protected,
        "is_kingston": is_kingston,
        "in_size_range": (min_bytes <= size <= max_bytes),
    }
    all_disks.append(info)
    if not is_protected and is_usb and info["in_size_range"]:
        candidates.append(info)

def fail(msg):
    sys.stderr.write(json.dumps({"ok": False, "error": msg, "all_disks": all_disks, "protected": sorted(protected)}, ensure_ascii=False) + "\n")
    sys.exit(1)

if explicit:
    exp_base = os.path.basename(explicit)
    matched = [d for d in all_disks if d["path"] == explicit or d["name"] == exp_base]
    if not matched:
        fail(f"❌ Wskazane urządzenie {explicit} nie istnieje wśród dysków blokowych.")
    d = matched[0]
    if d["is_protected"]:
        fail(f"🛑 BLOKADA BEZPIECZEŃSTWA: Dysk {d['path']} jest dyskiem chronionym (system/home/swap/ISO) — odrzucono!")
    if not d["is_usb"]:
        fail(f"🛑 BLOKADA BEZPIECZEŃSTWA: Dysk {d['path']} (magistrala: {d['tran']}) NIE jest pendrive'em USB — odrzucono dysk wewnętrzny!")
    if not d["in_size_range"]:
        fail(f"❌ Dysk USB {d['path']} ma rozmiar {d['size_gb']} GB poza oczekiwanym zakresem {sys.argv[3]}–{sys.argv[4]} GB.")
    print(json.dumps({"ok": True, "selected": d, "candidates": candidates, "protected": sorted(protected)}, ensure_ascii=False))
    sys.exit(0)

kingston_matches = [d for d in candidates if d["is_kingston"]]
if len(kingston_matches) == 1:
    print(json.dumps({"ok": True, "selected": kingston_matches[0], "candidates": candidates, "protected": sorted(protected)}, ensure_ascii=False))
    sys.exit(0)
if len(kingston_matches) > 1:
    fail("❌ Wykryto wiele pendrive'ów Kingston ~128 GB naraz. Odłącz pozostałe albo podaj jawnie --device /dev/sdX.")

if len(candidates) == 1:
    d = candidates[0]
    if allow_generic:
        print(json.dumps({"ok": True, "selected": d, "candidates": candidates, "protected": sorted(protected), "generic_fallback": True}, ensure_ascii=False))
        sys.exit(0)
    print(json.dumps({"ok": False, "needs_generic_confirm": True, "selected": d, "candidates": candidates, "protected": sorted(protected)}, ensure_ascii=False))
    sys.exit(3)

if not candidates:
    fail("❌ Nie znaleziono podłączonego pendrive'a USB ~128 GB (wszystkie dyski wewnętrzne są chronione). Sprawdź port USB i uruchom ponownie.")
fail("❌ Wykryto kilka dysków USB ~128 GB i żaden nie zgłasza wprost marki Kingston. Użyj --device /dev/sdX.")
PY
}

# Wykonaj wyszukanie ISO najpierw, aby jego dysk również trafił na listę chronioną!
resolve_ubuntu_iso
PROTECTED_CSV="$(collect_protected_disks_csv)"

set +e
USB_PROBE_OUT="$(select_usb_disk_json "$PROTECTED_CSV")"
USB_RC=$?
set -e

if [[ "$USB_RC" -eq 3 ]]; then
  GENERIC_PATH="$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["selected"]["path"])' "$USB_PROBE_OUT")"
  GENERIC_DESC="$(python3 -c 'import json,sys; d=json.loads(sys.argv[1])["selected"]; print("%s (%s GB, %s)" % (d.get("path",""), d.get("size_gb","?"), (d.get("vendor","") + " " + d.get("model","")).strip()))' "$USB_PROBE_OUT")"
  if [[ "$AUTO_YES" -eq 1 && "$PROBE_JSON" -eq 0 ]]; then
    # Wykryto dokładnie JEDEN niezamontowany/niechroniony pendrive USB ~128 GB; potwierdź w trybie --yes tylko jeśli istnieje 1 kandydat USB ~128 GB
    ALLOW_GENERIC_128G_USB=1
    USB_PROBE_OUT="$(select_usb_disk_json "$PROTECTED_CSV")"
    USB_RC=0
  elif [[ -t 0 && "$PROBE_JSON" -eq 0 && "$DRY_RUN" -eq 0 ]]; then
    read -r -p "⚠ Wykryto jeden pendrive USB ~128 GB bez nazwy 'Kingston' w identyfikatorze: ${GENERIC_DESC}. Kontynuować na tym dysku? [t/N]: " ans
    if [[ "$ans" =~ ^[TtYy]$ ]]; then
      ALLOW_GENERIC_128G_USB=1
      USB_PROBE_OUT="$(select_usb_disk_json "$PROTECTED_CSV")"
      USB_RC=0
    else
      echo "❌ Anulowano przez użytkownika." >&2
      exit 1
    fi
  else
    echo "⚠ Wykryto pojedynczy pendrive USB ~128 GB bez ciągu Kingston (${GENERIC_DESC}). Użyj --allow-generic-128g-usb lub --device ${GENERIC_PATH}." >&2
    exit 1
  fi
elif [[ "$USB_RC" -ne 0 ]]; then
  exit "$USB_RC"
fi

TARGET_DISK="$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["selected"]["path"])' "$USB_PROBE_OUT")"
TARGET_SIZE_GB="$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["selected"]["size_gb"])' "$USB_PROBE_OUT")"
TARGET_DESC="$(python3 -c 'import json,sys; d=json.loads(sys.argv[1])["selected"]; print((d.get("vendor","") + " " + d.get("model","")).strip() or "Kingston USB")' "$USB_PROBE_OUT")"

if [[ "$PROBE_JSON" -eq 1 ]]; then
  python3 - "$USB_PROBE_OUT" "$FOUND_ISO_PATH" "$ISO_SOURCE_DESC" "$TARGET_USER" "$TARGET_HOSTNAME" <<'PY'
import json, sys
res = json.loads(sys.argv[1])
res["iso"] = sys.argv[2] or None
res["iso_source"] = sys.argv[3]
res["target_user"] = sys.argv[4]
res["target_hostname"] = sys.argv[5]
print(json.dumps(res, ensure_ascii=False, indent=2))
PY
  exit 0
fi

echo "======================================================================"
echo "  🚀 JARVIS OS — Instalacja Ubuntu Desktop + JARVIS v${VERSION} na USB"
echo "======================================================================"
echo "  • Pendrive docelowy : ${TARGET_DISK} (${TARGET_SIZE_GB} GB | ${TARGET_DESC})"
echo "  • Dyski chronione   : ${PROTECTED_CSV:-brak} (NIETYKALNE)"
echo "  • Obraz Ubuntu ISO  : ${FOUND_ISO_PATH:-zostanie pobrany 24.04 LTS} (${ISO_SOURCE_DESC})"
echo "  • Konto & Hostname  : ${TARGET_USER}@${TARGET_HOSTNAME}"
echo "  • Partycja danych   : cały pendrive jako system + /home/${TARGET_USER}/MojeDane"
if [[ "$EXFAT_GB" -gt 0 ]]; then
  echo "  • Dodatkowa exFAT   : ${EXFAT_GB} GiB dla Windows"
fi
echo "======================================================================"

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "✅ [DRY-RUN] Plan zweryfikowany poprawnie. Żaden dysk nie został zmodyfikowany."
  exit 0
fi

if [[ "$AUTO_YES" -ne 1 ]]; then
  if [[ -t 0 ]]; then
    read -r -p "⚠ WSZYSTKIE DANE na ${TARGET_DISK} (${TARGET_DESC}) zostaną usunięte! Wpisz TAK, aby kontynuować: " confirm
    [[ "$confirm" == "TAK" ]] || { echo "❌ Anulowano."; exit 1; }
  else
    echo "❌ Tryb nieinteraktywny wymaga flagi --yes (lub --dry-run do podglądu)." >&2
    exit 2
  fi
else
  echo "⏳ [TRYB AUTONOMICZNY --yes] Rozpoczynam formatowanie ${TARGET_DISK} za 8 sekund (Ctrl+C przerywa)..."
  for s in 8 7 6 5 4 3 2 1; do
    printf "\r   Start za %ds... " "$s"
    sleep 1
  done
  echo ""
fi

# ------------------------------------------------------------------------------
# Krok 1: Wymagane pakiety gospodarza (hosta)
# ------------------------------------------------------------------------------
echo "▶ [1/6] Sprawdzam narzędzia systemowe gospodarza..."
export DEBIAN_FRONTEND=noninteractive
NEED_HOST_PKGS=()
command -v parted >/dev/null 2>&1 || NEED_HOST_PKGS+=(parted)
command -v sgdisk >/dev/null 2>&1 || NEED_HOST_PKGS+=(gdisk)
command -v mkfs.vfat >/dev/null 2>&1 || NEED_HOST_PKGS+=(dosfstools)
command -v mkfs.ext4 >/dev/null 2>&1 || NEED_HOST_PKGS+=(e2fsprogs)
command -v rsync >/dev/null 2>&1 || NEED_HOST_PKGS+=(rsync)
command -v unsquashfs >/dev/null 2>&1 || NEED_HOST_PKGS+=(squashfs-tools)
command -v curl >/dev/null 2>&1 || NEED_HOST_PKGS+=(curl ca-certificates)
command -v mount.ntfs >/dev/null 2>&1 || NEED_HOST_PKGS+=(ntfs-3g)
if [[ "$EXFAT_GB" -gt 0 ]] && ! command -v mkfs.exfat >/dev/null 2>&1; then
  NEED_HOST_PKGS+=(exfatprogs)
fi
if [[ ${#NEED_HOST_PKGS[@]} -gt 0 ]]; then
  apt-get update -qq
  apt-get install -y "${NEED_HOST_PKGS[@]}"
fi

# Upewnij się po raz drugi na hoście (gdy ISO było dopiero pobierane), że ISO istnieje
if [[ -z "$FOUND_ISO_PATH" || ! -f "$FOUND_ISO_PATH" ]]; then
  echo "❌ Brak prawidłowego obrazu Ubuntu ISO." >&2
  exit 1
fi

# ------------------------------------------------------------------------------
# Krok 2: Partycjonowanie GPT (BIOS + UEFI) i formatowanie pendrive'a Kingston
# ------------------------------------------------------------------------------
echo "▶ [2/6] Odmontowuję stare partycje i formatuję ${TARGET_DISK}..."
while read -r pnode; do
  [[ -n "$pnode" ]] || continue
  umount "$pnode" 2>/dev/null || umount -lf "$pnode" 2>/dev/null || true
done < <(lsblk -nr -o PATH "$TARGET_DISK" | tail -n +2)

wipefs -a "$TARGET_DISK" >/dev/null 2>&1 || true
sgdisk --zap-all "$TARGET_DISK" >/dev/null 2>&1 || true

parted -s -a optimal "$TARGET_DISK" mklabel gpt
parted -s -a optimal "$TARGET_DISK" mkpart JARVIS_BIOS 1MiB 3MiB
parted -s -a optimal "$TARGET_DISK" set 1 bios_grub on
parted -s -a optimal "$TARGET_DISK" mkpart JARVIS_EFI fat32 3MiB 515MiB
parted -s -a optimal "$TARGET_DISK" set 2 esp on
parted -s -a optimal "$TARGET_DISK" set 2 boot on

if [[ "$EXFAT_GB" -gt 0 ]]; then
  EXFAT_MIB=$((EXFAT_GB * 1024))
  parted -s -a optimal "$TARGET_DISK" mkpart JARVIS_OS ext4 515MiB "-${EXFAT_MIB}MiB"
  parted -s -a optimal "$TARGET_DISK" mkpart JARVIS_DANE "-${EXFAT_MIB}MiB" 100%
else
  parted -s -a optimal "$TARGET_DISK" mkpart JARVIS_OS ext4 515MiB 100%
fi

partprobe "$TARGET_DISK" >/dev/null 2>&1 || true
udevadm settle --timeout=15 >/dev/null 2>&1 || sleep 2

part_path() {
  local disk="$1" idx="$2"
  if [[ "$disk" =~ [0-9]$ ]]; then
    printf '%sp%s' "$disk" "$idx"
  else
    printf '%s%s' "$disk" "$idx"
  fi
}

PART_EFI="$(part_path "$TARGET_DISK" 2)"
PART_ROOT="$(part_path "$TARGET_DISK" 3)"
PART_EXFAT=""
if [[ "$EXFAT_GB" -gt 0 ]]; then
  PART_EXFAT="$(part_path "$TARGET_DISK" 4)"
fi

for _ in $(seq 1 15); do
  [[ -b "$PART_EFI" && -b "$PART_ROOT" ]] && break
  sleep 1
done
[[ -b "$PART_EFI" && -b "$PART_ROOT" ]] || { echo "❌ Partycje docelowe nie pojawiły się po partycjonowaniu." >&2; exit 1; }

mkfs.vfat -F 32 -n JARVIS_EFI "$PART_EFI" >/dev/null
mkfs.ext4 -F -L JARVIS_OS -m 1 "$PART_ROOT" >/dev/null
if [[ -n "$PART_EXFAT" && -b "$PART_EXFAT" ]]; then
  mkfs.exfat -n JARVIS_DANE "$PART_EXFAT" >/dev/null
fi

UUID_EFI="$(blkid -s UUID -o value "$PART_EFI")"
UUID_ROOT="$(blkid -s UUID -o value "$PART_ROOT")"
UUID_EXFAT=""
if [[ -n "$PART_EXFAT" && -b "$PART_EXFAT" ]]; then
  UUID_EXFAT="$(blkid -s UUID -o value "$PART_EXFAT")"
fi

# ------------------------------------------------------------------------------
# Krok 3: Rozpakowanie pełnego systemu Ubuntu z ISO (24.04 layered + 22.04 classic)
# ------------------------------------------------------------------------------
echo "▶ [3/6] Montuję partycje i wypakowuję system Ubuntu z ISO na pendrive..."
WORK_ROOT="$(mktemp -d /mnt/jarvis-usb-XXXXXX)"
MNT_ROOT="$WORK_ROOT/target"
MNT_ISO="$WORK_ROOT/iso"
MNT_LAYERS="$WORK_ROOT/layers"
MNT_MERGED="$WORK_ROOT/merged"
mkdir -p "$MNT_ROOT" "$MNT_ISO" "$MNT_LAYERS" "$MNT_MERGED"
TEMP_DIRS_CLEANUP+=("$WORK_ROOT")

mount -o noatime,commit=30 "$PART_ROOT" "$MNT_ROOT"
register_mount "$MNT_ROOT"
mkdir -p "$MNT_ROOT/boot/efi"
mount -o umask=0077,noatime "$PART_EFI" "$MNT_ROOT/boot/efi"
register_mount "$MNT_ROOT/boot/efi"

if ! mount -o loop,ro "$FOUND_ISO_PATH" "$MNT_ISO" 2>/dev/null; then
  ISO_LOOP="$(losetup --show -Pf -r "$FOUND_ISO_PATH")"
  LOOP_CLEANUP+=("$ISO_LOOP")
  mount -o ro "${ISO_LOOP}p1" "$MNT_ISO"
fi
register_mount "$MNT_ISO"

if [[ -f "$MNT_ISO/casper/filesystem.squashfs" ]]; then
  SQ_MNT="$MNT_LAYERS/classic"
  mkdir -p "$SQ_MNT"
  mount -t squashfs -o loop,ro "$MNT_ISO/casper/filesystem.squashfs" "$SQ_MNT"
  register_mount "$SQ_MNT"
  rsync -aHAX --numeric-ids --info=progress2 "$SQ_MNT"/ "$MNT_ROOT"/
elif [[ -f "$MNT_ISO/casper/minimal.squashfs" ]]; then
  declare -a SQ_FILES=("$MNT_ISO/casper/minimal.squashfs")
  [[ -f "$MNT_ISO/casper/minimal.standard.squashfs" ]] && SQ_FILES+=("$MNT_ISO/casper/minimal.standard.squashfs")
  if [[ -f "$MNT_ISO/casper/minimal.standard.en.squashfs" ]]; then
    SQ_FILES+=("$MNT_ISO/casper/minimal.standard.en.squashfs")
  elif [[ -f "$MNT_ISO/casper/minimal.standard.no-languages.squashfs" ]]; then
    SQ_FILES+=("$MNT_ISO/casper/minimal.standard.no-languages.squashfs")
  fi

  declare -a LOWER_DIRS=()
  idx=0
  for sf in "${SQ_FILES[@]}"; do
    idx=$((idx + 1))
    lp="$MNT_LAYERS/layer_${idx}"
    mkdir -p "$lp"
    mount -t squashfs -o loop,ro "$sf" "$lp"
    register_mount "$lp"
    LOWER_DIRS=("$lp" "${LOWER_DIRS[@]}")
  done

  LOWER_JOINED="$(IFS=:; echo "${LOWER_DIRS[*]}")"
  if mount -t overlay overlay -o "lowerdir=${LOWER_JOINED}" "$MNT_MERGED" 2>/dev/null; then
    register_mount "$MNT_MERGED"
    rsync -aHAX --numeric-ids --info=progress2 "$MNT_MERGED"/ "$MNT_ROOT"/
  else
    echo "ℹ OverlayFS niedostępny na hoście — wypakowuję warstwy przez unsquashfs..."
    for sf in "${SQ_FILES[@]}"; do
      unsquashfs -f -d "$MNT_ROOT" "$sf"
    done
  fi
else
  echo "❌ Obraz ISO ($FOUND_ISO_PATH) nie zawiera rozpoznanego /casper/*.squashfs." >&2
  exit 1
fi

chmod 0755 "$MNT_ROOT"

# Skopiuj profil hasła, konfigurację Wi-Fi i istniejącą konfigurację JARVIS z hosta
HOST_SHADOW_LINE=""
if [[ "$TARGET_USER" == "$HOST_USER" && -r /etc/shadow ]]; then
  HOST_SHADOW_LINE="$(awk -F: -v u="$HOST_USER" '$1 == u { print $2; exit }' /etc/shadow 2>/dev/null || true)"
fi
HOST_TIMEZONE="Europe/Warsaw"
if [[ -r /etc/timezone ]]; then
  HOST_TIMEZONE="$(tr -d '[:space:]' < /etc/timezone)"
  [[ -n "$HOST_TIMEZONE" ]] || HOST_TIMEZONE="Europe/Warsaw"
fi

if [[ -d /etc/NetworkManager/system-connections ]]; then
  mkdir -p "$MNT_ROOT/etc/NetworkManager/system-connections"
  cp -a /etc/NetworkManager/system-connections/. "$MNT_ROOT/etc/NetworkManager/system-connections/" 2>/dev/null || true
  chmod 700 "$MNT_ROOT/etc/NetworkManager/system-connections"
  chmod 600 "$MNT_ROOT/etc/NetworkManager/system-connections/"* 2>/dev/null || true
fi

# ------------------------------------------------------------------------------
# Krok 4: Konfiguracja systemu Ubuntu na USB (chroot), jądro, GRUB BIOS+UEFI, flash profile
# ------------------------------------------------------------------------------
echo "▶ [4/6] Konfiguruję system Ubuntu (chroot), initramfs USB, bootloader BIOS+UEFI..."
mkdir -p "$MNT_ROOT/cdrom" "$MNT_ROOT/dev" "$MNT_ROOT/proc" "$MNT_ROOT/sys" "$MNT_ROOT/run" "$MNT_ROOT/tmp"
chmod 1777 "$MNT_ROOT/tmp"

mount --bind "$MNT_ISO" "$MNT_ROOT/cdrom"
register_mount "$MNT_ROOT/cdrom"
mount --bind /dev "$MNT_ROOT/dev"
register_mount "$MNT_ROOT/dev"
mount --bind /dev/pts "$MNT_ROOT/dev/pts"
register_mount "$MNT_ROOT/dev/pts"
mount -t proc proc "$MNT_ROOT/proc"
register_mount "$MNT_ROOT/proc"
mount -t sysfs sysfs "$MNT_ROOT/sys"
register_mount "$MNT_ROOT/sys"
mount -t tmpfs tmpfs "$MNT_ROOT/run"
register_mount "$MNT_ROOT/run"

mkdir -p "$MNT_ROOT/run/systemd/resolve"
if [[ -f /etc/resolv.conf ]]; then
  rm -f "$MNT_ROOT/etc/resolv.conf"
  cp -L /etc/resolv.conf "$MNT_ROOT/etc/resolv.conf"
  cp -L /etc/resolv.conf "$MNT_ROOT/run/systemd/resolve/stub-resolv.conf" 2>/dev/null || true
fi

cat > "$MNT_ROOT/tmp/jarvis-usb-setup.sh" <<'CHROOT_EOF'
#!/usr/bin/env bash
set -Eeuo pipefail
export DEBIAN_FRONTEND=noninteractive
export HOME=/root
export LC_ALL=C.UTF-8

CODENAME="$(. /etc/os-release 2>/dev/null && echo "${VERSION_CODENAME:-noble}" || echo "noble")"
echo "▶ Konfiguracja Ubuntu ($CODENAME) wewnątrz pendrive'a..."

# 1. Wyłącz cloud-init i usuń pozostałości trybu Live
mkdir -p /etc/cloud
touch /etc/cloud/cloud-init.disabled

if [[ -f /etc/gdm3/custom.conf ]]; then
  sed -i -E '/^(AutomaticLoginEnable|AutomaticLogin|TimedLoginEnable|TimedLogin)=/d' /etc/gdm3/custom.conf || true
fi

# Usuń pakiety typowo instalacyjne/Live jeśli znajdują się w warstwie
for pkg in casper lupin-casper ubiquity ubiquity-casper ubiquity-frontend-gtk live-boot; do
  if dpkg-query -W -f='${Status}' "$pkg" 2>/dev/null | grep -q "install ok installed"; then
    apt-get purge -y "$pkg" || true
  fi
done

# 2. Konfiguracja repozytoriów APT (DEB822 ubuntu.sources na 24.04+ lub sources.list na 22.04)
mkdir -p /etc/apt/sources.list.d
rm -f /etc/apt/sources.list.d/*cdrom* 2>/dev/null || true
if [[ -f /etc/apt/sources.list.d/ubuntu.sources ]]; then
  sed -i -E 's|^Components:.*|Components: main restricted universe multiverse|' /etc/apt/sources.list.d/ubuntu.sources || true
  : > /etc/apt/sources.list
else
  cat > /etc/apt/sources.list <<EOF
deb http://archive.ubuntu.com/ubuntu ${CODENAME} main restricted universe multiverse
deb http://archive.ubuntu.com/ubuntu ${CODENAME}-updates main restricted universe multiverse
deb http://archive.ubuntu.com/ubuntu ${CODENAME}-security main restricted universe multiverse
EOF
fi
if [[ -d /cdrom/dists ]]; then
  echo "deb [trusted=yes] file:/cdrom ${CODENAME} main restricted" > /etc/apt/sources.list.d/00-jarvis-cdrom.list
fi
apt-get update -qq || true

# 3. FSTAB pod UUID pendrive'a + noatime + tmpfs
cat > /etc/fstab <<EOF
# Wygenerowano automatycznie przez instalator JARVIS OS dla pendrive Kingston 128 GB
UUID=${UUID_ROOT}  /          ext4  noatime,nodiratime,commit=30,errors=remount-ro  0  1
UUID=${UUID_EFI}   /boot/efi  vfat  umask=0077,noatime                             0  1
tmpfs              /tmp       tmpfs defaults,noatime,nosuid,nodev,size=2G          0  0
EOF
if [[ -n "${UUID_EXFAT:-}" ]]; then
  mkdir -p /mnt/MojeDane_ExFAT
  echo "UUID=${UUID_EXFAT}  /mnt/MojeDane_ExFAT  exfat  defaults,nofail,uid=1000,gid=1000,umask=0022  0  0" >> /etc/fstab
fi

# 4. Profil wydajności i ochrony kości flash pendrive'a
mkdir -p /etc/systemd/journald.conf.d /etc/sysctl.d
cat > /etc/systemd/journald.conf.d/99-jarvis-usb.conf <<'EOF'
[Journal]
Storage=volatile
RuntimeMaxUse=64M
EOF

cat > /etc/sysctl.d/99-jarvis-usb.conf <<'EOF'
vm.swappiness=10
vm.vfs_cache_pressure=50
vm.dirty_background_ratio=5
vm.dirty_ratio=10
EOF

apt-get install -y zram-tools || true
if [[ -d /etc/default ]]; then
  cat > /etc/default/zramswap <<'EOF'
ALGO=zstd
PERCENT=50
PRIORITY=100
EOF
fi

# 5. Jądro, sterowniki USB w initramfs, sieć i pełna lokalizacja PL
KERNEL_META="linux-generic"
if apt-cache show linux-generic-hwe-24.04 >/dev/null 2>&1 && [[ "$CODENAME" == "noble" ]]; then
  KERNEL_META="linux-generic-hwe-24.04"
fi

apt-get install -y \
  "$KERNEL_META" initramfs-tools zstd linux-firmware \
  network-manager locales sudo tzdata \
  grub2-common grub-pc-bin grub-efi-amd64-bin grub-efi-amd64-signed shim-signed || \
apt-get install -y \
  linux-generic initramfs-tools zstd linux-firmware \
  network-manager locales sudo tzdata \
  grub2-common grub-pc-bin grub-efi-amd64-bin

# Polskie pakiety językowe
apt-get install -y language-pack-pl language-pack-gnome-pl || true
locale-gen pl_PL.UTF-8 en_US.UTF-8 || true
update-locale LANG=pl_PL.UTF-8 LC_ALL=pl_PL.UTF-8 || true

mkdir -p /etc/default
cat > /etc/default/keyboard <<'EOF'
XKBMODEL="pc105"
XKBLAYOUT="pl"
XKBVARIANT=""
XKBOPTIONS=""
BACKSPACE="guess"
EOF

ln -sf "/usr/share/zoneinfo/${HOST_TIMEZONE:-Europe/Warsaw}" /etc/localtime
echo "${HOST_TIMEZONE:-Europe/Warsaw}" > /etc/timezone

echo "$TARGET_HOSTNAME" > /etc/hostname
cat > /etc/hosts <<EOF
127.0.0.1 localhost
127.0.1.1 ${TARGET_HOSTNAME}
::1       localhost ip6-localhost ip6-loopback
EOF
systemd-machine-id-setup || dbus-uuidgen --ensure || true

mkdir -p /etc/netplan
cat > /etc/netplan/01-network-manager-all.yaml <<'EOF'
network:
  version: 2
  renderer: NetworkManager
EOF
chmod 600 /etc/netplan/01-network-manager-all.yaml

# Moduły USB w initramfs aby pendrive wystartował bezbłędnie na każdym kontrolerze
mkdir -p /etc/initramfs-tools
for mod in usbcore usb_common usb_storage uas sd_mod xhci_hcd xhci_pci ehci_hcd ehci_pci ohci_hcd ohci_pci uhci_hcd ext4 vfat; do
  grep -qxF "$mod" /etc/initramfs-tools/modules 2>/dev/null || echo "$mod" >> /etc/initramfs-tools/modules
done
update-initramfs -c -k all || update-initramfs -u -k all

ls /boot/vmlinuz-* >/dev/null 2>&1 || { echo "❌ Brak jądra w /boot/vmlinuz-*!" >&2; exit 1; }
ls /boot/initrd.img-* >/dev/null 2>&1 || { echo "❌ Brak initrd w /boot/initrd.img-*!" >&2; exit 1; }

# Konfiguracja i instalacja hybrydowego GRUB (BIOS MBR/GPT + UEFI removable bez ruszania NVRAM laptopa)
mkdir -p /etc/default
if [[ -f /etc/default/grub ]]; then
  sed -i -E 's|^GRUB_CMDLINE_LINUX_DEFAULT=.*|GRUB_CMDLINE_LINUX_DEFAULT="quiet splash usbcore.autosuspend=-1 rootdelay=5"|' /etc/default/grub
else
  cat > /etc/default/grub <<'EOF'
GRUB_DEFAULT=0
GRUB_TIMEOUT_STYLE=menu
GRUB_TIMEOUT=3
GRUB_DISTRIBUTOR="JARVIS Ubuntu"
GRUB_CMDLINE_LINUX_DEFAULT="quiet splash usbcore.autosuspend=-1 rootdelay=5"
GRUB_CMDLINE_LINUX=""
EOF
fi
grep -qxF 'GRUB_DISABLE_OS_PROBER=true' /etc/default/grub || echo 'GRUB_DISABLE_OS_PROBER=true' >> /etc/default/grub

grub-install --target=i386-pc --boot-directory=/boot --recheck "$TARGET_DISK"
grub-install --target=x86_64-efi --efi-directory=/boot/efi --boot-directory=/boot --removable --no-nvram --recheck
update-grub

[[ -s /boot/grub/grub.cfg ]] || { echo "❌ Brak wygenerowanego /boot/grub/grub.cfg!" >&2; exit 1; }
[[ -s /boot/efi/EFI/BOOT/BOOTX64.EFI || -s /boot/efi/EFI/BOOT/bootx64.efi ]] || { echo "❌ Brak /boot/efi/EFI/BOOT/BOOTX64.EFI!" >&2; exit 1; }

# 6. Konto użytkownika + główna przestrzeń danych ~/MojeDane
if ! id -u "$TARGET_USER" >/dev/null 2>&1; then
  useradd -m -s /bin/bash -G sudo,adm,dialout,cdrom,audio,video,plugdev,netdev,input,render "$TARGET_USER" || \
  useradd -m -s /bin/bash -G sudo,adm,dialout,cdrom,audio,video,plugdev,netdev "$TARGET_USER"
fi

if [[ -n "${HOST_SHADOW_LINE:-}" && "$HOST_SHADOW_LINE" != "!" && "$HOST_SHADOW_LINE" != "*" ]]; then
  usermod --password "$HOST_SHADOW_LINE" "$TARGET_USER"
else
  echo "${TARGET_USER}:jarvis" | chpasswd
fi

if [[ "$AUTOLOGIN" -eq 1 && -f /etc/gdm3/custom.conf ]]; then
  sed -i "/^\[daemon\]/a AutomaticLoginEnable=true\nAutomaticLogin=${TARGET_USER}" /etc/gdm3/custom.conf || true
fi

TARGET_HOME="/home/${TARGET_USER}"
mkdir -p "${TARGET_HOME}/MojeDane"/{Dokumenty,Projekty,Media,Pobrane,Kopie_JARVIS,Notatki} \
         "${TARGET_HOME}/.config/gtk-3.0" \
         "${TARGET_HOME}/.config/autostart" \
         "${TARGET_HOME}/.local/share/applications" \
         "${TARGET_HOME}/Desktop" \
         "${TARGET_HOME}/Pulpit"

if [[ -d /mnt/MojeDane_ExFAT && ! -e "${TARGET_HOME}/MojeDane/Dysk_Windows_exFAT" ]]; then
  ln -s /mnt/MojeDane_ExFAT "${TARGET_HOME}/MojeDane/Dysk_Windows_exFAT"
fi

if ! grep -q "MojeDane" "${TARGET_HOME}/.config/gtk-3.0/bookmarks" 2>/dev/null; then
  echo "file://${TARGET_HOME}/MojeDane MojeDane (128GB)" >> "${TARGET_HOME}/.config/gtk-3.0/bookmarks"
fi

# 7. Instalacja JARVIS v5.4.0 (.deb + repozytorium źródeł Live Voice + narzędzia głosowe i pulpitu)
echo "▶ [5/6] Instaluję dopracowanego JARVIS v${VERSION} oraz stos głosowy / Computer Use..."
apt-get install -y \
  ca-certificates curl gnupg git jq python3 python3-pip python3-venv \
  libnotify4 libnss3 libxss1 libxtst6 libatspi2.0-0 libsecret-1-0 xdg-utils \
  xdotool wmctrl scrot xclip tesseract-ocr tesseract-ocr-pol ffmpeg espeak-ng alsa-utils pulseaudio-utils || true
apt-get install -y libgtk-3-0t64 || apt-get install -y libgtk-3-0 || true

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [[ "$NODE_MAJOR" -lt 20 ]]; then
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key -o /tmp/nodesource.gpg.key
  install -d -m 0755 /etc/apt/keyrings
  gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg /tmp/nodesource.gpg.key
  rm -f /tmp/nodesource.gpg.key
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -qq
  apt-get install -y nodejs
fi

curl -fL --retry 3 "${JARVIS_RELEASE_BASE}/JARVIS.deb" -o /tmp/JARVIS.deb
if curl -fsSL "${JARVIS_RELEASE_BASE}/linux.json" -o /tmp/linux.json 2>/dev/null; then
  EXP_SHA="$(python3 -c 'import json; d=json.load(open("/tmp/linux.json")); print(d.get("debSha256") or d.get("sha256") or "")' || true)"
  ACT_SHA="$(sha256sum /tmp/JARVIS.deb | awk '{print $1}')"
  if [[ -n "$EXP_SHA" && "$ACT_SHA" != "$EXP_SHA" ]]; then
    echo "❌ Błąd SHA-256 paczki JARVIS.deb ($ACT_SHA != $EXP_SHA)" >&2
    exit 1
  fi
fi
apt-get install -y /tmp/JARVIS.deb || { dpkg -i /tmp/JARVIS.deb || apt-get install -f -y; }
rm -f /tmp/JARVIS.deb /tmp/linux.json

# Klon i kompilacja pełnego źródła (silnik Live Voice :3230 + QR Sync + Bootstrap)
if [[ ! -d "${TARGET_HOME}/Jarvis/.git" ]]; then
  git clone --depth 1 --branch main "$JARVIS_REPO_URL" "${TARGET_HOME}/Jarvis" || true
fi
chown -R "${TARGET_USER}:${TARGET_USER}" "${TARGET_HOME}"
if [[ -d "${TARGET_HOME}/Jarvis/.git" ]]; then
  su - "$TARGET_USER" -c "cd '${TARGET_HOME}/Jarvis' && npm ci --no-audit --no-fund && npm run build" || \
    echo "ℹ Ostrzeżenie: kompilacja źródeł ~/Jarvis pominięta; aplikacja JARVIS.deb (/opt/JARVIS/jarvis-ai-assistant) jest w pełni zainstalowana."
fi

# Google Colab CLI best-effort (do bezprzeglądarkowego sterowania Colab GPU)
su - "$TARGET_USER" -c "pip3 install --user --break-system-packages google-colab-cli >/dev/null 2>&1 || pip3 install --user google-colab-cli >/dev/null 2>&1 || true" || true

# Konfiguracja ~/.config/jarvis/.env
mkdir -p "${TARGET_HOME}/.config/jarvis"
chmod 700 "${TARGET_HOME}/.config/jarvis"
if [[ ! -f "${TARGET_HOME}/.config/jarvis/.env" ]]; then
  cat > "${TARGET_HOME}/.config/jarvis/.env" <<'EOF'
# JARVIS — lokalny plik kluczy API (wczytywany automatycznie przy starcie + synchronizowany z APK po QR)
# GEMINI_API_KEY=
# OPENROUTER_API_KEY=
# GROQ_API_KEY=
# CEREBRAS_API_KEY=
# MISTRAL_API_KEY=
EOF
  chmod 600 "${TARGET_HOME}/.config/jarvis/.env"
fi

# Skróty Pulpitu i Menu Aplikacji
cat > "${TARGET_HOME}/.local/share/applications/jarvis-desktop.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=JARVIS
Comment=Asystent głosowy i tekstowy JARVIS v5.4.0 (Modal-First Always-Ready)
Exec=/opt/JARVIS/jarvis-ai-assistant --no-sandbox %U
Icon=jarvis-ai-assistant
Terminal=false
Categories=Utility;AudioVideo;Development;
StartupNotify=true
EOF

cat > "${TARGET_HOME}/.local/share/applications/jarvis-live-engine.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=JARVIS Live Voice (:3230)
Comment=Pełny silnik głosowy i parowanie QR z telefonem Android APK
Exec=bash -lc 'cd "${TARGET_HOME}/Jarvis" && ./scripts/start-jarvis-live.sh --lan'
Path=${TARGET_HOME}/Jarvis
Terminal=true
Categories=Utility;AudioVideo;Development;
StartupNotify=true
EOF

cat > "${TARGET_HOME}/.local/share/applications/jarvis-moje-dane.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Moje Dane (128 GB USB)
Comment=Główny katalog dokumentów, projektów i kopii na pendrive
Exec=xdg-open "${TARGET_HOME}/MojeDane"
Icon=folder
Terminal=false
Categories=System;Utility;
EOF

for df in jarvis-desktop.desktop jarvis-live-engine.desktop jarvis-moje-dane.desktop; do
  chmod +x "${TARGET_HOME}/.local/share/applications/${df}"
  cp "${TARGET_HOME}/.local/share/applications/${df}" "${TARGET_HOME}/Desktop/${df}"
  cp "${TARGET_HOME}/.local/share/applications/${df}" "${TARGET_HOME}/Pulpit/${df}"
  chmod +x "${TARGET_HOME}/Desktop/${df}" "${TARGET_HOME}/Pulpit/${df}"
done

# Jednorazowy helper pierwszego uruchomienia (oznacza ikony jako zaufane w GNOME i otwiera JARVIS)
mkdir -p "${TARGET_HOME}/.local/bin"
cat > "${TARGET_HOME}/.local/bin/jarvis-firstboot.sh" <<EOF
#!/usr/bin/env bash
for f in "${TARGET_HOME}"/{Desktop,Pulpit}/*.desktop; do
  [ -e "\$f" ] && gio set "\$f" metadata::trusted true 2>/dev/null || true
done
rm -f "${TARGET_HOME}/.config/autostart/jarvis-firstboot.desktop"
if [ -x /opt/JARVIS/jarvis-ai-assistant ]; then
  nohup /opt/JARVIS/jarvis-ai-assistant --no-sandbox >/dev/null 2>&1 &
fi
EOF
chmod +x "${TARGET_HOME}/.local/bin/jarvis-firstboot.sh"

cat > "${TARGET_HOME}/.config/autostart/jarvis-firstboot.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=JARVIS First Boot
Exec=${TARGET_HOME}/.local/bin/jarvis-firstboot.sh
Hidden=false
NoDisplay=true
X-GNOME-Autostart-enabled=true
EOF

chown -R "${TARGET_USER}:${TARGET_USER}" "${TARGET_HOME}"

# Posprzątaj cdrom APT source i odtwórz stub-resolv
rm -f /etc/apt/sources.list.d/00-jarvis-cdrom.list
apt-get clean || true
rm -f /etc/resolv.conf
ln -sf /run/systemd/resolve/stub-resolv.conf /etc/resolv.conf
CHROOT_EOF

chmod 700 "$MNT_ROOT/tmp/jarvis-usb-setup.sh"

chroot "$MNT_ROOT" /usr/bin/env \
  TARGET_DISK="$TARGET_DISK" \
  UUID_ROOT="$UUID_ROOT" \
  UUID_EFI="$UUID_EFI" \
  UUID_EXFAT="$UUID_EXFAT" \
  TARGET_USER="$TARGET_USER" \
  TARGET_HOSTNAME="$TARGET_HOSTNAME" \
  AUTOLOGIN="$AUTOLOGIN" \
  HOST_TIMEZONE="$HOST_TIMEZONE" \
  HOST_SHADOW_LINE="$HOST_SHADOW_LINE" \
  VERSION="$VERSION" \
  JARVIS_RELEASE_BASE="$JARVIS_RELEASE_BASE" \
  JARVIS_REPO_URL="$JARVIS_REPO_URL" \
  /bin/bash /tmp/jarvis-usb-setup.sh

rm -f "$MNT_ROOT/tmp/jarvis-usb-setup.sh"

# Migracja istniejących ustawień JARVIS z gospodarza (z zachowaniem uprawnień 0700/0600, bez wyświetlania sekretów)
for cfg in "jarvis" "jarvis-ai-assistant" "JARVIS"; do
  if [[ -d "${HOST_HOME}/.config/${cfg}" ]]; then
    mkdir -p "${MNT_ROOT}/home/${TARGET_USER}/.config/${cfg}"
    cp -a "${HOST_HOME}/.config/${cfg}/." "${MNT_ROOT}/home/${TARGET_USER}/.config/${cfg}/" 2>/dev/null || true
  fi
done
TARGET_UID="$(chroot "$MNT_ROOT" id -u "$TARGET_USER")"
TARGET_GID="$(chroot "$MNT_ROOT" id -g "$TARGET_USER")"
chown -R "${TARGET_UID}:${TARGET_GID}" "${MNT_ROOT}/home/${TARGET_USER}/.config"

if [[ ! -e "${MNT_ROOT}/opt/JARVIS/jarvis-ai-assistant" ]]; then
  echo "❌ Błąd końcowy: brak zainstalowanego /opt/JARVIS/jarvis-ai-assistant w obrazie pendrive'a." >&2
  exit 1
fi

# ------------------------------------------------------------------------------
# Krok 6: Bezpieczne odmontowanie i zapis buforów
# ------------------------------------------------------------------------------
echo "▶ [6/6] Synchronizuję bufory zapisu na pendrive Kingston (może potrwać kilkanaście sekund)..."
sync
cleanup
trap - EXIT INT TERM

echo ""
echo "======================================================================"
echo "✅ GOTOWE! Twój pendrive Kingston 128 GB (${TARGET_DISK}) ma pełne Ubuntu + JARVIS v${VERSION}!"
echo "======================================================================"
echo "  • System + Twoje dane : / (UUID=${UUID_ROOT}), katalog główny ~/MojeDane"
echo "  • Rozruch hybrydowy   : BIOS + UEFI (bez ingerencji w dysk laptopa!)"
echo "  • Login               : ${TARGET_USER} (hasło takie jak na laptopie lub 'jarvis')"
echo "  • Jak uruchomić       : Uruchom ponownie laptop i naciśnij ESC (ASUS K53TK) lub F12/F8,"
echo "                          wybierz Kingston USB z listy Boot Menu."
echo "======================================================================"
