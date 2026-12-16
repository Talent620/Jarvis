# JARVIS 7.0 — Electronic Lab, Component Inventory & Circuit Designer

| Właściwość | Szczegóły | Status |
|---|---|---|
| Silnik domenowy | `src/lib/electronicLab.ts` | IMPLEMENTED & TESTED |
| Przestrzeń robocza UI | `src/components/ElectronicLabWorkspace.tsx` (3-panelowy `WorkspaceLayout`) | IMPLEMENTED & TESTED |
| Narzędzie Gateway / Głos | `electronic_lab` (`capabilityGateway.ts`, `tools.ts`, `liveVoice.ts`) | IMPLEMENTED |
| Bezpieczeństwo sieci 230 V | Twarda blokada `MAINS_230V_SAFETY_BLOCK` dla `>= 60V` i sieci AC | IMPLEMENTED & TESTED |

## Możliwości modułu
1. **Component Recognition (Vision):** Rozpoznawanie oznaczeń elementów (`IRLZ44N`, `IRFZ44N`, `MBR20100CT`, `LM2596S-ADJ`, `ESP32-WROOM-32`) z oceną pewności (`confidence`) i obowiązkową listą parametrów niemożliwych do odczytu ze zdjęcia 2D (`unreadableParameters` — brak zgadywania).
2. **Datasheet Research:** Katalogowanie kart katalogowych wg hierarchii zaufania: `MANUFACTURER (1)` -> `OFFICIAL_DOCS (2)` -> `AUTHORIZED_DISTRIBUTOR (3)` -> `TECHNICAL_CATALOG (4)`.
3. **Component Inventory:** Lokalny magazyn obejmujący 12 kategorii (`transistor`, `mosfet`, `diode`, `ic`, `capacitor`, `resistor`, `relay`, `motor`, `regulator`, `psu`, `wire`, `connector`) z zamiennikami, stanem (`new`, `desoldered`, `donor`) oraz pełnym importem/eksportem **CSV** (RFC 4180) i **JSON**.
4. **Circuit Designer:** Obliczenia strat przewodzenia $P_{cond} = I^2 \cdot R_{DS(on)} \cdot D$ i przełączania, dobór bezpiecznika, automatyczny **BOM** porównany ze stanem magazynu, procedura uruchomienia oraz eksport schematu w formatach **KiCad (`.kicad_sch`)**, **JSON Netlist** i **SVG**.
