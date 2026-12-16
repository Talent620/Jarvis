# JARVIS 7.0 — Playwright Browser Operator (P4)

## 1. Architektura izolowana (`electron/browser-operator.cjs`)

- Wykorzystuje `playwright-core` `_electron` na oddzielnym, leniwie uruchamianym procesie z tymczasowym katalogiem profilu `/tmp/jarvis-browser-op-*` i partycją sesji `persist:jarvis-operator` (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
- Zero dostępu do prywatnej przeglądarki użytkownika (Firefox / prywatne konta).
- Obsługa wielokartowa (`openTab`, `listTabs`, `switchTab`, `closeTab`, `navigateTab`), zrzuty PNG, diagnostyka błędów konsoli/sieci oraz kontrolowane pobieranie do izolowanego katalogu sesji.

## 2. Selektory semantyczne i bezpieczeństwo

- **Accessibility Tree & Selektory semantyczne:** `getAccessibilityTree`, `clickSemantic`, `fillSemantic` oparte o `role`, `label`, `text`, `placeholder` oraz strukturalna ekstrakcja tabel (`extractTables`).
- **Ochrona przed Indirect Prompt Injection:**
  1. W drzewie dostępności odfiltrowywane są elementy ukryte (`display:none`, `visibility:hidden`, `opacity:0`, `font-size:0`, `aria-hidden="true"`).
  2. `shieldUntrustedWebContent` oznacza pobraną treść jako `untrustedData: true`, wycina ukryte bloki i neutralizuje dyrektywy przejęcia instrukcji.
- **Blokada URL i wrażliwych akcji:** `validateBrowserTargetUrl` odrzuca `file:`, `javascript:`, `data:` i adresy metadanych `169.254.169.254`; `guardAndExecuteBrowserClick` blokuje płatności, zakupy i publikacje przez `capabilityGateway` (`FINANCIAL` / `requiresApproval: true`).
