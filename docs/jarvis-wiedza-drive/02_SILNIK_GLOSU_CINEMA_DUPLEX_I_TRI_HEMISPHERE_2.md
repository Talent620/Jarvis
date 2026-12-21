# 02 — Silnik głosu CINEMA-DUPLEX i routing TRI-HEMISPHERE 2.0

System głosowy i routingu JARVIS 7.0 został zaprojektowany jako dwukierunkowy, naturalny dialog wspierający `Jabra Link 370` w PipeWire oraz różne budżety obliczeniowe i sieciowe. Jednym źródłem prawdy dla konfiguracji jest `jarvis.default.config.json` (schema `2.0.0`).

## Architektura CINEMA-DUPLEX
1. **Bufor Pre-Roll PCM (`560 ms`):** `Float32PreRollRingBuffer` w `src/lib/desktopWakeWord.ts` ciągle przechowuje ostatnie 560 ms audio `16 kHz`, dzięki czemu początek wypowiedzi („Hej Jarvis…”) nigdy nie jest ucinany podczas wybudzania.
2. **Semantyczny koniec wypowiedzi (Semantic EOT):** krótkie komendy kończą turę szybciej (`350–450 ms`), domknięte zdania po `650–850 ms`, a zawieszone spójniki („ale”, „bo”, „czyli”) dają `1400–2000 ms` zapasu na oddech.
3. **Rozróżnienie Backchannel vs Hard Barge-In:** krótkie potwierdzenia użytkownika („mhm”, „ok”, „jasne”) pozwalają JARVIS-owi kontynuować, a twarde komendy („stop”, „czekaj”, „nie”, „cofnij”) przerywają TTS i strumień LLM natychmiast.
4. **Spoken-Only Commit i Resume-Cut-Thought:** po przerwaniu wypowiedzi do pamięci trafia wyłącznie realnie wypowiedziany fragment (`[SPOKEN]`), a ucięta reszta jest oznaczana jako `[CUT_OFF_UNHEARD]`. Przycisk i komenda `↩ Dokończ myśl` wznawiają przerwany wątek z dokładnego miejsca.
5. **Jedna barwa głosu na turę (`single_voice_per_turn`):** brak mieszania dwóch różnych syntezatorów w jednym zdaniu; w trybie online spójny głos `Edge TTS` (`pl-PL-MarekNeural`), a lokalny `Piper` (`pl_PL-darkman-medium`) jako niezależna rola offline.
6. **Reżyser Dialogu (`Dialogue Director`):** deterministyczny dobór rejestru (`triage` / `sparring` / `late_night`), długości (`1–3` zdania w trybie głosowym), braku sztucznej wazeliny oraz oszczędnych mikro-dźwięków (earcons).

## Routing TRI-HEMISPHERE 2.0 (`src/lib/triHemisphereRouter.ts`)
Każdy dostawca ma osobne rankingi szybkości (`speed_rank`), jakości (`quality_rank`) i rozumowania (`reasoning_rank`):
- **`REFLEX`:** deterministyczne reguły lokalne (1–5 ms) i natychmiastowy prefetch bez blokowania chmury.
- **`FAST_VOICE`:** szybkie modele głosowe (`nvidia/nemotron-3.5-bolt-e4b`, `Gemini Flash`, `Cloudflare`) z wyłączonym długim trybem „myślenia” (`think: false`).
- **`PRIORITY_VOICE`:** eskalacja w nagłych sytuacjach lub trybie `triage`, gdy użytkownik przerywa albo potrzebuje natychmiastowej decyzji.
- **`DEEP_TOURNAMENT`:** plan + niezależny krytyk z ustrukturyzowanym kontraktem zadania + werdykt dowodowy `SHADOW-PROOF`.
- **`ASYNC_DEEP`:** ciężkie audyty, długie raporty i nocna konsolidacja wiedzy bez blokowania czatu.
- **`OFFLINE`:** bezpieczny lokalny fallback (tylko jeśli model i binarka są zgodne z flagami CPU bez `SIGILL`).

## Usługa lokalna `:3230`
Usługa `jarvis-live.service` (`live-voice/server.mjs`) utrzymuje bazę SQLite `jarvis_neg_knowledge.sqlite`, obsługuje zdarzenia `backchannel_ack`, `activeInFlightSentence`, `Spoken-Only Commit` i dostarcza API pamięci negatywnej.
