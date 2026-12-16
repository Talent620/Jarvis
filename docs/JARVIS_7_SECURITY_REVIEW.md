# JARVIS 7.0 — Security Review (RiskGuard + CaMeL + Izolacja)

| Obszar bezpieczeństwa | Mechanizm / Plik | Status | Uwagi audytowe |
|---|---|---|---|
| **Szyna uprawnień (6 poziomów)** | `src/lib/capabilityGateway.ts` (`GatewayRiskLevel`: `READ`, `LOCAL_REVERSIBLE`, `SYSTEM`, `EXTERNAL`, `FINANCIAL`, `DESTRUCTIVE`) | IMPLEMENTED & TESTED | Wspólna dla UI, `Ctrl+K`, czatu i głosu `LiveDock`; log audytu do 200 wpisów |
| **Bramka Zgody Właściciela** | `User Approval Gate` (`requiresApproval: true` w `capabilityGateway.ts`) | IMPLEMENTED & TESTED | Twardo blokuje (`APPROVAL_REQUIRED`) publikacje, płatne kampanie ImPULS, wysyłkę do klientów, mutację DB Oracle, ruch/grzanie 3D, aktuatory IoT, płatności przeglądarkowe |
| **Izolacja Browser Operator** | `electron/browser-operator.cjs` (`persist:jarvis-operator` + `/tmp/jarvis-browser-op-*`) + `src/lib/browserOperator.ts` | IMPLEMENTED & TESTED | Separacja od prywatnej przeglądarki; blokada `javascript:`/`data:`/`file:`/`169.254.169.254`; tarcza `shieldUntrustedWebContent` wycina ukryte bloki i neutralizuje prompt injection |
| **Bezpieczeństwo Skilli & MCP** | `src/lib/skillsManager.ts`, `src/lib/mcpAdapter.ts` | IMPLEMENTED & TESTED | Walidacja Zod, blokada zdalnych URL z Internetu, blokada eskalacji uprawnień, allowlista narzędzi MCP, sanityzacja `untrustedData: true` |
| **Bezpieczeństwo Elektronika / IoT / 3D** | `src/lib/electronicLab.ts`, `src/lib/iotHub.ts`, `src/lib/printer3dManager.ts` | IMPLEMENTED & TESTED | Blokady `MAINS_230V_SAFETY_BLOCK` i `IOT_230V_AUTONOMOUS_BLOCKED`; Closed-Loop `STATE ACK`; watchdog; blokada `G0/G1/G28/M104/M109/M140/M190` |
| **ImPULS Finanse & AdBot 4.0** | `src/lib/impulsIntelligence.ts`, `src/lib/impulsManager.ts` | IMPLEMENTED & TESTED | Polityka `PAUSED / LOCAL_ONLY`; Marketing Autopilot w `PENDING_USER_APPROVAL` |
| **Szyfrowanie sekretów (Host LXQt)** | Electron `safeStorage` | PARTIAL (Host) | Na systemie LXQt bez systemowego keyringu działa w trybie `basic_text` — bezpiecznie obsługiwane bez awarii startu, raportowane w diagnostyce |
| **Parametry jądra (Host)** | `/proc/cmdline` (`mitigations=off`) | PARTIAL (Host) | Wykryto `mitigations=off` w kernelu; nie modyfikowano bootloadera GRUB bez wyraźnej zgody właściciela |
