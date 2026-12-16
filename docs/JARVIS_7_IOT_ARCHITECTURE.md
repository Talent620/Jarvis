# JARVIS 7.0 — IoT Hub (MQTT / HTTP / WebSocket / USB Serial)

| Komponent | Plik | Status |
|---|---|---|
| Rdzeń IoT Hub | `src/lib/iotHub.ts` | IMPLEMENTED & TESTED |
| Bramka uprawnień | `iot.actuatorCommand` w `src/lib/capabilityGateway.ts` (`SYSTEM`, `requiresApproval: true`) | IMPLEMENTED & TESTED |
| Workspace UI | `src/components/IotAndPrintWorkspace.tsx` | IMPLEMENTED & TESTED |

## Zasady niezawodności i bezpieczeństwa
1. **Closed-Loop `STATE ACK`:** Wysłanie pakietu sterującego (`CMD_SENT`) nigdy nie raportuje wykonania komendy jako sukcesu. Dopiero odebranie telemetrii zwrotnej zgodnej z żądanym stanem (`ingestDeviceStateAck`) zmienia wynik na `CONFIRMED`. W przeciwnym razie zwracany jest jawny `ACK_TIMEOUT`.
2. **Wyraźne oznaczanie symulacji (`SIMULATED`):** Wbudowany symulator warsztatowy (`enableWorkshopSimulator`) oznacza wszystkie urządzenia (czujnik BME280, wyciąg 12V, zasilacz 12V/5V) i zdarzenia etykietą `SIMULATED` — brak mieszania z fizycznym sprzętem.
3. **Bezpieczeństwo sprzętowe:** Twarda blokada rejestracji bezpośredniego sterowania 230 V AC (`IOT_230V_AUTONOMOUS_BLOCKED`), watchdog czasu pracy (`checkActuatorWatchdogs` + `maxRuntimeMs`) oraz automatyczne przejście do `safeFallbackState` po rozłączeniu (`handleDeviceDisconnect`).
