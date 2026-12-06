# ARTUR CLOUD PC — raport wdrożenia i weryfikacji

Data kontroli: 2026-12-05
Gałąź: `codex/jarvis-cloud-desktop`
Stan publikacji: zmiany pozostają lokalne; nie wykonano push ani zmiany `main`.

## Zakres

Laptop z Ubuntu jest lokalnym control plane. Istniejące UI Jarvisa, Forge i Live Voice działają lokalnie. Google Colab jest opcjonalnym workerem GPU; nie jest serwerem Forge ani warunkiem pracy laptopa. Telefon może łączyć się z panelem wyłącznie przez prywatny tailnet Tailscale Serve. W środowisku roboczym nie ma zalogowanego Colaba, Tailscale ani fizycznego S22, monitora LG lub ASUS-a, dlatego integracje sprzętowe i zewnętrzne opisano jako niezweryfikowane.

## Zaimplementowane

- `forge/providers.mjs` dodaje provider Colab do istniejącego Forge. Provider jest płatny, blokowany przez `zero_cost`, wymaga jawnego `allow_paid`, konfiguracji worker endpointu i tokenu oraz jawnego CU cap potwierdzonego przez worker. Ponowienia ograniczono do jednoznacznych odpowiedzi HTTP 502/503/504; nie ponawia się żądań po timeoutach o nieznanym wyniku.
- Istniejący notebook `JARVIS_COLAB_LIVE_PHONE.ipynb` udostępnia worker z kontrolą rzeczywistego GPU, pamięci i dysku oraz endpointem parowania i limitów. Obsługiwane wywołanie narzędzi zwraca `tool_calls` do lokalnego Forge. Forge wykonuje tylko dozwolone, zatwierdzone narzędzia i odsyła wynik modelowi. Nieobsługiwane szablony/formaty kończą się błędem zamiast udawać tool calling.
- Notebook `JARVIS_LIVE_COLAB.ipynb` i telemetryka UI rozróżniają saldo ręczne, lokalny limit sesji i zużycie szacunkowe/nieznane. Integracja nie wymyśla salda Google ani zużycia zmierzonego.
- `scripts/cloudpc-private-proxy.mjs` kieruje UI, Forge, Live Voice i WebSocket Live do usług loopback, przepisując `Host` i `Origin` na adresy upstream. Proxy nie jest publicznym tunelem.
- `scripts/store-colab-pairing.py` waliduje URI parowania i zapisuje je poza repozytorium atomowo, z katalogiem `0700` i plikiem `0600`. Launcher odczytuje wyłącznie dozwolone klucze jako dane; nie wyświetla tokenu.
- `scripts/jarvis-cloud-desktop.sh` zapewnia `start`, `status`, `stop`, `logs`, `doctor`, `install-autostart`, `serve-private`, `unserve-private`, `watch`, `connect-colab` i `disconnect-colab`. Start jest idempotentny, wykrywa konflikty portów i zarządza wyłącznie swoimi PID-ami. Watchdog ma limit trzech prób w pięć minut. Nie uruchamia GPU ani publicznego tunelu.
- Dedykowany `npm run build:cloud-desktop` generuje build panelu bez wymogu aktywacji licencyjnej i znacznik `dist/cloud-desktop-build.json`. Zwykły `npm run build` zachowuje dotychczasową bramkę licencyjną; `JARVIS_LICENSE_REQUIRED=true` jawnie włącza ją także dla wariantu Cloud Desktop. Nie znaleziono osadzonego prywatnego klucza licencyjnego ani sekretu podpisującego; publiczny klucz weryfikacyjny pozostaje częścią istniejącej aplikacji.
- `src/lib/cloudDesktopOrigin.ts` wybiera ścieżki tego samego originu dla HTTPS `*.ts.net`; dokumentacja operacyjna jest w `cloudpc/README.md` i `cloudpc/RECOVERY.md`.
- Panel **OPEN COLAB NOTEBOOK** pobiera bieżący, lokalny `JARVIS_COLAB_LIVE_PHONE.ipynb` przez sparowany endpoint API i otwiera Colab, zamiast kierować do nieaktualnego publicznego `main`.

## Wyniki weryfikacji

| Kontrola | Wynik | Dowód / ograniczenie |
| --- | --- | --- |
| `node scripts/secret-scan.mjs --all` | PASS | Raport `project-memory/reports/secret-scan.json`: exit 0, „Skan sekretów: czysto”. |
| `npm run lint` | PASS | Po poprawie `LiveOverlay` i `predictionLedger.ts`: exit 0, bez ostrzeżeń. |
| `npm test` — pełny przebieg historyczny | FAIL | 3528/3542 zaliczonych; 14 niezaliczonych w 11 plikach. Szczegóły: `project-memory/reports/logs/test-20261205T010839Z.log`; lista poniżej. |
| `npm test` — najnowszy pełny przebieg | FAIL | 3545/3550 zaliczonych; 5 niezaliczonych w 5 plikach. To rzeczywisty wynik pełnego runu; nie oznaczam całości jako PASS. |
| Izolowane ponowienie pięciu plików z najnowszego runu | CZĘŚCIOWO PASS | 39/40 testów; Forge Phase 2, Phase 4 i oba prediction-ledger pliki przeszły. Jeden test HMAC przekroczył domyślne 5 s; uruchomienie dokładnie tego testu z limitem diagnostycznym 15 s przeszło w 9.055 s. Nie zmieniano progów testów. |
| Testy Cloud Desktop / Colab / licencjonowania | PASS | Ostatnie celowane uruchomienie: 25/25 w 4 plikach. Obejmuje parowanie, CU limit/auto-stop, proxy i pobranie notebooka (10 API/proxy), Colab tool call i retry (5), notebook Python AST oraz konfigurację bez klucza (10). |
| Colab provider i obieg tool call | PASS lokalnie | Testy mockowane obejmują limit CU, ograniczone ponowienie oraz Colab → tool call → lokalne `edit_file` → wynik narzędzia do modelu. Nie jest to test Google Colab ani GPU. |
| Proxy tailnet | PASS lokalnie | Test integracyjny sprawdza routing UI/Forge/Live, WebSocket, ścieżki oraz przepisane `Host`/`Origin`. |
| `npm run build` | PASS | Ostatni build po zmianach: `tsc -b && vite build`, 2496 modułów, exit 0. Panel ma chunk 22.71 kB (7.76 kB gzip). Vite nadal zgłasza mieszane importy i główny bundle 1,283.05 kB (460.86 kB gzip). |
| `npm run build:cloud-desktop` | PASS | Po zmianie trybu plug-and-play: 2496 modułów, exit 0; `dist/cloud-desktop-build.json` zawiera `mode=private-cloud-desktop`, `licenseRequired=false`. Serwowany marker i strona panelu zwróciły HTTP 200. |
| Ochrona przed równoległym buildem launchera | PASS w zakresie lokalnym | Detektor sprawdzono na procesie testowym z katalogiem repozytorium; podczas końcowego `npm run build` lista procesów zawierała jedną instancję builda. Watchdog nie uruchomił kolejnego builda. |
| `npm run tools:verify` | PASS z ograniczeniami środowiska | Końcowy run exit 0: status/plik/HTTP/browser OK; Docker, sqlite3 i psql CLI są niedostępne. Wykonanie generowanych narzędzi pozostaje wyłączone bez zweryfikowanego sandboxa. |
| `npm run memory:check` | TEST FAIL, BUILD PASS | Kontrola odświeżyła raporty; stan projektu: `secret-scan=PASS`, `lint=PASS`, `test=FAIL`, `build=PASS`, `apk=STALE`. |
| Końcowe `memory:sync` / `memory:verify` | PASS | `memory:sync` wygenerował stan, a `memory:verify` potwierdził integralność plików oraz 81/81 zdarzeń. W CURRENT_STATE skany/lint/test/build mają status STALE dla bieżącego drzewa; wyniki wykonane w tej sesji są wyszczególnione wyżej, a pełny test pozostaje FAIL. |
| Start/stop i ponowny start usług | PASS lokalnie | Forge, Live Voice i UI odpowiedziały na health/HTTP. Drugi `start` użył tych samych PID-ów; `stop` wyłączył usługi launchera. |
| Watchdog | PASS lokalnie | Po zakończeniu procesu Forge watchdog przywrócił go w ramach pierwszej ograniczonej próby. |
| Końcowy `doctor` i usługi działające | PASS lokalnie | Po buildzie plug-and-play wszystkie lokalne kontrole `doctor` OK, w tym marker bez klucza. Forge health, Live Voice, UI, prywatny proxy i API online; strona panelu HTTP 200. Forge wykrył 4 rdzenie CPU, 3.3 GB RAM i brak GPU. |
| Panel start/idempotencja w tej sesji | PASS lokalnie | Po buildzie oba user units aktywne. Dwa kolejne `start` nie utworzyły duplikatów: po jednym procesie Forge, Live, UI, proxy i API. `status` oraz ponowiony `doctor` pokazały wszystkie lokalne endpointy online. |
| Rzeczywiste parowanie, notebook i Live WebSocket | PASS lokalnie | Jednorazowe parowanie API zwróciło HttpOnly/SameSite=Strict cookie; status podał rzeczywiste usługi; notebook endpoint zwrócił plik zgodny bajt-w-bajt z lokalnym notebookiem; `/api/live/api/session` i WebSocket przez loopback proxy zwróciły HTTP 200 i `101 Switching Protocols`. Token Live nie został wypisany. To test lokalny, nie tailnetu. |
| Lokalny Ollama / inferencja bez Colaba | NIE DOSTĘPNA | `ollama` nie jest zainstalowany, a `127.0.0.1:11434` odrzuca połączenie. Nie pobierałem modelu na maszynę z 3.3 GB RAM; lokalny UI/Forge/Live działa, ale rzeczywistej odpowiedzi modelu bez skonfigurowanego providera nie potwierdzono. |
| Autostart systemd użytkownika | PASS po naprawie | Pierwszy start ujawnił, że unit próbował wykonywać skrypt bez bitu executable. Generator poprawiono na `/bin/bash`, launcher otrzymał bit executable; unit zweryfikowano i uruchomiono jako `enabled/active`. Po ponownym `start` PID-y Forge/Live/UI pozostały identyczne; UI HTTP 200. |
| `stop`/`start` przy aktywnym autostarcie | PASS | `npm run jarvis:cloud-desktop -- stop` zatrzymał systemd unit i wszystkie trzy usługi; status pokazał offline. `start` wznowił unit, po czym `status`/`doctor` oraz health sprawdzenia potwierdziły Forge, Live Voice i UI online. |
| Backup/restore Google Drive | NIEZWERYFIKOWANE | W tej sesji nie było zamontowanego Google Drive. |
| Colab OAuth, rzeczywisty model i GPU/CU | NIEZWERYFIKOWANE | Nie uruchamiano runtime'u ani płatnego GPU. Nie odczytano salda konta. |
| Tailscale HTTPS i telefon S22 | NIEZWERYFIKOWANE | Brak klienta Tailscale, aktywnego tailnetu i telefonu. Lokalny test proxy nie dowodzi połączenia z telefonu. |
| Monitor LG, ASUS i tryb kiosk | NIEZWERYFIKOWANE | Sprzęt nie jest dostępny w tym środowisku. |

### Pięć niepowodzeń w najnowszym pełnym `npm test`

- `tests/evolution21Hardening.test.ts`: pomiar synchronicznego overheadu 48.4 ms przekroczył próg 25 ms podczas pełnego, obciążonego runu.
- `tests/jarvisForgePhase2Hardening.test.ts`: izolacja równoległych Git worktree przekroczyła timeout 5 s.
- `tests/jarvisPhase4Autopilot.test.ts`: scenariusz 5 przekroczył timeout 5 s.
- `tests/predictionLedgerBenchmark.test.ts`: test narzędzia/zgód przekroczył timeout 5 s.
- `tests/predictionLedgerPerf.test.ts`: 30 cykli zajęło 3259 ms przy progu 3000 ms. Izolowane ponowienie tego pliku przeszło w 2443 ms.

### Czternaście niepowodzeń z wcześniejszego pełnego runu

Pełny log jest zachowany w `project-memory/reports/logs/test-20261205T010839Z.log`. Niepowodzenia obejmowały: overhead testu `evolution21Hardening`; testy 4 i 5 `jarvisForgeAdaptive`; test 9 `jarvisPhase5Resilience`; test 5 `jarvisForgeEvolution`; testy 5 i 6 `jarvisForgePhase2Hardening`; scenariusze 4 i 5 `jarvisPhase4Autopilot`; test 4 `liveStatusAutoColabBalanceAndUncensored`; `mcpStdio`; test 9 `predictionLedgerBenchmark`; kompakcję `predictionLedgerPerf`; oraz zapis debounce w `storeIndexeddb`. Przyczyny raportowane w logu: timeouty, progi czasu CPU oraz jeden konflikt/wyścig zapisu IndexedDB. W późniejszym pełnym przebiegu pozostało pięć niepowodzeń wymienionych wyżej.

## Sekrety i ustawienia wymagane do integracji

- Colab: uwierzytelnienie w Google Colab przez przeglądarkę oraz wygenerowany w notebooku kod `jarvis-colab://`. Kod należy podać przez `npm run jarvis:cloud-desktop -- connect-colab`; zapis trafia poza repozytorium. Forge wymaga osobnego, jawnego zezwolenia `allow_paid` dla płatnego providera.
- Budżet: użytkownik musi podać limit CU dla sesji. Notebook wymaga także aktualnego, ręcznie zaobserwowanego szacunku CU/h; nie jest to saldo konta.
- Telefon: logowanie laptopa i S22 do tego samego prywatnego tailnetu oraz dopuszczenie ruchu przez jego ACL. Nie użyto Cloudflare Tunnel ani Funnel.
- Nie użyto tokenu GitHub; wcześniej ujawniony token należy unieważnić. Żadne wartości sekretów nie są zapisane w tym raporcie.

## Uruchomienie

Z katalogu repozytorium:

```bash
npm run jarvis:cloud-desktop -- start
npm run jarvis:cloud-desktop -- status
npm run jarvis:cloud-desktop -- doctor
```

Lokalny panel: `http://127.0.0.1:4173/`. Zatrzymanie: `npm run jarvis:cloud-desktop -- stop`. Logi: `npm run jarvis:cloud-desktop -- logs`. Dostęp z telefonu wymaga wcześniejszego skonfigurowania tailnetu i `serve-private`; Colab wymaga osobnego uruchomienia notebooka i parowania. Szczegóły odzyskiwania: `cloudpc/RECOVERY.md`.

## Stan po kontroli

Nie wykonano instalacji pakietów systemowych, zmiany GRUB, instalacji GPU, zakupu, uruchomienia płatnej usługi ani publikacji zmian. Zainstalowano odwracalny user-level unit systemd `jarvis-cloud-desktop.service`, który jest `enabled/active` i utrzymuje lokalny watchdog. Na koniec Forge, Live Voice i UI są uruchomione lokalnie; proxy tailnet jest wyłączone, Colab niepodłączony. `doctor` i końcowe kontrole health/HTTP potwierdziły ich dostępność. Testy sprzętowe i zewnętrzne wymagają środowiska oraz autoryzacji właściciela.

Po ostatnim pełnym przebiegu dodano chronione pobieranie aktualnego lokalnego notebooka oraz prywatny build Cloud Desktop bez aktywacji licencyjnej. Testy API/proxy przeszły 10/10; lint, standardowy build i dedykowany build Cloud Desktop przeszły. Marker, UI, `status` i `doctor` sprawdzono na działających usługach. Pełny zestaw `npm test` pozostaje FAIL zgodnie z tabelą. Nie ma logowania do Tailscale/Google ani sprzętu telefonu/ASUS/LG w tym środowisku.
