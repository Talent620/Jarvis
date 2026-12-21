/**
 * ForgeProvidersView — widok Modele, Dostawcy, Konta OAuth, Prompty Ochronne i Pamięć.
 * 100% ES2019 safe. Zero fałszywych metryk kosztów/opóźnień.
 */
import type {
  ForgeAccountInfo,
  ForgeGuardrailConfig,
  ForgeHardwareProfile,
  ForgeMemorySnapshot,
  ForgeModelCatalogItem,
  ForgeProviderStatus,
  RepoPrivacyPolicy,
} from "../../lib/forgeClient";
import { PROVIDER_STATUS_PL } from "./forgeTypes";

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
}: ForgeProvidersViewProps) {
  return (
    <div style={{ display: "grid", gap: 14 }} data-testid="forge-providers-view">
      <section className="ots-surface-card" style={{ display: "grid", gap: 10 }}>
        <div className="ots-zone-head">
          <div>
            <div className="ots-zone-kicker">PROVIDER & RESOURCE CENTER · LIMIT 0,00 PLN</div>
            <div className="fmf-section-title">Dostawcy AI ({providers.length}) i zasoby stacji roboczej</div>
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

      <section className="ots-surface-card" style={{ display: "grid", gap: 10 }}>
        <div className="ots-zone-kicker">KONTA I AUTORYZACJA OAUTH ({accounts.filter((a) => a.connected).length}/{accounts.length})</div>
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
                    style={{ minHeight: 32, fontSize: 12 }}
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
              <button type="button" className="fmf-btn" style={{ minHeight: 32, fontSize: 12 }} onClick={() => onPickModel(item)}>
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
