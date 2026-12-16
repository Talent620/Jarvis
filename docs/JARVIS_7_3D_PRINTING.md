# JARVIS 7.0 — 3D Printing Manager (Profil Anycubic Chiron / Marlin)

| Komponent | Plik | Status |
|---|---|---|
| Menedżer druku i analizator G-code | `src/lib/printer3dManager.ts` | IMPLEMENTED & TESTED |
| Bramka uprawnień | `printer3d.motionOrHeat` w `src/lib/capabilityGateway.ts` (`DESTRUCTIVE`, `requiresApproval: true`) | IMPLEMENTED & TESTED |
| Panel roboczy | Zakładka `Druk 3D (Chiron)` w `src/components/IotAndPrintWorkspace.tsx` | IMPLEMENTED & TESTED |

## Funkcjonalność
1. **Profil Anycubic Chiron / Marlin:** Pole robocze `400 × 400 × 450 mm`, dysza `0.4 mm`, kontrola szyn zasilania `24V DC` i `5V DC`, 25-punktowa checklista poziomowania stołu.
2. **Lokalny analizator `.gcode`:** Deterministyczne wyliczanie liczby warstw, zużycia filamentu w `mm` i gramach dla bazy materiałów (`PLA`, `PETG`, `TPU`, `ABS`), czasu wydruku, obrysu XYZ oraz wykrywanie zagrożeń (`M302` wyłączenie ochrony zimnej ekstruzji, temperatura > `260°C`, ekstruzja przed `G28`, przekroczenie granic stołu).
3. **Blokada bezpieczeństwa (`User Approval Gate`):** Komendy ruchu osi (`G0`, `G1`, `G28`) oraz grzania hotendu/stołu (`M104`, `M109`, `M140`, `M190`) nie mogą zostać wysłane bez jawnej zgody użytkownika (`userApproved: true`). Gdy fizyczna drukarka nie jest podłączona przez OctoPrint/USB Serial, system jawnie raportuje `PRINTER_OFFLINE`.
