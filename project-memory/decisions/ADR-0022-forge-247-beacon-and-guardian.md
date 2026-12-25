# ADR-0022: Forge 24/7 Beacon, Uczciwe Limity i Strażnik 3-warstwowy

- **Data:** 2026-12-25
- **Status:** Accepted (branch `feat/forge-247-guardian`, przed scaleniem do `main`)
- **Kontekst:** Potrzeba bezpiecznej, darmowej (`0,00 zł`) pracy autonomicznej Jarvis Forge 24/7 pod nadzorem niezależnego Strażnika (Antigravity) bez spalania limitów planu użytkownika na ciągły polling.

## Decyzje
1. **Forge Beacon (`forge/beacon.mjs`, `GET /api/status/now`, `GET /api/status/stream`):**
   - Jeden spójny kontrakt stanu dla paska `ForgeStatusStrip`, prostego kokpitu 4 zakładek (`ForgeSimpleCockpit`), paska aplikacji (`WorkspaceStatusBar`) i watchera Strażnika.
   - Zegar i ETA bazują na medianie rzeczywistych czasów (`.jarvis-forge/beacon-eta.json`). Poniżej 3 próbek obowiązuje uczciwe `"Brak danych"` / `"uczę się tempa"`.
   - Brak pulsu (`heartbeatAge > 30 s`) wymusza stan `no_signal`.
2. **Niezawodna autonomia (`forge/nonstop-autonomous-queue.mjs`):**
   - Twardy `AbortController` + wykrywanie zawieszenia (`30 s` `no_signal`, `90 s` przerwanie bez procesów-duchów).
   - Przy `429` / wyczerpaniu limitu `worktree` i checkpoint zostają zachowane i wznowione bez utraty pracy.
   - Bezpiecznik `STOPPED_SAFE` po 3 porażkach z rzędu + adaptacyjna ochrona RAM/dysku (na hoście 3,86 GB RAM próg ≈ 618 MB).
   - Karty zmian `Przed → Po` (`/api/changes*`) oraz opcjonalna Poczekalnia przed wgraniem.
3. **Uczciwe limity i twarde tryby (`forge/provider-registry.mjs`, `forge/quota-engine.mjs`, `forge/infinity-router.mjs`):**
   - 4 tryby fail-closed: `FREE_LOCK` (`Za darmo (0 zł)`), `LOCAL_ONLY`, `SUBSCRIPTION`, `HYBRID`.
   - Trwały magazyn SQLite WAL (`quota.sqlite`) przeżywający restart `:3220`, strefy czasu `Europe/Warsaw` / `UTC` / `America/Los_Angeles` z poprawnym DST i atomową rezerwacją in-flight.
4. **Strażnik w 3 warstwach:**
   - **Warstwa 1 (0 zł):** `scripts/forge-guardian-watcher.mjs` (sidecar `forge-guardian-watcher`), co 3 min, wyzwalanie maks. 3×/noc wyłącznie na 5 twardych anomalii.
   - **Warstwa 2:** sidecary harmonogramu Antigravity (`forge-guardian-nightly` 01:30 i 04:30 `Europe/Warsaw`, `forge-guardian-morning` 07:15 `Europe/Warsaw`). Sidecary wymagają ręcznego włączenia przez właściciela w UI Automations (`~/.gemini/config/config.json` nie jest modyfikowany automatycznie).
   - **Warstwa 3:** `.agents/hooks.json` (`pre-tool-guard.mjs` + `stop-secret-scan.mjs`).
5. **Bezpieczeństwo:**
   - Usunięcie fałszywie dodatniego `exact-secret` i duplikatu `mstrl` w `forge/security.mjs`, blokada odczytu `.git/` i `.jarvis-forge/`, izolacja `bubblewrap --unshare-net` w `forge/workspace.mjs`.

## Konsekwencje
- Forge może pracować 24/7 na lokalnej Ollamie (`GTX 1050 Ti` 4 GB VRAM) lub darmowych kluczach API po ich podłączeniu.
- Zero automatycznego scalania do `main`, zero `git push` i zero płatnych API bez zgody właściciela.
