# PROJECT SECURITY REPORT — JARVIS v2.0 (Universal Master Engineer Audit)

Data audytu: `2026-11-28`  
Gałąź robocza: `feat/jarvis-forge-evolution` (lokalna, `main` nietknięty)  
Zakres: cały ekosystem JARVIS — frontend Web/PWA (`src/`), powłoka desktopowa Electron (`electron/`), autonomiczny silnik programistyczny Jarvis Forge (`forge/`), lokalny serwer Site OS (`site-os/`), Cloudflare Worker BFF Proxy (`proxy/`), endpoint głosowy Modal (`deploy/modal_voice.py`), natywna aplikacja Android Capacitor (`android/`), skrypty i potoki CI/CD (`.github/workflows/`, `scripts/`, `server/`).

---

## 1. Podsumowanie Wykonawcze Bezpieczeństwa

| Obszar | Stan przed audytem | Stan po wdrożeniu poprawek | Status weryfikacji |
|---|---|---|---|
| Podatności zależności produkcyjnych (`npm audit --omit=dev`) | **11 podatności** (3 Critical, 5 High, 3 Moderate) | **0 podatności** (`found 0 vulnerabilities`) | `VERIFIED` |
| Skan sekretów (`npm run scan:secrets`) | Pomijał `tests/`, wychodził kodem `0` przy błędzie `git`, brak wzorców GitHub/HF/NVIDIA/AWS/PEM | Fail-closed (`exit(2)`), skanuje `tests/`, dodane wzorce `ghp_/github_pat_`, `hf_`, `nvapi-`, `AKIA`, `PRIVATE KEY` | `VERIFIED` |
| Lokalna powierzchnia HTTP (`site-os` `:3210`, `forge` `:3220`) | Nieobsłużony wyjątek `new URL("http://127.0.0.1//[...]")` (DoS procesu), brak atomowego `0o600`, brak sufitu polityki kosztów kandydatów | HTTP `400` bez awarii serwera, atomowe zapisy z `0o600`, twardy sufit `POLICY_RANK`, blokada wstrzykiwania nagłówków CORS dla `:3210`/`:3220` w Electronie | `VERIFIED` |
| Powłoka Electron i narzędzia przestrzeni roboczej (`electron/*.cjs`) | Brak weryfikacji `mainFrame` w IPC, jawny zapis tokenów OAuth Google, `cmd /c start`, flagi RCE (`node -e`, `npx -y`, `git -c`, `docker -v`), wielozdaniowy SQL | Weryfikacja `senderFrame === mainFrame`, szyfrowanie `safeStorage`, blokada flag wykonania kodu i `ATTACH DATABASE`, weryfikacja pobranej ścieżki aktualizacji w sesji | `VERIFIED` (testy + `tools:verify`); natywny binarny start Electrona na fizycznym Ubuntu = `PARTIALLY VERIFIED` w VM |
| Cloudflare Worker Proxy (`proxy/lib/*.js`) | Wildcard CORS `*`, obejście SSRF przez IPv6-mapped IPv4 i przekierowania `302`, otwarte `/v1/smtp/*` i `/v1/sync`, DOM XSS w `/admin`, OAuth `state` bez powiązania z sesją | Origin-aware CORS, blokada IPv6 SSRF i walidacja każdego przekierowania HTTP, wymagany `x-app-token` + rate-limit, przepisanie `/admin` na bezpieczne DOM API + CSP, OAuth `state` w KV + ciasteczko `HttpOnly` | `VERIFIED` |
| Endpoint Modal GPU (`deploy/modal_voice.py`) | Fail-open przy braku sekretu HMAC, brak limitu rozmiaru audio, synchroniczna blokada pętli zdarzeń | Fail-closed (`503`), limit `25 MB` (`413`), `asyncio.to_thread` | `PARTIALLY VERIFIED` (`py_compile` PASS; bez wywołań płatnego GPU zgodnie z limitem `\$0.00`) |
| Rdzeń AI, Sejf Kluczy i Uprawnienia (`src/lib/*`) | Nieautoryzowana eskalacja `update_jarvis_settings` do `OPERATOR` i podmiany `proxyUrl`, niepełne szyfrowanie sejfu (tylko `keys` zamiast 16 pól), auto-wykonywanie deep-linków `jarvis://run` | Eskalacja `update_jarvis_settings` do świeżej zgody (`outbound` + `freshOnly`), blokada `169.254.169.254`, szyfrowanie wszystkich 16 wrażliwych pól w `secretsVault.ts`, bezpieczne wstępne wypełnianie pola `Composer` dla deep-linków | `VERIFIED` |
| Android Natywny (`android/`) | Szerokie `file_paths.xml` (`path="."`), brak `RiskGuard` na natywnym `tap`/`launch`, brak sprawdzenia `RECORD_AUDIO` przed startem mikrofonu w tle | Zawężone ścieżki `updates/` i `exports/`, natywny `RiskGuard` w `SystemActionsPlugin.java`, sprawdzenie `RECORD_AUDIO` + obsługa `SecurityException` | `PARTIALLY VERIFIED` (analiza kodu i kontraktów; kompilacja APK w GitHub Actions) |

---

## 2. Architektura Granic Zaufania (Trust Boundaries)

```mermaid
flowchart TD
  User["Użytkownik (Głos / Czat / Skróty)"] --> UI["React UI + Composer (Chrome 79+ / PWA / Android / Desktop)"]
  ExtIntent["Zewnętrzny Deep-Link jarvis://run"] -->|"Wstępne wypełnienie (bez auto-exec)"| UI
  UI --> Brain["Mózg AI (brain.ts + toolSelector.ts)"]
  Brain --> Gate["Bramka Zgód i RiskGuard (permissions.ts)"]
  Gate -->|"Świeża zgoda przy OPERATOR / URL"| ConsentUI["PermissionDialog + AuditLog"]
  Gate --> Vault["Sejf AES-GCM PBKDF2 150k (secretsVault.ts — 16 pól)"]
  Gate --> ElectronIPC["Electron Main IPC (mainFrame check + safeStorage)"]
  Gate --> LocalSrv["Lokalne Serwery Loopback (:3210 Site OS, :3220 Forge)"]
  Gate --> BFF["Cloudflare Worker BFF (x-app-token + SSRF Guard + Rate-Limit)"]
  ElectronIPC --> WsTools["Workspace Tools (allowlista + blokada flag RCE + readonly SQL)"]
  BFF --> Providers["Dostawcy AI / Google OAuth (KV state + HttpOnly cookie) / SMTP"]
```

---

## 3. Rejestr Wykrytych i Usuniętych Podatności (P0 / P1 / P2)

### P0 — Krytyczne (Critical)

1. **SEC-01: 11 podatności CVE w drzewie produkcyjnym (`@modelcontextprotocol/sdk`, `hono`, `@hono/node-server`, `tar`, `path-to-regexp`)**
   - **Ryzyko:** Zdalne wykonanie kodu / obejście autoryzacji / zatrucie ścieżek w zależnościach MCP i HTTP.
   - **Naprawa (`ad1c4d4`):** Aktualizacja `@modelcontextprotocol/sdk` do `^1.32.2` oraz odświeżenie drzewa `package-lock.json` (`@capacitor/android@6.2.1`, `@capacitor/ios@6.2.1`, `proxy-addr`, `zod`).
   - **Dowód:** `npm audit --omit=dev` zwraca `found 0 vulnerabilities` (`VERIFIED`).

2. **SEC-02: Wstrzyknięcie poleceń powłoki w workflow wydawniczym GitHub Actions i ciche wydawanie APK debugowego**
   - **Pliki:** `.github/workflows/android-v2.yml`, `.github/workflows/release.yml`
   - **Ryzyko:** Interpolacja `${{ env.RELEASE_TAG }}` bezpośrednio w skrypcie `run:` oraz ciche opublikowanie APK podpisanego kluczem debugowym w przypadku braku sekretu keystore.
   - **Naprawa (`ad1c4d4`):** Przekazanie tagu wyłącznie przez zmienną środowiskową i parametry pozycyjne powłoki; zmiana `release.yml` na tryb fail-closed przy braku `ANDROID_KEYSTORE_BASE64`; dodanie `bundleSha256` do manifestu OTA `bundle.json`.
   - **Dowód:** Inspekcja YAML + walidacja SHA-256 w `src/lib/liveUpdate.ts` (`VERIFIED`).

3. **SEC-03: Eskalacja uprawnień w narzędziu `update_jarvis_settings` (obejście bramki zgód i przekierowanie ruchu AI)**
   - **Pliki:** `src/lib/permissions.ts`, `src/lib/selfManifest.ts`
   - **Ryzyko:** Narzędzie sklasyfikowane jako `write` mogło po wstrzyknięciu promptu (prompt injection) przełączyć `autonomyProfile` na `"OPERATOR"` lub podmienić `proxyUrl`/`modalUrl`/`modalVoiceUrl` na serwer atakującego (albo `http://169.254.169.254`).
   - **Naprawa (`3cef184`):** Dodano `isPrivilegeEscalatingSettingsPatch()` — każda zmiana `autonomyProfile: "OPERATOR"` lub adresów endpointów eskaluje wywołanie do `outbound` z wymogiem `freshOnly: true` (nawet jeśli wcześniej aktywny był tryb Operatora lub zapamiętana zgoda). Dodano blokadę adresów metadanych chmury w `isSafeHttpUrl()`.
   - **Dowód:** `tests/universalMasterEngineerAudit.test.ts` + `tests/selfManifest.test.ts` (`VERIFIED`).

4. **SEC-04: Ucieczka z piaskownicy argumentów w `electron/workspace-tools.cjs` i `electron/mcp-stdio.cjs`**
   - **Pliki:** `electron/workspace-tools.cjs`, `electron/mcp-stdio.cjs`, `electron/main.cjs`
   - **Ryzyko:** Allowlista programów (`node`, `npx`, `python3`, `git`, `docker`) pozwalała na przekazanie flag wykonania dowolnego kodu (`node -e`, `python3 -c`, `npx -y <pakiet>`, `git -c core.sshCommand=...`, `docker run -v /:/host`), wielozdaniowego SQL (`SELECT 1; ATTACH DATABASE ...`) oraz żądań SSRF do lokalnych portów administracyjnych `:3210`/`:3220`. Ponadto `electron/main.cjs` wstrzykiwał `Access-Control-Allow-Origin: *` do odpowiedzi z `127.0.0.1`, otwierając lokalne serwery na odczyt z dowolnego kontekstu webowego.
   - **Naprawa (`ffdf935`):** Zablokowano flagi wykonania kodu inline, zdalne pakiety `npx`, niebezpieczne flagi `git`/`docker`, wielozdaniowe zapytania SQL oraz porty `:3210`/`:3220` w `http_request`. Wykluczono `:3210` i `:3220` z wstrzykiwania nagłówków CORS w `electron/main.cjs`. Zablokowano `NODE_OPTIONS`/`PYTHONPATH`/`LD_PRELOAD` w `mcp-stdio.cjs` i dodano weryfikację `senderFrame === mainWindow.webContents.mainFrame` dla IPC.
   - **Dowód:** `npm run tools:verify` (11/11) + `tests/universalMasterEngineerAudit.test.ts` + `tests/workspaceTools.test.ts` (`VERIFIED`).

5. **SEC-05: Nieobsłużony wyjątek URL powodujący natychmiastowy crash procesów `site-os` i `forge` (DoS)**
   - **Pliki:** `site-os/server.mjs`, `forge/server.mjs`
   - **Ryzyko:** Żądanie `GET //[::1` lub uszkodzone kodowanie procentowe (`/%E0%A4%A`) rzucało nieobsłużony `TypeError: Invalid URL` / `URIError` poza blokiem `try`, zabijając serwer Node.js.
   - **Naprawa (`ffdf935`):** Bezpieczna normalizacja ścieżki żądania oraz `safeDecodePathname()` zwracające kontrolowany kod HTTP `400 Bad Request`.
   - **Dowód:** Żywy test gniazda TCP w `tests/universalMasterEngineerAudit.test.ts` (`VERIFIED`).

6. **SEC-06: Otwarte endpointy przekaźnika `/v1/smtp/*` i `/v1/sync`, obejścia SSRF oraz DOM XSS w `/admin` w Cloudflare Worker BFF**
   - **Pliki:** `proxy/lib/router.js`, `proxy/lib/auth.js`, `proxy/lib/integrations.js`, `proxy/lib/licenseAdmin.js`
   - **Ryzyko:** Brak weryfikacji `requireAppAuth` na `/v1/smtp/*` i `/v1/sync` (ryzyko otwartego przekaźnika spamu i nadpisywania synchronizacji), obejście blokady SSRF przez adresy IPv6 (`[::ffff:127.0.0.1]`, `fc00::/7`, `fe80::/10`) lub przekierowanie HTTP `302` w `/v1/site-audit`, brak powiązania OAuth `state` z przeglądarką inicjującą oraz wstrzyknięcie HTML przez `innerHTML` w panelu `/admin`.
   - **Naprawa (`ffdf935`):** Wymuszenie `requireAppAuth` + rate-limitu na `/v1/smtp/*` i `/v1/sync`, pełna blokada prywatnych zakresów IPv4/IPv6 i ręczne śledzenie przekierowań HTTP z walidacją każdego celu w `/v1/site-audit`, jednorazowy nonce `state` w KV powiązany z ciasteczkiem `HttpOnly`, przepisanie renderowania tabeli `/admin` na `document.createElement` + `textContent` z nagłówkiem `Content-Security-Policy`.
   - **Dowód:** `tests/workerSecurity.test.ts` (`VERIFIED`).

---

### P1 — Wysokie (High)

7. **SEC-07: Niepełne szyfrowanie spoczynkowe w `secretsVault.ts` (wyciek 15 tokenów usług do jawnego `localStorage`)**
   - **Pliki:** `src/lib/secretsVault.ts`, `src/lib/backup.ts`, `src/components/UnlockKeys.tsx`
   - **Ryzyko:** Włączenie „Szyfruj klucze hasłem” szyfrowało wyłącznie mapę `settings.keys`, pozostawiając 15 innych sekretów (`smtpPass`, `syncToken`, `siteOsToken`, `salesOsToken`, `elevenLabsApiKey`, `openaiTtsApiKey`, `fishAudioApiKey`, `tavilyApiKey`, `falApiKey`, `studioKeys`, `memoryServiceToken`, `n8nToken`, `homeAssistantToken`, `googleClientSecret`, `mcpServers`) jawnym tekstem w `localStorage`. Ponadto pominięcie ekranu `UnlockKeys` groziło nadpisaniem sejfu pustymi kluczami przy pierwszym zapisie ustawień.
   - **Naprawa (`3cef184`, `3d820b5`):** Rozszerzono `SENSITIVE_STRING_KEYS` na wszystkie 16 wrażliwych pól `Settings`, zabezpieczono `isLocked()` przed martwą blokadą po imporcie backupu bez sejfu (`hasBlob()`) oraz dodano `resetAtRestOnSkip()` w `UnlockKeys.tsx`.
   - **Dowód:** `tests/universalMasterEngineerAudit.test.ts` + `tests/secretsVault.test.ts` (`VERIFIED`).

8. **SEC-08: Wyciek tokenu aplikacji (`x-app-token`) do zewnętrznych serwerów MCP i ślepe wykonywanie linków `jarvis://run`**
   - **Pliki:** `src/lib/mcp.ts`, `src/lib/horizon/mcpDevice.ts`, `src/App.tsx`, `src/components/Composer.tsx`
   - **Ryzyko:** Klient MCP dołączał nagłówek `x-app-token` do każdego skonfigurowanego URL serwera MCP zamiast wyłącznie własnego backendu proxy; głębokie linki `jarvis://run?text=...` automatycznie wykonywały dowolne polecenie bez przeglądu użytkownika.
   - **Naprawa (`3cef184`, `3d820b5`):** Ograniczono wysyłkę `x-app-token` przez `isOwnBackendUrl()`, a zewnętrzne intencje `registerIntents` kierują tekst bezpiecznie do `externalDraft` w komponencie `Composer` do świadomego zatwierdzenia przez użytkownika.
   - **Dowód:** Analiza statyczna, typecheck `tsc -b` i testy jednostkowe (`VERIFIED`).

9. **SEC-09: Egzekwowanie polityki `onDeviceOnly` oraz sufitu budżetowego w Jarvis Forge**
   - **Pliki:** `src/lib/tools.ts`, `src/lib/brain.ts`, `forge/engine.mjs`
   - **Ryzyko:** W trybie prywatnym (`onDeviceOnly = true`) 14 narzędzi odczytujących sieć (`web_research`, `gmail_search`, `get_weather` itd.) oraz zapytania kontekstowe do chmurowego `Mem0` nadal wychodziły do Internetu. W `forge/engine.mjs` kandydaci w trybie konkurencyjnym nie mieli walidowanego sufitu `costPolicy` względem nadrzędnego zadania `zero_cost`.
   - **Naprawa (`ffdf935`, `3cef184`):** Twarda blokada narzędzi `CLOUD_READ_TOOLS` i zapytań `Mem0` przy `onDeviceOnly === true`; twarda walidacja `POLICY_RANK` w `executeCompetitiveForgeRun` (rzuca `BUDGET_POLICY_ESCALATION_BLOCKED`).
   - **Dowód:** `tests/universalMasterEngineerAudit.test.ts` (`VERIFIED`).

---

## 4. Pozostałe Ryzyka Rezydualne i Warunki Środowiskowe

- **Klucze BYOK w przeglądarce:** Zgodnie z architekturą local-first użytkownik może dobrowolnie podać własne klucze API (BYOK). Przy wyłączonym sejfie (`secretsAtRest = false`) klucze spoczywają w `localStorage` danej domeny/profilu WebView — zalecane włączenie sejfu hasłem (`⚙ → Bezpieczeństwo`) na urządzeniach współdzielonych.
- **Lokalny Docker Compose (`server/docker-compose.yml`):** Porty `8080`, `6333`, `5678` i `11434` zostały przypięte do interfejsu zwrotnego `127.0.0.1` ze stałymi wersjami obrazów. W przypadku wystawienia serwera poza LAN należy bezwzględnie zastosować tunel uwierzytelniany (Tailscale / Cloudflare Access / mTLS).
- **Weryfikacja na fizycznym sprzęcie (poza VM chmurową):** Natywne szyfrowanie systemowym pękiem kluczy (`electron.safeStorage` z `libsecret`/GNOME Keyring na fizycznym pulpicie Ubuntu) oraz podpisane wydanie APK z produkcyjnym keystore w GitHub Actions wymagają standardowego odbioru docelowego na fizycznej maszynie zgodnie z `docs/JARVIS_PHYSICAL_HANDOFF_GUIDE.md`.
