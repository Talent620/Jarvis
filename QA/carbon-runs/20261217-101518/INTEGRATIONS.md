# AUDYT INTEGRACJI — JARVIS CARBON QA

Zestawienie faktycznie wykrytych i sprawdzonych integracji na maszynie `jarvis-kingston` w instancji `/home/ubuntu/Jarvis-latest` (stan z `evidence/t35-integrations-inventory.json`, bez kopiowania zewnętrznych tokenów ani ciasteczek przeglądarki).

| Integracja / kanał | Rzeczywisty status | Protokół / mechanizm | Zakresy (scopes) | Read / Write | Wymagane działanie użytkownika |
|---|---|---|---|---|---|
| **Playwright Browser Operator** (`electron/browser-operator.cjs`) | **ONLINE (po naprawie)** | Izolowany proces Electron + `persist:jarvis-operator` | Własny profil w `/tmp/jarvis-browser-op-*`, blokada `file://` i metadanych | Read + Write (w izolowanej sesji) | Zatwierdzenie głosowe przed wysłaniem formularzy, publikacjami, płatnościami |
| **BrowserBridge** (`electron/browser-bridge.cjs`) | **LISTENING (nieparowany)** | Loopback WebSocket `ws://127.0.0.1:47823/bridge` | Kontrola kart Firefox/Chrome przez MV3 + kod 6-cyfrowy | Read / Write (po sparowaniu) | Wpisanie 6-cyfrowego kodu parowania we wtyczce przeglądarki |
| **Ollama Lokalnie** | **ONLINE (0 modeli)** | HTTP `http://127.0.0.1:11434/api/tags` | Inferencja lokalna offline | Read (lista modeli pusta) | Pobranie lekkiego modelu lokalnego (`ollama pull ...`) |
| **JARVIS Site OS / Forge / ImPULS Bridge** | **READY (uśpione)** | Lokalne serwisy Node (`:3210`, `:3220`) i `impuls-bridge.cjs` | Zarządzanie projektami stron i lokalnym panelem | Read / Write (lokalne) | Uruchomienie na żądanie; publikacja produkcyjna wymaga zgody |
| **MCP stdio** (`electron/mcp-stdio.cjs`) | **READY (0 serwerów)** | JSON-RPC stdio (`@modelcontextprotocol/sdk`, allowlista poleceń) | Zależne od dodanego serwera MCP | Read / Write | Weryfikacja/dodanie zaufanego serwera MCP (w T36 próba testowa z `/tmp` zwróciła zamknięcie połączenia) |
| **Google OAuth (Gmail / Calendar / Drive / Colab)** (`electron/google.cjs`) | **UNCONFIGURED / BLOCKED** | Loopback OAuth2 (`http://localhost:<port>`, `state` CSRF) | `calendar.events`, `gmail.send`, `gmail.readonly`, `colaboratory`, `drive.readonly` | Brak tokena w JARVIS | Ręczne podanie `Client ID` / `Client Secret` + zalogowanie w przeglądarce + akceptacja MFA i zgód |
| **Modal / Google Colab GPU** | **GPU MANUAL** | HTTPS / MCP / CLI | Wywoływane ręcznie | Nieaktywne domyślnie | Jawne włączenie przez użytkownika |

> **Ważna uwaga uczciwości (Google Drive):** W zewnętrznym środowisku CLI/IDE hosta Antigravity widoczny jest podłączony plugin `gdrive`, ale **nie jest on skonfigurowany jako poświadczenie wewnątrz samej aplikacji JARVIS**. Zgodnie z zasadą ochrony sekretów nie skopiowano żadnych zewnętrznych tokenów ani ciasteczek — dlatego testy `36, 37, 38, 39, 46` zostały oznaczone uczciwie jako **`BLOCKED` (`ENVIRONMENT_BLOCK`)**.
