# JARVIS LIVE — Analiza Opcji i Rzeczywistych Kosztów Dedykowanego Serwera GPU (24/7)

> **Ważne rozróżnienie architektoniczne i regulaminowe:**
> - **Google Colab Pro+** (`JARVIS_LIVE_COLAB.ipynb`) służy **wyłącznie** do interaktywnych benchmarków, doboru modeli, ewaluacji S2S/TTS/ASR oraz krótkich sesji eksperymentalnych (limit `120 CU` z puli `1219.31 CU`). Colab **nie jest** i regulaminowo nie może być zamieniany w serwer 24/7.
> - Poniższe zestawienie dotyczy **prawdziwej, legalnej i niezawodnej pracy ciągłej 24/7** albo **hybrydowego modelu on-demand (scale-to-zero)**, z cenami orientacyjnymi (kurs przyjęty do porównania: `1 USD ≈ 4.00 PLN`, `1 EUR ≈ 4.30 PLN`; przed zakupem zweryfikuj aktualny cennik operatora).

---

## 1. Jakiej pamięci VRAM potrzebuje pełny potok Jarvis Live na jednym GPU?

Pełny potok na GPU (`Silero VAD` + `faster-whisper large-v3-turbo` + `Streaming LLM` + `Piper / Chatterbox / XTTS`):

| Profil pracy | Przykładowy zestaw na GPU | Szacowany VRAM | Rekomendowana klasa GPU |
|---|---|---:|---|
| **FAST + SMART (16 GB)** | `faster-whisper large-v3-turbo` (~2.8 GB) + `Qwen3-8B` / `Gemma-3-12B` INT4 (~7–9 GB) + `Piper` CPU (~0.2 GB RAM) | **10–13 GB** | RTX 4060 Ti 16 GB · RTX 4000 Ada 20 GB · L4 24 GB |
| **FAST + SMART + DEEP (24 GB)** | `faster-whisper large-v3-turbo` (~2.8 GB) + `Qwen3-14B` / `Qwen2.5-Coder-14B` INT4/AWQ (~10–12 GB) + `Chatterbox/XTTS` (~4–5 GB) + KV-cache | **18–22 GB** | **NVIDIA L4 24 GB** · **RTX 3090 / 4090 24 GB** · **RTX 4000 Ada 20 GB** (z Piper na CPU) |
| **DEEP Premium (48–80 GB)** | `Qwen3-32B-AWQ` (~19 GB) lub `gpt-oss-20b` + `large-v3-turbo` + `Chatterbox` + duży KV-cache (`32k`) | **28–42 GB** | RTX 6000 Ada 48 GB · L40S 48 GB · A100 40/80 GB |

---

## 2. Porównanie opcji infrastruktury (24/7 vs Scale-to-Zero vs Własny GPU)

| Opcja / Dostawca | Karta GPU (VRAM) | Model rozliczenia | Koszt / godz. | Koszt 24/7 / mies. (USD/EUR) | Koszt 24/7 / mies. (PLN) | Koszt przy realnym użyciu **2 h / dzień** (~60 h/mies.) | Werdykt dla 1 użytkownika |
|---|---|---|---:|---:|---:|---:|---|
| **Hetzner Dedicated GEX44** (EU — Niemcy/Finlandia) | RTX 4000 SFF Ada (**20 GB** ECC) + 64 GB RAM | Stały abonament (bare-metal 24/7, bez opłat za tokeny) | ~€0.26/h | **~€184–200/mies.** (+ jednorazowy setup ~€79) | **~790–860 zł/mies.** | ~790–860 zł (stały abonament) | **Najlepszy stosunek ceny do stabilnego 24/7 w Europie** (niski ping z Polski ~25–35 ms, prywatność RODO) |
| **OVHcloud Public Cloud GPU** (EU — Warszawa/Francja) | NVIDIA **L4 (24 GB)** | Godzinowy lub miesięczny | ~\$0.75–0.90/h | ~\$540–650/mies. | ~2 160–2 600 zł/mies. | ~\$45–54 (**~180–215 zł/mies.**) przy ręcznym stop/start | Świetny niski ping (Warszawa), drogi 24/7, opłacalny on-demand |
| **RunPod Secure / Community Cloud** | RTX 4090 (**24 GB**) / L4 (**24 GB**) | Sekundowy/godzinowy (Pod) | \$0.34–0.69/h | \$248–504/mies. | ~990–2 015 zł/mies. | \$21–42 (**~85–170 zł/mies.**) | Świetny do ciężkich sesji roboczych (wyłączany po pracy) |
| **Vast.ai** (marketplace) | RTX 3090 / 4090 (**24 GB**) | Godzinowy (zmienny rynek) | \$0.18–0.38/h | \$130–275/mies. | ~520–1 100 zł/mies. | \$11–23 (**~45–90 zł/mies.**) | Najtańsza chmura GPU, ale zmienna niezawodność hostów (nie dla wrażliwych danych firmowych) |
| **Modal Serverless GPU** (już wspierany w `deploy/modal_brain.py` i `deploy/modal_voice.py`!) | NVIDIA **L4 (24 GB)** lub **L40S (48 GB)** | **Płacisz wyłącznie za sekundy aktywnego GPU** (scaledown po 60 s ciszy, `\$0` w spoczynku!) | L4 ~\$0.80/h · L40S ~\$1.95/h | *(nie służy do bezczynnego 24/7)* | *(0 zł gdy nie mówisz)* | **~\$12–28/mies. (~50–115 zł/mies.)** przy 30–60 min aktywnej inferencji/dzień | **Najbardziej opłacalna chmura dla jednej osoby** — zero opłat za noc i bezczynność; drobny koszt cold-startu po 60 s ciszy |
| **Własny komputer stacjonarny / domowy serwer Ubuntu** | Używany **RTX 3090 24 GB** (~2 600–3 200 zł) lub **RTX 4060 Ti 16 GB** (~1 900–2 200 zł) | Zakup jednorazowy + prąd (~30–60 W idle / ~250 W pod obciążeniem ≈ **35–75 zł/mies.**) | ~0.10 zł/h (prąd) | **~35–75 zł/mies.** (tylko energia) | **~35–75 zł/mies.** (zwrot karty względem Hetzner GEX44 w **~3–4 miesiące!**) | **~35–75 zł/mies.** | **Bezdyskusyjny zwycięzca długoterminowy (24/7, 0 ms ping w LAN, 100% prywatności danych)** |

---

## 3. Rekomendowana strategia wdrożenia (3 progi cenowe)

1. **Próg 0 zł/mies. (Lokalny PC + darmowe limity API + darmowy Piper TTS):**
   - Usługa `jarvis-live.service` na Twoim Ubuntu + lokalna Ollama (`qwen3:4b-instruct-2507-q4_K_M` / `qwen2.5-coder:3b`) + `faster-whisper` CPU/GPU + `Piper PL` + SQLite FTS5.
   - Koszt: **`\$0.00`**, pełna prywatność, zero limitów dziennych.
2. **Próg elastyczny ~50–120 zł/mies. (Hybryda Lokalny FAST + Serverless Modal L4/L40S dla SMART/DEEP):**
   - Zwykłe rozmowy `FAST` idą lokalnie (0 zł, bez cold-startu), a ciężki `DEEP` / `large-v3-turbo` / `Chatterbox` uruchamia się w chmurze Serverless tylko w sekundach mówienia (`deploy/modal_brain.py` + `deploy/modal_voice.py`).
3. **Próg bezkompromisowy 24/7 (Własna karta 24 GB VRAM w domowym Ubuntu lub Hetzner GEX44 ~800 zł/mies.):**
   - Zero cold-startu, `TTFT < 250 ms` dla modeli `14B–32B AWQ`, pełny dostęp z telefonu po szyfrowanym VPN **Tailscale** (`\$0` dla konta osobistego).
