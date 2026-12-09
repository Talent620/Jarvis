# JARVIS v6.0 — Trwały Model Cache na Google Drive i Staging NVMe

Rozwiązanie eliminuje wielokrotne pobieranie wielogigabajtowych wag modelu `Qwen/Qwen3.8-27B` z Hugging Face po każdym restarcie środowiska Google Colab, przy jednoczesnym zachowaniu pełnej szybkości dysku lokalnego `/content/`.

---

## 1. Układ katalogów i współistnienie

```text
MyDrive/
├── JARVIS_AI_MODELS/              # Istniejący katalog magazynu (nienaruszany)
└── JARVIS_MODELS/
    └── Qwen3.8-27B/
        ├── qwen38_mxfp4/
        │   └── <pinned-sha>/
        │       ├── config.json
        │       ├── tokenizer.json
        │       ├── model-*.safetensors
        │       └── manifest.json
        ├── qwen38_fp8/
        │   └── <pinned-sha>/
        └── .tmp_<variant>_<rev>/  # Katalog tymczasowy (tylko podczas pobierania)
```

Katalog roboczy serwera inferencji (NVMe / dysk runtime):
```text
/content/JARVIS_MODELS/Qwen3.8-27B/<variant>/<pinned-sha>/
```

---

## 2. Twarde reguły bezpieczeństwa i wydajności

1. **NIGDY nie uruchamiaj vLLM ani llama.cpp bezpośrednio z zamontowanego Google Drive FUSE.**  
   FUSE pod Colab ma wysokie opóźnienia losowych odczytów `mmap`/safetensors. Każde uruchomienie wykonuje sekwencję:  
   `MOUNT_DRIVE -> CHECK_MODEL_MANIFEST -> CHECK_FILE_COMPLETENESS -> CHECK_STORAGE -> STAGE_MODEL_TO_CONTENT -> VERIFY_LOCAL_COPY -> LOAD_MODEL -> HEALTH_CHECK -> START_API`.
2. **Atomowe, wznawialne pobieranie:**  
   Pobieranie trafia najpierw do `.tmp_*` (bez `force_download=True`). Dopiero po sprawdzeniu wymaganych plików, sum kontrolnych i czystości pod kątem sekretów wariant jest promowany na Google Drive, a poprzednia poprawna rewizja pozostaje nienaruszona aż do walidacji nowej.
3. **Uczciwe pochodzenie SHA-256 (`checksum_provenance`):**
   - `upstream_verified`: sumy zweryfikowane względem jawnej listy z repozytorium źródłowego.
   - `local_cache_integrity_only`: sumy policzone lokalnie po udanym pobraniu (służą do wykrywania uszkodzeń pliku na Drive/NVMe — nie udają kryptograficznego podpisu autora).
4. **Zero sekretów w katalogu modeli:**  
   `scripts/qwen_drive_cache.py` skanuje pobierane i kopiowane pliki, odrzucając nazwy typu `.env*`, `*token*`, `*secret*`, `*credentials*`, `*.pem`, `*.key`, `*.p12`. Pamięć JARVIS-a oraz poświadczenia OAuth/API są przechowywane osobno.
5. **Brak usuwania plików użytkownika przy braku miejsca:**  
   Przed pobraniem lub stagingiem wykonywane jest `check_free_storage(..., safety_factor=1.15)`. W razie braku miejsca operacja zatrzymuje się czysto z informacją o brakujących bajtach.
6. **Oddzielenie przygotowania cache od płatnego GPU:**  
   Pobranie wag na Google Drive można wykonać na darmowym runtime **CPU**:
   ```bash
   python3 scripts/qwen_drive_cache.py prepare --variant qwen38_mxfp4
   ```
   A dopiero po przydzieleniu GPU L4/A100 wykonać staging lokalny:
   ```bash
   python3 scripts/qwen_drive_cache.py stage --variant qwen38_mxfp4
   ```
7. **Porównanie szybkości Drive → `/content` vs HF → `/content`:**  
   `selectFasterStagingSource(driveCopySec, hfDownloadSec)` mierzy oba czasy i wybiera szybszą ścieżkę stagingu na bieżącym runtime przy zachowaniu trwałej kopii na Drive.
8. **Zgodność z notebookiem telefonicznym:**  
   W [`JARVIS_COLAB_LIVE_PHONE.ipynb`](../JARVIS_COLAB_LIVE_PHONE.ipynb) flaga `ENABLE_QWEN38_DRIVE_MODEL_CACHE = False` pozostaje domyślnie wyłączona, aby nie wymuszać wyskakującego okna OAuth Google Drive podczas uruchamiania z telefonu. Użytkownik może ją świadomie włączyć w parametrach notebooka.
