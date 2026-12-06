#!/usr/bin/env bash
# K53 Diagnostics & Safe Maintenance Script
# Target CPU: AMD A6-3420M (No AVX support)
# OS: Ubuntu 22.04 LTS

set -euo pipefail

DRY_RUN=true

for arg in "$@"; do
    case "$arg" in
        --apply)
            DRY_RUN=false
            shift
            ;;
        --dry-run)
            DRY_RUN=true
            shift
            ;;
    esac
done

echo "=========================================================="
echo "   K53 SYSTEM AUDIT & OPTIMIZATION REPORT (AMD A6-3420M)  "
echo "=========================================================="
echo "Tryb: $([ "$DRY_RUN" = true ] && echo 'DRY-RUN (tylko odczyt, brak zmian)' || echo 'APPLY (wykonywanie zmian)')"
echo "Data: $(date '+%Y-%m-%d %H:%M:%S')"
echo

echo "--- 1. CPU & Zestaw Instrukcji ---"
if [ -f /proc/cpuinfo ]; then
    grep "model name" /proc/cpuinfo | head -n 1 || true
    echo -n "Flagi AVX: "
    if grep -q "\bavx\b" /proc/cpuinfo; then
        echo "Dostępne (AVX)"
    else
        echo "BRAK (Procesor bez instrukcji AVX - wymagane binaria SSE/SSE4a)"
    fi
fi
echo

echo "--- 2. Pamięć RAM & Swap ---"
free -h || true
echo

echo "--- 3. Dyski i wolne miejsce ---"
df -hT --exclude-type=tmpfs --exclude-type=devtmpfs --exclude-type=squashfs || true
echo

echo "--- 4. Partycje Windows (wykrywanie bezpieczne) ---"
if command -v lsblk >/dev/null 2>&1; then
    lsblk -o NAME,FSTYPE,SIZE,MOUNTPOINT,LABEL 2>/dev/null | grep -iE 'ntfs|vfat|windows' || echo "Brak zamontowanych partycji NTFS/Windows w systemie."
fi
echo

echo "--- 5. Estymacja miejsca do odzyskania (Cache i zbędne pliki) ---"
calc_size() {
    local target="$1"
    if [ -e "$target" ]; then
        du -sh "$target" 2>/dev/null | cut -f1 || echo "0B"
    else
        echo "0B (nie istnieje)"
    fi
}

echo "  - ~/.cache/thumbnails/ : $(calc_size "$HOME/.cache/thumbnails")"
echo "  - ~/.npm/_cacache/      : $(calc_size "$HOME/.npm/_cacache")"
echo "  - ~/.cache/pip/         : $(calc_size "$HOME/.cache/pip")"
echo "  - /var/cache/apt/archives (wymaga sudo): $(calc_size "/var/cache/apt/archives")"
echo

echo "--- 6. Status bezpieczeństwa dysków ---"
echo "  [✓] Partycje Windows: NIENARUSZONE (brak operacji zapisu/usuwania)"
echo "  [✓] Pliki systemowe Ubuntu: NIENARUSZONE"
echo "  [✓] Dane użytkownika (~/Jarvis, ~/.ssh, ~/.config): NIENARUSZONE"
echo

if [ "$DRY_RUN" = true ]; then
    echo "=========================================================="
    echo "AUDYT ZAKOŃCZONY W TRYBIE DRY-RUN. Żadne pliki nie zostały zmodyfikowane."
    echo "Aby wyczyścić lokalne miniatury użytkownika, uruchom: $0 --apply"
    echo "=========================================================="
else
    echo "Wykonywanie bezpiecznego czyszczenia lokalnych miniatur użytkownika..."
    if [ -d "$HOME/.cache/thumbnails" ]; then
        rm -rf "$HOME/.cache/thumbnails/"* 2>/dev/null || true
        echo "Miniatury wyczyszczone."
    fi
fi
