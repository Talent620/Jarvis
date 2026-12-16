# JARVIS 7.0 — Universal Skills Manager & MCP (P4)

## 1. Katalog domenowy `skills/` (13 domen)

Każdy Skill składa się z zwalidowanego przez Zod pliku `manifest.json` oraz dokumentacji `SKILL.md`:

| Domena | Wbudowany Skill | Poziom RiskGuard | Specyfika |
|---|---|---|---|
| `linux` | `linux-pipewire-diag` | `READ` | PipeWire, Jabra Link 370, RAM/zram |
| `browser` | `browser-offer-compare` | `EXTERNAL` | Tabele WWW w Playwright + injection shield |
| `coding` | `coding-es2019-audit` | `READ` | Kontrola ES2019 i CSS Horizon |
| `documents` | `documents-pdf-extract` | `READ` | Odczyt lokalnych PDF/MD |
| `multimedia` | `multimedia-voice-clean` | `LOCAL_REVERSIBLE` | Przygotowanie audio 16 kHz / ffmpeg |
| `security` | `security-kernel-audit` | `READ` | Diagnostyka `safeStorage` i jądra |
| `research` | `research-datasheet-crosscheck` | `READ` | Hierarchia źródeł dokumentacji |
| `electronics` | `electronics-pwm-mosfet-calc` | `LOCAL_REVERSIBLE` | Obliczenia PWM 12 V (zakaz 230 V AC) |
| `workshop` | `workshop-inventory-check` | `READ` | Magazyn części vs BOM |
| `business` | `business-impuls-seo-snapshot` | `READ` | Audyt BI ImPULS (`PAUSED / LOCAL_ONLY`) |
| `automation` | `automation-daily-checkpoint` | `LOCAL_REVERSIBLE` | Przegląd celów i DAG |
| `iot` | `iot-mqtt-closed-loop` | `SYSTEM` | `hardwareSkill: true`, `hardwareVerified: false` |
| `3d-printing` | `print3d-anycubic-chiron` | `SYSTEM` | `hardwareSkill: true`, `hardwareVerified: false` |

## 2. Egzekwowanie uprawnień, Skill Builder i Adapter MCP

- **Blokada eskalacji uprawnień (`src/lib/skillsManager.ts`):** `executeSkill` blokuje z kodem `PRIVILEGE_ESCALATION_BLOCKED` próby uruchomienia operacji przekraczających zadeklarowany `manifest.riskLevel`.
- **Ochrona sieciowa:** `installSkillPackage` odrzuca zdalne niezweryfikowane adresy HTTP/HTTPS kodem `UNTRUSTED_REMOTE_SKILL_BLOCKED`.
- **Skill Builder:** wygenerowane Skille sprzętowe (np. Anycubic Chiron / ESP32) zawsze mają `hardwareVerified: false`, dopóki `confirmHardwareHandshake` nie potwierdzi fizycznego połączenia.
- **Adapter MCP (`src/lib/mcpAdapter.ts`):** pozwala wyłącznie na lokalne / zatwierdzone serwery (`stdio-approved`, `http-local`), wymusza białą listę narzędzi oraz neutralizuje próby prompt injection w odpowiedziach (`sanitizeUntrustedMcpOutput`).
