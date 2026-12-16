# JARVIS 7.0 — Audyt Nawigacji i UX Wszystkich Modułów (Etap P0)

**Cel audytu:** Inwentaryzacja wszystkich ekranów i wejść nawigacji w `navIntent.ts`, `centerModel.ts`, `CommandRail.tsx`, `More.tsx` oraz `App.tsx` przed wdrożeniem **Global Workspace Shell (`ows-shell`)**.

---

## 1. Główne ustalenia architektoniczne (stan `BEFORE`)

1. **Rozproszona prezentacja okien:** Praktycznie wszystkie ekrany robocze (`WebStudio`, `ImpulsCenter`, `SalesCrm`, `FinancialDashboard`, `ForgeWorkspace`, `GoalStatusPanel`, `TaskHub`, `Projects`, `IntegrationsHub`, `Settings`, `JarvisCommandCenter`) otwierają się poza `.horizon-main` jako nakładki `.sheet` (`position: fixed; inset: 0; backdrop-filter: blur(4px); z-index: 50`) z wewnętrznym `.panel` o **`max-width: 580px`**.
2. **Skutek UX na ekranie 1920×1080:** Nawet rozbudowane moduły produkcyjne (`Kreator Stron`, `Jarvis Forge`, `CRM`, `Finanse`, `ImPULS CMS`) renderują się jako wąska, wyśrodkowana karta otoczona pustym rozmytym tłem (zmarnowane ~70% powierzchni roboczej, a `CommandRail` zostaje przykryty).
3. **Brak wspólnego stanu roboczego:** Większość ekranów trzyma szkice, filtry, aktywne zakładki i scroll lokalnie w `useState`, przez co zamknięcie lub przejście między modułami resetuje kontekst pracy.
4. **Drobne rozjazdy nazewnictwa ID:** W bazie `navIntent.SCREENS` vs `centerModel.CENTER_GROUPS` występują warianty `shoppingList`/`shoppinglist`, `whereToBuy`/`wheretobuy`, `cloud-control` (tylko `App.tsx`), `help` vs `helpfaq`, `panels`, `faq`, `more` oraz aliasy otwierające specjalne nakładki (`boss`, `hud`, `command`, `notifications`, `data`, `screen`).

---

## 2. Pełna tabela audytu zidentyfikowanych ekranów i wejść (`59` pozycji)

| ID | Etykieta | Komponent | Obecny kontener | Dostępność (Rail / More / SCREENS) | Główne problemy UX | Docelowy wzorzec Workspace (P1–P2+) |
|---|---|---|---|---|---|---|
| `web` | Kreator stron | `WebStudio` | `.sheet` (580 px) | Rail, More, SCREENS | Chaos formularza w wąskiej karcie, brak live canvas obok inspektora | **IDE 3-kolumnowy** (Struktura \| Live Canvas \| Inspector) |
| `forge` | Jarvis Forge / Autopilot | `ForgeWorkspace` | `<Modal>` (.sheet 580 px) | Rail, More, SCREENS | Brak widoku plików i diffa obok logów | **IDE** (Pliki \| Edytor/Diff + Terminal \| Agent) |
| `impuls` | ImPULS Akademia A–Z | `ImpulsCenter` | `.sheet` (580 px) | Rail, More, SCREENS | Rozbudowane A–Z CMS ściśnięte w 580 px | **Panel Biznesowy** (Moduły \| Zarządzanie \| Audyt/AdBot) |
| `sales` | Pulpit Sprzedaży | `SalesCrm` | `.sheet` (580 px) | Rail, More, SCREENS | Tabela i dossier leadów za wąskie | **Pipeline + Tabela + Inspector Leada** |
| `candidates` | Kandydaci Leadów | `SalesCrm` (`tab=found`) | `.sheet` (580 px) | More | Brak wspólnego paska filtrów z CRM | **Widok tabeli + Inspector** |
| `finance` | Finanse | `FinancialDashboard` | `.sheet` (580 px) | Rail, More, SCREENS | Wykresy i księga finansowa zbyt wąskie | **Dashboard + Tabela + Filtry** |
| `goalStatus` | Centrum Autonomii | `GoalStatusPanel` | `.sheet` (580 px) | Rail, More, SCREENS | Długa lista kroków i dowodów w wąskim oknie | **Task Center** (Lista/DAG \| Szczegóły i Dowody) |
| `command-center` | Command Center | `JarvisCommandCenter` | `<Modal>` / `.sheet` | Rail | Duży cockpit ściśnięty przez nakładkę | **Pełny Workspace Centrum Dowodzenia** |
| `growthDay` | Puls Dnia | `GrowthDayPanel` | `.sheet` (580 px) | More | Widok priorytetów bez bocznych metryk | **Overview Dashboard** (Priorytety \| Statusy/RAM) |
| `tasks` | Zadania | `TaskHub` | `.sheet` (580 px) | More, SCREENS | Lista zadań jak okno dialogowe | **Workspace Zadań** (Filtry \| Lista \| Szczegóły) |
| `projects` | Projekty | `Projects` | `.sheet` (580 px) | More, SCREENS | Brak podglądu szczegółów projektu obok listy | **Master-Detail Workspace** |
| `journal` | Dziennik | `Journal` | `.sheet` (580 px) | More, SCREENS | Pole wpisów ściśnięte do 580 px | **Edytor z osią czasu** |
| `flow` | Tryb Flow | `FlowCockpit` | `<Modal>` (.sheet) | More, SCREENS | Dobry na pełny tryb skupienia | **Focus Workspace** |
| `cards` | Fiszki | `Cards` | `.sheet` (580 px) | More, SCREENS | Karta nauki może użyć pełnego obszaru | **Workspace Nauki** |
| `integrations` | Centrum Połączeń | `IntegrationsHub` | `<Modal>` (.sheet) | More, SCREENS | Karty integracji i statusy w zbyt wąskim układzie | **Katalog Integracji + Inspector kluczy** |
| `settings` | Ustawienia | `SettingsPanel` | `<Modal>` (.sheet) | Rail-bottom, SCREENS | Wiele zakładek i sekcji przewijanych pionowo | **Ustawienia 2-kolumnowe** (Kategorie \| Opcje) |
| `guardian` | Diagnoza i naprawa | `Guardian` | `<Modal>` (.sheet) | Rail-bottom, More, SCREENS | Logi diagnostyki ucięte w pionie | **Diagnostyka + Log na żywo** |
| `admin` | Administrator | `AdminPanel` | `.sheet` (580 px) | More, SCREENS | Panel administracyjny wymaga szerszych tabel | **Panel Admina** |
| `cloud-control` | Sterowanie Chmurą GPU | `ArturCloudControl` | Embed / Modal | Tylko `App.tsx` | Brak w nawigacji `More` / `SCREENS` | **Compute / GPU Hub** |
| `content` | Maszynka do kontentu | `MarketingWorkspace` | `.sheet` (580 px) | More, SCREENS | Tworzenie treści bez bocznego briefu | **Edytor + Podgląd kanału** |
| `ads` | Generator reklam | `MarketingWorkspace` | `.sheet` (580 px) | More, SCREENS | Kreacje i podgląd UTM za ciasne | **Campaign Builder** |
| `brand` | Dusza Marki | `MarketingWorkspace` | `.sheet` (580 px) | More, SCREENS | Palety i wytyczne marki warto rozłożyć szerzej | **Brand Kit Workspace** |
| `money` | Zarabianie | `MoneyHub` | `<Modal>` (.sheet) | More, SCREENS | Tabele szans i kalkulator za wąskie | **Dashboard Zarabiania** |
| `mail` | Wyślij e-mail | `MailCompose` | `<Modal>` (.sheet) | More, SCREENS | Formularz koncepcyjnie prosty, lepiej czytelny szerzej | **Composer / Dialog** |
| `sent` | Skrzynka wysłanych | `SentBox` | `<Modal>` (.sheet) | More, SCREENS | Tabela + podgląd maila | **Inbox Split View** |
| `costs` | Koszty AI | `CostPanel` | `.sheet` (580 px) | More, SCREENS | Zestawienia kosztów API wymagają szerszych tabel | **Tabela kosztów + Limity** |
| `memory` | Pamięć | `MemoryCenter` | `<Modal>` (.sheet) | More, SCREENS | Przegląd faktów i pamięci proceduralnej | **Memory Center (2–3 kolumny)** |
| `mind` | Umysł | `Mind` | `<Modal>` (.sheet) | More, SCREENS | Ustawienia modelu i osobowości | **Umysł / Model Workspace** |
| `galaxy` | Galaktyka 3D | `NeuralGalaxy` | `<Modal>` (.sheet) | Rail-top, More, SCREENS | Canvas 3D duszony w 580 px! | **Pełny Canvas 3D** |
| `soul` | Anioł Stróż & Kompas | `GuardianSoulModal` | `<Modal>` (.sheet) | More, SCREENS | Dłuższe treści refleksji | **Focus Workspace** |
| `dual-cortex` | Dual-Cortex Ubuntu+ADB | `DualCortexCockpit` | `<Modal>` (.sheet) | More, SCREENS | Podgląd pulpitu + telefon obok siebie wymaga szerokości | **Dual Control Workspace** |
| `antigravity` | Antigravity K53 | `AntigravityK53Panel` | Embed / Modal | More, SCREENS | Konfiguracja QEMU/MCP | **Panel Operacyjny** |
| `goal` | Zleć cel | `GoalRunner` | `<Modal>` (.sheet) | More, SCREENS | Prosty formularz celu (dialog/quick action) | **Dialog / Quick Task** |
| `recall` | Recall | `Recall` | `<Modal>` (.sheet) | More, SCREENS | Wyniki wyszukiwania w rozmowach i faktach | **Search Workspace** |
| `history` | Historia rozmów | `ChatHistory` | `.sheet` (580 px) | More, SCREENS | Długa lista sesji | **Lista sesji + Podgląd** |
| `audit` | Dziennik audytu | `AuditLog` | `<Modal>` (.sheet) | More | Wpisy audytu obcięte w szerokości | **Tabela logów audytu** |
| `status` | Status systemu | `SystemStatus` | `<Modal>` (.sheet) | More, SCREENS | Parametry GPU/Audio/CPU | **Diagnostyka systemu** |
| `studio` | Studio Obrazów | `Studio` | `.sheet` (580 px) | More, SCREENS | Podgląd obrazów w 580 px | **Galeria + Prompt Studio** |
| `translator` | Tłumacz | `Translator` | `.sheet` (580 px) | More, SCREENS | Dwie kolumny oryginał \| tłumaczenie wyglądają znacznie lepiej szeroko | **Dual-Pane Translator** |
| `transcribe` | Transkrypcja | `Transcribe` | `.sheet` (580 px) | More, SCREENS | Odtwarzacz + tekst | **Media Workspace** |
| `bargain` | Łowca okazji | `BargainHunter` | `.sheet` (580 px) | More, SCREENS | Porównania ofert w tabeli | **Tabela ofert** |
| `whereToBuy` / `wheretobuy` | Gdzie kupić | `WhereToBuy` | `.sheet` (580 px) | More, SCREENS | Porównywarka cen | **Tabela ofert** |
| `shoppingList` / `shoppinglist` | Lista zakupów | `ShoppingList` | `<Modal>` (.sheet) | More, SCREENS | Krótka lista | **Kompaktowy Workspace / Dialog** |
| `gadgets` | Gadżety | `Gadgets` | `.sheet` (580 px) | More, SCREENS | Zbiór mininarzędzi | **Siatka narzędzi** |
| `help` / `faq` / `helpfaq` | Pomoc i FAQ | `Help` / `FAQ` | `.sheet` / `<Modal>` | Rail-top, More | Dokumentacja i skróty | **Dokumentacja 2-kolumnowa** |
| `panels` | Panele | `Panels` | `.sheet` (580 px) | Tylko `App.tsx` | Konfigurator widoków | **Workspace Paneli** |
| `profile` | Profil | `Profile` | `<Modal>` (.sheet) | More, SCREENS | Mały formularz danych użytkownika | **Mały Dialog (`data-dialog`)** |
| `update` | Aktualizuj JARVIS | `UpdateModal` | `<Modal>` (.sheet) | Topbar, More, SCREENS | Krótka informacja o aktualizacji | **Mały Dialog (`data-dialog`)** |
| `more` | Wszystkie funkcje | `More` | `.sheet` (580 px) | Rail, `Ctrl+K` | Siatka 6 celów i 8 grup — zyska na pełnej szerokości | **Katalog / Siatka Workspace** |
| `boss`, `hud`, `notifications`, `command`, `data`, `screen` | Nakładki systemowe / skróty `More` | Nakładki w `App.tsx` | Różne (`HudVision`, `CommandPalette`, `Notifications`, `BossMode`) | More / skróty | Akcje systemowe lub okna modalne | Zachowane jako dialogi/nakładki/akcje |

---

## 3. Planowane obszary docelowe (JESZCZE NIE ZAIMPLEMENTOWANE w `P0` — status `PLANNED`)
Następujące obszary nie mają jeszcze własnych ekranów w kodzie bazowym i w `P1` dostają wpis w `workspaceNav.ts` z `available: false` (do budowy w etapach P3–P5):
- `Agent Workspace` (`P3`)
- `Skills Manager` (`P4`)
- `Browser Operator` (`P4`)
- `Electronic Lab` (`P5`)
- `IoT Hub` (`P5`)

---

## 4. Podsumowanie zrzutów `BEFORE` (zmierzone w `docs/visual/before/report.json`)

| Ekran | Rozdzielczość | Metoda otwarcia | Szer. okna / panelu | Wys. panelu | Poziomy overflow | Plik zrzutu |
|---|---|---|---|---|---|---|
| `chat` | `1920×1080` | bazowy | `1919` / brak panelu | — | `false` | `docs/visual/before/chat-1920x1080.png` |
| `goalStatus` | `1920×1080` | Rail | `1919` / **`760 px`** | `495.5 px` | `false` | `docs/visual/before/goalStatus-1920x1080.png` |
| `forge` | `1920×1080` | Rail | `1919` / **`760 px`** | `529 px` | `false` | `docs/visual/before/forge-1920x1080.png` |
| `sales` | `1920×1080` | Rail | `1919` / **`920 px`** | `1038 px` | `false` | `docs/visual/before/sales-1920x1080.png` |
| `finance` | `1920×1080` | Rail | `1919` / **`920 px`** | `814.3 px` | `false` | `docs/visual/before/finance-1920x1080.png` |
| `impuls` | `1920×1080` | Rail | `1919` / **`1120 px`** | `970.3 px` | `false` | `docs/visual/before/impuls-1920x1080.png` |
| `web` | `1920×1080` | Rail | `1919` / **`920 px`** | `1036 px` | `false` | `docs/visual/before/web-1920x1080.png` |
| `web` | `1366×768` | Rail | `1366` / `920 px` | `758 px` | `false` | `docs/visual/before/web-1366x768.png` |
| `web` | `1280×720` | Rail | `1280` / `920 px` | `710 px` | `false` | `docs/visual/before/web-1280x720.png` |
| `forge` | `1280×720` | Rail | `1280` / `760 px` | `529 px` | `false` | `docs/visual/before/forge-1280x720.png` |
| `goalStatus` | `1280×720` | Rail | `1280` / `760 px` | `495.5 px` | `false` | `docs/visual/before/goalStatus-1280x720.png` |
| `sales` | `1280×720` | Rail | `1280` / `920 px` | `710 px` | `false` | `docs/visual/before/sales-1280x720.png` |

> **Wniosek z inspekcji PNG (`BEFORE`):** Na ekranie `1920×1080` nakładka `.sheet` z `backdrop-filter: blur(4px)` przyciemnia globalny `CommandRail`, a moduły zajmują jedynie `760–1120 px` szerokości na środku ekranu (np. `Forge` i `Autonomia` to zaledwie `760×529 px` / `760×495.5 px`, marnując ponad 75% powierzchni roboczej). W `growthDay`, `tasks`, `projects` kliknięcie w rail otwiera jedynie prawy `SplitWorkspace` zamiast pełnego ekranu roboczego.
