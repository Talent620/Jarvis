# JARVIS 7.0 — Audyt Bezpieczeństwa (Security Audit)

**Data audytu:** 2026-12-16  
**Zakres:** Środowisko desktopowe Electron (LXQt / Ubuntu / Kernel `7.0.0-44-generic`), szyfrowanie sekretów lokalnych, uprawnienia narzędzi oraz izolacja kanałów komunikacji.

---

## 1. Wyniki weryfikacji na prawdziwym sprzęcie

### 1.1 Szyfrowanie Electron `safeStorage` (LXQt)
- **Przeprowadzony test na żywo (`scratch/audit-safestorage.cjs`):**  
  `SAFESTORAGE_AUDIT: {"available": false, "backend": "basic_text"}`
- **Znaczenie ryzyka (KRYTYCZNE / WYSOKIE dla kluczy na dysku):**  
  Na lekkim środowisku graficznym LXQt bez uruchomionej usługi Secret Service (`gnome-keyring-daemon` lub KWallet), Electron nie może zaszyfrować tokenów kluczem systemowego pęku kluczy i zgłasza backend `basic_text`.
- **Stan wdrożenia:**  
  Dodano deterministyczne narzędzie `security_status` (`src/lib/tools.ts`, kanał IPC `jarvis:security-status` w `electron/main.cjs` oraz `getSecurityStatusOnPc()` w `src/lib/desktop.ts`), dzięki czemu JARVIS nie zgaduje stanu szyfrowania, tylko raportuje w czasie rzeczywistym rzeczywisty backend `safeStorage` i podaje konkretne kroki naprawcze.
- **Rekomendacja dla użytkownika (manualna, wymaga uprawnień/konfiguracji sesji):**  
  Zainstalować i uruchomić z sesją LXQt pakiet `gnome-keyring` (oraz `libsecret-1-0`), albo ustawić w JARVIS-ie lokalne hasło skarbca szyfrującego klucze API przed zapisem do `localStorage` / pliku.

### 1.2 Parametry jądra Linux (`/proc/cmdline`)
- **Zaobserwowany stan:** Jądro `7.0.0-44-generic`; w parametrach startowych `/proc/cmdline` obecna jest flaga `mitigations=off`.
- **Znaczenie ryzyka:** Wyłączenie mitygacji podatności spekulacyjnych CPU (Spectre/Meltdown/L1TF/MDS) poprawia nieco wydajność starszych procesorów (tutaj Intel Core i5-3570S Ivy Bridge), ale obniża izolację między procesami i przeglądarką.
- **Stan i rekomendacja:**  
  `security_status` wykrywa obecność `mitigations=off` automatycznie poprzez odczyt `/proc/cmdline` i wyświetla ostrzeżenie. **Nie modyfikowano automatycznie `/etc/default/grub`**, ponieważ zmiana bootloadera wymaga świadomej decyzji właściciela i restartu maszyny.

---

## 2. Skan sekretów i higiena repozytorium

- Polecenie `node scripts/secret-scan.mjs --all` po zakończeniu zmian wykazało **0 wycieków sekretów** (`✅ Skan sekretów: czysto.`).
- W testach jednostkowych i dokumentacji nie umieszczono żadnych rzeczywistych kluczy API ani ciągów pasujących do wzorców produkcyjnych tokenów.

---

## 3. Uprawnienia narzędzi i prywatność mikrofonu (JARVIS 7.0)

| Mechanizm | Rozwiązanie w kodzie | Weryfikacja |
|---|---|---|
| Klasyfikacja ryzyka nowych narzędzi | `src/lib/permissions.ts`: `task_status: "read"`, `task_control: "write"`, `security_status: "read"` | `tests/jarvis7ToolsCompleteness.test.ts` PASS |
| Ochrona przed auto-startem mikrofonu | `setConversationMode()` zapisuje jedynie preferencję w `localStorage` i **nigdy** nie startuje sesji Live ani mikrofonu po restarcie | `tests/conversationSession.test.ts` PASS |
| Izolacja przed kolizją mikrofonu | `toggleMic()` w `App.tsx` sprawdza `getConversationSession().active` i blokuje równoległe otwarcie `acquireVoice("main")` | Przegląd kodu + test ręczny w `App.tsx` |
| Zwalnianie mikrofonu po zamknięciu Live | `LiveOverlay.close()` zatrzymuje strumienie i zwalnia blokadę głosu; `conversationSession.ts` wpina cleanup w `beforeunload` | E2E `pactl list source-outputs`: przed `0`, w Live `1`, po końcu `0` |
| Izolacja pamięci zadań (`localStorage`) | `trimSnapshotForStorage()` w `autonomousTasks.ts` obcina `evidence` do 1500 znaków i trzyma max 30 rekordów | `tests/autonomousTasks.test.ts` PASS |
