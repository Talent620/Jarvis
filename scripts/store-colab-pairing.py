#!/usr/bin/env python3
"""Read a Colab pairing URI from stdin and atomically store it outside the repo."""
import os
import re
import stat
import sys
import tempfile
from pathlib import Path
from urllib.parse import parse_qs, urlsplit


def fail(message: str) -> "NoReturn":
    print(message, file=sys.stderr)
    raise SystemExit(2)


def main() -> None:
    raw = sys.stdin.readline(16_384).strip()
    budget = sys.stdin.readline(256).strip()
    if not raw.startswith("jarvis-colab://"):
        fail("Niepoprawny kod parowania Colab.")
    parsed = urlsplit(raw)
    if parsed.username or parsed.password:
        fail("Kod parowania nie może zawierać danych logowania w adresie.")
    host = (parsed.hostname or "").lower()
    token = parse_qs(parsed.query, keep_blank_values=False).get("token", [""])[0]
    allowed = host in {"localhost", "127.0.0.1", "::1"} or host.endswith(".trycloudflare.com") or host.endswith(".ts.net")
    if not allowed or not token or len(token) < 24 or not re.fullmatch(r"[A-Za-z0-9._~-]+", token):
        fail("Kod parowania nie zawiera dozwolonego adresu HTTPS i poprawnego tokenu.")
    try:
        port = parsed.port
    except ValueError:
        fail("Kod parowania ma niepoprawny port.")
    if port is not None and host not in {"localhost", "127.0.0.1", "::1"}:
        fail("Tunele publiczne muszą korzystać z HTTPS na porcie domyślnym.")
    scheme = "http" if host in {"localhost", "127.0.0.1", "::1"} else "https"
    netloc = parsed.netloc
    base_url = f"{scheme}://{netloc}"
    if parsed.path not in ("", "/") or parsed.fragment:
        fail("Nieobsługiwany format adresu tunelu Colab.")
    if not re.fullmatch(r"(?:[0-9]+)(?:\.[0-9]+)?", budget) or not 1 <= float(budget) <= 120:
        fail("Limit CU musi być liczbą z zakresu 1–120; nie zapisano parowania.")

    config_dir = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "jarvis"
    if config_dir.is_symlink():
        fail("Odmowa zapisu: katalog konfiguracji Jarvis jest dowiązaniem symbolicznym.")
    config_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(config_dir, 0o700)
    target = config_dir / "cloud-desktop-colab.env"
    payload = f"JARVIS_COLAB_URL={base_url}\nJARVIS_COLAB_TOKEN={token}\nJARVIS_COLAB_MAX_CU={budget}\n"
    fd, temp_name = tempfile.mkstemp(prefix=".colab-pairing-", dir=config_dir)
    try:
        os.fchmod(fd, stat.S_IRUSR | stat.S_IWUSR)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_name, target)
        os.chmod(target, 0o600)
    except Exception:
        try:
            os.unlink(temp_name)
        except OSError:
            pass
        fail("Nie udało się bezpiecznie zapisać lokalnego parowania Colab.")
    print(f"Zapisano parowanie Colab poza repozytorium: {target} (tryb 0600). Token ukryty.")


if __name__ == "__main__":
    main()
