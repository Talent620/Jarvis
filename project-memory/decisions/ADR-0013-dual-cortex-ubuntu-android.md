# ADR-0013: JARVIS Dual-Cortex — Autonomiczny Głosowy System Operacyjny (Ubuntu 24.04 + Android)

- **Status:** proposed
- **Data:** 2026-12-06
- **Autor:** antigravity
- **Zakres:** `live-voice/dual-cortex/*`, `live-voice/server.mjs`, `live-voice/tools.mjs`, `electron/desktop-pilot.cjs`, `electron-builder.json`, `src/lib/dualCortexClient.ts`, `src/lib/jarvisLiveClient.ts`, `src/components/DualCortexCockpit.tsx`, `src/components/More.tsx`, `src/lib/centerModel.ts`, `src/lib/navIntent.ts`, `src/lib/readinessGate.ts`, `src/lib/tools.ts`, `src/lib/permissions.ts`, `src/lib/toolSelector.ts`, `src/lib/selfManifest.ts`, `src/App.tsx`, `deploy/systemd/jarvis-dual-cortex.service`, `scripts/jarvis-dual-cortex.sh`, `package.json`, `tests/dualCortex.test.ts`

## Kontekst i Diagnoza (KROK 1–2)
Audyt maszyny Ubuntu 24.04.5 LTS oraz ekosystemu JARVIS wykazał cztery krytyczne luki między warstwą głosową (`live-voice/server.mjs`), desktopem Ubuntu (Wayland/X11) i telefonem Android:
1. Serwer głosowy `:3230` miał wyłącznie statyczne regexy repozytorium (`live-voice/tools.mjs`) bez dostępu do `systemd`, `journalctl`, okien pulpitu, PipeWire czy telefonu Android.
2. Sterownik desktopowy (`electron/desktop-pilot.cjs`) zakładał X11 (`xdotool`) i na Waylandzie (domyślnym w Ubuntu 24.04) odrzucał listowanie okien oraz skróty klawiszowe, bez wykorzystania natywnej magistrali `AT-SPI2` ani `wtype`.
3. Brakowało wspólnego grafu świadomości sytuacyjnej łączącego kontekst Ubuntu i Androida, przez co potoczne zaimki (*„to”*, *„ten błąd”*, *„przerzuć na telefon”*) nie miały punktu zaczepienia.
4. Przerwanie głosowe (`barge_in`) zatrzymywało jedynie mowę TTS/LLM zamiast korygować w locie wykonywaną akcję systemową (*„czekaj, nie to okno, to drugie”*).

## Decyzja (Architektura Dual-Cortex)
1. **Adaptacyjna kaskada Ubuntu (`live-voice/dual-cortex/ubuntu-driver.mjs` + `electron/desktop-pilot.cjs`):**
   - Tier 0 (5–60 ms, 0 LLM): `systemctl --user`, `journalctl --user`, `wpctl` (PipeWire) / `pactl` / `playerctl` (w tym przełączanie słuchawek BT i mikrofonu), `wl-clipboard`/`xclip`, skaner ostatnich projektów.
   - Tier 1: Magistrala `AT-SPI2` działająca jednakowo na Waylandzie i X11 (`grab_focus`, `do_action`) z bezwzględnym blokowaniem pól `password text` oraz okien Polkit/Keyring.
   - Tier 2: Hybrydowe wejście `wtype` / `ydotool` (Wayland) ↔ `xdotool` (X11), zawsze przez `execFile`/`spawn(..., { shell: false })`.
2. **Dwutorowy Most Androida (`live-voice/dual-cortex/android-bridge.mjs` + `src/lib/dualCortexClient.ts`):**
   - Ścieżka A: WebSocket Peer RPC (`peer_hello`, `peer_state_sync`, `peer_rpc_request`, `cortex_handoff_received`) po prywatnej sieci Wi-Fi/Tailscale z obsługą przycisków słuchawek Bluetooth (`MediaSession`) i `WakeLock`.
   - Ścieżka B: Natywne Wireless/USB `adb` z parserem `parseAndroidUiAutomatorXml` redagującym pola haseł do `[PASSWORD_BLOCKED]`.
3. **Wspólny Stan, Resolver Deiktyczny i Pętla Egzekucji (`world-state.mjs`, `executor.mjs`):**
   - Wspólna kolejka transferu `sharedDrop` (`/api/cortex/*`) oraz deterministyczny resolver polskich poleceń potocznych + korekta kursu Barge-In w locie.
   - Zewnętrzna komunikacja (np. odpowiedź na WhatsAppie, instalacja/restart pakietu) zawsze przechodzi przez twardą bramkę potwierdzenia (`tool_confirmation_required`).
4. **Autostart `systemd --user` i jednokomendowy starter:**
   - `deploy/systemd/jarvis-dual-cortex.service` + `scripts/jarvis-dual-cortex.sh` (`npm run dual-cortex`).

## Konsekwencje
- **Pozytywne:** Jednolita obsługa Ubuntu 24.04 (Wayland i X11) oraz telefonu Android z jednego toru głosowego Full-Duplex `:3230` bez nowych zależności w `package.json`, z zachowaniem `chrome 79 / ES2019` w `src/` i pełnej wstecznej kompatybilności istniejących testów.
- **Ograniczenia / do weryfikacji u użytkownika:** Fizyczne testy Bluetooth AVRCP, realnego sesyjnego `/dev/uinput` na desktopie Wayland oraz parowania telefonu poza symulatorem WS wymagają uruchomienia na docelowej parze laptop+telefon użytkownika (`--check` i `adb`).
