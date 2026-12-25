# ADR-0023: Misja M8 — Kontrakt wieloetapowego cyklu w `agentPipeline.ts`

- **Data:** 2026-12-25
- **Status:** Accepted (projekt wstępny Strażnika przed atomowymi krokami Forge)
- **Zakres:** `src/lib/agentPipeline.ts` (54 linie), `src/lib/agentRun.ts` (369 linii), `tests/agentPipeline.test.ts`.

## Problem
Obecny `src/lib/agentPipeline.ts` tylko przypisuje role (`planner`, `coder`, `tester`, `debugger`, `reviewer`) i deleguje wykonanie do `runPlan` z `agentRun.ts`. Brakuje jawnego etapu `verify` (PASS/FAIL) po każdym kroku zapisu, ograniczonej pętli `fix` (maks. 2 próby ze zmianą strategii) oraz końcowej bramki `review` przed oznaczeniem planu jako `approved`.

## Kontrakt (bez nowego równoległego planera)
1. **Stany zdarzeń:** zachować istniejące pola `{ role, state, detail, at }` i rozszerzyć opcjonalnie o `attempt?: number` i `strategy?: "direct" | "narrow_scope" | "fallback_verify"`.
2. **Etap `verify`:** każdy krok o `riskOf(tool) === "write"` (lub `tool === "write"`) musi po wykonaniu przejść deterministyczne sprawdzenie (`PASS`/`FAIL`). Plan nie może mieć `approved: true`, jeśli brak zielonego `verify`.
3. **Etap `fix`:** maks. `2` próby (`MAX_FIX_ATTEMPTS = 2`). Przy powtórzonym identycznym błędzie strategia musi przełączyć się na bardziej konserwatywną lub zatrzymać plan jako nieudany (`approved: false`).
4. **Etap `review`:** finalna bramka uruchamiana dopiero po potwierdzeniu wszystkich kroków i sprawdzeń.
5. **Kompatybilność:** istniejące 3 testy w `tests/agentPipeline.test.ts` pozostają bez zmian; nowe kroki M8 dokładają wyłącznie kolejne asercje i małe zmiany w 1–2 plikach na krok.
6. **Zgodność ES2019:** zero `lookbehind`, `\p{...}`, `.replaceAll`, `.at` w `src/lib/agentPipeline.ts`.
