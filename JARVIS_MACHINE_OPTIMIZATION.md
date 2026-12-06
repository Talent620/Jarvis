# JARVIS MACHINE OPTIMIZATION (ASUS K53 / AMD A6-3420M)

## 1. Wyniki Audytu Sprzętowego
- **Procesor**: AMD A6-3420M APU with Radeon(tm) HD Graphics (4 rdzenie, architektura K10 / Llano).
- **Zestaw instrukcji**: MMX, SSE, SSE2, SSE3, SSSE3, SSE4a, 3DNow!.
- **Brak obsługi instrukcji**: **AVX / AVX2 / FMA**.
- **Kluczowy wniosek techniczny**: Wszelkie narzędzia skompilowane z flagami GCC/Clang `-mavx` (w tym CLI Antigravity w wersji 1.5.25) natychmiast zakończą się błędem `SIGILL (Illegal instruction)`. Należy korzystać z kompilacji uniwersalnych lub interfejsów HTTP/Web.

## 2. Pamięć i Dyski — Podsumowanie DRY-RUN
- **Pamięć podręczna miniatur** (`~/.cache/thumbnails/`): Bezpieczna do zwolnienia.
- **Pamięć podręczna npm / pip**: Odzysk bez wpływu na stabilność projektów.
- **Partycje Windows**: Wykryte dyski NTFS są w stanie nietkniętym (read-only). Brak nieautoryzowanych modyfikacji.
