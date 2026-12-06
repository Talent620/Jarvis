#!/usr/bin/env bash
# ==============================================================================
# Google Antigravity CLI Compatibility Wrapper for Legacy CPUs (ASUS K53TK / AMD A6-3420M)
# Uruchamia natywne `agy.real` pod `qemu-x86_64` emulującym instrukcje SSE4.2/AES/AVX/PCLMULQDQ,
# bez wywoływania błędu SIGILL (go/sigill-fail-fast), z limitem RAM (GOMEMLIMIT=768MiB).
# ==============================================================================
set -euo pipefail

# Przekaż kontrolę zaktualizowanej binarki wyłącznie do agy.real (nigdy nie nadpisuj wrappera)
export AGY_CLI_DISABLE_AUTO_UPDATE="${AGY_CLI_DISABLE_AUTO_UPDATE:-true}"
export GOMEMLIMIT="${GOMEMLIMIT:-768MiB}"
export GOGC="${GOGC:-50}"

SELF_PATH="$(readlink -f "$0")"
SELF_DIR="$(dirname "$SELF_PATH")"

REAL_BIN="${AGY_REAL_BIN:-}"
if [[ -z "$REAL_BIN" ]]; then
  if [[ -x "${SELF_DIR}/agy.real" ]]; then
    REAL_BIN="${SELF_DIR}/agy.real"
  elif [[ -x "$HOME/.local/bin/agy.real" ]]; then
    REAL_BIN="$HOME/.local/bin/agy.real"
  elif [[ -x "/usr/local/bin/agy.real" ]]; then
    REAL_BIN="/usr/local/bin/agy.real"
  else
    echo "[JARVIS K53-AGY] BŁĄD: Nie znaleziono binarki 'agy.real'." >&2
    echo "[JARVIS K53-AGY] Uruchom naprawę w JARVIS -> Antigravity K53." >&2
    exit 127
  fi
fi

# Jeśli procesor wspiera pclmulqdq + aes + avx (np. nowszy CPU), uruchom natywnie
if [[ "${AGY_FORCE_QEMU:-0}" != "1" ]] && [[ -r /proc/cpuinfo ]]; then
  CPU_FLAGS="$(grep -m1 '^flags' /proc/cpuinfo || true)"
  if [[ "$CPU_FLAGS" == *"pclmulqdq"* ]] && [[ "$CPU_FLAGS" == *"aes"* ]] && [[ "$CPU_FLAGS" == *"avx"* ]]; then
    exec "$REAL_BIN" "$@"
  fi
fi

# Znajdź qemu-x86_64 w systemie
QEMU_BIN="${AGY_QEMU_BIN:-}"
if [[ -z "$QEMU_BIN" ]]; then
  for cand in /usr/bin/qemu-x86_64 /usr/bin/qemu-x86_64-static /usr/local/bin/qemu-x86_64; do
    if [[ -x "$cand" ]]; then
      QEMU_BIN="$cand"
      break
    fi
  done
  if [[ -z "$QEMU_BIN" ]]; then
    QEMU_BIN="$(command -v qemu-x86_64 || command -v qemu-x86_64-static || true)"
  fi
fi

if [[ -z "$QEMU_BIN" ]] || [[ ! -x "$QEMU_BIN" ]]; then
  echo "[JARVIS K53-AGY] BŁĄD: Procesor nie wspiera AES/AVX/PCLMULQDQ (np. AMD A6-3420M), a 'qemu-x86_64' nie jest zainstalowany." >&2
  echo "[JARVIS K53-AGY] Zainstaluj: sudo apt-get update && sudo apt-get install -y qemu-user" >&2
  exit 126
fi

# Dobierz najlepszy profil CPU w QEMU (wybierz pierwszy obsługiwany przez lokalną wersję QEMU)
QEMU_CPU="${AGY_QEMU_CPU:-}"
if [[ -z "$QEMU_CPU" ]]; then
  for profile in \
    "max" \
    "Haswell" \
    "Nehalem,+aes,+pclmulqdq,+avx,+sse4.2"; do
    if "$QEMU_BIN" -cpu "$profile" /bin/true >/dev/null 2>&1; then
      QEMU_CPU="$profile"
      break
    fi
  done
fi
QEMU_CPU="${QEMU_CPU:-Haswell}"

exec "$QEMU_BIN" -cpu "$QEMU_CPU" "$REAL_BIN" "$@"
