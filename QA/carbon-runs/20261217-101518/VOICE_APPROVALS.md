# MECHANIZM ZATWIERDZEŃ GŁOSOWYCH I `JARVIS STOP` — RAPORT CARBON

> Nie archiwizowano żadnych prywatnych nagrań głosowych. Do weryfikacji readbacku TTS użyto syntetycznych plików WAV generowanych przez `espeak-ng -v pl` wyłącznie na sztucznych treściach testowych (usuniętych po testach).

## 1. Co działa i jak wiązana jest zgoda (`src/lib/voiceConsent.ts`)

1. **Rozdzielenie potwierdzeń prostych od akcji wysokiego ryzyka:**
   - Zwykłe potwierdzenia lokalne (`parseVoiceConsent`) zachowują zgodność wsteczną dla prostych dialogów UI.
   - Dla publikacji komentarzy/postów, wysyłki formularzy, e-maili, płatności i zmian zewnętrznych wprowadzono **`parseStrictActionVoiceConsent`** oraz cykl życia **`ActionBoundApprovalRecord`** (zintegrowane również w `src/lib/browserOperator.ts` i `src/components/PermissionDialog.tsx`).
2. **Odczyt przed zgodą (`buildApprovalReadbackSummary`):**
   - Przed publikacją/wysłaniem JARVIS formułuje dokładny komunikat: czynność, domena, cel/wątek, konto oraz pełna treść.
3. **Odrzucanie niejednoznacznych odpowiedzi (`Test 24`):**
   - Samo `„tak”`, `„okej”`, `„ok”`, `„dobrze”`, `„jasne”` zwraca `decision: "unclear", reason: "ambiguous_short_ack"` i **nie zezwala na publikację ani wysyłkę**.
4. **Działające jednoznaczne formuły zatwierdzenia (`Test 23, 28, 30, 32`):**
   - Formuła musi zawierać czasownik zatwierdzający (`zatwierdzam`, `potwierdzam`, `akceptuję`, `zezwalam`), wskazanie czynności (`publikację`, `komentarz`, `wysłanie`, `formularz`, `opinię`, `wiadomość`, `płatność`) oraz odniesienie do docelowej domeny (np. *„Zatwierdzam publikację tego komentarza na 127.0.0.1”* lub *„Zatwierdzam wysłanie formularza na 127.0.0.1”*).
5. **Wiązanie z konkretną akcją, TTL i jednorazowość (`Test 25, 28`):**
   - Zgoda wiąże `(actionType + domain + target + account + contentHash)` w skrócie `bindingHash`, ma krótki czas ważności (`ttlMs = 45 000 ms` domyślnie) i stan jednorazowego zużycia (`consumeVerifiedApproval`).
   - Jakakolwiek zmiana treści (`invalidateApprovalIfChanged`), konta, domeny lub wątku unieważnia zgodę (`APPROVAL_INVALIDATED`). Powtórne użycie tej samej zgody zwraca `APPROVAL_ALREADY_CONSUMED`.
6. **Niska pewność rozpoznania mowy (`Test 34`):**
   - Gdy `confidence < 0.72` lub nie zgadza się nazwa domeny, parser zwraca `low_stt_confidence` albo `missing_target_reference` i prosi o powtórzenie zamiast klikać.

## 2. Natychmiastowe anulowanie `JARVIS STOP` (`Test 33`)

- `parseOmniVoiceCommand("JARVIS STOP")` oraz `"zatrzymaj"` zwracają `{ kind: "abort" }` offline w `<1 ms`.
- W realnym teście na `DISPLAY=:0` podczas płynnego ruchu kursora (`(100, 150) -> (1820, 920)`, 30 kroków), wywołanie `pilot.abort()` zatrzymało kursor na `(152, 182)` w **28 ms** (`moveError: "err:aborted"`), zwalniając przyciski/modyfikatory bez wiszących procesów.

## 3. Uczciwy stan rozpoznawania i syntezy mowy na tym komputerze (`Test 31`)

- **TTS (synteza po polsku):** Działa lokalnie (`espeak-ng -v pl` + PipeWire `Jabra Link 370`, przetestowano generację poprawnego audio PL w `T31`, `T32`, `T50`).
- **Parser komend PL:** Po naprawie `src/lib/omniReflex.ts` obsługuje **12/12** przetestowanych fraz (`otwórz przeglądarkę`, `pokaż listę okien`, `wróć`, `zatrzymaj`, ruch kursora, przewijanie, wpisywanie, `JARVIS STOP`).
- **Mikrofon / STT (ograniczenie środowiska):** Na maszynie aktywny jest mikrofon `Jabra Link 370`, ale brak mówiącego człowieka w teście automatycznym oraz **brak pobranego lokalnego modelu Whisper/Vosk offline na dysku** (Web Speech API w Electronie wymaga zewnętrznej usługi sieciowej) — dlatego `T31` oznaczono uczciwie jako **`PARTIAL` (`ENVIRONMENT_BLOCK`)**.
