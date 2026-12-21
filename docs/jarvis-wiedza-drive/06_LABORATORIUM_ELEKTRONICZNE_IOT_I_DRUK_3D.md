# 06 — Laboratorium elektroniczne, IoT i druk 3D

JARVIS 7.0 integruje sprzętowe narzędzia warsztatowe w jednym środowisku roboczym (`Workspace Shell`), udostępniając je zarówno w panelu graficznym, jak i przez wspólną bramę narzędzi (`Unified Capability Gateway`) dla czatu i rozmowy na żywo.

## Laboratorium elektroniczne (`src/lib/electronicLab.ts`)
- Wspomaganie projektowania układów elektronicznych, doboru wartości rezystorów/kondensatorów, obliczeń dzielników napięcia, stabilizatorów, spadków napięcia na diodach LED oraz mocy rozpraszanej.
- Analiza schematów, notatek i list komponentów (BOM), pomoc w diagnozowaniu usterek zasilania i sygnałów oraz generowanie checklist pomiarowych (multimetr, oscyloskop, analizator stanów logicznych).
- Praca z dokumentacją techniczną i notami katalogowymi (datasheet PDF) indeksowanymi lokalnie lub przez moduł **Deep Research** (wyszukiwanie w źródłach technicznych i archiwach dokumentacji).

## IoT i automatyka domowa (`src/lib/iotHub.ts`)
- Architektura gotowa pod integrację z **Home Assistant**, brokerem **MQTT** oraz urządzeniami lokalnej sieci LAN (czujniki temperatury, wilgotności, gniazdka smart, oświetlenie, przekaźniki ESP32/ESP8266).
- Bezpieczny podział uprawnień przez `RiskGuard`: odczyty sensorów i statusów działają natychmiast, natomiast operacje sterujące urządzeniami o realnym wpływie fizycznym (np. grzałki, zamki, zasilanie główne) podlegają regułom bezpieczeństwa.
- Pamięć konfiguracji urządzeń, scen i harmonogramów bez duplikowania integracji między widokami UI.

## Druk 3D (`src/lib/printer3dManager.ts`)
- Zarządzanie kolejką zadań druku, monitorowanie stanu drukarki (temperatury stołu/dyszy, postęp, szacowany czas, profile filamentów PLA/PETG/ABS/TPU).
- Pomoc w diagnostyce typowych problemów wydruku (stringing, warping, pierwsza warstwa, niedoekstrudowanie, luźne paski) oraz dobieraniu parametrów slicera (wysokość warstwy, retrakcja, prędkość, chłodzenie, wypełnienie).
- Planowanie modyfikacji części mechanicznych, tolerancji pod śruby/łożyska oraz integracja obliczeń inżynierskich z bazą wiedzy użytkownika.

## Uczciwy status połączeń sprzętowych
Gdy fizyczne urządzenie (drukarka, broker MQTT, port szeregowy USB) nie jest aktualnie podłączone, moduł zawsze raportuje stan symulacji lub brak urządzenia (`SIMULATED_FALLBACK` / offline) zamiast udawać aktywne połączenie sprzętowe (`LIVE_UBUNTU`).
