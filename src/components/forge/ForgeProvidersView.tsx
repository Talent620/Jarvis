/**
 * ForgeProvidersView — widok Modele, Dostawcy, Konta OAuth, Prompty Ochronne i Pamięć.
 * 100% ES2019 safe. Zero fałszywych metryk kosztów/opóźnień.
 */
import { useState } from "react";
import type {
  ForgeAccountInfo,
  ForgeGuardrailConfig,
  ForgeHardwareProfile,
  ForgeMemorySnapshot,
  ForgeModelCatalogItem,
  ForgeOllamaModelsState,
  ForgeProviderStatus,
  RepoPrivacyPolicy,
} from "../../lib/forgeClient";
import { PROVIDER_STATUS_PL } from "./forgeTypes";

const OLLAMA_QUICK_PRESETS = [
  "qwen2.5-coder:7b",
  "qwen2.5-coder:14b",
  "qwen3:8b",
  "deepseek-r1:8b",
  "codestral:22b",
];

const QUICK_KEY_OPTIONS: Array<{ id: string; label: string; envName: string; hintPl: string; urlHint: string }> = [
  {
    id: "gemini",
    label: "Google AI Studio (Gemini Free)",
    envName: "GEMINI_API_KEY",
    hintPl: "Najlepsza dodatkowa darmowa pula z ochroną danych EOG/Polska (nie trenuje modeli).",
    urlHint: "aistudio.google.com/apikey",
  },
  {
    id: "groq",
    label: "Groq Cloud (LPU Free — superszybkie)",
    envName: "GROQ_API_KEY",
    hintPl: "Najszybsza darmowa rezerwa dla prostych poprawek i testów jednostkowych.",
    urlHint: "console.groq.com/keys",
  },
  {
    id: "openrouter",
    label: "OpenRouter (wyłącznie modele :free)",
    envName: "OPENROUTER_API_KEY",
    hintPl: "Daje dostęp do dynamicznej listy darmowych modeli :free (płatne są twardo zablokowane).",
    urlHint: "openrouter.ai/settings/keys",
  },
  {
    id: "siliconflow",
    label: "SiliconFlow (Free Tier)",
    envName: "SILICONFLOW_API_KEY",
    hintPl: "Dodatkowy darmowy dostawca modeli kodujących do rotacji w kolejce 24/7.",
    urlHint: "cloud.siliconflow.cn",
  },
  {
    id: "nvidia",
    label: "NVIDIA NIM (dodaj kolejny klucz do rotacji)",
    envName: "NVIDIA_API_KEYS",
    hintPl: "Więcej kluczy NVIDIA NIM oznacza mniejsze ryzyko limitów 429 w pracy nocnej.",
    urlHint: "build.nvidia.com",
  },
  {
    id: "cohere",
    label: "Cohere Trial (Command-A)",
    envName: "COHERE_API_KEY",
    hintPl: "Darmowy klucz Trial działający jako niezależny recenzent i rezerwa.",
    urlHint: "dashboard.cohere.com/api-keys",
  },
  {
    id: "mistral",
    label: "Mistral La Plateforme",
    envName: "MISTRAL_API_KEY",
    hintPl: "Klucz do modeli Mistral/Codestral (przy HTTP 402 przechodzi w bezpieczną kwarantannę).",
    urlHint: "console.mistral.ai/api-keys",
  },
  {
    id: "cerebras",
    label: "Cerebras Cloud",
    envName: "CEREBRAS_API_KEY",
    hintPl: "Bardzo szybkie API (przy HTTP 402 automatycznie pomijane w trybie 0,00 PLN).",
    urlHint: "cloud.cerebras.ai",
  },
];

export interface ForgeProvidersViewProps {
  hardware: ForgeHardwareProfile | null;
  providers: ForgeProviderStatus[];
  accounts: ForgeAccountInfo[];
  modelCatalog: ForgeModelCatalogItem[];
  guardrails: ForgeGuardrailConfig | null;
  customGuardText: string;
  onChangeCustomGuardText: (v: string) => void;
  savingGuards: boolean;
  onSaveGuardrails: (patch: {
    enabledRuleIds?: string[];
    customPromptText?: string;
    repoPrivacyPolicy?: RepoPrivacyPolicy;
  }) => void;
  loggingInId: string;
  onLoginHarness: (harnessId: string) => void;
  onPickModel: (item: ForgeModelCatalogItem) => void;
  memory: ForgeMemorySnapshot | null;
  ollamaState?: ForgeOllamaModelsState | null;
  ollamaBusy?: boolean;
  onUpdateOllama?: (patch: {
    endpoint?: string;
    addModel?: string;
    removeModel?: string;
    activeModel?: string;
    roleModels?: Partial<{ architect: string; developer: string; debugger: string; reviewer: string }>;
  }) => void;
  onPullOllama?: (model: string) => void;
  savingApiKey?: boolean;
  onSaveApiKey?: (payload: { providerId: string; apiKey: string; appendPool?: boolean }) => void;
}

export default function ForgeProvidersView({
  hardware,
  providers,
  accounts,
  modelCatalog,
  guardrails,
  customGuardText,
  onChangeCustomGuardText,
  savingGuards,
  onSaveGuardrails,
  loggingInId,
  onLoginHarness,
  onPickModel,
  memory,
  ollamaState = null,
  ollamaBusy = false,
  onUpdateOllama,
  onPullOllama,
  savingApiKey = false,
  onSaveApiKey,
}: ForgeProvidersViewProps) {
  const [ollamaUrlDraft, setOllamaUrlDraft] = useState<string>(ollamaState?.endpoint || "http://127.0.0.1:11434");
  const [ollamaModelDraft, setOllamaModelDraft] = useState<string>("");
  const [quickKeyProvider, setQuickKeyProvider] = useState<string>("gemini");
  const [quickKeyValue, setQuickKeyValue] = useState<string>("");
  const [quickKeyAppendPool, setQuickKeyAppendPool] = useState<boolean>(true);
  const selectedKeyMeta = QUICK_KEY_OPTIONS.find((k) => k.id === quickKeyProvider) || QUICK_KEY_OPTIONS[0];
  const allOllamaModels: string[] = [];
  if (ollamaState) {
    for (const m of [...ollamaState.installedModels, ...ollamaState.customModels]) {
      if (m && allOllamaModels.indexOf(m) === -1) allOllamaModels.push(m);
    }
  }
  return (
    <div style={{ display: "grid", gap: 14 }} data-testid="forge-providers-view">
      <section className="ots-surface-card" style={{ display: "grid", gap: 10 }} data-testid="forge-quick-api-key-panel">
        <div className="ots-zone-head">
          <div>
            <div className="ots-zone-kicker">SEJF .ENV (UPRAWNIENIA 0600) · BEZ WYPISYWANIA KLUCZY · 0,00 PLN</div>
            <div className="fmf-section-title">🔑 Szybkie podłączanie darmowych kluczy API</div>
            <p className="fmf-section-lead">
              Wklej darmowy klucz z poniższych portali, aby od razu powiększyć pulę modeli dla kolejki 24/7. Klucz trafia bezpiecznie wyłącznie do lokalnego pliku <code>~/.config/jarvis/.env</code> (prawa 0600) i pamięci RAM serwera Forge.
            </p>
          </div>
          <span className="fmf-badge is-ok">1-klik aktywacja</span>
        </div>
        <div className="fmf-ollama-row">
          <select
            aria-label="Wybierz dostawcę klucza API"
            value={quickKeyProvider}
            onChange={(e) => setQuickKeyProvider(e.target.value)}
            style={{ minHeight: 40, padding: "0 10px", borderRadius: 6, flex: "1 1 240px" }}
            data-testid="forge-apikey-provider-select"
          >
            {QUICK_KEY_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>{opt.label} ({opt.envName})</option>
            ))}
          </select>
          <input
            type="password"
            value={quickKeyValue}
            onChange={(e) => setQuickKeyValue(e.target.value)}
            placeholder={`Wklej klucz ${selectedKeyMeta.envName}…`}
            aria-label={`Wartość klucza ${selectedKeyMeta.envName}`}
            autoComplete="off"
            className="fmf-ollama-input"
            data-testid="forge-apikey-input"
          />
          <button
            type="button"
            className="fmf-btn fmf-btn-primary"
            style={{ minHeight: 40 }}
            disabled={savingApiKey || quickKeyValue.trim().length < 10 || !onSaveApiKey}
            onClick={() => {
              if (!onSaveApiKey) return;
              const trimmed = quickKeyValue.trim();
              if (trimmed.length < 10) return;
              onSaveApiKey({
                providerId: quickKeyProvider,
                apiKey: trimmed,
                appendPool: quickKeyProvider === "nvidia" ? quickKeyAppendPool : false,
              });
              setQuickKeyValue("");
            }}
            data-testid="forge-apikey-save-btn"
          >
            {savingApiKey ? "Zapisuję…" : "💾 Zapisz w sejfie i połącz"}
          </button>
        </div>
        <div className="fmf-account-sub" style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <span>
            {selectedKeyMeta.hintPl} Źródło: <strong>{selectedKeyMeta.urlHint}</strong>
          </span>
          {quickKeyProvider === "nvidia" && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={quickKeyAppendPool}
                onChange={(e) => setQuickKeyAppendPool(e.target.checked)}
              />
              <span>Dopisz do puli rotacji NVIDIA (zamiast zastępować)</span>
            </label>
          )}
        </div>
      </section>

      <section className="ots-surface-card" style={{ display: "grid", gap: 10 }}>
        <div className="ots-zone-head">
          <div>
            <div className="ots-zone-kicker">PROVIDER & RESOURCE CENTER · LIMIT 0,00 PLN</div>
            <div className="fmf-section-title">Dostawcy AI ({providers.length}) i zasoby stacji roboczej</div>
            <p className="fmf-section-lead">
              Podgląd na żywo, którzy dostawcy są gotowi do pracy za darmo, którzy są chwilowo w cooldownie po limicie 429 oraz którzy są zablokowani z powodu braku środków (402).
            </p>
          </div>
          <span className="fmf-badge is-ok">Twarda blokada płatnych API: AKTYWNA</span>
        </div>
        {hardware && (
          <div className="muted ots-tabular" style={{ fontSize: 12.5 }}>
            Sprzęt: {hardware.cpuCores} vCPU · {hardware.totalRamGb} GB RAM ({hardware.freeRamGb} GB wolne) · Strategia: {hardware.localStrategy}
          </div>
        )}
        <div className="smw-fleet-grid">
          {providers.map((p) => {
            const cls = p.status === "ready" ? "is-ok" : p.status === "retired" || p.status === "auth_error" ? "is-danger" : "is-warn";
            return (
              <div key={p.id} className="smw-fleet-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <strong>{p.label}{p.keyPoolSize && p.keyPoolSize > 1 ? ` (×${p.keyPoolSize})` : ""}</strong>
                  <span className={`fmf-badge ${cls}`}>{PROVIDER_STATUS_PL[p.status] || p.status}</span>
                </div>
                <div className="muted ots-tabular" style={{ fontSize: 12.5 }}>
                  {p.defaultModel} · {p.costTier}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>{p.limitsNote}</div>
                {p.cloudflareNeurons && (
                  <div className="muted ots-tabular" style={{ fontSize: 12 }}>
                    Neurons dziś: {p.cloudflareNeurons.used}/{p.cloudflareNeurons.limit}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="ots-surface-card fmf-ollama-panel" style={{ display: "grid", gap: 10 }} data-testid="forge-ollama-custom-panel">
        <div className="ots-zone-head">
          <div>
            <div className="ots-zone-kicker">OLLAMA LOKALNIE I LAN · 0,00 PLN · 100% PRYWATNOŚCI</div>
            <div className="fmf-section-title">🦙 Własne Modele Ollama</div>
            <p className="fmf-section-lead">
              Podłącz własny serwer Ollama z tego komputera lub innego PC w sieci domowej (LAN). Kod prywatnych projektów nigdy nie opuszcza Twojej sieci.
            </p>
          </div>
          <span className={`fmf-badge ${ollamaState?.online ? "is-ok" : "is-warn"}`}>
            {ollamaState?.online ? `ONLINE · ${ollamaState.installedModels.length} modeli` : "OFFLINE / BRAK MODELI"}
          </span>
        </div>

        <div className="fmf-ollama-row">
          <input
            type="text"
            value={ollamaUrlDraft}
            onChange={(e) => setOllamaUrlDraft(e.target.value)}
            placeholder="http://127.0.0.1:11434 lub http://192.168.1.50:11434"
            aria-label="Adres serwera Ollama"
            data-testid="forge-ollama-endpoint-input"
            className="fmf-ollama-input"
          />
          <button
            type="button"
            className="fmf-btn"
            style={{ minHeight: 40 }}
            disabled={ollamaBusy || !onUpdateOllama}
            onClick={() => onUpdateOllama && onUpdateOllama({ endpoint: ollamaUrlDraft.trim() })}
            data-testid="forge-ollama-save-endpoint-btn"
          >
            Zapisz adres
          </button>
        </div>

        <div className="fmf-ollama-row">
          <input
            type="text"
            value={ollamaModelDraft}
            onChange={(e) => setOllamaModelDraft(e.target.value)}
            placeholder="Nazwa własnego modelu (np. qwen2.5-coder:14b)"
            aria-label="Nazwa własnego modelu Ollama"
            data-testid="forge-ollama-model-input"
            className="fmf-ollama-input"
          />
          <button
            type="button"
            className="fmf-btn fmf-btn-primary"
            style={{ minHeight: 40 }}
            disabled={ollamaBusy || !ollamaModelDraft.trim() || !onUpdateOllama}
            onClick={() => {
              const tag = ollamaModelDraft.trim();
              if (!tag || !onUpdateOllama) return;
              onUpdateOllama({ addModel: tag, activeModel: tag });
              setOllamaModelDraft("");
            }}
            data-testid="forge-ollama-add-btn"
          >
            ➕ Dodaj i aktywuj
          </button>
          <button
            type="button"
            className="fmf-btn"
            style={{ minHeight: 40 }}
            disabled={ollamaBusy || !ollamaModelDraft.trim() || !onPullOllama}
            onClick={() => {
              const tag = ollamaModelDraft.trim();
              if (!tag || !onPullOllama) return;
              onPullOllama(tag);
            }}
            data-testid="forge-ollama-pull-btn"
          >
            ⬇ Pobierz (Ollama Pull)
          </button>
        </div>

        <div className="fmf-presets-row">
          {OLLAMA_QUICK_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="fmf-preset-chip"
              onClick={() => setOllamaModelDraft(preset)}
            >
              {preset}
            </button>
          ))}
        </div>

        {ollamaState?.pullState && ollamaState.pullState.status !== "idle" && (
          <div className="fmf-account-sub ots-tabular" style={{ padding: "6px 10px", borderRadius: 6, background: "rgba(16, 185, 129, 0.08)" }}>
            Status pobierania ({ollamaState.pullState.model || "—"}): <strong>{ollamaState.pullState.message}</strong>
          </div>
        )}

        <div className="fmf-ollama-row" style={{ fontSize: 12.5 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span className="muted">Developer:</span>
            <select
              aria-label="Aktywny model Ollama dla roli Developer"
              value={ollamaState?.roleModels?.developer || "qwen2.5-coder:7b"}
              disabled={ollamaBusy || !onUpdateOllama}
              onChange={(e) => onUpdateOllama && onUpdateOllama({ roleModels: { developer: e.target.value, debugger: e.target.value } })}
              style={{ minHeight: 34, padding: "0 8px", borderRadius: 6 }}
            >
              {!allOllamaModels.includes(ollamaState?.roleModels?.developer || "qwen2.5-coder:7b") && (
                <option value={ollamaState?.roleModels?.developer || "qwen2.5-coder:7b"}>
                  {ollamaState?.roleModels?.developer || "qwen2.5-coder:7b"}
                </option>
              )}
              {allOllamaModels.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span className="muted">Architect:</span>
            <select
              aria-label="Aktywny model Ollama dla roli Architect"
              value={ollamaState?.roleModels?.architect || "qwen3:8b"}
              disabled={ollamaBusy || !onUpdateOllama}
              onChange={(e) => onUpdateOllama && onUpdateOllama({ roleModels: { architect: e.target.value, reviewer: e.target.value } })}
              style={{ minHeight: 34, padding: "0 8px", borderRadius: 6 }}
            >
              {!allOllamaModels.includes(ollamaState?.roleModels?.architect || "qwen3:8b") && (
                <option value={ollamaState?.roleModels?.architect || "qwen3:8b"}>
                  {ollamaState?.roleModels?.architect || "qwen3:8b"}
                </option>
              )}
              {allOllamaModels.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </label>
        </div>

        {(ollamaState?.customModels?.length || 0) > 0 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {ollamaState!.customModels.map((m) => (
              <span key={m} className="fmf-badge is-cyan" style={{ gap: 6 }}>
                <span>{m}</span>
                {onUpdateOllama && (
                  <button
                    type="button"
                    aria-label={`Usuń własny model ${m}`}
                    onClick={() => onUpdateOllama({ removeModel: m })}
                    style={{ background: "transparent", border: "none", color: "inherit", cursor: "pointer", padding: 0, fontWeight: 700 }}
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="ots-surface-card" style={{ display: "grid", gap: 10 }}>
        <div className="ots-zone-kicker">KONTA I AUTORYZACJA OAUTH ({accounts.filter((a) => a.connected).length}/{accounts.length})</div>
        <p className="fmf-section-lead">
          Zestawienie wszystkich kont CLI, sesji OAuth oraz slotów na darmowe klucze API. Konta oznaczone przyciskiem „Zaloguj OAuth” otwierają bezpieczne logowanie w terminalu.
        </p>
        <div className="fmf-accounts-grid">
          {accounts.map((acc) => {
            const badgeCls = acc.connected ? "is-ok" : acc.status === "billing_quarantine" ? "is-warn" : "is-cyan";
            return (
              <div key={acc.id} className={`fmf-account-card${acc.connected ? " is-connected" : acc.status === "billing_quarantine" ? " is-quarantine" : ""}`}>
                <div className="fmf-account-head">
                  <span>{acc.label}</span>
                  <span className={`fmf-badge ${badgeCls}`}>{acc.costBadge}</span>
                </div>
                <div className="fmf-account-sub">{acc.detail}</div>
                {acc.canLoginInteractive && acc.loginHarnessId && !acc.connected && (
                  <button
                    type="button"
                    className="fmf-btn"
                    style={{ minHeight: 40, fontSize: 12.5 }}
                    disabled={loggingInId === acc.loginHarnessId}
                    onClick={() => onLoginHarness(acc.loginHarnessId!)}
                  >
                    {loggingInId === acc.loginHarnessId ? "Otwieram terminal…" : "🔑 Zaloguj OAuth"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="ots-surface-card" style={{ display: "grid", gap: 10 }}>
        <div className="ots-zone-head">
          <div>
            <div className="ots-zone-kicker">STAŁE PROMPTY OCHRONNE & PRYWATNOŚĆ</div>
            <div className="fmf-section-title">Reguły wstrzykiwane do każdego silnika</div>
            <p className="fmf-section-lead">
              Każdy agent — darmowy, Ultra lub lokalny — dostaje te stałe instrukcje przed startem. Chronią one pliki wrażliwe, blokują koszty oraz wymuszają testy i zgodność ES2019.
            </p>
          </div>
          <select
            aria-label="Polityka prywatności repozytorium"
            value={guardrails?.repoPrivacyPolicy || "eea_safe_free"}
            onChange={(e) => onSaveGuardrails({ repoPrivacyPolicy: e.target.value as RepoPrivacyPolicy })}
            style={{ minHeight: 34, fontSize: 13, padding: "0 10px", borderRadius: 6 }}
          >
            <option value="eea_safe_free">EOG Safe Free (domyślny)</option>
            <option value="public_sandbox">Public Sandbox (pełna darmowa pula)</option>
            <option value="private_client_repo">Private Client Repo (tylko Ollama)</option>
          </select>
        </div>
        {guardrails && (
          <div className="fmf-guardrail-list">
            {guardrails.rules.map((rule) => (
              <label key={rule.id} className="fmf-guardrail-item">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  disabled={savingGuards}
                  onChange={() => {
                    const next = guardrails.rules
                      .map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r))
                      .filter((r) => r.enabled)
                      .map((r) => r.id);
                    onSaveGuardrails({ enabledRuleIds: next });
                  }}
                />
                <span>
                  <strong style={{ display: "block", fontSize: 13 }}>{rule.label}</strong>
                  <span className="muted" style={{ fontSize: 12 }}>{rule.description}</span>
                </span>
              </label>
            ))}
          </div>
        )}
        <textarea
          value={customGuardText}
          onChange={(e) => onChangeCustomGuardText(e.target.value)}
          placeholder="Dodatkowa stała instrukcja właściciela…"
          style={{
            minHeight: 68,
            padding: 10,
            borderRadius: 6,
            border: "1px solid var(--smw-border-strong)",
            background: "var(--smw-bg-root)",
            color: "var(--smw-text-primary)",
            fontSize: 13,
          }}
        />
        <div>
          <button
            type="button"
            className="fmf-btn fmf-btn-primary"
            disabled={savingGuards}
            onClick={() => onSaveGuardrails({ customPromptText: customGuardText })}
          >
            {savingGuards ? "Zapisuję…" : "Zapisz prompty ochronne"}
          </button>
        </div>
      </section>

      <section className="ots-surface-card" style={{ display: "grid", gap: 10 }}>
        <div className="ots-zone-kicker">KATALOG MODELI ({modelCatalog.length}) — „KTÓRY DO CZEGO?”</div>
        <div className="fmf-model-guide-grid">
          {modelCatalog.map((item) => (
            <article key={item.id} className={`fmf-model-card${item.zeroCostStrict ? " is-free" : " is-ultra"}`}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 6, flexWrap: "wrap" }}>
                <strong style={{ fontSize: 13.5 }}>{item.shortLabel}</strong>
                <span className={`fmf-badge ${item.zeroCostStrict ? "is-ok" : "is-warn"}`}>{item.costBadge}</span>
              </div>
              <div className="muted" style={{ fontSize: 12 }}>{item.speedLabelPl} · {item.providerLabel}</div>
              <div className="fmf-model-desc"><span className="fmf-model-tag-ok">Do czego:</span> {item.bestForPl}</div>
              <div className="fmf-model-desc"><span className="fmf-model-tag-warn">Unikać:</span> {item.avoidWhenPl}</div>
              <button type="button" className="fmf-btn" style={{ minHeight: 40, fontSize: 12.5 }} onClick={() => onPickModel(item)}>
                Wybierz ten model
              </button>
            </article>
          ))}
        </div>
      </section>

      {memory && (
        <section className="ots-surface-card" style={{ display: "grid", gap: 8 }}>
          <div className="ots-zone-kicker">PAMIĘĆ DOŚWIADCZEŃ — LEKCJE ({memory.lessons.length}) I ADR ({memory.decisions.length})</div>
          {memory.lessons.slice(0, 6).map((l) => (
            <div key={l.id} className="smw-kv-card" style={{ padding: "8px 12px" }}>
              <strong>[{l.id}]</strong> {l.fixSummary}
            </div>
          ))}
          {memory.decisions.slice(0, 4).map((d) => (
            <div key={d.id} className="muted" style={{ fontSize: 12.5 }}>📌 {d.title}</div>
          ))}
        </section>
      )}
    </div>
  );
}
