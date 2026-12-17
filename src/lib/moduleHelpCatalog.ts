/**
 * JARVIS Adaptive Command Center — Samoobjaśniający Katalog Pomocy i Diagnostyki Błędów
 *
 * Zapewnia spójne, zrozumiałe dla początkującego i eksperta wyjaśnienia wszystkich głównych
 * narzędzi w architekturze Progressive Disclosure (skrót na górze, szczegóły po rozwinięciu),
 * bezpieczny przycisk „Uruchom przykład” bez efektów ubocznych oraz tłumaczenie błędów technicznych
 * na czytelne wskazówki naprawcze.
 *
 * 100% zgodny z ES2019 (Chrome 79 / Samsung S9).
 */

export type ModuleRuntimeHealth = "ready" | "needs_config" | "desktop_only" | "locked";

export interface ModuleHelpEntry {
  id: string;
  title: string;
  categoryLabel: string;
  whatItIs: string;
  purpose: string;
  capabilities: string[];
  howToUse: string[];
  requirements: string[];
  permissions: string;
  troubleshooting: string[];
  exampleCommands: string[];
  safeExample?: {
    label: string;
    description: string;
    kind: "prompt" | "split" | "screen" | "preset";
    payload: string;
  };
}

export interface RealStatusContext {
  hasBrain: boolean;
  isDesktop: boolean;
  colabOnline: boolean;
  gateLocked?: boolean;
  gateReason?: string;
}

export const MODULE_HELP_CATALOG: Record<string, ModuleHelpEntry> = {
  chat: {
    id: "chat",
    title: "Czat główny — Centrum Dowodzenia",
    categoryLabel: "ROZMOWA",
    whatItIs: "Główny kanał współpracy z JARVIS-em łączący rozmowę, wykonywanie poleceń i czytelny przepływ pracy.",
    purpose: "Wydawanie poleceń w języku naturalnym, analiza dokumentów/obrazów oraz nadzorowanie zadań.",
    capabilities: [
      "Prowadzenie zwykłej rozmowy i wieloetapowych zadań autonomicznych.",
      "Czytelny pasek przepływu: POLECENIE → ANALIZA → PLAN → WYKONANIE → WERYFIKACJA → REZULTAT.",
      "Historia wysłanych poleceń (strzałki ↑/↓) oraz wklejanie zrzutów ekranu z Ctrl+V.",
    ],
    howToUse: [
      "Wpisz polecenie w dolnym polu i naciśnij Enter (Shift+Enter dodaje nową linię).",
      "Jeśli zadanie jest złożone, włącz przycisk Plan lub użyj Split-View (Ctrl+\\), aby śledzić zadania obok.",
      "Gdy chcesz maksymalnie czystego widoku, włącz tryb Focus (Alt+1 lub Alt+Z).",
    ],
    requirements: ["Skonfigurowany co najmniej jeden model AI (wbudowany, Ollama, Gemini lub klucz API)."],
    permissions: "Poziom READ/LOCAL automatycznie; akcje zewnętrzne i destrukcyjne wymagają zgody wg profilu autonomii.",
    troubleshooting: [
      "Brak odpowiedzi modelu → kliknij pigułkę mózgu na górze i wybierz działający silnik albo otwórz Diagnostykę.",
      "Pole tekstu wydaje się za wąskie → użyj presetu Operator/Standard lub ukryj prawy panel (Ctrl+Shift+I).",
    ],
    exampleCommands: [
      "Ułóż mi plan 3 najważniejszych zadań na dziś",
      "Podsumuj aktualny stan moich projektów",
      "Sprawdź, jakie narzędzia i integracje są gotowe do pracy",
    ],
    safeExample: {
      label: "Uruchom przykład w czacie",
      description: "Wstawia i wysyła bezpieczne pytanie diagnostyczne o dostępne możliwości (bez zmian w plikach).",
      kind: "prompt",
      payload: "Wymień krótko w 4 punktach, z jakich moich modułów i narzędzi możesz teraz skorzystać lokalnie.",
    },
  },
  live: {
    id: "live",
    title: "Rozmowa Live (Głos Full-Duplex + Awatar)",
    categoryLabel: "ROZMOWA",
    whatItIs: "Interfejs rozmowy głosowej w czasie rzeczywistym z żywą postacią AETHER oraz wspólną historią z czatem.",
    purpose: "Szybka, naturalna rozmowa bez pisania na klawiaturze oraz wydawanie poleceń głosowych podczas pracy.",
    capabilities: [
      "Rozpoznawanie mowy i synteza głosu z możliwością przerwania (barge-in).",
      "Wspólny kontekst z czatem tekstowym i zintegrowany LiveDock (Ctrl+Shift+L).",
      "Wybór mikrofonu, wyjścia audio oraz stylu wizualnego postaci (Postać HD / Hologram 3D / Kula).",
    ],
    howToUse: [
      "Kliknij Rozmowa Live na lewym pasku lub przycisk ROZMOWA LIVE przy polu tekstowym.",
      "Zezwól na dostęp do mikrofonu przy pierwszym użyciu i mów naturalnie po polsku.",
      "Możesz zminimalizować Live do pływającego doku, przełączając się na inne moduły.",
    ],
    requirements: ["Sprawny mikrofon i wyjście audio (PipeWire / przeglądarka)", "Aktywny model AI"],
    permissions: "Dostęp do mikrofonu; polecenia głosowe dziedziczą zabezpieczenia RiskGuard.",
    troubleshooting: [
      "Brak dźwięku → sprawdź urządzenie wyjściowe w Ustawienia → Głos.",
      "Mikrofon nie reaguje → zweryfikuj uprawnienia w Centrum Systemu → Diagnostyka.",
    ],
    exampleCommands: [
      "Jarvis, przejdź w tryb Focus",
      "Jarvis, otwórz moje zadania na dziś",
    ],
    safeExample: {
      label: "Otwórz widok postaci AETHER",
      description: "Przełącza do modułu AETHER 3D bez uruchamiania mikrofonu.",
      kind: "screen",
      payload: "aether",
    },
  },
  tasks: {
    id: "tasks",
    title: "Zadania & Lista Priorytetów",
    categoryLabel: "ZADANIA I BIZNES",
    whatItIs: "Moduł zarządzania zadaniami z szybkim panelem bocznym (Split-View) oraz widokiem pełnoekranowym.",
    purpose: "Planowanie dnia, oznaczanie priorytetów i powiązanie zadań z projektami oraz celami autonomicznymi.",
    capabilities: [
      "Szybkie dodawanie, odhaczanie i nadawanie gwiazdki priorytetu.",
      "Praca równoległa obok czatu (Split-View) lub w prawym panelu kontekstowym (zakładka ZADANIA).",
    ],
    howToUse: [
      "Otwórz Zadania w lewym menu lub w zakładce ZADANIA prawego panelu.",
      "Wpisz treść zadania i naciśnij Enter — zapisze się lokalnie w bazie aplikacji.",
    ],
    requirements: ["Brak wymagań zewnętrznych — działa w 100% lokalnie."],
    permissions: "LOCAL_REVERSIBLE — zapis lokalny na urządzeniu.",
    troubleshooting: ["Jeśli nie widzisz zadania z projektu, przełącz filtr między Otwarte a Wykonane."],
    exampleCommands: ["Dodaj zadanie: Przygotować podsumowanie tygodnia na piątek"],
    safeExample: {
      label: "Uruchom przykład (otwórz w Split-View)",
      description: "Otwiera panel Zadań obok rozmowy, bez modyfikowania listy.",
      kind: "split",
      payload: "tasks",
    },
  },
  goalStatus: {
    id: "goalStatus",
    title: "Centrum Autonomii",
    categoryLabel: "INTELIGENCJA",
    whatItIs: "Panel nadzoru nad wieloetapowymi zadaniami autonomicznymi wykonywanymi w tle.",
    purpose: "Podgląd postępu kroków, dowodów wykonania, wstrzymywanie (pauza), wznawianie oraz awaryjny STOP.",
    capabilities: [
      "Śledzenie aktualnej fazy każdego celu i wskaźnika postępu.",
      "Bezpieczna pauza oraz zatrzymanie zadań bez utraty dotychczasowych kroków.",
      "Przechowywanie dowodów wykonania (evidence) do wglądu po zakończeniu.",
    ],
    howToUse: [
      "Zleć złożone zadanie w czacie z włączonym przyciskiem Plan albo otwórz Centrum Autonomii.",
      "W dowolnej chwili użyj przycisku STOP w górnym pasku lub pauzuj wybrane zadanie.",
    ],
    requirements: ["Skonfigurowany silnik AI."],
    permissions: "Zgodne z wybranym profilem autonomii (Standard / Operator / Full / Unrestricted).",
    troubleshooting: ["Zadanie wstrzymane na prośbie o zgodę → zatwierdź lub odrzuć krok w dialogu albo w panelu."],
    exampleCommands: ["Zaplanuj i wykonaj lokalny przegląd statusu integracji"],
    safeExample: {
      label: "Przełącz układ Mission Control",
      description: "Pokazuje widok pracy z podglądem planu i aktywności.",
      kind: "preset",
      payload: "mission",
    },
  },
  agentWorkspace: {
    id: "agentWorkspace",
    title: "Agent Workspace — Zespół Agentów DAG",
    categoryLabel: "INTELIGENCJA",
    whatItIs: "Wieloagentowy system planowania i wykonywania oparty o graf zależności DAG (10 wyspecjalizowanych ról).",
    purpose: "Rozbijanie złożonych prac (research, kod, QA, bezpieczeństwo, biznes, elektronika) na kontrolowane kroki.",
    capabilities: [
      "Podgląd grafu DAG, przypisanych ról, budżetu i dowodów wykonania.",
      "Równoległe uruchamianie niezależnych gałęzi zadań z limitami kosztów.",
    ],
    howToUse: [
      "Otwórz Agent Workspace z lewej nawigacji pod grupą INTELIGENCJA.",
      "Wybierz zadanie lub szablon pracy zespołu i obserwuj przepływ pomiędzy agentami.",
    ],
    requirements: ["Aktywny silnik AI oraz poprawny klucz dla modeli zewnętrznych (jeśli nie używasz lokalnych)."],
    permissions: "Każda rola podlega regułom RiskGuard i limitom tokenów.",
    troubleshooting: ["Agent zgłasza brak klucza → sprawdź Model Hub lub Ustawienia → Mózg."],
    exampleCommands: ["Pokaż status ról w moim zespole agentów"],
    safeExample: {
      label: "Otwórz Agent Workspace",
      description: "Otwiera podgląd zespołu agentów bez uruchamiania płatnych zapytań.",
      kind: "screen",
      payload: "agentWorkspace",
    },
  },
  browserOperator: {
    id: "browserOperator",
    title: "Browser Operator (Playwright)",
    categoryLabel: "DESKTOP OPERATOR",
    whatItIs: "Izolowany operator przeglądarkowy pozwalający JARVIS-owi nawigować po stronach, czytać DOM i wypełniać formularze.",
    purpose: "Automatyzacja pracy w internecie, porównywanie ofert i audyt paneli bez dostępu do prywatnej przeglądarki.",
    capabilities: [
      "Zarządzanie kartami, odczyt drzewa dostępności (Accessibility Tree) i bezpieczne pobieranie.",
      "Izolowana sesja operatora oraz ochrona przed prompt injection ukrytym w treści stron.",
    ],
    howToUse: [
      "Otwórz Browser Operator z menu DESKTOP OPERATOR lub wydaj polecenie w czacie.",
      "Przed każdym zakupem, płatnością lub publikacją system zawsze poprosi o Twoją jawną zgodę.",
    ],
    requirements: ["Środowisko desktopowe Electron z silnikiem Playwright."],
    permissions: "Zakaz zakupów, płatności i logowań bez jawnej decyzji użytkownika.",
    troubleshooting: ["Tryb webowy przeglądarki nie obsługuje natywnego Playwrighta — uruchom aplikację desktopową JARVIS."],
    exampleCommands: ["Otwórz stronę testową i wypisz główne nagłówki"],
    safeExample: {
      label: "Otwórz Browser Operator",
      description: "Otwiera interfejs Browser Operatora w trybie podglądu.",
      kind: "screen",
      payload: "browserOperator",
    },
  },
  forge: {
    id: "forge",
    title: "Jarvis Forge — Środowisko Inżyniera Kodu",
    categoryLabel: "DESKTOP OPERATOR",
    whatItIs: "Pełnowymiarowe środowisko IDE do przeglądania projektów, różnic (diff) oraz weryfikacji zmian kodu.",
    purpose: "Bezpieczna praca nad kodem źródłowym, przegląd śladów Flight Recorder i obsługa worktree.",
    capabilities: [
      "Eksplorator zmian, inspektor diff SEARCH/REPLACE i drabina dowodowa 6 kroków.",
      "Wbudowany pasek telemetrii 0.00 PLN i bramki testowe.",
    ],
    howToUse: [
      "Otwórz Jarvis Forge z grupy DESKTOP OPERATOR.",
      "Zaznacz krok na drabinie dowodowej, aby podejrzeć ślady i zmiany.",
    ],
    requirements: ["Środowisko desktopowe z dostępem do repozytorium projektu."],
    permissions: "LOCAL_REVERSIBLE w izolowanym worktree; zmiany produkcyjne chronione.",
    troubleshooting: ["Brak danych worktree → sprawdź, czy uruchamiasz w aplikacji desktopowej Electron."],
    exampleCommands: ["Pokaż status śladów i backlogu w Jarvis Forge"],
    safeExample: {
      label: "Otwórz Jarvis Forge",
      description: "Uruchamia widok IDE Jarvis Forge w trybie odczytu.",
      kind: "screen",
      payload: "forge",
    },
  },
  electronicLab: {
    id: "electronicLab",
    title: "Electronic Lab — Warsztat, Części i Schematy",
    categoryLabel: "DESKTOP OPERATOR",
    whatItIs: "Środowisko warsztatowe łączące magazyn komponentów, wyszukiwanie datasheetów i projektowanie układów.",
    purpose: "Katalogowanie tranzystorów/IC/elementów (CSV/JSON), obliczanie BOM i tworzenie wstępnych schematów KiCad/SVG.",
    capabilities: [
      "Lokalna baza części (nowe/wylut/dawca) z importem i eksportem CSV oraz JSON.",
      "Kalkulatory mocy i dobór elementów z ostrzeżeniami bezpieczeństwa (zakaz niebezpiecznych porad 230 V AC).",
    ],
    howToUse: [
      "Przejdź do Electronic Lab w lewej nawigacji.",
      "Dodaj części do magazynu albo wygeneruj wstępną listę BOM dla nowego projektu.",
    ],
    requirements: ["Działa lokalnie; rozpoznawanie elementów ze zdjęć wymaga modelu Vision."],
    permissions: "Wszystkie schematy są projektami inżynieryjnymi wymagającymi weryfikacji przed zasileniem.",
    troubleshooting: ["Nieczytelne oznaczenia na PCB → zrób wyraźniejsze zdjęcie w dobrym świetle lub podaj symbol ręcznie."],
    exampleCommands: ["Dobierz tranzystor MOSFET do sterowania wentylatorem 12V 2A"],
    safeExample: {
      label: "Otwórz Electronic Lab",
      description: "Otwiera moduł warsztatu elektroniki.",
      kind: "screen",
      payload: "electronicLab",
    },
  },
  iotHub: {
    id: "iotHub",
    title: "IoT Hub & Druk 3D (Anycubic Chiron)",
    categoryLabel: "DESKTOP OPERATOR",
    whatItIs: "Centrum komunikacji MQTT / HTTP / USB Serial dla czujników warsztatowych oraz analizator G-code i drukarek 3D.",
    purpose: "Monitorowanie telemetrii urządzeń z potwierdzeniem stanu (Closed-Loop ACK) i bezpieczne przygotowanie wydruków.",
    capabilities: [
      "Przejrzyste oznaczanie symulatora etykietą SIMULATED (nigdy nie udaje fizycznego sprzętu).",
      "Analizator plików .gcode (szacowany czas, filament, wykrywanie ryzykownych komend).",
    ],
    howToUse: [
      "Otwórz IoT & Druk 3D. Jeśli nie masz podpiętego brokera MQTT lub ESP32, możesz sprawdzić tryb symulatora.",
      "Komendy ruchu osi (G0/G1/G28) i grzania (M104/M140) zawsze wymagają Twojego zatwierdzenia.",
    ],
    requirements: ["Broker MQTT / port USB Serial (opcjonalnie — bez sprzętu działa wyraźnie oznaczony symulator)."],
    permissions: "SYSTEM / DESTRUCTIVE dla fizycznego sterowania grzałkami i ruchem osi.",
    troubleshooting: ["Brak potwierdzenia ACK → sprawdź zasilanie ESP32 i adres brokera MQTT."],
    exampleCommands: ["Sprawdź status urządzeń IoT w warsztacie"],
    safeExample: {
      label: "Otwórz IoT & Druk 3D",
      description: "Otwiera moduł IoT w bezpiecznym trybie podglądu.",
      kind: "screen",
      payload: "iotHub",
    },
  },
  skillsManager: {
    id: "skillsManager",
    title: "Skills Manager & MCP",
    categoryLabel: "INTEGRACJE",
    whatItIs: "Katalog umiejętności JARVIS-a podzielony na 13 domen wraz z bezpiecznym adapterem serwerów MCP.",
    purpose: "Przeglądanie, włączanie, testowanie i bezpieczne tworzenie nowych umiejętności oraz podłączanie serwerów narzędzi.",
    capabilities: [
      "Manifesty Zod z jawnym poziomem uprawnień RiskGuard.",
      "Podgląd aktywnych serwerów MCP i audyt wywołań.",
    ],
    howToUse: [
      "Otwórz Skille & MCP w grupie INTEGRACJE.",
      "Włącz lub wyłącz wybrane umiejętności i sprawdzaj ich wymagane uprawnienia przed użyciem.",
    ],
    requirements: ["Lokalne narzędzia działają od razu; zewnętrzne serwery MCP wymagają konfiguracji."],
    permissions: "Każdy skill deklaruje minimalny poziom uprawnień i podlega blokadzie eskalacji.",
    troubleshooting: ["Serwer MCP nie odpowiada → zweryfikuj komendę startową i ścieżki w konfiguracji."],
    exampleCommands: ["Pokaż aktywne umiejętności i serwery MCP"],
    safeExample: {
      label: "Otwórz Skille & MCP",
      description: "Wyświetla katalog umiejętności bez instalowania ani modyfikacji.",
      kind: "screen",
      payload: "skillsManager",
    },
  },
  integrations: {
    id: "integrations",
    title: "Centrum Integracji i Połączeń",
    categoryLabel: "INTEGRACJE",
    whatItIs: "Zbiór wszystkich połączeń zewnętrznych i lokalnych: Ollama, Google/Gmail/Kalendarz, MCP, SalesOS, SiteOS.",
    purpose: "Sprawdzanie rzeczywistego statusu połączeń oraz szybkie podłączanie lub odłączanie usług.",
    capabilities: [
      "Przejrzysty podgląd co jest podłączone, a co wymaga konfiguracji.",
      "Osadzalne w Split-View obok czatu dla wygodnej diagnostyki.",
    ],
    howToUse: [
      "Kliknij Integracje i Połączenia w lewym menu.",
      "Wybierz kartę usługi, aby przetestować połączenie lub wprowadzić poświadczenia.",
    ],
    requirements: ["Zależne od konkretnej usługi (klucz API, konto Google lub lokalna Ollama)."],
    permissions: "EXTERNAL — połączenia wychodzące tylko na skonfigurowane usługi.",
    troubleshooting: ["Status Niepodłączone → kliknij Konfiguruj na danej karcie i podaj dane uwierzytelniające."],
    exampleCommands: ["Sprawdź status moich połączeń Google, Ollama i poczty"],
    safeExample: {
      label: "Otwórz Integracje w Split-View",
      description: "Otwiera panel integracji obok rozmowy.",
      kind: "split",
      payload: "integrations",
    },
  },
  gpu: {
    id: "gpu",
    title: "Compute & GPU Hub (Colab / Modal)",
    categoryLabel: "INTEGRACJE",
    whatItIs: "Panel sterowania zdalnymi mocami obliczeniowymi GPU (Google Colab oraz Modal Serverless).",
    purpose: "Kontrolowane, ręczne uruchamianie cięższych modeli chmurowych bez obciążania komputera lokalnego.",
    capabilities: [
      "Polityka GPU MANUAL domyślnie — zdalne GPU nie budzi się bez potrzeby i nie marnuje kredytów.",
      "Podgląd zużycia CU i szybkie przełączanie pomiędzy modelami lokalnymi a GPU.",
    ],
    howToUse: [
      "Otwórz GPU Hub z grupy INTEGRACJE lub w prawym panelu.",
      "Włącz Colab/Modal tylko wtedy, gdy potrzebujesz dużego modelu (np. 24B–72B).",
    ],
    requirements: ["Opcjonalny URL i token Google Colab lub Modal Serverless."],
    permissions: "EXTERNAL — wymaga ważnej sesji Colab / tokena Modal.",
    troubleshooting: ["Błąd łączenia Colab → sprawdź czy notatnik w przeglądarce nadal działa i skopiuj świeży kod parowania."],
    exampleCommands: ["Jaki jest aktualny status mojego GPU Hub i polityki wybudzania?"],
    safeExample: {
      label: "Otwórz GPU Hub w Split-View",
      description: "Otwiera karty sterowania GPU obok czatu (tryb MANUAL).",
      kind: "split",
      payload: "gpu",
    },
  },
  web: {
    id: "web",
    title: "Kreator Stron i Sklepów WWW",
    categoryLabel: "ZADANIA I BIZNES",
    whatItIs: "8-etapowe studio projektowania stron internetowych z drzewem sekcji, podglądem na żywo i inspektorem SEO.",
    purpose: "Budowanie profesjonalnych stron, landing page’y i sklepów z walidacją jakości przed publikacją.",
    capabilities: [
      "Podgląd Desktop / Tablet / Mobile, edycja właściwości sekcji oraz Undo/Redo.",
      "Blokada publikacji bez przejścia walidacji i wyraźnej zgody użytkownika.",
    ],
    howToUse: [
      "Przejdź do Kreatora Stron WWW w kategorii ZADANIA I BIZNES.",
      "Uzupełnij brief, edytuj sekcje na podglądzie na żywo i zweryfikuj wynik w dolnej walidacji.",
    ],
    requirements: ["Działa lokalnie; generowanie treści wspierane przez aktywny model AI."],
    permissions: "Publikacja zewnętrzna wymaga jawnej akceptacji użytkownika.",
    troubleshooting: ["Przycisk publikacji zablokowany → otwórz dolny panel walidacji i popraw zgłoszone uwagi SEO/układu."],
    exampleCommands: ["Przygotuj strukturę landing page dla biura doradztwa finansowego"],
    safeExample: {
      label: "Otwórz Kreator Stron WWW",
      description: "Uruchamia środowisko projektowe Kreatora Stron.",
      kind: "screen",
      payload: "web",
    },
  },
  impuls: {
    id: "impuls",
    title: "ImPULS Business Command Center",
    categoryLabel: "ZADANIA I BIZNES",
    whatItIs: "Dedykowane centrum zarządzania projektem ImPULS Finanse | Akademia (produkty, zamówienia, CRM, kampanie).",
    purpose: "Kontrola oferty, analiza sprzedaży oraz tworzenie planów marketingowych pod pełną kontrolą właściciela.",
    capabilities: [
      "Zarządzanie produktami i danymi z poszanowaniem polityki PAUSED / LOCAL_ONLY dla AdBot 4.0.",
      "Planowanie 30-dniowych działań marketingowych przed akceptacją.",
    ],
    howToUse: [
      "Wybierz ImPULS CMS w kategorii ZADANIA I BIZNES.",
      "Przeglądaj zakładki produktów, klientów i analityki — żadne płatne kampanie nie wystartują same.",
    ],
    requirements: ["Skonfigurowane połączenie z panelem ImPULS (lub praca na danych lokalnych)."],
    permissions: "FINANCIAL / EXTERNAL — zmiany produkcyjne i płatne reklamy wymagają zatwierdzenia.",
    troubleshooting: ["Brak danych live z serwera → sprawdź adres i token ImPULS w Integracjach."],
    exampleCommands: ["Przygotuj podsumowanie stanu ImPULS CMS"],
    safeExample: {
      label: "Otwórz ImPULS CMS",
      description: "Otwiera panel zarządzania ImPULS bez wykonywania zmian zewnętrznych.",
      kind: "screen",
      payload: "impuls",
    },
  },
  "command-center": {
    id: "command-center",
    title: "Command Center 3.0 & Diagnostyka",
    categoryLabel: "CENTRUM SYSTEMU",
    whatItIs: "Centralny kokpit stanu silników AI, aktualizacji, profili autonomii oraz zasobów aplikacji.",
    purpose: "Szybki przegląd kondycji systemu i dostęp do konfiguracji bezpieczeństwa.",
    capabilities: [
      "Status aktywnych modeli, telemetria 0.00 PLN i sprawdzenie gotowości modułów.",
      "Bezpieczne aktualizacje i narzędzia samonaprawy.",
    ],
    howToUse: [
      "Otwórz Command Center z kategorii CENTRUM SYSTEMU lub przełącz układ na Developer (Alt+6).",
    ],
    requirements: ["Brak wymagań — działa w każdych warunkach."],
    permissions: "READ dla odczytu telemetrii; SYSTEM przy aktualizacjach.",
    troubleshooting: ["Status OGRANICZONY → kliknij Strażnika / Diagnostykę, aby uruchomić automatyczne sprawdzenie."],
    exampleCommands: ["Przeprowadź szybką diagnostykę systemu JARVIS"],
    safeExample: {
      label: "Otwórz zakładkę Diagnostyka",
      description: "Otwiera prawy panel kontekstowy bezpośrednio na zakładce DIAGNOSTYKA.",
      kind: "preset",
      payload: "developer",
    },
  },
  settings: {
    id: "settings",
    title: "Ustawienia i Centrum Personalizacji Przestrzeni Roboczej",
    categoryLabel: "CENTRUM SYSTEMU",
    whatItIs: "Kompletne ustawienia modeli AI, głosu, prywatności oraz pełnej personalizacji układu paneli i menu.",
    purpose: "Dostosowanie szerokości paneli, domyślnych trybów, widoczności modułów, gęstości, profili i skrótów.",
    capabilities: [
      "Suwaki szerokości lewego menu, głównego czatu, prawego panelu i dolnej szuflady.",
      "Zapisywanie i przełączanie własnych nazwanych profili, eksport/import JSON oraz przywracanie domyślnych.",
    ],
    howToUse: [
      "Kliknij ikonę zębatki (Ustawienia) albo wybierz Personalizacja w stopce lewego menu.",
      "W sekcji Interfejs znajdziesz zakładkę Przestrzeń robocza z podglądem na żywo każdego ustawienia.",
    ],
    requirements: ["Zapisuje się automatycznie w pamięci lokalnej i przetrwa restart aplikacji."],
    permissions: "LOCAL_REVERSIBLE — w każdej chwili możesz użyć przycisku Przywróć domyślne.",
    troubleshooting: ["Układ stał się nieczytelny po eksperymentach → kliknij Przywróć domyślne albo naciśnij Alt+2 (Standard)."],
    exampleCommands: ["Otwórz personalizację interfejsu"],
    safeExample: {
      label: "Otwórz Centrum Personalizacji",
      description: "Przenosi bezpośrednio do ustawień układu i profili przestrzeni roboczej.",
      kind: "screen",
      payload: "settings:interface",
    },
  },
};

export function getModuleHelp(moduleId: string): ModuleHelpEntry {
  const clean = String(moduleId || "").trim();
  if (MODULE_HELP_CATALOG[clean]) {
    return MODULE_HELP_CATALOG[clean];
  }
  return {
    id: clean || "jarvis",
    title: clean ? `Moduł: ${clean}` : "JARVIS Command Center",
    categoryLabel: "SYSTEM",
    whatItIs: "Zintegrowany moduł roboczy ekosystemu JARVIS Adaptive Command Center.",
    purpose: "Wspiera codzienną pracę z AI w spójnym, konfigurowalnym interfejsie z pełną pamięcią stanu.",
    capabilities: [
      "Współpraca z czatem głównym, panelem bocznym oraz Split-View.",
      "Zachowanie wymiarów paneli i historii ostatnich czynności.",
    ],
    howToUse: [
      "Przeciągaj krawędzie paneli myszą, aby dostosować szerokość do swoich potrzeb.",
      "Użyj Ctrl+K, aby szybko wyszukać dowolne narzędzie lub zmienić preset układu.",
    ],
    requirements: ["Aktywne środowisko JARVIS."],
    permissions: "Chronione przez RiskGuard zgodnie z wybranym profilem autonomii.",
    troubleshooting: [
      "Jeśli moduł nie wyświetla danych zewnętrznych, sprawdź jego konfigurację w Centrum Integracji.",
    ],
    exampleCommands: ["Pomóż mi skorzystać z tego modułu krok po kroku"],
    safeExample: {
      label: "Zapytaj JARVIS-a o instrukcję",
      description: "Wysyła bezpieczne pytanie wyjaśniające działanie tego modułu.",
      kind: "prompt",
      payload: `Wyjaśnij krótko po polsku, do czego służy moduł „${clean || "JARVIS"}” i od czego warto zacząć.`,
    },
  };
}

export function evaluateRealModuleStatus(
  moduleId: string,
  ctx: RealStatusContext,
): { health: ModuleRuntimeHealth; label: string; detail: string } {
  if (ctx.gateLocked) {
    return {
      health: "locked",
      label: "Wymaga konfiguracji",
      detail: ctx.gateReason || "Moduł wymaga aktywnego silnika AI lub spełnienia warunku startowego.",
    };
  }
  if ((moduleId === "foveated" || moduleId === "browserOperator" || moduleId === "forge") && !ctx.isDesktop) {
    return {
      health: "desktop_only",
      label: "Tryb przeglądarki (ograniczony)",
      detail: "Pełne sterowanie systemem i Playwright działa w aplikacji desktopowej Electron.",
    };
  }
  if (moduleId === "gpu") {
    return ctx.colabOnline
      ? { health: "ready", label: "Połączono z GPU", detail: "Zdalny serwer GPU odpowiada." }
      : { health: "needs_config", label: "Tryb MANUAL (uśpione)", detail: "Zdalne GPU pozostaje wyłączone do czasu ręcznego uruchomienia." };
  }
  if (
    !ctx.hasBrain &&
    ["chat", "live", "goalStatus", "agentWorkspace", "mind"].indexOf(moduleId) >= 0
  ) {
    return {
      health: "needs_config",
      label: "Brak aktywnego mózgu AI",
      detail: "Wybierz model wbudowany, Ollamę lub podaj klucz API w Ustawieniach → Mózg.",
    };
  }
  return {
    health: "ready",
    label: "Gotowe do pracy",
    detail: "Moduł jest dostępny lokalnie w bieżącej sesji.",
  };
}

export function explainErrorForHuman(rawError: string): { summary: string; remedy: string } {
  const err = String(rawError || "").trim();
  const low = err.toLowerCase();
  if (!err) {
    return { summary: "Nieznany komunikat błędu.", remedy: "Otwórz zakładkę Diagnostyka i uruchom sprawdzenie stanu." };
  }
  if (low.indexOf("401") >= 0 || low.indexOf("403") >= 0 || low.indexOf("unauthorized") >= 0 || low.indexOf("api key") >= 0 || low.indexOf("klucz") >= 0) {
    return {
      summary: "Dostawca AI odrzucił uwierzytelnienie (brak lub nieprawidłowy klucz API).",
      remedy: "Wejdź w Ustawienia → Mózg lub kliknij pigułkę mózgu na górze, aby wybrać inny model albo poprawić klucz.",
    };
  }
  if (low.indexOf("429") >= 0 || low.indexOf("rate limit") >= 0 || low.indexOf("quota") >= 0) {
    return {
      summary: "Przekroczono chwilowy limit zapytań lub darmową pulę dostawcy.",
      remedy: "Odczekaj kilkanaście sekund albo przełącz model na innego dostawcę / lokalną Ollamę.",
    };
  }
  if (low.indexOf("econnrefused") >= 0 || low.indexOf("ollama") >= 0 || low.indexOf("failed to fetch") >= 0 || low.indexOf("network") >= 0) {
    return {
      summary: "Nie udało się połączyć z wybraną usługą lub lokalnym serwerem modelu.",
      remedy: "Sprawdź połączenie z internetem lub uruchom lokalny serwer (np. Ollama) i zweryfikuj status w zakładce Diagnostyka.",
    };
  }
  if (low.indexOf("permission") >= 0 || low.indexOf("zgody") >= 0 || low.indexOf("riskguard") >= 0) {
    return {
      summary: "Operacja została wstrzymana przez ochronę uprawnień RiskGuard.",
      remedy: "Zatwierdź akcję w oknie autoryzacji albo dostosuj poziom autonomii w Ustawieniach.",
    };
  }
  return {
    summary: err.length > 160 ? `${err.slice(0, 157)}…` : err,
    remedy: "Rozwiń szczegóły wykonania lub sprawdź logi routingu w prawym panelu (zakładka LOGI).",
  };
}

export const KEYBOARD_SHORTCUTS_LIST: Array<{ keys: string; label: string }> = [
  { keys: "Ctrl + K", label: "Otwórz globalną Paletę Poleceń i wyszukiwarkę" },
  { keys: "Ctrl + B", label: "Zwiń / rozwiń lewe menu nawigacji (pasek ikon)" },
  { keys: "Ctrl + Shift + B", label: "Całkowicie ukryj / pokaż lewe menu" },
  { keys: "Ctrl + \\", label: "Włącz / wyłącz wielopanelowy Split-View" },
  { keys: "Ctrl + Shift + I", label: "Pokaż / ukryj Prawy Panel Kontekstowy" },
  { keys: "Ctrl + J", label: "Pokaż / ukryj Dolny Panel Roboczy (aktywność i logi)" },
  { keys: "Alt + Z", label: "Przełącz tryb Focus (czysty widok rozmowy) ↔ poprzedni układ" },
  { keys: "Alt + 1 … Alt + 6", label: "Szybko przełącz układ (Focus, Standard, Operator, Mission, Research, Developer)" },
  { keys: "Ctrl + Shift + L", label: "Minimalizuj / otwórz globalny LiveDock" },
  { keys: "F1", label: "Otwórz pomoc kontekstową „Jak używać?”" },
];
