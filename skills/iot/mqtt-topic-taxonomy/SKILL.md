# Taksonomia tematów MQTT i kontrakt Closed-Loop ACK

> Kategoria: `iot` | ID: `iot/mqtt-topic-taxonomy` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Zaprojektować czystą, przewidywalną strukturę tematów MQTT zapewniającą potwierdzony stan wykonawczy (`STATE ACK`).

## Procedura krok po kroku
1. Przyjmij spójny schemat: `jarvis/<strefa>/<urzadzenie>/<typ>`, gdzie `<typ>` to `cmd`, `state`, `tele`, `lwt` lub `err`.
2. Rozdziel kanał poleceń (`.../cmd`, `retain=false`) od kanału rzeczywistego stanu (`.../state`, `retain=true`) raportowanego wyłącznie przez urządzenie.
3. Skonfiguruj `LWT` (`Last Will and Testament`) jako `offline` z `retain=true`, a przy starcie publikuj `online`.
4. Stosuj zasadę **Closed-Loop ACK**: po wysłaniu `cmd` UI/agent czeka na odpowiadający `state` (np. timeout `5 s`); brak ACK = błąd/timeout, nigdy fałszywy sukces.
5. Oznacz wszystkie wirtualne/symulowane urządzenia jawnym polem `"simulated": true` oraz znacznikiem `SIMULATED` w nazwie.

## Kluczowe wzory i parametry graniczne
Kontrakt `cmd → state`: każde polecenie zawiera `cmdId`, a odpowiedź `state` zwraca `ackCmdId`, `actualState` i `ts`.

## Komendy / narzędzia
Test nasłuchu: `mosquitto_sub -h 127.0.0.1 -t 'jarvis/#' -v` (gdy broker Mosquitto jest uruchomiony).

## Bezpieczeństwo i RiskGuard
Wymagaj uwierzytelniania brokera poza loopbackiem; zakaz autonomicznego sterowania obwodami 230 V bez zabezpieczeń sprzętowych.

## Kryteria odbioru (Definition of Done)
- Kompletna tabela tematów, payloadów JSON, reguł `retain/QoS` i timeoutów ACK.
