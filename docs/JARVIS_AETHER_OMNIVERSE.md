# JARVIS AETHER OMNIVERSE — Architektura Przestrzennej Inteligencji i Desktop Companion

**Wersja:** AETHER Omniverse v4.0 (na bazie JARVIS Omni-Owner v3.2 / `6.3.3`)  
**Gałąź:** `feat/jarvis-aether-omniverse`  
**Budżet uruchomieniowy:** `MAX_AUTONOMOUS_SPEND = 0` (`0.00 PLN` — zero płatnych API, zero automatycznych modeli płatnych)  
**Docelowy sprzęt referencyjny:** Dell OptiPlex 7010 · Intel Core i5-3570S (4C/4T, bez AVX2) · 8 GB DDR3 RAM · Intel HD Graphics 2500 / ANGLE SwiftShader Vulkan · Ubuntu 24.04 LTS (X11 / Openbox)

---

## 1. Wizja i integracja z istniejącym systemem

**JARVIS AETHER OMNIVERSE** dodaje do działającej aplikacji desktopowej JARVIS warstwę przestrzennej obecności 3D, interaktywnego nauczania technicznego oraz bezpiecznego asystenta pulpitowego (`Desktop Companion`), zachowując 100% istniejących modułów (`LiveDock`, `WorkspaceLayout`, `Omni-Service`, `WorldGraph`, `Ghost AR`, `Electronic Lab`, `stlGenerator.ts`, `Browser Operator`, `Mission Control`).

```mermaid
flowchart TD
    UI["AetherOmniverseWorkspace.tsx\n(WorkspaceLayout + Ctrl+K + LiveDock)"] --> SD["AetherSceneDirector\n(7 Światów vs TEXT_FIRST + Live Data)"]
    UI --> PE["AetherPresenceEngine\n(SYNTH IK + HUMAN STL/glTF + CORE)"]
    UI --> LS["Polish Lip-Sync & Gesture DNA\n(Fonemizer PL + WorldGraph Owner Consent)"]
    SD --> SM["Spatial Models + P5 stlGenerator.ts\n(13 modeli parametrycznych + STL/Netlist/BOM)"]
    SM --> TSG["Technical Scene Graph & Reality Bridge\n(VALID / WARNING / INVALID -> Mission Control)"]
    UI --> REN["Dwutorowy Renderer 3D + Auto-LOD\n(WebGL 2 Backdrop + Analytical Z-Buffer Engine)"]
    UI --> IPC["window.jarvisDesktop.aetherCompanion"]
    IPC --> CMP["electron/aether-companion.cjs\n(7 trybów + 5-Level Locator + Polkit Shield)"]
    CMP --> L1["L1: JARVIS DOM"]
    CMP --> L2["L2: Firefox/Chrome Extension Bridge"]
    CMP --> L3["L3: Firefox Native Host\n(4B UInt32LE)"]
    CMP --> L4["L4: Linux AT-SPI2\n(electron/ui-tree.cjs)"]
    CMP --> L5["L5: Opt-In RAM Tesseract OCR\n(--oem 1 --psm 11)"]
    CMP --> GOV["electron/ghost-overlay.cjs\n(X11 Click-Through · clicked: false)"]
```

---

## 2. Wykaz modułów AETHER OMNIVERSE

### Nowe moduły w `src/lib/aether/`, `src/components/`, `electron/`, `portable/aether/`
- `src/lib/aether/types.ts` — zamrożone kontrakty TypeScript dla całego systemu AETHER.
- `src/lib/aether/artDirection.ts` — 3 warianty kierunków artystycznych (`ASTRAL_BRONZE_OBSIDIAN`, `CELESTIAL_QUARTZ`, `ABYSSAL_BIOLUM`) + ewaluator sprzętowy `evaluateArtDirections`.
- `src/lib/aether/performanceEngine.ts` — wykrywanie sprzętu (`detectAetherHardwareCapabilities`, jawna flaga `vramIsEstimate: true`), 5 budżetów `QUALITY_BUDGETS` (`ULTRA` → `CORE`) oraz `AutoLodController` z obsługą `webglcontextlost`/`webglcontextrestored`.
- `src/lib/aether/spatialRenderer.ts` — dwutorowy renderer (`createWebGlBackdropProbe`, `renderAetherFrame` Z-buffer + Lambert + Blinn-Phong + Fresnel rim, `GeometryCache`, `CinematicMotionEngine`).
- `src/lib/aether/presenceEngine.ts` — silnik postaci (`SYNTH` z analitycznym 2-kościowym IK, 5 trójczłonowymi palcami, `LeftHandHoloAnchor` / `RightHandHoloAnchor`, `CORE` astrolabium oraz `HUMAN` parser STL/glTF/GLB/VRM).
- `src/lib/aether/polishLipSync.ts` — kontekstowy fonemizer języka polskiego (`sz, cz, rz, dż, ch, dzi, ą, ę, ó, u, ł, w, ś, ć, ź, ń`), zegar wizemów i `bargeInReset`.
- `src/lib/aether/gestureDna.ts` — biblioteka `BUILTIN_GESTURES`, `BUILTIN_RITUALS` (`HELLO`, `GOODBYE`, `SUCCESS`, `FOCUS`, `CONFIRMATION`, `DEMONSTRATION`), skalowanie tempa, łączenie z ukłonem, JSON import/export i parser poleceń PL.
- `src/lib/aether/sceneDirector.ts` — `AETHER_WORLDS` (7 światów), semantyczny routing `planSemanticScene` (`TEXT_FIRST` vs `SPATIAL_3D`) zasilany rzeczywistymi danymi JARVIS oraz walidator `validateSceneBlueprint`.
- `src/lib/aether/spatialModels.ts` — 13 parametrycznych modeli technicznych 3D (`TO-220`, `MOSFET`, `NE555`, `Diode`, `Heatsink`, animowany `DC_Motor`, `Relay`, `PCB`, `LiIon_Cell`, `CPU`, `GPU`, `RAM`, `PSU`) oraz integracja z generatorem obudów STL (`src/lib/omni/stlGenerator.ts`).
- `src/lib/aether/technicalSceneGraph.ts` — walidator elektroniki (`VALID` / `WARNING` / `INVALID` / `UNKNOWN` / `REQUIRES_REVIEW`), wykrywanie wiszącej bramki MOSFET (`FLOATING_MOSFET_GATE`) i braku zabezpieczenia indukcyjnego (`MISSING_SURGE_PROTECTION`) oraz deterministyczny `buildRealityBridgePackage` („Zróbmy to” → BOM + Wiring Netlist + kroki montażowe + punkty pomiarowe + paczka dla Mission Control).
- `src/lib/aether/coordinateMapper.ts` — transformacja 7 przestrzeni współrzędnych (`dom_css`, `page_css`, `viewport_css`, `chrome_screen`, `display_dip`, `desktop_physical`, `overlay_client`) z uwzględnieniem HiDPI/DPR, zoomu i wielu monitorów.
- `src/components/AetherOmniverseWorkspace.tsx` — pełnowymiarowy interfejs AETHER osadzony w `WorkspaceLayout` (`moduleId="aether"`), ze wszystkimi 7 światami, ścieżkami `DEMO A–G`, kontrolą Companion, Gesture DNA oraz TSG/Reality Bridge.
- `electron/aether-companion.cjs` — kontroler `AetherDesktopCompanion` (7 trybów obecności, 5-poziomowy lokalizator, parsowanie polskich liczebników porządkowych, tarcza poufności Polkit/haseł, wyłącznik 1 kliknięciem).
- `portable/aether/firefox-native-host.mjs` — natywny host Mozilla Firefox (ramki 4B `UInt32LE` + JSON UTF-8, sprawdzanie nadawcy `jarvis-bridge@jarvis.local`, generator manifestu `~/.mozilla/native-messaging-hosts/jarvis_aether_bridge.json`).
- **Zaktualizowane moduły istniejące:** `electron/main.cjs`, `electron/preload.cjs`, `electron/ghost-overlay.cjs`, `electron/ghost-overlay.html`, `electron/browser-bridge.cjs`, `electron/omni-bridge.cjs`, `portable/omni-service.mjs`, `extension/browser-bridge/background.js`, `extension/browser-bridge/content.js`, `src/App.tsx`, `src/components/CommandRail.tsx`, `src/lib/centerModel.ts`, `src/lib/localToolCommands.ts`, `src/lib/navIntent.ts`, `src/lib/permissions.ts`, `src/lib/tools.ts`, `src/lib/workspaceNav.ts`.
- **Zależności zewnętrzne:** brak nowych ciężkich zależności płatnych czy GPU (wykorzystano istniejące pakiety repozytorium oraz systemowy `tesseract-ocr` opcjonalnie w RAM).

---

## 3. Decyzje R&D: Art Direction i Silnik Renderujący pod Intel HD 2500 / SwiftShader

### Porównanie 3 wariantów kierunków artystycznych
| Wariant | Styl i materiały | Koszt GPU (`gpuCostScore`) | Czytelność (`clarityScore`) | Oryginalność (`originalityScore`) | Decyzja |
|---|---|---|---|---|---|
| **`ASTRAL_BRONZE_OBSIDIAN`** | Ciemny obsydian + anodyzowany brąz/tytan + światło cyjanowo-platynowe | **0.88** | **0.96** | **0.95** | **Zwycięzca R&D** |
| `CELESTIAL_QUARTZ` | Matowy kwarc + łupek + chłodne złoto | 0.82 | 0.91 | 0.89 | Alternatywa |
| `ABYSSAL_BIOLUM` | Atrament oceaniczny + bioluminescencja szmaragdowa | 0.79 | 0.85 | 0.92 | Alternatywa |

### Wybór silnika graficznego (WebGPU vs WebGL 2 vs Dwutorowy Silnik Analityczny)
Na maszynie referencyjnej (i5-3570S bez AVX2, z Intel HD Graphics 2500 / emulacją SwiftShader Vulkan w Electron `--disable-gpu`):
1. **Zrezygnowano** z `backdrop-filter: blur()`, ciężkiego Three.js z wieloprzebiegowym post-processingiem SSAO/Bloom oraz wymuszania WebGPU.
2. **Wdrożono silnik dwutorowy:** lekka sonda `WebGL 2 Backdrop Probe` (obsługująca `webglcontextlost`/`webglcontextrestored`) połączona z deterministycznym potokiem Z-Buffer + cieniowanie Lambert/Blinn-Phong/Fresnel oraz buforowaniem geometrii `GeometryCache`.
3. **Auto-LOD** automatycznie dobrał profil **`PERFORMANCE`** dla wykrytego sterownika `SwiftShader`, utrzymując czas klatki w granicach **`1.4–3.3 ms`** (~120 FPS zapasu bez obciążania rdzeni CPU).

---

## 4. Obecność `AetherPresenceEngine`, Polski Lip-Sync i Gesture DNA

- **3 formy obecności:**
  - `SYNTH`: autorska sylwetka (tors oddechowy, niezależna rotacja wzroku, okresowe mruganie, żuchwa sterowana polskimi wizemami, analityczny 2-kościowy IK bez rozciągania kości, 5 trójczłonowych palców na każdą dłoń oraz kotwice holograficzne `LeftHandHoloAnchor` / `RightHandHoloAnchor`).
  - `HUMAN`: ładowanie zewnętrznych siatek dostarczonych przez właściciela (`.stl` ASCII/Binary, `.gltf`, `.glb`, `.vrm`).
  - `CORE`: wielopierścieniowe żyroskopowe astrolabium jako lekki tryb awaryjny i `MINIMAL`.
- **Polski Lip-Sync:** obsługa dwuznaków i znaków diakrytycznych (`sz, cz, rz, dż, ch, dzi, ą, ę, ó, u, ł, w, ś, ć, ź, ń`), koartykulacji i natychmiastowego `bargeInReset`.
- **Gesture DNA & Ritual Engine:** wbudowane gesty (`WAVE`, `BOW`, `POINT`, `OPEN_PALM`, `THUMBS_UP`) i rytuały (`HELLO`, `GOODBYE`, `SUCCESS`, `FOCUS`, `CONFIRMATION`, `DEMONSTRATION`), skalowanie prędkości (`Wolniej`), kompozycja z ukłonem, eksport/import JSON oraz zapis preferencji **wyłącznie** w istniejącym grafie pamięci `WorldGraph` (`portable/omni-service.mjs` → podmioty `aether:preferences`, `aether:gestures`, `aether:scenes`) po zaznaczeniu jawnej zgody `ownerConsent: true`.

---

## 5. Desktop Companion, Firefox Bridge i 5-Poziomowy Lokalizator

- **7 trybów Desktop Companion:** `DOCKED`, `FOLLOW_ACTIVE_WINDOW`, `FOLLOW_TARGET`, `FLOATING`, `MINIMAL`, `HIDDEN`, `FOCUS`.
- **Nakładka X11 i bezpieczeństwo:** przezroczyste okno `click-through` (`setIgnoreMouseEvents(true, { forward: true })`) w `electron/ghost-overlay.cjs`, tarcza poufności automatycznie ukrywająca nakładkę nad oknami `Polkit` i polami haseł oraz twarda reguła **`clicked: false` — wskazywanie palcem NIGDY nie klika**. Pełne wyłączenie jednym kliknięciem (`Wyłącz Companion`).
- **Ograniczenia X11 vs Wayland:** pełna nakładka `native-overlay` jest zweryfikowana w sesji `x11-compositor` (`DISPLAY=:0`). Na Waylandzie mechanizm uczciwie raportuje ograniczenia pozycjonowania globalnego z poziomu kompozytora i przełącza na bezpieczny tryb tekstowy/lokalny bez zgadywania koordynatów.
- **Konfiguracja Firefox Native Messaging:**
  - Rozszerzenie: `extension/browser-bridge/manifest.json` (`gecko.id = "jarvis-bridge@jarvis.local"`).
  - Manifest hosta zainstalowany w `~/.mozilla/native-messaging-hosts/jarvis_aether_bridge.json` i wskazujący na `portable/aether/firefox-native-host.mjs` (ramkowanie 4B `UInt32LE`, kontrola nadawcy).
- **5 poziomów lokalizatora:**
  - **L1:** Wewnętrzny DOM aplikacji JARVIS.
  - **L2 / L3:** Rozszerzenie przeglądarki (`extension/browser-bridge`) + Firefox Native Messaging Host (z pominięciem pól `password`, kart `about:*` i przeliczaniem przy scrollu/zoomie).
  - **L4:** Drzewo dostępności Linux AT-SPI2 (`electron/ui-tree.cjs`).
  - **L5:** Lokalny Opt-In OCR (`tesseract` wykonywany wyłącznie w RAM przez stdin/stdout, `--oem 1 --psm 11`, `OMP_THREAD_LIMIT=2`, automatyczne skalowanie zrzutu ekranu do 1280 px i brak zapisu na dysk).

---

## 6. Wyniki testów i pomiarów na realnym sprzęcie

### Sonda sprzętowa Electron na żywo (`DISPLAY=:0`)
- **Renderer:** `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)` · `4` wątki · `VRAM estymacja: 1024 MB` (`vramIsEstimate: true`).
- **Wydajność klatek (rozdzielczość robocza `1920×1080`):**
  - **DEMO A (Komora Obecności `SYNTH`):** `PERFORMANCE · 1.4 ms (120 FPS) · webgl2`
  - **DEMO B (Silnik DC 3D w Holo-Warsztacie):** `PERFORMANCE · 2.6 ms (120 FPS) · webgl2`
  - **DEMO E (Regulator PWM 12V & MOSFET + `GeometryCache: 2`):** `PERFORMANCE · 3.3 ms (120 FPS) · webgl2`
  - **Walidacja TSG DEMO E (wadliwy PWM):** wykryto `INVALID` (`[FLOATING_MOSFET_GATE]`, `[MISSING_SURGE_PROTECTION]`), `Mission Control: BLOCKED`, wygenerowano `BOM: 5 poz.`, `Netlista: 4 połączeń`, `STL P5: pwm-12v-8a.stl (168 trójkątów, watertight=true)`.
- **Desktop Companion & AT-SPI2:** `overlaySupported: true`, `overlayMode: "native-overlay"`, `overlayBackend: "x11-compositor"`, `at-spi2` dostępny (`ok: true`, w izolowanym środowisku headless/minimalnym zwraca `0` zewnętrznych węzłów z poszanowaniem prywatności).
- **Opt-In RAM Tesseract OCR (wycinek nagłówka `420×72` px):** **`190 ms`**, rozpoznano `11` wyrazów m.in. `JARVIS`, `Pulpit`.
- **Zrzuty ekranu z prawdziwego okna Electrona:**
  - [aether-demo-a-presence.png](file:///home/ubuntu/Jarvis-latest/docs/screenshots/aether-demo-a-presence.png)
  - [aether-demo-b-dc-motor.png](file:///home/ubuntu/Jarvis-latest/docs/screenshots/aether-demo-b-dc-motor.png)
  - [aether-demo-e-pwm-tsg.png](file:///home/ubuntu/Jarvis-latest/docs/screenshots/aether-demo-e-pwm-tsg.png)

### Testy automatyczne i jakość kodu
- **Moduły AETHER (`tests/aether/*.test.ts`):** `4/4` pliki testowe / `17/17` testów **PASSED** (`exitCode = 0`).
- **Build produkcyjny (`npm run build`):** `tsc -b && vite build` → `2732 modules transformed`, **PASSED** (`exitCode = 0`).
- **Linter (`npm run lint`):** `0 errors` (`1` istniejące ostrzeżenie w niepowiązanym teście `zeroTouchGatewayChaos.test.ts`).
- **Skan sekretów (`npm run scan:secrets`):** `✅ Skan sekretów: czysto.` (`exitCode = 0`).
- **Pełna regresja całego repozytorium (`vitest run --maxWorkers=1 --testTimeout=30000`):** **`485 passed (485)`** plików testowych / **`4413 passed (4413)`** testów jednostkowych i integracyjnych (`0 failed`, czas `457.32s`).

---

## 7. Uczciwa tabela statusów wdrożenia

| Obszar / Funkcja | Status | Uwagi techniczne |
|---|---|---|
| Art Direction (3 warianty) & Auto-LOD Performance Engine | `IMPLEMENTED` | Zweryfikowane testami i pomiarem na SwiftShader (`1.4–3.3 ms`) |
| Dwutorowy Renderer 3D + `CinematicMotionEngine` + `GeometryCache` | `IMPLEMENTED` | WebGL 2 Backdrop + Z-buffer mesh renderer z obsługą `webglcontextlost` |
| `AetherPresenceEngine` (`SYNTH` IK + `CORE` astrolabium) | `IMPLEMENTED` | Analityczne 2-kościowe IK, 5 palców, mruganie, wzrok, `HoloAnchors` |
| Zewnętrzne modele `HUMAN` (`.stl` ASCII/Binary, `.gltf`, `.glb`, `.vrm`) | `PARTIAL` | Pełny parser ASCII/Binary STL i scen `.gltf`; `.glb`/`.vrm` odczytują strukturę bez pełnego dekodera buforów binarnych skinningu |
| Polski Lip-Sync & `Gesture DNA` / `RitualEngine` | `IMPLEMENTED` | Fonemizer PL + koartykulacja + kompozycja i zapis w `WorldGraph` za zgodą |
| `AetherSceneDirector` (7 Światów + `TEXT_FIRST`) & 13 modeli + STL P5 | `IMPLEMENTED` | Wszystkie 7 światów i 13 modeli parametrycznych działa na żywych danych JARVIS |
| `Technical Scene Graph` & `Reality Bridge` („Zróbmy to”) | `IMPLEMENTED` | Walidacja obwodów, blokada przy `INVALID`, BOM/Netlista + STL |
| `AetherDesktopCompanion` (7 trybów, `clicked: false`, X11 overlay, wyłącznik) | `IMPLEMENTED` | Zweryfikowane na `x11-compositor`; Wayland uczciwie oznaczony jako ograniczony |
| Browser Bridge L2 + Firefox Native Messaging L3 | `PARTIAL` | Protokół 4B `UInt32LE`, manifest FF zainstalowany i rozszerzenie gotowe; wymagana jednorazowa aktywacja rozszerzenia przez użytkownika w `about:debugging` / AMO |
| AT-SPI2 L4 + Opt-In RAM Tesseract OCR L5 + `CoordinateMapper` | `IMPLEMENTED` | Zoptymalizowane pod brak AVX2 (`--oem 1 --psm 11`, `190 ms` na nagłówku) |
| Integracja głosowa `LiveDock` + fizyczny test mikrofonu / barge-in | `PARTIAL` | Komendy tekstowe i `bargeInReset` przetestowane w kodzie; fizyczny mikrofon Jabra wymaga testu głosowego użytkownika |

---

## 8. Uruchomienie, DEMO A–G i szybkie wyłączenie

1. **Uruchomienie aplikacji:** `/home/ubuntu/.local/bin/jarvis-start` (lub `npm run jarvis:start`).
2. **Otwarcie AETHER OMNIVERSE:** kliknij ikonę **`AETHER 3D`** na lewym pasku nawigacji lub wciśnij `Ctrl+K` i wpisz `AETHER`.
3. **Przetestowanie scenariuszy `DEMO A–G`:** użyj przycisków **`DEMO A` – `DEMO G`** w lewym panelu lub wpisz naturalne polecenie, np. *„Pokaż mi, jak działa silnik DC”*, *„Zrób go wolniej”*, *„Zróbmy to”*.
4. **Natychmiastowe wyłączenie Desktop Companion:** kliknij przycisk **`Wyłącz Companion`** w prawym panelu AETHER (wyłącza tryb, nakładkę X11 i wskaźnik jednym kliknięciem) lub użyj sprzętowego kill-switcha **`Ctrl+Alt+X`**.

---

## 9. Roadmapa po AETHER v4.0
- Pełny dekoder binarnych buforów `.glb` / `.vrm` (skinning i blendshapes dla awatarów VRM).
- Podpisany dodatek Mozilla AMO dla rozszerzenia `extension/browser-bridge`, eliminujący ręczną instalację w `about:debugging`.
- Opcjonalny tryb WebGPU dla maszyn z dedykowanym GPU (z automatycznym powrotem do Z-Buffer + WebGL 2 na Intel HD 2500).
