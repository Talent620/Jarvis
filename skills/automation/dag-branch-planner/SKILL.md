# Planer gałęzi DAG (zależności równoległe)

> Kategoria: `automation` | ID: `automation/dag-branch-planner` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Rozbić cel złożony na acykliczny graf zadań (DAG) z maksymalną równoległością niezależnych gałęzi, jawnymi kontraktami wyjścia i punktami synchronizacji.

## Procedura krok po kroku
1. Wypisz atomowe kroki i oznacz dla każdego: `inputs`, `outputs`, `estimatedMs`, `riskLevel` oraz listę `dependsOn`.
2. Wykryj cykle algorytmem Kahna (`inDegree === 0`) — w przypadku cyklu przerwij plan i rozbij zależność pośrednim kontraktem.
3. Pogrupuj kroki bez wzajemnych zależności w fale równoległe (`wave 0`, `wave 1`, ...), pilnując limitu zasobów na 8 GB RAM (maks. 2 ciężkie gałęzie naraz).
4. Zakaz równoległego odpalania `tsc`, `vitest` i `vite build` — przydziel je zawsze jako sekwencyjne bramki (`gate`).
5. Dla każdej gałęzi zdefiniuj `evidence` (kod wyjścia, plik wynikowy, metryka) oraz politykę `retry` z backoffem wykładniczym (2 próby, maks. timeout).

## Kluczowe wzory i parametry graniczne
Ścieżka krytyczna: `T_total = max_path(sum(T_node))`; przyspieszenie: `S = sum(T_node) / T_total`.

## Komendy / narzędzia
Sprawdzenie spójności w repo: `node scripts/agent-event.mjs validate`

## Bezpieczeństwo i RiskGuard
Każdy węzeł `EXTERNAL`, `FINANCIAL` lub `DESTRUCTIVE` otrzymuje bramkę `User Approval Gate` przed uruchomieniem kolejnych gałęzi zależnych.

## Kryteria odbioru (Definition of Done)
- Zero cykli, maksymalnie 2 równoległe gałęzie robocze, pełne `evidence` dla każdego węzła końcowego.
