# JARVIS 7.0 — Raport Ewolucji: Darmowe Limity (0,00 PLN), Rozmowa Na Żywo i Zatwierdzanie Głosem

Data: `2026-12-21` | Gałąź: `feat/jarvis-sovereign-nexus-v5` | Polityka kosztowa: **`zero_cost` (`0,00 PLN`)**

## 1. Realne wykorzystanie darmowych dziennych limitów API

Zweryfikowano aktywne darmowe modele z `~/.config/jarvis/.env` (bez wypisywania kluczy i bez wybudzania Google Colab / Modal):

- **Cohere (`command-a-03-2025`)** — HTTP `200` (`~462 ms`)
- **NVIDIA NIM ×2 niezależne klucze `nvapi-`** (oba po 70 znaków; odrzucono sklejony 141-znakowy ciąg dający HTTP `403`):
  - `nvidia/nemotron-3.5-lightning-30b-a3b` — HTTP `200` (`326–687 ms`, z `enable_thinking: false`)
  - `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` — HTTP `200` (`289–542 ms`, z `enable_thinking: false`)
  - `nvidia/nemotron-3.5-super-vl-120b-a12b` — HTTP `200` (`619 ms`)
- **Automatyczna kwarantanna 24h:** `cerebras` (HTTP `402`), `mistral` (HTTP `402`), `nvidia/nemotron-3-ultra-550b-a55b` (HTTP `403`) oraz remap wycofanych modeli HTTP `410` (`qwen/qwen3.5-397b-a17b`, `meta/llama-3.3-70b-instruct`).

### Przeprowadzone żywe cykle `forge/daily-free-improver.mjs`

| ID cyklu | Obszar | Wywołania | Koszt | Użyte darmowe modele | Efekt |
| --- | --- | ---: | ---: | --- | --- |
| `dfi_20261221_fa072d` | `voice_comprehension_pl` | 3 | `0,00 PLN` | `cohere:command-a-03-2025`, `nvidia/nemotron-3.5-lightning-30b-a3b`, `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | 6 luk audytu (m.in. błędy STT `espe32`/`steme32`, potoczne formy i potwierdzenia) |
| `dfi_20261221_f45114` | `live_problem_solving` | 3 | `0,00 PLN` | `cohere:command-a-03-2025`, `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | Ulepszenia diagnostyki/timeoutu oraz **20 trudnych polskich wypowiedzi testowych** |

## 2. Wdrożone ulepszenia

### A. Codzienny silnik samo-udoskonalania (`0,00 PLN`)
- [daily-free-improver.mjs](file:///home/ubuntu/Jarvis-latest/forge/daily-free-improver.mjs): 3-rundowy pipeline (*Audytor → Architekt → Krytyk ES2019/RiskGuard*), `parseNvidiaKeyPool()`, twarda blokada płatnych API / Colab / Modal, kwarantanna `402/403`, remap `410`, atomowy zapis `.jarvis-forge/daily-free-improver.json` z pełną redakcją sekretów, opcjonalne kolejkowanie bezpiecznych poprawek do izolowanego Git Worktree (`READY_TO_APPLY`).
- [server.mjs (Forge)](file:///home/ubuntu/Jarvis-latest/forge/server.mjs): autoryzowane trasy `GET /api/daily-improver/status`, `POST /api/daily-improver/config`, `POST /api/daily-improver/run`.
- [forgeClient.ts](file:///home/ubuntu/Jarvis-latest/src/lib/forgeClient.ts), [ForgeEvolutionCenter.tsx](file:///home/ubuntu/Jarvis-latest/src/components/forge/ForgeEvolutionCenter.tsx), [ForgeWorkspace.tsx](file:///home/ubuntu/Jarvis-latest/src/components/ForgeWorkspace.tsx): nowa 4. zakładka **„Darmowe Limity (0,00 PLN)”** z licznikiem zapytań, statusem providerów, przełącznikiem harmonogramu, przyciskiem uruchomienia i zlecania do Worktree.
- Harmonogram **systemd `--user`**: `~/.config/systemd/user/jarvis-daily-improver.{service,timer}` — uruchomienie codziennie o `04:15` (`RandomizedDelaySec=15m`, `Persistent=true`, `Nice=15`, `IOSchedulingClass=idle`, `--max-old-space-size=384`).

### B. Rozmowa na żywo, rozumienie polskiego i rozwiązywanie problemów
- [llm.mjs](file:///home/ubuntu/Jarvis-latest/live-voice/llm.mjs): `parseNvidiaKeyPool()`, cooldowny kwarantanny (30 min dla `402/403`, 30 s dla offline Ollama), rotacja NVIDIA NIM ×2 + Cohere **przed** Cerebras, oraz Protokół Rozwiązywania Problemów Na Żywo w `VOICE_PERSONA_PROMPTS.natural`.
- [router.mjs](file:///home/ubuntu/Jarvis-latest/live-voice/router.mjs): nowe wzorce `DEEP_PATTERNS` / `SMART_PATTERNS` (diagnostyka problemów, okna, uprawnienia, darmowe limity) oraz aliasy błędów STT (`espe32`, `steme32`).
- [tools.mjs](file:///home/ubuntu/Jarvis-latest/live-voice/tools.mjs): nowe narzędzia `live_problem_solve` (`LIVE_UBUNTU` — RAM, porty `:3220`/`:11434`, `systemctl --user`, Git, ostatni błąd w logach RAM), `daily_free_improver_status`, `daily_free_improver_run`, `open_module_window`, wydłużony TTL potwierdzenia do `90 s`, poprawka `\b` przy polskich końcówkach.

### C. Zatwierdzanie głosem i bezpieczne uprawnienia
- [server.mjs (Live Voice)](file:///home/ubuntu/Jarvis-latest/live-voice/server.mjs):
  - Naprawiono krytyczną kolizję `yes && no` funkcją `classifyLiveVoiceConfirmation()` z `VOICE_NEGATION_GUARD_RE` (sprzeczne wypowiedzi jak *„nie, nie potwierdzam”* → `"no"`, *„tak, ale anuluj”* → `"unclear"`, gołe *„dawaj”* → `"none"`).
  - Naprawiono zmienną sesji w `POST /api/cortex/command` (`sid`) oraz warunek loopback w WS (`allowWsUnrestricted`).
  - Dodano `parseLiveAutonomyCommand()` (głosowe przełączanie uprawnień sesji z komunikatem `autonomy_mode_changed`) oraz emisję `ui_action`.
- [voiceConsent.ts](file:///home/ubuntu/Jarvis-latest/src/lib/voiceConsent.ts): zachowano 100% kontraktu `tests/voiceConsent.test.ts` (gołe `dawaj` nadal `"unclear"`), dodano naturalne `działaj`/`wdróż`/`pozwalam`/`odwołaj`/`cofnij`/`wstrzymaj` oraz `parseVoiceAutonomyGrant()`.
- [permissions.ts](file:///home/ubuntu/Jarvis-latest/src/lib/permissions.ts): rozszerzono `OPERATOR_SAFE_OUTBOUND` o 6 bezpiecznych akcji lokalnych (`open_module_window`, `window_manager`, `daily_free_improver`, `live_problem_solve`, `forge_dispatch`, `forge_model_advisor`) przy zachowaniu wszystkich twardych barier (hasła, 2FA/CAPTCHA, 112, sekrety `.env`, `0,00 PLN`).
- [localToolCommands.ts](file:///home/ubuntu/Jarvis-latest/src/lib/localToolCommands.ts), [App.tsx](file:///home/ubuntu/Jarvis-latest/src/App.tsx), [jarvisLiveClient.ts](file:///home/ubuntu/Jarvis-latest/src/lib/jarvisLiveClient.ts), [LiveOverlay.tsx](file:///home/ubuntu/Jarvis-latest/src/components/LiveOverlay.tsx): natychmiastowe komendy 0 ms (Multi-Window, Darmowe Limity, Autonomia Sesji, Diagnostyka), obsługa `autonomy_mode_changed` i `ui_action`, jasna podpowiedź głosowa w karcie potwierdzenia.

## 3. Wyniki weryfikacji
- **Nowy test** [jarvisFreeQuotaVoiceAutonomy.test.ts](file:///home/ubuntu/Jarvis-latest/tests/jarvisFreeQuotaVoiceAutonomy.test.ts): **9/9 PASS**
- **Pełny zestaw celowany (11 plików):** **11/11 plików, 178/178 testów PASS** (`jarvisFreeQuotaVoiceAutonomy`, `voiceConsent`, `jarvisLiveVoice`, `jarvisForgeMatrixAndHarnesses`, `jarvisForgeSovereignWorkbench`, `jarvisSovereignDesktopEvolution`, `jarvisV633AsarPackaging`, `s9RegexGuard`, `sovereignLuxuryWowUi`, `uiQualityGuard`, `touchTargets`)
- **`npm run scan:secrets`:** **0 wycieków**
- **`npm run lint`:** **0 błędów, 0 ostrzeżeń**
- **`JARVIS_LICENSE_REQUIRED=false npm run build`:** **PASS (`✓ built in 26.30s`, `index-VJmL05Ui.js` `216.85 kB`)**
