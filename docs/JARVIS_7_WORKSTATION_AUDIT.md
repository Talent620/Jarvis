# JARVIS 7.0 — Audyt Stacji Roboczej (Workstation Audit)

**Data audytu:** 2026-12-16 (wszystkie dane zmierzone bezpośrednio na maszynie użytkownika)

---

## 1. Parametry sprzętowe i systemowe

| Element | Zmierzona wartość | Uwagi |
|---|---|---|
| **Procesor (CPU)** | Intel(R) Core(TM) i5-3570S @ 3.10 GHz | 4 rdzenie / 4 wątki, turbo do 3800 MHz |
| **Zestaw instrukcji CPU** | `avx` (brak `avx2`) | Istotne przy doborze lekkich modeli lokalnych i kompilacji natywnych binariów |
| **Pamięć RAM + Swap** | 7,6 GiB RAM (w tym ok. 3,5 GiB użyte / 4,1 GiB dostępne w chwili audytu) + `zram0` 3,8 GiB | Dobra konfiguracja zram chroniąca przed OOM na 8 GB stacji |
| **Dysk systemowy** | `sda` 115,5 GiB (`usb`), partycje `/boot/efi` i `/` | Nośnik podpięty po USB — warto unikać zbędnego intensywnego zapisu swap/logów |
| **Jądro Linux** | `7.0.0-44-generic` | W `/proc/cmdline` obecna flaga `mitigations=off` (patrz Audyt Bezpieczeństwa) |
| **Środowisko graficzne** | LXQt na X11 (`DISPLAY=:0`) | Rozdzielczość aktywnego okna w E2E: `1916×1014` |

---

## 2. Podsystem audio (PipeWire)

Zmierzone poleceniem `pactl`:
- **Sinki (wyjścia):**
  - `48`: `alsa_output.usb-0b0e_Jabra_Link_370...` (USB Jabra Link 370)
  - `50`: `alsa_output.pci-0000_00_1b.0...` (wbudowane audio PCI)
- **Źródła (mikrofony):**
  - `49`: `alsa_input.usb-0b0e_Jabra_Link_370...mono-fallback` (16000 Hz)
  - `51`: `alsa_input.pci-0000_00_1b.0...` (wbudowane wejście audio PCI)
- **Zachowanie w teście E2E Live (`pactl list source-outputs`):**
  - Przed uruchomieniem Live: brak strumienia wejściowego (`rawLen: 0`).
  - W trakcie Live (`Ctrl+Shift+L`) oraz po przejściu między zakładkami i `Escape`: aktywny 1 strumień wejściowy (`app: "Chromium input"`, `bin: "electron"`, `media: "RecordStream"`, `muted: "no"`).
  - Po zakończeniu Live (`Ctrl+Shift+L`): strumień natychmiast zwolniony (`rawLen: 0`).

---

## 3. Usługi lokalne i bezpieczeństwo

- **Ollama:** Usługa działa; `ollama list` = **0 pobranych modeli**.
- **Electron `safeStorage` (`scratch/audit-safestorage.cjs`):** `{"available": false, "backend": "basic_text"}` — brak aktywnego daemonu keyringu (np. `gnome-keyring`) w sesji LXQt.
- **Narzędzia automatyzacji pulpitu:** Dostępne m.in. `xdotool` (`/usr/bin/xdotool`), `wmctrl`, `scrot`, `pactl`.
- **Elementy spoza obecnej iteracji (nie wykonane w tym zadaniu):** dobór/instalacja osobnej najszybszej przeglądarki na ten sprzęt oraz spolszczenie IDE Antigravity jako osobne operacje systemowe.
