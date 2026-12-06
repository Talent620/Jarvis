# JARVIS API AUDIT & ADAPTERS

## 1. Obsługiwani dostawcy API
- **Google Gemini**: Obsługa klucza `GEMINI_API_KEY` (istniejącego w środowisku bez ujawniania wartości).
- **OpenAI**: GPT-4o / GPT-4o-mini / o3-mini (OAuth / API Token).
- **Anthropic**: Claude 3.5 Sonnet / Claude 3.7 Sonnet.
- **Groq**: Llama-3.3-70b (błyskawiczna inferencja).
- **Together AI**: Open-source LLM endpoint.
- **NVIDIA NIM**: Modele akcelerowane przez infrastrukturę NVIDIA.
- **OpenRouter**: Uniwersalny router modeli open-source i komercyjnych.
- **Mistral**: Mistral Large, Codestral.
- **Cerebras**: Llama-3.1 8B/70B o ultraniskim opóźnieniu.
- **Ollama**: Modele lokalne (z uwzględnieniem braku AVX).

## 2. Bezpieczeństwo i Fallback
- Żadne klucze API nie są logowane do plików raportowych ani konsoli.
- Weryfikacja obecności kluczy opiera się na sprawdzeniu zdefiniowania zmiennych.
- Mechanizm awaryjny (fallback): Przełączanie w razie błędu 429/quota/5xx na kolejnego skonfigurowanego dostawcę.
