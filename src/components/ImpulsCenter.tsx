// Centrum Zarządzania A–Z dla ImPULS Finanse | Akademia (Next.js 15 / Prisma SQLite WAL / AdBot 4.0 PAUSED/LOCAL_ONLY).
// Zapewnia 9 zakładek: Pulpit Live, Katalog 14 Produktów & Skarbiec ZIP, CRM 7 Etapów + NIP KSeF,
// Płatności & Zamówienia, AdBot 4.0 (PAUSED / LOCAL_ONLY), Udostępnianie UTM + QR, Maile & Powiadomienia,
// Serwer Oracle / Repo / Rollback oraz BI & 30-dniowy Marketing Autopilot (PENDING_USER_APPROVAL).
import { useEffect, useMemo, useState } from "react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import { usePersistentState } from "../lib/workspaceState";
import { toast } from "../lib/toast";
import { desktop, openOnPc } from "../lib/desktop";
import { safeOpenExternal } from "../lib/glinks";
import {
  IMPULS_BI_ROLES,
  generateImpuls30DayAutopilot,
  runImpulsBiRole,
  type Impuls30DayAutopilotPlan,
  type ImpulsBiRoleId,
} from "../lib/impulsIntelligence";
import {
  IMPULS_CRM_STAGES,
  IMPULS_ORACLE_DIR,
  IMPULS_ORACLE_HOST,
  IMPULS_REPO_BRANCH,
  IMPULS_REPO_SLUG,
  buildImpulsManifestExport,
  buildImpulsSharePackage,
  controlImpulsAdbot,
  createImpulsOrder,
  loadImpulsState,
  moveImpulsClientStage,
  rollbackLastImpulsChange,
  runImpulsGuardianPatrol,
  setImpulsOrderPaymentStatus,
  subscribeImpulsState,
  syncImpulsCrmWithJarvis,
  toggleImpulsChecklistItem,
  updateImpulsProduct,
  updateImpulsSettings,
  upsertImpulsClient,
  validateAdCompliance,
  validatePolishNip,
  type ImpulsCenterState,
  type ImpulsCrmStage,
  type ImpulsProduct,
} from "../lib/impulsManager";

type ImpulsTab = "live" | "catalog" | "crm" | "orders" | "adbot" | "share" | "mail" | "ops" | "bi";

export interface ImpulsCenterProps {
  onClose: () => void;
  onAskJarvis?: (prompt: string) => void;
  onOpenMail?: (preset: { to: string; subject: string; body: string }) => void;
}

const TABS: { id: ImpulsTab; label: string }[] = [
  { id: "live", label: "Pulpit & Live" },
  { id: "catalog", label: "Katalog 14 & ZIP" },
  { id: "crm", label: "CRM 7 Etapów" },
  { id: "orders", label: "Płatności & KSeF" },
  { id: "adbot", label: "AdBot 4.0" },
  { id: "share", label: "Udostępnianie & QR" },
  { id: "mail", label: "Maile & Szablony" },
  { id: "ops", label: "Serwer, Repo & Rollback" },
  { id: "bi", label: "BI & Autopilot 30-Dni" },
];

export default function ImpulsCenter({ onClose, onAskJarvis, onOpenMail }: ImpulsCenterProps) {
  const [state, setState] = useState<ImpulsCenterState>(() => loadImpulsState());
  const [tab, setTab] = usePersistentState<ImpulsTab>("impuls", "tab", "live");
  const [busyPatrol, setBusyPatrol] = useState(false);
  const [biRole, setBiRole] = usePersistentState<ImpulsBiRoleId>("impuls", "biRole", "BUSINESS_ANALYST");
  const [autopilotGoal, setAutopilotGoal] = useState("Wzrost sprzedaży pakietów ImPULS 2027 i kwalifikacji IP/08–IP/09");
  const [autopilotPlan, setAutopilotPlan] = useState<Impuls30DayAutopilotPlan | null>(null);

  // Katalog
  const [catQuery, setCatQuery] = usePersistentState("impuls", "catQuery", "");
  const [catTrack, setCatTrack] = usePersistentState("impuls", "catTrack", "all");
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editNet, setEditNet] = useState("");
  const [editBadge, setEditBadge] = useState("");
  const [editZip, setEditZip] = useState("");
  const [editActive, setEditActive] = useState(true);

  // CRM 7 etapów
  const [crmFilter, setCrmFilter] = useState<ImpulsCrmStage | "all">("all");
  const [cName, setCName] = useState("");
  const [cContact, setCContact] = useState("");
  const [cEmail, setCEmail] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cNip, setCNip] = useState("");
  const [cCode, setCCode] = useState("IP/14");
  const [cStage, setCStage] = useState<ImpulsCrmStage>("new_brief");
  const [cNote, setCNote] = useState("");

  // Zamówienia
  const [oBuyer, setOBuyer] = useState("");
  const [oEmail, setOEmail] = useState("");
  const [oNip, setONip] = useState("");
  const [oCode, setOCode] = useState("IP/01");
  const [oMethod, setOMethod] = useState<"przelew_tradycyjny" | "stripe_online" | "faktura_proforma">("przelew_tradycyjny");

  // AdBot 4.0
  const [adName, setAdName] = useState("");
  const [adPlatform, setAdPlatform] = useState<"Google Ads" | "Meta Ads" | "LinkedIn">("Google Ads");
  const [adCode, setAdCode] = useState("IP/14");
  const [adBudget, setAdBudget] = useState("60");
  const [adHeadline, setAdHeadline] = useState("");
  const [adText, setAdText] = useState("");

  // Udostępnianie UTM & QR
  const [shareTarget, setShareTarget] = useState("home");
  const [utmSource, setUtmSource] = useState("jarvis");
  const [utmMedium, setUtmMedium] = useState("direct");
  const [utmCampaign, setUtmCampaign] = useState("edycja-2027");
  const [shareChannel, setShareChannel] = useState<"email" | "sms" | "whatsapp" | "linkedin">("email");
  const [shareResult, setShareResult] = useState<{ url: string; title: string; messageText: string; qrDataUrl?: string } | null>(null);

  // Maile
  const [mailTo, setMailTo] = useState("");
  const [mailSubject, setMailSubject] = useState("ImPULS Finanse | Akademia — Edycja 2027 i próbka IP/00");
  const [mailBody, setMailBody] = useState("");

  // Serwer / Poświadczenia / Admin
  const [credsInfo, setCredsInfo] = useState<{
    configured: boolean;
    safeStorageAvailable: boolean;
    adminEmail: string;
    hasAdminPassword: boolean;
    hasGithubPat: boolean;
    sshKeyPath: string;
    localRepoPath: string;
    sessionAuthenticated: boolean;
  } | null>(null);
  const [opsInfo, setOpsInfo] = useState<{
    localRepoFound: boolean;
    localRepoPath: string;
    gitBranch: string;
    gitCommit: string;
    sshKeyFound: boolean;
    sshKeyPath: string;
  } | null>(null);
  const [inAdminEmail, setInAdminEmail] = useState("");
  const [inAdminPass, setInAdminPass] = useState("");
  const [inPat, setInPat] = useState("");
  const [inSshPath, setInSshPath] = useState("");
  const [inLocalRepo, setInLocalRepo] = useState("");
  const [opsLog, setOpsLog] = useState("");
  const [adminEndpoint, setAdminEndpoint] = useState("/api/health");
  const [adminApiOut, setAdminApiOut] = useState("");

  useEffect(() => {
    const off = subscribeImpulsState(setState);
    const d = desktop();
    if (d?.impulsCredsStatus) {
      d.impulsCredsStatus()
        .then((c) => {
          setCredsInfo(c);
          if (c.adminEmail) setInAdminEmail(c.adminEmail);
          if (c.sshKeyPath) setInSshPath(c.sshKeyPath);
          if (c.localRepoPath) setInLocalRepo(c.localRepoPath);
        })
        .catch(() => { /* ignore */ });
    }
    if (d?.impulsOpsStatus) {
      d.impulsOpsStatus()
        .then((o) => {
          setOpsInfo(o);
        })
        .catch(() => { /* ignore */ });
    }
    return off;
  }, []);

  const tracks = useMemo(() => {
    const s = new Set<string>();
    state.products.forEach((p) => s.add(p.track));
    return ["all", ...Array.from(s)];
  }, [state.products]);

  const filteredProducts = useMemo(() => {
    const q = catQuery.trim().toLowerCase();
    return state.products.filter((p) => {
      if (catTrack !== "all" && p.track !== catTrack) return false;
      if (!q) return true;
      return `${p.code} ${p.slug} ${p.title} ${p.track}`.toLowerCase().includes(q);
    });
  }, [state.products, catQuery, catTrack]);

  const filteredClients = useMemo(() => {
    if (crmFilter === "all") return state.clients;
    return state.clients.filter((c) => c.stage === crmFilter);
  }, [state.clients, crmFilter]);

  const metrics = useMemo(() => {
    const paidOrders = state.orders.filter((o) => o.paymentStatus === "paid");
    const revenueGross = paidOrders.reduce((acc, o) => acc + o.amountGrossPln, 0);
    const pendingOrders = state.orders.filter((o) => o.paymentStatus !== "paid" && o.paymentStatus !== "refunded").length;
    const pipelineNet = state.clients
      .filter((c) => c.stage !== "archived")
      .reduce((acc, c) => acc + (Number(c.dealValueNetPln) || 0), 0);
    const pendingSync = state.products.filter((p) => p.pendingSync).length;
    return { revenueGross, pendingOrders, pipelineNet, pendingSync };
  }, [state.orders, state.clients, state.products]);

  const copyText = async (txt: string, okMsg: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      toast(okMsg);
    } catch {
      toast("Skopiowano do schowka lub użyj Ctrl+C.");
    }
  };

  const triggerPatrol = async () => {
    setBusyPatrol(true);
    try {
      const rep = await runImpulsGuardianPatrol({ createTasks: true, checkAllProducts: true });
      toast(rep.ok ? "Patrol ImPULS zakończony — produkcja online" : `Patrol wykrył ${rep.alerts.length} uwag(i)`);
    } finally {
      setBusyPatrol(false);
    }
  };

  const startEditProduct = (p: ImpulsProduct) => {
    setEditingCode(p.code);
    setEditTitle(p.title);
    setEditNet(String(p.priceNetPln));
    setEditBadge(p.badge || "");
    setEditZip(p.vaultArchiveName);
    setEditActive(p.active);
  };

  const saveEditProduct = () => {
    if (!editingCode) return;
    const res = updateImpulsProduct(editingCode, {
      title: editTitle,
      priceNetPln: Number(editNet.replace(",", ".")),
      badge: editBadge,
      vaultArchiveName: editZip,
      active: editActive,
    });
    if (!res.ok) {
      toast(res.error || "Błąd zapisu produktu.");
      return;
    }
    setEditingCode(null);
    toast(`Zapisano ${res.product?.code} (${res.product?.priceGrossPln.toFixed(2)} zł brutto).`);
  };

  const handleAddClient = () => {
    const res = upsertImpulsClient({
      companyOrName: cName,
      contactPerson: cContact,
      email: cEmail,
      phone: cPhone,
      nip: cNip,
      stage: cStage,
      interestedCode: cCode,
      note: cNote,
    });
    if (!res.ok) {
      toast(res.error || "Błąd zapisu klienta.");
      return;
    }
    if (res.nipCheck && !res.nipCheck.valid) {
      toast(`Dodano klienta, ale uwaga na NIP: ${res.nipCheck.reason}`);
    } else {
      toast(`Dodano klienta ${res.client?.companyOrName} do CRM ImPULS.`);
    }
    setCName("");
    setCContact("");
    setCEmail("");
    setCPhone("");
    setCNip("");
    setCNote("");
  };

  const handleCreateOrder = () => {
    const res = createImpulsOrder({
      buyerName: oBuyer,
      buyerEmail: oEmail,
      nip: oNip,
      productCodes: [oCode],
      paymentMethod: oMethod,
    });
    if (!res.ok) {
      toast(res.error || "Błąd tworzenia zamówienia.");
      return;
    }
    toast(`Utworzono zamówienie ${res.order?.orderNumber} (${res.order?.amountGrossPln.toFixed(2)} zł brutto).`);
    setOBuyer("");
    setOEmail("");
    setONip("");
  };

  const generateShare = async () => {
    const pkg = await buildImpulsSharePackage({
      target: shareTarget,
      utmSource,
      utmMedium,
      utmCampaign,
      channel: shareChannel,
      includeQr: true,
    });
    setShareResult(pkg);
    toast("Wygenerowano link UTM, treść i kod QR.");
  };

  const saveServerCreds = async () => {
    const d = desktop();
    if (!d?.impulsSaveCreds) {
      toast("Zapis zaszyfrowanych poświadczeń działa w aplikacji desktopowej Electron.");
      return;
    }
    const res = await d.impulsSaveCreds({
      baseUrl: state.baseUrl,
      adminEmail: inAdminEmail,
      ...(inAdminPass ? { adminPassword: inAdminPass } : {}),
      ...(inPat ? { githubPat: inPat } : {}),
      sshKeyPath: inSshPath,
      localRepoPath: inLocalRepo,
    });
    if (!res.ok) {
      toast(res.error || "Nie udało się zapisać poświadczeń.");
      return;
    }
    setCredsInfo(res);
    setInAdminPass("");
    setInPat("");
    toast("Zapisano konfigurację ImPULS w szyfrowanym magazynie safeStorage.");
  };

  const runServerOp = async (action: "status" | "git_pull_ai_studio" | "ssh_health" | "ssh_sqlite_wal_backup") => {
    const d = desktop();
    if (!d?.impulsOpsRun) {
      toast("Operacje SSH/Git wymagają środowiska desktopowego JARVIS.");
      return;
    }
    setOpsLog(`Wykonywanie: ${action}…`);
    const res = await d.impulsOpsRun({ action });
    if (res.ok) {
      setOpsLog(`[OK] ${res.detail || res.stdout || "Zakończono pomyślnie."}`);
      toast(`Operacja ${action} wykonana.`);
    } else {
      setOpsLog(`[${res.status || "ERR"}] ${res.error || ""}${res.manualCommand ? `\n\nKomenda dla właściciela:\n${res.manualCommand}` : ""}`);
      toast(res.error || "Operacja wymaga danych dostępowych.");
    }
    if (d.impulsOpsStatus) {
      d.impulsOpsStatus().then(setOpsInfo).catch(() => { /* ignore */ });
    }
  };

  const queryAdminApi = async () => {
    const d = desktop();
    if (!d?.impulsAdminRequest) {
      toast("Mostek Admin API wymaga aplikacji desktopowej.");
      return;
    }
    setAdminApiOut("Łączenie przez mostek Electron…");
    const r = await d.impulsAdminRequest({
      baseUrl: state.baseUrl,
      path: adminEndpoint,
      method: "GET",
    });
    setAdminApiOut(JSON.stringify(r, null, 2));
  };

  const adCompliance = validateAdCompliance(`${adHeadline} ${adText}`);
  const nipPreview = cNip.trim() ? validatePolishNip(cNip) : null;
  const biReport = useMemo(() => runImpulsBiRole(biRole, state), [biRole, state]);

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Obszary ImPULS (9)</p>
      <div role="tablist" aria-label="Zakładki ImPULS Akademia" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`ows-rail-btn${tab === t.id ? " is-active" : ""}`}
            style={{ width: "100%", justifyContent: "space-between", fontSize: 12 }}
            onClick={() => setTab(t.id)}
          >
            <span>{t.label}</span>
          </button>
        ))}
      </div>
      <div className="journal-card" style={{ padding: 8, fontSize: 11.5 }}>
        <div className="muted">Przychód opłacony: <b>{metrics.revenueGross.toFixed(0)} zł</b></div>
        <div className="muted">Pipeline CRM: <b>{metrics.pipelineNet.toFixed(0)} zł netto</b></div>
        <div className="muted">Zamówienia oczekujące: <b>{metrics.pendingOrders}</b></div>
        <div className="muted">Pending Sync: <b>{metrics.pendingSync}</b></div>
      </div>
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Inspector BI &amp; Strażnik</p>
      <div className="journal-card" style={{ padding: 10, fontSize: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <b>{biReport.title}</b>
          <span className="ows-badge is-ok">REAL DATA</span>
        </div>
        <p className="muted" style={{ fontSize: 11.5, margin: "0 0 6px" }}>{biReport.summary}</p>
        <div style={{ display: "grid", gap: 4 }}>
          {biReport.metrics.map((m) => (
            <div key={m.label} style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5 }}>
              <span className="muted">{m.label}</span>
              <b>{m.value}</b>
            </div>
          ))}
        </div>
      </div>
      <div className="journal-card" style={{ padding: 10, fontSize: 11.5 }}>
        <b>Polityka AdBot 4.0</b>
        <div style={{ marginTop: 4 }}>
          <span className={`ows-badge ${state.adbotLiveUnlockApprovedByOwner ? "is-warn" : "is-ok"}`}>
            {state.adbotLiveUnlockApprovedByOwner ? "AdBot: ODBLOKOWANY" : "AdBot: PAUSED / LOCAL_ONLY"}
          </span>
        </div>
        <p className="muted" style={{ marginTop: 6, marginBottom: 0 }}>
          Żadna płatna kampania, wysyłka maila do klienta ani modyfikacja produkcyjnej bazy Oracle nie ruszy bez Twojej zgody.
        </p>
      </div>
    </div>
  );

  return (
    <Modal ariaLabel="Centrum Zarządzania ImPULS Finanse | Akademia" className="panel-xl ows-hosted" onClose={onClose}>
      <WorkspaceLayout
        moduleId="impuls"
        breadcrumbs={["JARVIS", "Business Center", "ImPULS Akademia A–Z"]}
        title="ImPULS Finanse | Akademia — Business Center A–Z"
        subtitle={`Next.js 15 · Prisma SQLite WAL · MASTER v2.1 (Edycja 2027) · ${state.baseUrl}`}
        saveStatus={metrics.pendingSync > 0 ? "dirty" : "saved"}
        defaultPanes={{ left: 235, right: 300, bottom: 130 }}
        left={leftPane}
        right={rightPane}
        onClose={onClose}
        toolbar={
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", width: "100%" }}>
            <div className="ows-step-bar">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`ows-step-pill${tab === t.id ? " is-active" : ""}`}
                  onClick={() => setTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <span className={`ows-badge ${state.adbotLiveUnlockApprovedByOwner ? "is-warn" : "is-ok"}`}>
                {state.adbotLiveUnlockApprovedByOwner ? "AdBot: ODBLOKOWANY" : "AdBot: PAUSED / LOCAL_ONLY"}
              </span>
              <button type="button" className="btn btn-primary" style={{ marginTop: 0, width: "auto" }} disabled={busyPatrol} onClick={() => void triggerPatrol()}>
                {busyPatrol ? "Sprawdzam…" : "⚡ Patrol Live"}
              </button>
              <button type="button" className="btn" style={{ marginTop: 0, width: "auto" }} onClick={() => safeOpenExternal(state.baseUrl)}>
                🌐 Otwórz stronę
              </button>
            </div>
          </div>
        }
      >
        <div style={{ display: "grid", gap: 14 }}>
          {/* TAB 1: PULPIT & MONITORING LIVE */}
          {tab === "live" && (
            <div style={{ display: "grid", gap: 12 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
                <div className="journal-card" style={{ padding: 12 }}>
                  <div className="muted" style={{ fontSize: 11 }}>PRODUKCJA ORACLE CLOUD</div>
                  <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4, color: state.lastAudit?.ok ? "#34d399" : "#fbbf24" }}>
                    {state.lastAudit ? (state.lastAudit.ok ? "ONLINE 100%" : state.lastAudit.status) : "Gotowy do testu"}
                  </div>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    {state.lastAudit
                      ? `DB: ${state.lastAudit.health.db} · ${state.lastAudit.health.latencyMs} ms · trasy ${state.lastAudit.routesOk}/${state.lastAudit.routesTotal}`
                      : "Kliknij „⚡ Patrol Live”, aby zbadać 14 produktów i TLS"}
                  </div>
                </div>
                <div className="journal-card" style={{ padding: 12 }}>
                  <div className="muted" style={{ fontSize: 11 }}>KATALOG & SKARBIEC ZIP</div>
                  <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{state.products.length} produktów</div>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    {metrics.pendingSync > 0 ? `${metrics.pendingSync} do sync z /admin` : "Wszystkie rekordy zsynchronizowane"}
                  </div>
                </div>
                <div className="journal-card" style={{ padding: 12 }}>
                  <div className="muted" style={{ fontSize: 11 }}>CRM 7 ETAPÓW</div>
                  <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{state.clients.length} klientów</div>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    Lejek: {metrics.pipelineNet.toFixed(0)} zł netto
                  </div>
                </div>
                <div className="journal-card" style={{ padding: 12 }}>
                  <div className="muted" style={{ fontSize: 11 }}>PŁATNOŚCI & STRIPE</div>
                  <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{metrics.revenueGross.toFixed(2)} zł</div>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    Oczekujące: {metrics.pendingOrders} · Stripe: {state.lastAudit?.health.stripeOnlineReady ? "READY" : "OFFLINE (przelew)"}
                  </div>
                </div>
              </div>

              {state.lastAudit && (
                <div className="journal-card" style={{ padding: 12 }}>
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>Ostatni audyt techniczny ({new Date(state.lastAudit.checkedAt).toLocaleString("pl-PL")})</div>
                  <div style={{ fontSize: 12.5, lineHeight: 1.55 }}>
                    <div>• Endpoint zdrowia: <code>/api/health</code> → HTTP {state.lastAudit.health.httpStatus} ({state.lastAudit.health.latencyMs} ms), baza <b>{state.lastAudit.health.db}</b>, storage: <b>{state.lastAudit.health.storage}</b>, stripeOnlineReady: <b>{String(state.lastAudit.health.stripeOnlineReady)}</b>.</div>
                    <div>• Certyfikat TLS: {state.lastAudit.tls.ok ? "✅ Ważny" : "⚠️ Uwaga"} ({state.lastAudit.tls.issuer || "CA"}, pozostało <b>{state.lastAudit.tls.daysRemaining ?? "?"}</b> dni, do {state.lastAudit.tls.validTo?.slice(0, 10) || "?"}).</div>
                    <div>• Zweryfikowane trasy i próbki IP/00: <b>{state.lastAudit.routesOk}/{state.lastAudit.routesTotal}</b> HTTP 200.</div>
                    {state.lastAudit.failedRoutes.length > 0 && (
                      <div style={{ color: "#f87171", marginTop: 4 }}>
                        Błędne trasy: {state.lastAudit.failedRoutes.map((f) => `${f.path} (${f.status || f.error})`).join(", ")}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="journal-card" style={{ padding: 12, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                <div>
                  <div style={{ fontWeight: 700 }}>Autonomiczny Strażnik JARVIS w tle (co {state.watchIntervalMin} min)</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Pilnuje dostępności Oracle Cloud, ważności SSL, nieopłaconych zamówień &gt; 48h, follow-upów CRM i blokady AdBot PAUSED/LOCAL_ONLY.
                  </div>
                </div>
                <button
                  type="button"
                  className={`btn ${state.autonomousWatchEnabled ? "btn-primary" : ""}`}
                  onClick={() => {
                    updateImpulsSettings({ autonomousWatchEnabled: !state.autonomousWatchEnabled });
                    toast(state.autonomousWatchEnabled ? "Wyłączono patrol ImPULS w tle." : "Włączono autonomiczny patrol ImPULS.");
                  }}
                >
                  {state.autonomousWatchEnabled ? "✅ Strażnik AKTYWNY" : "⏸ Włącz strażnika"}
                </button>
              </div>

              {onAskJarvis && (
                <div className="journal-card" style={{ padding: 12 }}>
                  <div style={{ fontWeight: 700, marginBottom: 8 }}>Szybkie polecenia dla JARVIS-a (czat / głos):</div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {[
                      "Zrób pełny raport stanu strony ImPULS Akademia i sprawdź wszystkie 14 produktów",
                      "Przygotuj kampanię AdBot 4.0 (PAUSED / LOCAL_ONLY) dla pakietu HoReCa PRO IP/14",
                      "Wygeneruj link polecający z kodem QR do próbki płynności IP/00 i Pakietu CFO IP/07",
                      "Sprawdź zaległe płatności oraz kontakty CRM w ImPULS i utwórz zadania na dziś",
                    ].map((prompt) => (
                      <button key={prompt} type="button" className="btn" style={{ fontSize: 12 }} onClick={() => onAskJarvis(prompt)}>
                        💬 {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: KATALOG 14 PRODUKTÓW & SKARBIEC ZIP */}
          {tab === "catalog" && (
            <div style={{ display: "grid", gap: 12 }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <input
                  value={catQuery}
                  onChange={(e) => setCatQuery(e.target.value)}
                  placeholder="Szukaj po kodzie (IP/01..IP/17), nazwie lub slug…"
                  style={{ flex: 1, minWidth: 220 }}
                />
                <select value={catTrack} onChange={(e) => setCatTrack(e.target.value)}>
                  {tracks.map((tr) => (
                    <option key={tr} value={tr}>{tr === "all" ? "Wszystkie ścieżki (14)" : tr}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void copyText(buildImpulsManifestExport(), "Skopiowano pełny manifest JSON 14 produktów ImPULS.")}
                >
                  📋 Eksportuj JSON zmian
                </button>
              </div>

              <div style={{ display: "grid", gap: 8 }}>
                {filteredProducts.map((p) => {
                  const isEditing = editingCode === p.code;
                  return (
                    <div key={p.code} className="journal-card" style={{ padding: 12 }}>
                      {isEditing ? (
                        <div style={{ display: "grid", gap: 8 }}>
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <strong style={{ alignSelf: "center" }}>{p.code}</strong>
                            <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} style={{ flex: 1, minWidth: 260 }} placeholder="Nazwa produktu" />
                            <input value={editNet} onChange={(e) => setEditNet(e.target.value)} style={{ width: 110 }} placeholder="Cena netto" />
                            <input value={editBadge} onChange={(e) => setEditBadge(e.target.value)} style={{ width: 150 }} placeholder="Odznaka (opcj.)" />
                          </div>
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                            <input value={editZip} onChange={(e) => setEditZip(e.target.value)} style={{ flex: 1, minWidth: 240 }} placeholder="Paczka Skarbiec ZIP" />
                            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                              <input type="checkbox" checked={editActive} onChange={(e) => setEditActive(e.target.checked)} />
                              Aktywny w ofercie
                            </label>
                            <button type="button" className="btn btn-primary" onClick={saveEditProduct}>💾 Zapisz rekord</button>
                            <button type="button" className="btn" onClick={() => setEditingCode(null)}>Anuluj</button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
                          <div style={{ flex: 1, minWidth: 260 }}>
                            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                              <span style={{ fontWeight: 700, color: "var(--accent)" }}>{p.code}</span>
                              <span style={{ fontSize: 11, padding: "2px 7px", borderRadius: 999, background: "var(--surface-2)" }}>{p.track}</span>
                              {p.badge && <span style={{ fontSize: 11, padding: "2px 7px", borderRadius: 999, background: "rgba(56,189,248,0.16)" }}>{p.badge}</span>}
                              {!p.active && <span style={{ fontSize: 11, color: "#f87171" }}>UKRYTY</span>}
                              {p.pendingSync && <span style={{ fontSize: 11, color: "#fbbf24" }}>● lokalna zmiana</span>}
                            </div>
                            <div style={{ fontWeight: 600, marginTop: 4 }}>{p.title}</div>
                            <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                              Skarbiec: <code>{p.vaultArchiveName}</code> · {p.filesSummary} · <code>/materialy/{p.slug}</code>
                            </div>
                          </div>
                          <div style={{ textAlign: "right" }}>
                            <div style={{ fontWeight: 700, fontSize: 15 }}>{p.priceNetPln.toFixed(0)} zł netto</div>
                            <div className="muted" style={{ fontSize: 11.5 }}>{p.priceGrossPln.toFixed(2)} zł brutto (23% VAT)</div>
                            <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", marginTop: 6 }}>
                              <button type="button" className="btn" style={{ fontSize: 12 }} onClick={() => startEditProduct(p)}>✏️ Edytuj</button>
                              <button type="button" className="btn" style={{ fontSize: 12 }} onClick={() => void openOnPc(`${state.baseUrl}/materialy/${p.slug}`)}>🌐 Podgląd</button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: CRM 7 ETAPÓW */}
          {tab === "crm" && (
            <div style={{ display: "grid", gap: 12 }}>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <button type="button" className={`menu-filter-pill ${crmFilter === "all" ? "on" : ""}`} onClick={() => setCrmFilter("all")}>
                  Wszyscy ({state.clients.length})
                </button>
                {IMPULS_CRM_STAGES.map((st) => {
                  const cnt = state.clients.filter((c) => c.stage === st.id).length;
                  return (
                    <button key={st.id} type="button" className={`menu-filter-pill ${crmFilter === st.id ? "on" : ""}`} onClick={() => setCrmFilter(st.id)}>
                      {st.short} ({cnt})
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ marginLeft: "auto" }}
                  onClick={() => {
                    const r = syncImpulsCrmWithJarvis();
                    toast(`Synchronizacja CRM: do JARVIS +${r.pushedToJarvis}, z JARVIS +${r.pulledToImpuls}.`);
                  }}
                >
                  🔄 Synchronizuj z CRM JARVIS
                </button>
              </div>

              <div className="journal-card" style={{ padding: 12, display: "grid", gap: 8 }}>
                <div style={{ fontWeight: 700 }}>Dodaj klienta / brief do lejka ImPULS (B2B KSeF lub B2C)</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
                  <input value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Firma lub Imię i Nazwisko*" />
                  <input value={cContact} onChange={(e) => setCContact(e.target.value)} placeholder="Osoba kontaktowa" />
                  <input value={cEmail} onChange={(e) => setCEmail(e.target.value)} placeholder="E-mail klienta" />
                  <input value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="Telefon" />
                  <input value={cNip} onChange={(e) => setCNip(e.target.value)} placeholder="NIP (opcj. dla faktury B2B KSeF)" />
                  <select value={cCode} onChange={(e) => setCCode(e.target.value)}>
                    {state.products.map((p) => (
                      <option key={p.code} value={p.code}>{p.code} ({p.priceNetPln} zł)</option>
                    ))}
                  </select>
                  <select value={cStage} onChange={(e) => setCStage(e.target.value as ImpulsCrmStage)}>
                    {IMPULS_CRM_STAGES.map((st) => (
                      <option key={st.id} value={st.id}>{st.label}</option>
                    ))}
                  </select>
                </div>
                {nipPreview && (
                  <div style={{ fontSize: 12, color: nipPreview.valid ? "#34d399" : "#f87171" }}>
                    Walidator NIP: {nipPreview.reason}
                  </div>
                )}
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <input value={cNote} onChange={(e) => setCNote(e.target.value)} placeholder="Notatka / kontekst dotacji / HoReCa / MŚP" style={{ flex: 1 }} />
                  <button type="button" className="btn btn-primary" onClick={handleAddClient}>➕ Zapisz klienta w CRM</button>
                </div>
              </div>

              {filteredClients.length === 0 ? (
                <div className="muted" style={{ padding: 14, textAlign: "center" }}>
                  Brak klientów na tym etapie. Dodaj brief powyżej lub zsynchronizuj z głównym CRM JARVIS-a.
                </div>
              ) : (
                <div style={{ display: "grid", gap: 8 }}>
                  {filteredClients.map((c) => (
                    <div key={c.id} className="journal-card" style={{ padding: 12, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                      <div>
                        <div style={{ fontWeight: 700 }}>
                          {c.companyOrName} <span className="muted" style={{ fontSize: 12 }}>({c.customerMode}{c.nip ? ` · NIP ${c.nip}` : ""})</span>
                        </div>
                        <div className="muted" style={{ fontSize: 12 }}>
                          Pakiet: <b>{c.interestedCode}</b> · Wartość: <b>{c.dealValueNetPln} zł netto</b> · {c.email || "brak e-mail"} · {c.phone || "brak tel"}
                        </div>
                        {c.note && <div style={{ fontSize: 12, marginTop: 4 }}>{c.note}</div>}
                      </div>
                      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                        <select
                          value={c.stage}
                          onChange={(e) => {
                            const r = moveImpulsClientStage(c.id, e.target.value as ImpulsCrmStage);
                            if (r.ok) toast(`Przeniesiono ${c.companyOrName} → ${e.target.value}`);
                          }}
                        >
                          {IMPULS_CRM_STAGES.map((st) => (
                            <option key={st.id} value={st.id}>{st.label}</option>
                          ))}
                        </select>
                        {c.email && onOpenMail && (
                          <button
                            type="button"
                            className="btn"
                            style={{ fontSize: 12 }}
                            onClick={() => onOpenMail({
                              to: c.email,
                              subject: `ImPULS Finanse | Akademia — propozycja dla ${c.companyOrName} (${c.interestedCode})`,
                              body: `Dzień dobry,\n\nwracam z informacją dotyczącą pakietu ${c.interestedCode} z naszej platformy ImPULS Finanse | Akademia.\nLink do strony i bezpłatnych próbek IP/00: ${state.baseUrl}/materialy/${state.products.find((p) => p.code === c.interestedCode)?.slug || "p01"}\n\nPozdrawiam,\n${state.brandName}`,
                            })}
                          >
                            ✉ Napisz e-mail
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: PŁATNOŚCI & ZAMÓWIENIA */}
          {tab === "orders" && (
            <div style={{ display: "grid", gap: 12 }}>
              <div className="journal-card" style={{ padding: 12, display: "grid", gap: 8 }}>
                <div style={{ fontWeight: 700 }}>Nowe zamówienie i generacja linku dostępowego /zamowienie/…</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
                  <input value={oBuyer} onChange={(e) => setOBuyer(e.target.value)} placeholder="Nabywca / Firma*" />
                  <input value={oEmail} onChange={(e) => setOEmail(e.target.value)} placeholder="E-mail do dostawy ZIP*" />
                  <input value={oNip} onChange={(e) => setONip(e.target.value)} placeholder="NIP (opcj. faktura KSeF)" />
                  <select value={oCode} onChange={(e) => setOCode(e.target.value)}>
                    {state.products.map((p) => (
                      <option key={p.code} value={p.code}>{p.code} — {p.priceGrossPln.toFixed(2)} zł brutto</option>
                    ))}
                  </select>
                  <select value={oMethod} onChange={(e) => setOMethod(e.target.value as typeof oMethod)}>
                    <option value="przelew_tradycyjny">Przelew tradycyjny</option>
                    <option value="faktura_proforma">Faktura proforma B2B</option>
                    <option value="stripe_online">Stripe Online</option>
                  </select>
                </div>
                <div>
                  <button type="button" className="btn btn-primary" onClick={handleCreateOrder}>🧾 Utwórz zamówienie + klucz Skarbca</button>
                </div>
              </div>

              {state.orders.length === 0 ? (
                <div className="muted" style={{ padding: 14, textAlign: "center" }}>
                  Brak lokalnych zamówień w panelu. Możesz dodać zamówienie powyżej albo zapytać API <code>/api/orders</code> po zalogowaniu w zakładce Serwer.
                </div>
              ) : (
                <div style={{ display: "grid", gap: 8 }}>
                  {state.orders.map((o) => {
                    const url = `${state.baseUrl}/zamowienie/${encodeURIComponent(o.orderNumber)}?access=${encodeURIComponent(o.accessKey)}`;
                    return (
                      <div key={o.id} className="journal-card" style={{ padding: 12, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                        <div>
                          <div style={{ fontWeight: 700 }}>
                            {o.orderNumber} · {o.buyerName} <span className="muted" style={{ fontSize: 12 }}>({o.customerMode}, {o.productCodes.join(", ")})</span>
                          </div>
                          <div className="muted" style={{ fontSize: 12 }}>
                            {o.amountNetPln.toFixed(2)} zł netto · <b>{o.amountGrossPln.toFixed(2)} zł brutto</b> · status: <b>{o.paymentStatus}</b> · KSeF: {o.ksefStatus}
                          </div>
                          <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                            Klucz: <code>{o.accessKey}</code>
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                          {o.paymentStatus !== "paid" && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ fontSize: 12 }}
                              onClick={() => {
                                setImpulsOrderPaymentStatus(o.orderNumber, "paid");
                                toast(`Zaksięgowano płatność dla ${o.orderNumber}.`);
                              }}
                            >
                              ✅ Zaksięguj przelew
                            </button>
                          )}
                          <button type="button" className="btn" style={{ fontSize: 12 }} onClick={() => void copyText(url, "Skopiowano link dostępowy Skarbca.")}>
                            🔗 Kopiuj link /zamowienie
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: ADBOT 4.0 (PAUSED / LOCAL_ONLY) */}
          {tab === "adbot" && (
            <div style={{ display: "grid", gap: 12 }}>
              <div
                className="journal-card"
                style={{
                  padding: 12,
                  borderColor: state.adbotLiveUnlockApprovedByOwner ? "#f59e0b" : "#10b981",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontWeight: 700 }}>
                      Polityka bezpieczeństwa AdBot 4.0: {state.adbotLiveUnlockApprovedByOwner ? "ODBLOKOWANA PRZEZ WŁAŚCICIELA" : "PAUSED / LOCAL_ONLY (Zablokowana przed wydatkami)"}
                    </div>
                    <div className="muted" style={{ fontSize: 12 }}>
                      Domyślnie żadna kampania nie może zostać przełączona na ACTIVE_LIVE ani wydawać budżetu bez jawnego potwierdzenia właściciela.
                    </div>
                  </div>
                  {state.adbotLiveUnlockApprovedByOwner ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        const r = controlImpulsAdbot({ action: "lock_paused_policy" });
                        toast(r.message);
                      }}
                    >
                      🔒 Przywróć PAUSED / LOCAL_ONLY
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        const r = controlImpulsAdbot({ action: "approve_live_unlock", confirmOwnerLiveUnlock: true });
                        toast(r.message);
                      }}
                    >
                      🔓 Odblokuj przełącznik (wymaga potwierdzenia)
                    </button>
                  )}
                </div>
              </div>

              <div className="journal-card" style={{ padding: 12, display: "grid", gap: 8 }}>
                <div style={{ fontWeight: 700 }}>Nowy szkic kampanii AdBot 4.0 (zawsze startuje jako PAUSED / LOCAL_ONLY)</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 8 }}>
                  <input value={adName} onChange={(e) => setAdName(e.target.value)} placeholder="Nazwa kampanii" />
                  <select value={adPlatform} onChange={(e) => setAdPlatform(e.target.value as typeof adPlatform)}>
                    <option value="Google Ads">Google Ads</option>
                    <option value="Meta Ads">Meta Ads</option>
                    <option value="LinkedIn">LinkedIn Ads</option>
                  </select>
                  <select value={adCode} onChange={(e) => setAdCode(e.target.value)}>
                    {state.products.map((p) => <option key={p.code} value={p.code}>{p.code}</option>)}
                  </select>
                  <input value={adBudget} onChange={(e) => setAdBudget(e.target.value)} placeholder="Budżet dzienny (zł)" />
                </div>
                <input value={adHeadline} onChange={(e) => setAdHeadline(e.target.value)} placeholder="Nagłówek reklamy (bez obietnicy gwarancji dotacji!)" />
                <textarea className="ta" style={{ minHeight: 70 }} value={adText} onChange={(e) => setAdText(e.target.value)} placeholder="Treść reklamy / CTA do próbki IP/00 lub pakietu…" />
                {!adCompliance.ok && (
                  <div style={{ fontSize: 12, color: "#fbbf24" }}>⚠ {adCompliance.warnings.join(" ")}</div>
                )}
                <div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      const r = controlImpulsAdbot({
                        action: "create",
                        name: adName || `Kampania ${adCode} 2027`,
                        platform: adPlatform,
                        targetCode: adCode,
                        dailyBudgetPln: Number(adBudget) || 50,
                        headline: adHeadline,
                        primaryText: adText,
                      });
                      toast(r.message);
                      setAdName(""); setAdHeadline(""); setAdText("");
                    }}
                  >
                    ➕ Utwórz lokalny szkic (PAUSED)
                  </button>
                </div>
              </div>

              <div style={{ display: "grid", gap: 8 }}>
                {state.campaigns.map((c) => (
                  <div key={c.id} className="journal-card" style={{ padding: 12, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 260 }}>
                      <div style={{ fontWeight: 700 }}>
                        {c.name} <span className="muted" style={{ fontSize: 12 }}>· {c.platform} · {c.targetCode} · {c.dailyBudgetPln} zł/dzień</span>
                      </div>
                      <div style={{ fontSize: 13, marginTop: 4 }}>{c.headline}</div>
                      <div className="muted" style={{ fontSize: 12 }}>{c.primaryText}</div>
                      {c.complianceWarning && <div style={{ color: "#fbbf24", fontSize: 11.5, marginTop: 4 }}>⚠ {c.complianceWarning}</div>}
                    </div>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <span style={{ fontSize: 11.5, fontWeight: 700, padding: "4px 8px", borderRadius: 8, background: "var(--surface-2)" }}>
                        {c.status} ({c.policyMode})
                      </span>
                      <button
                        type="button"
                        className="btn"
                        style={{ fontSize: 12 }}
                        onClick={() => {
                          const targetStatus = c.status === "ACTIVE_LIVE" ? "PAUSED" : "ACTIVE_LIVE";
                          const r = controlImpulsAdbot({ action: "set_status", campaignId: c.id, status: targetStatus });
                          toast(r.message);
                        }}
                      >
                        {c.status === "ACTIVE_LIVE" ? "⏸ Wstrzymaj" : "▶ Testuj start LIVE"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 6: UDOSTĘPNIANIE UTM & QR */}
          {tab === "share" && (
            <div style={{ display: "grid", gap: 12 }}>
              <div className="journal-card" style={{ padding: 12, display: "grid", gap: 8 }}>
                <div style={{ fontWeight: 700 }}>Generator linków śledzonych UTM, kodów QR i wiadomości polecających</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
                  <select value={shareTarget} onChange={(e) => setShareTarget(e.target.value)}>
                    <option value="home">Strona główna ImPULS (/)</option>
                    <option value="zamowienie">Odbiór / odzyskanie zamówienia (/zamowienie)</option>
                    <option value="baza-wiedzy">Baza Wiedzy 2027 (/baza-wiedzy)</option>
                    <option value="sample-cashflow">Próbka XLSX IP/00 Test Płynności i De Minimis</option>
                    <option value="sample-msp">Próbka PDF Pakiet Startowy MŚP 2027</option>
                    {state.products.map((p) => (
                      <option key={p.code} value={p.code}>{p.code} — {p.track} ({p.priceNetPln} zł)</option>
                    ))}
                  </select>
                  <input value={utmSource} onChange={(e) => setUtmSource(e.target.value)} placeholder="utm_source (np. linkedin)" />
                  <input value={utmMedium} onChange={(e) => setUtmMedium(e.target.value)} placeholder="utm_medium (np. cpc / direct)" />
                  <input value={utmCampaign} onChange={(e) => setUtmCampaign(e.target.value)} placeholder="utm_campaign" />
                  <select value={shareChannel} onChange={(e) => setShareChannel(e.target.value as typeof shareChannel)}>
                    <option value="email">Format: E-mail B2B</option>
                    <option value="whatsapp">Format: WhatsApp</option>
                    <option value="sms">Format: SMS</option>
                    <option value="linkedin">Format: Post LinkedIn</option>
                  </select>
                </div>
                <div>
                  <button type="button" className="btn btn-primary" onClick={() => void generateShare()}>
                    ✨ Generuj link UTM + Kod QR + Treść
                  </button>
                </div>
              </div>

              {shareResult && (
                <div className="journal-card" style={{ padding: 12, display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
                  {shareResult.qrDataUrl && (
                    <div style={{ textAlign: "center" }}>
                      <img src={shareResult.qrDataUrl} alt="Kod QR ImPULS" style={{ width: 170, height: 170, borderRadius: 10, background: "#fff", padding: 6 }} />
                      <div style={{ marginTop: 6 }}>
                        <a href={shareResult.qrDataUrl} download={`impuls-qr-${shareTarget}.png`} className="btn" style={{ fontSize: 12 }}>
                          ⬇ Pobierz PNG QR
                        </a>
                      </div>
                    </div>
                  )}
                  <div style={{ flex: 1, minWidth: 260, display: "grid", gap: 8 }}>
                    <div style={{ fontWeight: 700 }}>{shareResult.title}</div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <input readOnly value={shareResult.url} style={{ flex: 1, minWidth: 220 }} />
                      <button type="button" className="btn btn-primary" onClick={() => void copyText(shareResult.url, "Skopiowano link UTM.")}>
                        📋 Kopiuj URL
                      </button>
                      <button type="button" className="btn" onClick={() => void openOnPc(shareResult.url)}>
                        🌐 Otwórz w Firefox Turbo
                      </button>
                    </div>
                    <textarea readOnly className="ta" style={{ minHeight: 110 }} value={shareResult.messageText} />
                    <div>
                      <button type="button" className="btn" onClick={() => void copyText(shareResult.messageText, "Skopiowano gotową wiadomość.")}>
                        📋 Kopiuj treść wiadomości
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 7: MAILE & SZABLONY */}
          {tab === "mail" && (
            <div style={{ display: "grid", gap: 12 }}>
              <div className="journal-card" style={{ padding: 12, display: "grid", gap: 8 }}>
                <div style={{ fontWeight: 700 }}>Gotowe szablony komunikacji z klientami ImPULS Finanse | Akademia</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setMailSubject("Bezpłatna próbka IP/00 + Kalkulatory Edycja 2027 (ImPULS Finanse | Akademia)");
                      setMailBody(`Dzień dobry,\n\nprzesyłam bezpośredni link do bezpłatnego arkusza testowego IP/00 (Test Płynności i Limitu De Minimis 2027 .xlsx) bez makr VBA:\n${state.baseUrl}/api/samples/impuls-ip00-test-plynnosci-i-deminimis-2027.xlsx\n\nPełna oferta 14 narzędzi i usług eksperckich (IP/08 Audyt 48h, IP/09 Wniosek Pod Klucz): ${state.baseUrl}\n\nPozdrawiam,\n${state.brandName}\n${state.contactPhone}`);
                    }}
                  >
                    📄 Próbka IP/00 + oferta
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setMailSubject("Przypomnienie o płatności — dostęp do Skarbca ZIP ImPULS Akademia");
                      setMailBody(`Dzień dobry,\n\nprzypominamy o oczekującej płatności za zamówienie w pracowni ImPULS Finanse | Akademia.\nPo zaksięgowaniu wpłaty aktywny klucz dostępu do paczki ZIP zostanie odblokowany pod adresem:\n${state.baseUrl}/zamowienie\n\nW razie pytań o fakturę B2B (KSeF) prosimy o kontakt: ${state.contactEmail}.\n\nPozdrawiam,\n${state.brandName}`);
                    }}
                  >
                    💳 Przypomnienie płatności
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setMailSubject("Propozycja pakietu sektorowego HoReCa PRO / Cyfryzacja MŚP 2027");
                      setMailBody(`Dzień dobry,\n\ndla firm planujących rozwój w sektorze HoReCa lub cyfryzację MŚP przygotowaliśmy pakiet łączony PRO (IP/17 — komplet 15 plików MASTER v2.1 z przykładami liczbowymi i harmonogramem 18M/36M):\n${state.baseUrl}/materialy/horeca-cyfryzacja-pakiet-laczony\n\nMożemy też rozpocząć od Audytu 48h (IP/08), którego koszt odliczamy przy zleceniu Pod Klucz (IP/09).\n\nPozdrawiam,\n${state.brandName}`);
                    }}
                  >
                    🏨 Oferta HoReCa + MŚP PRO
                  </button>
                </div>
                <input value={mailTo} onChange={(e) => setMailTo(e.target.value)} placeholder="Adresat e-mail (opcjonalnie)" />
                <input value={mailSubject} onChange={(e) => setMailSubject(e.target.value)} placeholder="Temat" />
                <textarea className="ta" style={{ minHeight: 130 }} value={mailBody} onChange={(e) => setMailBody(e.target.value)} placeholder="Wybierz szablon powyżej lub wpisz treść…" />
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {onOpenMail && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => onOpenMail({ to: mailTo, subject: mailSubject, body: mailBody })}
                    >
                      ✉ Otwórz w module poczty JARVIS (wyślij)
                    </button>
                  )}
                  <button type="button" className="btn" onClick={() => void copyText(`${mailSubject}\n\n${mailBody}`, "Skopiowano temat i treść maila.")}>
                    📋 Kopiuj treść
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 8: SERWER ORACLE, REPO & ROLLBACK */}
          {tab === "ops" && (
            <div style={{ display: "grid", gap: 12 }}>
              <div className="journal-card" style={{ padding: 12, display: "grid", gap: 8 }}>
                <div style={{ fontWeight: 700 }}>Środowisko produkcyjne Oracle Cloud & Repozytorium Git</div>
                <div style={{ fontSize: 12.5 }}>
                  <div>• Produkcja: <code>{state.baseUrl}</code> ({IMPULS_ORACLE_HOST}:{IMPULS_ORACLE_DIR})</div>
                  <div>• Repozytorium: <code>{IMPULS_REPO_SLUG}</code> (gałąź <code>{IMPULS_REPO_BRANCH}</code>) — {opsInfo?.localRepoFound ? `✅ Sklonowane w ${opsInfo.localRepoPath} (${opsInfo.gitBranch} @ ${opsInfo.gitCommit})` : "⚠ Brak lokalnego klonu na tym nośniku USB (wymagany GitHub PAT lub klucz SSH)"}</div>
                  <div>• Klucz SSH Oracle: {opsInfo?.sshKeyFound ? `✅ Znaleziono (${opsInfo.sshKeyPath})` : "⚠ Brak klucza SSH w ~/.ssh/"} · Szyfrowanie safeStorage: {credsInfo?.safeStorageAvailable ? "✅ Aktywne" : "niedostępne"} · Sesja /admin: {credsInfo?.sessionAuthenticated ? "✅ Zalogowano" : "niezalogowana"}</div>
                </div>
              </div>

              <div className="journal-card" style={{ padding: 12, display: "grid", gap: 8 }}>
                <div style={{ fontWeight: 700 }}>Poświadczenia połączenia (zapisywane wyłącznie szyfrowane w safeStorage)</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 8 }}>
                  <input value={inAdminEmail} onChange={(e) => setInAdminEmail(e.target.value)} placeholder="E-mail /admin (POST /api/admin/auth/login)" />
                  <input type="password" value={inAdminPass} onChange={(e) => setInAdminPass(e.target.value)} placeholder={credsInfo?.hasAdminPassword ? "Hasło admina (zapisane — wpisz by zmienić)" : "Hasło /admin"} />
                  <input type="password" value={inPat} onChange={(e) => setInPat(e.target.value)} placeholder={credsInfo?.hasGithubPat ? "GitHub PAT (zapisany — wpisz by zmienić)" : "GitHub PAT dla prywatnego repo"} />
                  <input value={inSshPath} onChange={(e) => setInSshPath(e.target.value)} placeholder="Ścieżka klucza SSH (np. ~/.ssh/id_ed25519)" />
                  <input value={inLocalRepo} onChange={(e) => setInLocalRepo(e.target.value)} placeholder="Lokalna ścieżka repo impuls-akademia" />
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-primary" onClick={() => void saveServerCreds()}>🔐 Zapisz poświadczenia (safeStorage)</button>
                  <button type="button" className="btn" onClick={() => void runServerOp("git_pull_ai_studio")}>⬇ Git pull ({IMPULS_REPO_BRANCH})</button>
                  <button type="button" className="btn" onClick={() => void runServerOp("ssh_health")}>🖥 Sprawdź Oracle SSH</button>
                  <button type="button" className="btn" onClick={() => void runServerOp("ssh_sqlite_wal_backup")}>🗄 Kopia SQLite WAL (.backup)</button>
                </div>
                {opsLog && (
                  <pre style={{ margin: 0, padding: 10, borderRadius: 8, background: "rgba(0,0,0,0.28)", fontSize: 11.5, whiteSpace: "pre-wrap" }}>
                    {opsLog}
                  </pre>
                )}
              </div>

              <div className="journal-card" style={{ padding: 12, display: "grid", gap: 8 }}>
                <div style={{ fontWeight: 700 }}>Mostek API ImPULS (omija CORS / X-Frame-Options przez proces główny)</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <input value={adminEndpoint} onChange={(e) => setAdminEndpoint(e.target.value)} style={{ flex: 1, minWidth: 200 }} placeholder="/api/health lub /api/admin/..." />
                  <button type="button" className="btn" onClick={() => void queryAdminApi()}>Wyślij GET</button>
                </div>
                {adminApiOut && (
                  <pre style={{ margin: 0, padding: 10, borderRadius: 8, background: "rgba(0,0,0,0.28)", fontSize: 11.5, maxHeight: 180, overflow: "auto" }}>
                    {adminApiOut}
                  </pre>
                )}
              </div>

              <div className="journal-card" style={{ padding: 12, display: "grid", gap: 8 }}>
                <div style={{ fontWeight: 700 }}>Checklista rzeczy wymagających danych / decyzji właściciela</div>
                {state.checklist.map((item) => (
                  <label key={item.id} style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer", fontSize: 12.5 }}>
                    <input type="checkbox" checked={item.done} onChange={() => toggleImpulsChecklistItem(item.id)} />
                    <span>
                      <b>{item.label}</b> — <span className="muted">{item.hint}</span>
                    </span>
                  </label>
                ))}
              </div>

              <div className="journal-card" style={{ padding: 12, display: "grid", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ fontWeight: 700 }}>Dziennik zmian i cofanie (Audit Trail · {state.auditTrail.length})</div>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const r = rollbackLastImpulsChange();
                      toast(r.message);
                    }}
                  >
                    ↩ Cofnij ostatnią zmianę
                  </button>
                </div>
                {state.auditTrail.slice(0, 12).map((a) => (
                  <div key={a.id} style={{ fontSize: 12, borderBottom: "1px solid var(--border)", paddingBottom: 4 }}>
                    <span className="muted">[{new Date(a.at).toLocaleTimeString("pl-PL")}] [{a.area}]</span> <b>{a.action}</b> — {a.detail}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 9: BUSINESS INTELLIGENCE & MARKETING AUTOPILOT 30-DNI */}
          {tab === "bi" && (
            <div style={{ display: "grid", gap: 12 }}>
              <div className="journal-card" style={{ padding: 12 }}>
                <strong style={{ fontSize: 13 }}>7 Ról Business Intelligence ImPULS (na rzeczywistych danych)</strong>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                  {IMPULS_BI_ROLES.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className={`chip${biRole === r.id ? " is-active" : ""}`}
                      onClick={() => setBiRole(r.id)}
                    >
                      {r.title}
                    </button>
                  ))}
                </div>
                <div className="ows-kpi-strip" style={{ marginTop: 10 }}>
                  {biReport.metrics.map((m) => (
                    <div key={m.label} className="ows-kpi-box">
                      <div className="ows-kpi-box-label">{m.label}</div>
                      <div className="ows-kpi-box-val">{m.value}</div>
                    </div>
                  ))}
                </div>
                <p style={{ fontSize: 12.5, fontWeight: 600, margin: "6px 0" }}>{biReport.summary}</p>
                <ul className="muted" style={{ fontSize: 12, margin: "4px 0" }}>
                  {biReport.findings.map((f) => <li key={f}>{f}</li>)}
                </ul>
                <strong style={{ fontSize: 11.5 }}>Rekomendacje operacyjne:</strong>
                <ul style={{ fontSize: 12, margin: "4px 0 0" }}>
                  {biReport.recommendations.map((rec) => <li key={rec}>{rec}</li>)}
                </ul>
              </div>

              <div className="journal-card" style={{ padding: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 13 }}>30-Dniowy Marketing Autopilot (Bramka Akceptacji Właściciela)</strong>
                  <span className="ows-badge is-warn">PENDING_USER_APPROVAL</span>
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  <input
                    value={autopilotGoal}
                    onChange={(e) => setAutopilotGoal(e.target.value)}
                    placeholder="Cel 30-dniowego planu marketingowego ImPULS…"
                    style={{ flex: "1 1 260px" }}
                  />
                  <button
                    type="button"
                    className="btn primary"
                    style={{ width: "auto", marginTop: 0 }}
                    onClick={() => {
                      const plan = generateImpuls30DayAutopilot(autopilotGoal, state);
                      setAutopilotPlan(plan);
                      toast("Wygenerowano plan 30-dniowy (status: PENDING_USER_APPROVAL — wymaga akceptacji).");
                    }}
                  >
                    Przygotuj Plan 30-Dni
                  </button>
                </div>

                {autopilotPlan && (
                  <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                    <div className="muted" style={{ fontSize: 12 }}>
                      Status: <b>{autopilotPlan.status}</b> · Polityka reklam: <b>{autopilotPlan.adbotPolicy}</b> ·
                      Wykonanie automatyczne: <b>{autopilotPlan.autoExecutionBlocked ? "ZABLOKOWANE (wymaga zgody)" : "OK"}</b>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 8 }}>
                      {autopilotPlan.weeks.map((w) => (
                        <div key={w.week} className="journal-card" style={{ padding: 8, fontSize: 11.5 }}>
                          <b>Tydzień {w.week} ({w.daysRange}) — {w.theme}</b>
                          <div className="muted" style={{ marginTop: 3 }}>UTM: <code>{w.utmCampaign}</code></div>
                          <ul style={{ margin: "4px 0 0", paddingLeft: 16 }}>
                            {w.deliverables.map((d) => <li key={d}>{d}</li>)}
                          </ul>
                        </div>
                      ))}
                    </div>
                    <div className="muted" style={{ fontSize: 11.5 }}>
                      <b>Wymagana Twoja zgoda przed działaniem:</b> {autopilotPlan.requiresApprovalFor.join(" · ")}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </WorkspaceLayout>
    </Modal>
  );
}
