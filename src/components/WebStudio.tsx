import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Code2,
  Download,
  Eye,
  FolderOpen,
  Layers,
  Monitor,
  Plus,
  Redo2,
  Rocket,
  Save,
  Smartphone,
  Tablet,
  Trash2,
  Undo2,
  Wand2,
} from "lucide-react";
import { setDirty, usePersistentState } from "../lib/workspaceState";
import { growthContextToBrief, demoProjectName, type GrowthContext } from "../lib/growthContext";
import { blueprintSummary, type SiteBlueprint, type MotionLevel, type ThreeDMode, type FormMode } from "../lib/siteBlueprint";
import { resolve3D, detectDeviceCaps, toPolicyMode } from "../lib/web3dPolicy";
import { validateSite, validationVerdict } from "../lib/siteValidator";
import {
  generateSite,
  improveSite,
  auditSite,
  analyzeBusiness,
  buildStrategySeed,
  planBlueprint,
  repairTruncatedSite,
  continueSite,
  SECTION_PRESETS,
  buildClientBrief,
  clientHandoverMessage,
  estimateQuote,
  formatQuote,
  marketRanges,
  quotePackages,
  formatPackages,
  type SiteKind,
  type SiteStyle,
  type SiteAudit,
  type ClientBrief,
  type Quote,
  type QuotePackage,
} from "../lib/webgen";
import {
  IDE_SECTION_PRESETS,
  VIEWPORT_PRESETS,
  WEB_STUDIO_8_STEPS,
  ZOOM_LEVELS,
  applyInspectorPatch,
  createHistoryStack,
  evaluateWebPublishReadiness,
  extractHtmlSections,
  insertHtmlSectionPreset,
  moveHtmlSection,
  pushHistory,
  redoHistory,
  removeHtmlSection,
  undoHistory,
  updateSectionHeading,
  type HtmlHistoryStack,
  type ViewportPresetId,
  type WebIdeStepId,
  type ZoomLevel,
} from "../lib/webStudioIde";
import { conversionAudit, conversionFixInstruction } from "../lib/conversionAi";
import { assessSeo, seoFixInstruction } from "../lib/seoPreview";
import { buildRobotsTxt, buildSitemapXml, extractInternalPaths, normalizeDomain } from "../lib/siteSeoFiles";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import { copyWithToast, toast } from "../lib/toast";
import { listSiteProjects, saveSiteProject, renameSiteProject, removeSiteProject, exportSiteProject, importSiteProject } from "../lib/siteProjects";
import { openSiteOs, sendProjectToSiteOs } from "../lib/siteOs";
import { invokeAction } from "../lib/capabilityGateway";
import type { SiteProject } from "../types";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import Guide from "./Guide";

const KINDS: { id: SiteKind; label: string }[] = [
  { id: "auto", label: "✨ Auto" },
  { id: "sklep", label: "🛒 Sklep" },
  { id: "landing", label: "🚀 Landing" },
  { id: "firma", label: "🏢 Firma" },
  { id: "portfolio", label: "🎨 Portfolio" },
  { id: "saas", label: "🧩 SaaS" },
  { id: "blog", label: "📝 Blog" },
];

const STYLES: { id: SiteStyle; label: string }[] = [
  { id: "auto", label: "✨ Auto" },
  { id: "boutique", label: "✒ Butik Editorial" },
  { id: "editorial", label: "📰 Edytorial" },
  { id: "brutalist", label: "🧱 Brutalizm" },
  { id: "glass", label: "🫧 Glass" },
  { id: "neon", label: "🌃 Neon" },
  { id: "retro", label: "📼 Retro Y2K" },
  { id: "organic", label: "🌿 Organiczny" },
  { id: "swiss", label: "🔲 Swiss" },
  { id: "luxury", label: "👑 Luxury" },
  { id: "apple", label: "🍎 Apple" },
  { id: "stripe", label: "💳 Stripe" },
  { id: "linear", label: "📐 Linear" },
  { id: "notion", label: "📝 Notion" },
  { id: "tesla", label: "🚗 Tesla" },
  { id: "airbnb", label: "🏠 Airbnb" },
  { id: "openai", label: "⚪ OpenAI" },
  { id: "saas", label: "📊 SaaS" },
  { id: "enterprise", label: "🏛 Enterprise" },
  { id: "cyberpunk", label: "🌐 Cyberpunk" },
  { id: "minimal", label: "⬜ Minimal" },
];

const IDEAS: Record<string, string[]> = {
  sklep: [
    "Sklep z kawą speciality — produkty z cenami, koszyk, subskrypcja, ciemny elegancki motyw",
    "Sklep z odzieżą streetwear — siatka produktów, koszyk, bestsellery, newsletter, nowoczesny look",
    "Sklep z suplementami — karty produktów, koszyk, opinie, pasek dostawa/zwroty, energiczny styl",
  ],
  inne: [
    "Landing aplikacji SaaS — hero z CTA, funkcje, cennik, opinie, FAQ, ciemny motyw premium",
    "Strona firmy budowlanej — usługi, realizacje, zespół, kontakt, mocna typografia",
    "Portfolio fotografa — galeria z hover, o mnie, kontakt, minimalizm",
    "Strona kawiarni — menu, galeria, godziny, mapa, ciepłe kolory",
  ],
};

export default function WebStudio({ onClose, initialContext }: { onClose: () => void; initialContext?: GrowthContext | null }) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();

  const [prompt, setPrompt] = usePersistentState("web", "prompt", "");
  const [kind, setKind] = usePersistentState<SiteKind>("web", "kind", "auto");
  const [style, setStyle] = usePersistentState<SiteStyle>("web", "style", "auto");
  const [view, setView] = usePersistentState<"preview" | "code">("web", "view", "preview");
  const [ideStep, setIdeStep] = usePersistentState<WebIdeStepId>("web", "ideStep", "brief");
  const [viewport, setViewport] = usePersistentState<ViewportPresetId>("web", "viewport", "desktop");
  const [zoom, setZoom] = usePersistentState<ZoomLevel>("web", "zoom", 100);
  const [leftTab, setLeftTab] = usePersistentState<"structure" | "library" | "projects">("web", "leftTab", "projects");

  const [demoFor, setDemoFor] = useState<GrowthContext | null>(initialContext ?? null);
  const [history, setHistory] = useState<HtmlHistoryStack>(() => createHistoryStack("", 20));
  const html = history.present;

  const setHtmlWithHistory = (nextHtml: string, recordUndo = true) => {
    setHistory((cur) => (recordUndo ? pushHistory(cur, nextHtml) : { ...cur, present: nextHtml }));
  };

  const [busy, setBusy] = useState(false);
  const [siteOsBusy, setSiteOsBusy] = useState(false);
  const [err, setErr] = useState("");
  const [showBrief, setShowBrief] = useState(false);
  const [brief, setBrief] = useState<ClientBrief>({});
  const [quote, setQuote] = useState<Quote | null>(null);
  const [packages, setPackages] = useState<QuotePackage[] | null>(null);
  const [audit, setAudit] = useState<SiteAudit | null>(null);
  const [brokenDemo, setBrokenDemo] = useState<{ diagnostics: string[]; keptPrevious: boolean; editFlag: boolean } | null>(null);
  const [showDiag, setShowDiag] = useState(false);
  const [strategy, setStrategy] = useState("");
  const [blueprint, setBlueprint] = useState<SiteBlueprint | null>(null);
  const [planning, setPlanning] = useState(false);

  const [projId, setProjId] = useState<string | null>(null);
  const [projName, setProjName] = usePersistentState("web", "projName", "");
  const [projs, setProjs] = useState<SiteProject[]>(() => listSiteProjects());
  const [savedSnapshotHtml, setSavedSnapshotHtml] = useState("");
  const [selectedSectionIdx, setSelectedSectionIdx] = useState<number>(0);

  // Pola Inspektora
  const [accentColor, setAccentColor] = useState("#22d3ee");
  const [bgColor, setBgColor] = useState("#0b1220");
  const [textColor, setTextColor] = useState("#e5eef8");
  const [fontFamily, setFontFamily] = useState("system-ui, -apple-system, sans-serif");
  const [maxWidthPx, setMaxWidthPx] = useState("1200");
  const [sectionPaddingPx, setSectionPaddingPx] = useState("48");
  const [seoDomain, setSeoDomain] = useState("");
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDesc, setSeoDesc] = useState("");
  const [seoOgImg, setSeoOgImg] = useState("");
  const [sectionHeadingEdit, setSectionHeadingEdit] = useState("");

  const refreshProjs = () => setProjs(listSiteProjects());

  const hasUnsavedChanges = useMemo(
    () => Boolean((prompt.trim() && !html) || (html && html !== savedSnapshotHtml)),
    [prompt, html, savedSnapshotHtml],
  );

  useEffect(() => {
    setDirty("web", hasUnsavedChanges);
  }, [hasUnsavedChanges]);

  useEffect(() => {
    if (!initialContext) return;
    setBrief(growthContextToBrief(initialContext));
    setProjName((n) => n || demoProjectName(initialContext));
    setShowBrief(true);
  }, [initialContext, setProjName]);

  const sections = useMemo(() => extractHtmlSections(html), [html]);
  const selectedSection = sections[selectedSectionIdx] || null;
  const readiness = useMemo(() => evaluateWebPublishReadiness(html), [html]);
  const seoInfo = useMemo(() => (html ? assessSeo(html) : null), [html]);
  const croInfo = useMemo(() => (html ? conversionAudit(html) : null), [html]);
  const internalPaths = useMemo(() => (html ? extractInternalPaths(html) : []), [html]);

  useEffect(() => {
    if (selectedSection) setSectionHeadingEdit(selectedSection.heading);
    else setSectionHeadingEdit("");
  }, [selectedSection]);

  useEffect(() => {
    if (!seoInfo) return;
    setSeoTitle(seoInfo.meta.title || "");
    setSeoDesc(seoInfo.meta.description || "");
    setSeoOgImg(seoInfo.meta.ogImage || "");
  }, [html, seoInfo]);

  const saveProject = () => {
    if (!html) {
      toast("Najpierw zbuduj stronę.");
      return;
    }
    const rec = saveSiteProject({
      id: projId || undefined,
      name: projName || `Projekt ${new Date().toLocaleDateString("pl-PL")}`,
      prompt,
      kind,
      style,
      html,
      brief,
    });
    setProjId(rec.id);
    setProjName(rec.name);
    setSavedSnapshotHtml(html);
    refreshProjs();
    toast(`💾 Zapisano „${rec.name}" (wersji: ${rec.versions?.length || 1}).`);
  };

  const saveAsNew = () => {
    if (!html) {
      toast("Najpierw zbuduj stronę.");
      return;
    }
    const rec = saveSiteProject({
      name: projName ? `${projName} (kopia)` : "Nowy projekt",
      prompt,
      kind,
      style,
      html,
      brief,
    });
    setProjId(rec.id);
    setProjName(rec.name);
    setSavedSnapshotHtml(html);
    refreshProjs();
    toast(`💾 Zapisano jako nowy: „${rec.name}".`);
  };

  const loadProject = (p: SiteProject) => {
    setHistory(createHistoryStack(p.html, 20));
    setSavedSnapshotHtml(p.html);
    setPrompt(p.prompt || "");
    setKind((p.kind as SiteKind) || "auto");
    setStyle((p.style as SiteStyle) || "auto");
    if (p.brief && typeof p.brief === "object") setBrief(p.brief as ClientBrief);
    setProjId(p.id);
    setProjName(p.name);
    setAudit(auditSite(p.html));
    setView("preview");
    setLeftTab("structure");
    setIdeStep("structure");
    setErr("");
    setBrokenDemo(null);
    toast(`📂 Wczytano „${p.name}".`);
  };

  const restoreVersion = (p: SiteProject, idx: number) => {
    const v = p.versions?.[idx];
    if (!v) return;
    setHtmlWithHistory(v.html, true);
    setAudit(auditSite(v.html));
    setView("preview");
    toast(`↩ Przywrócono wersję z ${new Date(v.at).toLocaleString("pl-PL")} (kliknij Zapisz, by utrwalić).`);
  };

  const delProject = (id: string) => {
    removeSiteProject(id);
    if (projId === id) {
      setProjId(null);
      setProjName("");
    }
    refreshProjs();
  };

  const renameProj = async (p: SiteProject) => {
    const { requestPrompt } = await import("../lib/promptDialog");
    const n = await requestPrompt("Nazwa projektu:", {
      title: "Zmień nazwę projektu strony",
      defaultValue: p.name,
      confirmLabel: "Zapisz",
    });
    if (n && n.trim()) {
      renameSiteProject(p.id, n.trim());
      if (projId === p.id) setProjName(n.trim());
      refreshProjs();
    }
  };

  const exportProject = (id: string) => {
    const json = exportSiteProject(id);
    if (!json) return;
    const blob = new Blob([json], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `projekt-strony-${id}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const importProject = (file: File) => {
    const r = new FileReader();
    r.onload = () => {
      const rec = importSiteProject(String(r.result || ""));
      if (rec) {
        refreshProjs();
        toast(`📥 Zaimportowano „${rec.name}".`);
      } else {
        toast("⚠ Niepoprawny plik projektu.");
      }
    };
    r.readAsText(file);
  };

  const zl = (n: number) => `${Math.round(n).toLocaleString("pl-PL")} zł`;
  const briefText = buildClientBrief(brief);
  const canBuild = !!(prompt.trim() || briefText);

  const run = async (edit: boolean, instructionOverride?: string) => {
    const promptText = instructionOverride ?? prompt;
    if (edit ? !promptText.trim() : !canBuild) return;
    setBusy(true);
    setErr("");
    try {
      const base = [briefText, prompt].filter((s) => s.trim()).join("\n\n");
      const desc = edit ? promptText : buildStrategySeed(base, strategy);
      const resolved3D = blueprint ? resolve3D(toPolicyMode(blueprint.threeDMode), detectDeviceCaps()) : undefined;
      const r = await generateSite(desc, edit && html ? html : undefined, kind, style, blueprint ?? undefined, resolved3D);
      if ("error" in r) {
        setErr(r.error);
        return;
      }
      const rep = await repairTruncatedSite(r.html, continueSite, { finishReason: r.finishReason });
      const v = rep.validation;
      if (!v.safeToDownload) {
        const diagnostics = v.issues.filter((i) => i.severity === "critical").map((i) => i.message);
        if (edit && html) {
          setBrokenDemo({ diagnostics, keptPrevious: true, editFlag: edit });
          toast("Nowa wersja była uszkodzona (ucięta) — zachowałem poprzednią, dobrą stronę.");
          return;
        }
        setHtmlWithHistory(rep.html, true);
        setAudit(auditSite(rep.html));
        setView("preview");
        setBrokenDemo({ diagnostics, keptPrevious: false, editFlag: edit });
        return;
      }
      setHtmlWithHistory(rep.html, true);
      setAudit(auditSite(rep.html));
      setView("preview");
      setLeftTab("structure");
      if (ideStep === "brief") setIdeStep("structure");
      setBrokenDemo(null);
      if (edit && !instructionOverride) setPrompt("");
      if (projId) {
        const rec = saveSiteProject({
          id: projId,
          name: projName,
          prompt: edit ? prompt : instructionOverride ?? prompt,
          kind,
          style,
          html: rep.html,
          brief,
        });
        setProjId(rec.id);
        setSavedSnapshotHtml(rep.html);
        refreshProjs();
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const retryRepair = async () => {
    if (busy || !html) return;
    setBusy(true);
    setErr("");
    try {
      const rep = await repairTruncatedSite(html, continueSite);
      setHtmlWithHistory(rep.html, true);
      setAudit(auditSite(rep.html));
      if (rep.validation.safeToDownload) {
        setBrokenDemo(null);
        setShowDiag(false);
        toast("✅ Udało się dokończyć stronę.");
      } else {
        setBrokenDemo({
          diagnostics: rep.validation.issues.filter((i) => i.severity === "critical").map((i) => i.message),
          keptPrevious: false,
          editFlag: false,
        });
        toast("Nadal nie udało się dokończyć — spróbuj przebudować od nowa.");
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const plan = async () => {
    if (busy || planning) return;
    setPlanning(true);
    setErr("");
    try {
      const { blueprint: bp } = await planBlueprint(brief);
      setBlueprint(bp);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setPlanning(false);
    }
  };
  const patchBlueprint = (patch: Partial<SiteBlueprint>) => setBlueprint((b) => (b ? { ...b, ...patch } : b));

  const analyze = async () => {
    if (busy) return;
    const desc = [buildClientBrief(brief), prompt].filter((s) => s.trim()).join("\n\n");
    if (!desc.trim()) {
      setErr("Najpierw opisz, czego dotyczy strona.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const r = await analyzeBusiness(desc);
      if ("error" in r) setErr(r.error);
      else setStrategy(r.strategy);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const improve = async () => {
    if (!html || busy) return;
    setBusy(true);
    setErr("");
    try {
      const r = await improveSite(html, kind, style);
      if ("error" in r) setErr(r.error);
      else {
        setHtmlWithHistory(r.html, true);
        setAudit(auditSite(r.html));
        setView("preview");
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const setBriefField = (k: keyof ClientBrief, v: string) => setBrief((b) => ({ ...b, [k]: v }));

  const download = () => {
    const v = validateSite(html);
    if (!v.safeToDownload) {
      const crit = v.issues.filter((i) => i.severity === "critical").map((i) => i.message).join("\n• ");
      if (!confirm(`⛔ Strona ma błędy krytyczne:\n\n• ${crit}\n\nPobrać mimo to?`)) {
        toast("Pobieranie wstrzymane — popraw błędy krytyczne.");
        return;
      }
    } else if (v.issues.some((i) => i.severity === "warning")) {
      toast(validationVerdict(v));
    }
    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${kind === "sklep" ? "sklep" : "strona"}-${Date.now()}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const openInSiteOs = async () => {
    if (!html || brokenDemo) return;
    if (!readiness.ready) {
      setIdeStep("verify");
      toast(`⛔ Publikacja zablokowana: ${readiness.blockers[0] || "ukończ walidację jakości."}`);
      return;
    }
    const confirmed = window.confirm(
      `Publikacja projektu „${projName || "Projekt strony"}" w JARVIS Site OS.\nWynik jakości: ${readiness.score}/100.\nCzy zatwierdzasz przekazanie projektu do publikacji?`,
    );
    if (!confirmed) return;

    setSiteOsBusy(true);
    try {
      const name = projName || (demoFor ? demoProjectName(demoFor) : "") || `Projekt ${new Date().toLocaleDateString("pl-PL")}`;
      const gw = await invokeAction(
        "web.publishSiteOs",
        { id: projId || "draft", name, ready: readiness.ready },
        { origin: "ui", approved: true },
      );
      if (!gw.ok) {
        toast(gw.message || "Publikacja zatrzymana przez RiskGuard.");
        return;
      }
      await sendProjectToSiteOs({
        id: projId || `jarvis_${Date.now()}`,
        name,
        html,
        brief: { ...brief, prompt, kind, style, lead: demoFor },
      });
      openSiteOs();
      toast("Projekt przekazany i otwarty w JARVIS Site OS.");
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    } finally {
      setSiteOsBusy(false);
    }
  };

  const downloadText = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const applyVisualOverrides = () => {
    if (!html) return;
    const next = applyInspectorPatch(html, {
      accentColor,
      bgColor,
      textColor,
      fontFamily,
      maxWidthPx,
      sectionPaddingPx,
    });
    setHtmlWithHistory(next, true);
    setAudit(auditSite(next));
    toast("🎨 Zastosowano style Inspektora.");
  };

  const applySeoOverrides = () => {
    if (!html) return;
    const next = applyInspectorPatch(html, {
      title: seoTitle,
      description: seoDesc,
      canonical: seoDomain ? `https://${normalizeDomain(seoDomain)}` : undefined,
      ogTitle: seoTitle,
      ogImage: seoOgImg,
    });
    setHtmlWithHistory(next, true);
    setAudit(auditSite(next));
    toast("🔍 Zaktualizowano meta SEO i Open Graph.");
  };

  const applySectionHeading = () => {
    if (!html || !selectedSection || !sectionHeadingEdit.trim()) return;
    const next = updateSectionHeading(html, selectedSection.index, sectionHeadingEdit);
    setHtmlWithHistory(next, true);
    toast("✏ Zaktualizowano nagłówek sekcji.");
  };

  const ideas = kind === "sklep" ? IDEAS.sklep : IDEAS.inne;
  const currentVp = VIEWPORT_PRESETS[viewport] || VIEWPORT_PRESETS.desktop;

  const toolbarContent = (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      <input
        value={projName}
        onChange={(e) => setProjName(e.target.value)}
        placeholder="Nazwa projektu…"
        aria-label="Nazwa projektu"
        style={{ width: 150, height: 30, fontSize: 12, padding: "0 8px" }}
      />
      <button type="button" className="ows-tool-btn" disabled={!html} onClick={saveProject} title="Zapisz projekt">
        <Save size={14} /> <span>Zapisz</span>
      </button>
      <button
        type="button"
        className="ows-tool-btn"
        disabled={history.past.length === 0}
        onClick={() => setHistory((h) => undoHistory(h))}
        title="Cofnij (Undo)"
        aria-label="Cofnij"
      >
        <Undo2 size={14} />
      </button>
      <button
        type="button"
        className="ows-tool-btn"
        disabled={history.future.length === 0}
        onClick={() => setHistory((h) => redoHistory(h))}
        title="Ponów (Redo)"
        aria-label="Ponów"
      >
        <Redo2 size={14} />
      </button>
      <div className="ows-step-bar" role="group" aria-label="Viewport">
        <button
          type="button"
          className={`ows-tool-btn${viewport === "desktop" ? " is-on" : ""}`}
          onClick={() => setViewport("desktop")}
          title="Desktop"
          aria-label="Viewport Desktop"
        >
          <Monitor size={13} />
        </button>
        <button
          type="button"
          className={`ows-tool-btn${viewport === "tablet" ? " is-on" : ""}`}
          onClick={() => setViewport("tablet")}
          title="Tablet (768px)"
          aria-label="Viewport Tablet"
        >
          <Tablet size={13} />
        </button>
        <button
          type="button"
          className={`ows-tool-btn${viewport === "mobile" ? " is-on" : ""}`}
          onClick={() => setViewport("mobile")}
          title="Mobile (375px)"
          aria-label="Viewport Mobile"
        >
          <Smartphone size={13} />
        </button>
      </div>
      <select
        aria-label="Zoom podglądu"
        value={zoom}
        onChange={(e) => setZoom(Number(e.target.value) as ZoomLevel)}
        style={{ height: 30, fontSize: 11, padding: "0 6px" }}
      >
        {ZOOM_LEVELS.map((z) => (
          <option key={z} value={z}>{z}%</option>
        ))}
      </select>
      {html && (
        <>
          <button
            type="button"
            className={`ows-tool-btn${view === "preview" ? " is-on" : ""}`}
            onClick={() => setView(view === "preview" ? "code" : "preview")}
          >
            {view === "preview" ? <Code2 size={13} /> : <Eye size={13} />}
            <span>{view === "preview" ? "Kod" : "Podgląd"}</span>
          </button>
          <button type="button" className="ows-tool-btn" onClick={download} title="Pobierz plik HTML">
            <Download size={13} /> <span>HTML</span>
          </button>
          <button
            type="button"
            className={`ows-tool-btn${readiness.ready ? " is-on" : ""}`}
            disabled={siteOsBusy || !readiness.ready}
            onClick={() => void openInSiteOs()}
            title={readiness.ready ? "Gotowe do publikacji (wymaga zgody)" : `Zablokowane: ${readiness.blockers.join("; ")}`}
          >
            <Rocket size={13} />
            <span>{siteOsBusy ? "Publikuję…" : readiness.ready ? "Publikuj (Site OS)" : "Zablokowane"}</span>
          </button>
        </>
      )}
    </div>
  );

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 4 }}>
        <button type="button" className={`ows-step-pill${leftTab === "projects" ? " is-active" : ""}`} onClick={() => setLeftTab("projects")}>
          <FolderOpen size={12} /> Strony ({projs.length})
        </button>
        <button type="button" className={`ows-step-pill${leftTab === "structure" ? " is-active" : ""}`} onClick={() => setLeftTab("structure")}>
          <Layers size={12} /> DOM ({sections.length})
        </button>
        <button type="button" className={`ows-step-pill${leftTab === "library" ? " is-active" : ""}`} onClick={() => setLeftTab("library")}>
          <Plus size={12} /> Sekcje
        </button>
      </div>

      {leftTab === "projects" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" className="btn" style={{ flex: 1, marginTop: 0, fontSize: 12 }} disabled={!html} onClick={saveProject}>
              💾 Zapisz
            </button>
            <button type="button" className="btn" style={{ flex: 1, marginTop: 0, fontSize: 12 }} disabled={!html} onClick={saveAsNew}>
              ＋ Kopia
            </button>
          </div>
          {internalPaths.length > 0 && (
            <div>
              <p className="ows-pane-section-title">Wykryte ścieżki podstron</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                {internalPaths.map((p) => (
                  <span key={p} className="ows-badge is-accent">{p}</span>
                ))}
              </div>
            </div>
          )}
          <p className="ows-pane-section-title">Zapisane projekty</p>
          {projs.length === 0 ? (
            <p className="muted" style={{ fontSize: 12 }}>Brak zapisanych projektów. Zbuduj stronę lub wstaw sekcję.</p>
          ) : (
            projs.map((p) => (
              <div key={p.id} className="journal-card" style={{ padding: 8, borderColor: projId === p.id ? "var(--oss-accent)" : undefined }}>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{p.name}</div>
                <div className="muted" style={{ fontSize: 11 }}>{p.kind} · wersji: {p.versions?.length || 1}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
                  <button type="button" className="chip" onClick={() => loadProject(p)}>Wczytaj</button>
                  {(p.versions?.length || 0) > 1 && (
                    <button type="button" className="chip" onClick={() => restoreVersion(p, 1)}>↩ Wersja</button>
                  )}
                  <button type="button" className="chip" onClick={() => void renameProj(p)}>Nazwa</button>
                  <button type="button" className="chip" onClick={() => exportProject(p.id)}>JSON</button>
                  <button type="button" className="chip" onClick={() => delProject(p.id)}>Usuń</button>
                </div>
              </div>
            ))
          )}
          <label className="btn" style={{ textAlign: "center", cursor: "pointer", fontSize: 12 }}>
            📥 Importuj projekt (.json)
            <input
              type="file"
              accept="application/json,.json"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) importProject(f);
                e.currentTarget.value = "";
              }}
            />
          </label>
        </div>
      )}

      {leftTab === "structure" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <p className="ows-pane-section-title">Drzewo sekcji DOM</p>
          {sections.length === 0 ? (
            <p className="muted" style={{ fontSize: 12 }}>
              Brak sekcji. Wygeneruj stronę albo wstaw blok z zakładki „Sekcje”.
            </p>
          ) : (
            sections.map((sec, idx) => (
              <div
                key={`${sec.tag}-${sec.index}-${sec.idAttr}`}
                style={{
                  border: `1px solid ${selectedSectionIdx === idx ? "var(--oss-accent)" : "var(--oss-line)"}`,
                  borderRadius: 6,
                  padding: "6px 8px",
                  background: selectedSectionIdx === idx ? "var(--oss-accent-dim)" : "var(--oss-bg-2)",
                }}
              >
                <button
                  type="button"
                  className="ows-list-btn"
                  style={{ padding: 0 }}
                  onClick={() => setSelectedSectionIdx(idx)}
                >
                  <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    &lt;{sec.tag}&gt; {sec.heading}
                  </span>
                </button>
                <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
                  <button
                    type="button"
                    className="chip"
                    disabled={idx === 0}
                    aria-label="Przesuń sekcję w górę"
                    onClick={() => {
                      const next = moveHtmlSection(html, idx, -1);
                      setHtmlWithHistory(next, true);
                      setSelectedSectionIdx(Math.max(0, idx - 1));
                    }}
                  >
                    <ArrowUp size={11} />
                  </button>
                  <button
                    type="button"
                    className="chip"
                    disabled={idx === sections.length - 1}
                    aria-label="Przesuń sekcję w dół"
                    onClick={() => {
                      const next = moveHtmlSection(html, idx, 1);
                      setHtmlWithHistory(next, true);
                      setSelectedSectionIdx(Math.min(sections.length - 1, idx + 1));
                    }}
                  >
                    <ArrowDown size={11} />
                  </button>
                  <button
                    type="button"
                    className="chip"
                    aria-label="Usuń sekcję"
                    onClick={() => {
                      const next = removeHtmlSection(html, idx);
                      setHtmlWithHistory(next, true);
                      setSelectedSectionIdx(0);
                    }}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {leftTab === "library" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <p className="ows-pane-section-title">Szybkie bloki HTML (lokalne)</p>
          {IDE_SECTION_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="ows-list-btn"
              onClick={() => {
                const next = insertHtmlSectionPreset(html, preset.id);
                setHtmlWithHistory(next, true);
                setAudit(auditSite(next));
                setView("preview");
                if (ideStep === "brief") setIdeStep("structure");
                toast(`➕ Dodano blok: ${preset.label}`);
              }}
            >
              <span>{preset.label}</span>
              <Plus size={13} />
            </button>
          ))}
          {html && (
            <>
              <p className="ows-pane-section-title" style={{ marginTop: 8 }}>Sekcje generowane przez AI</p>
              {SECTION_PRESETS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="ows-list-btn"
                  disabled={busy}
                  title={s.instruction}
                  onClick={() => void run(true, s.instruction)}
                >
                  <span>{s.label}</span>
                  <Wand2 size={12} />
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );

  const rightPane = (
    <div>
      <p className="ows-pane-section-title">Inspektor właściwości</p>

      <details className="ows-inspector-group" open={ideStep === "content" || Boolean(selectedSection)}>
        <summary>1. Zaznaczona sekcja ({selectedSection ? `<${selectedSection.tag}>` : "brak"})</summary>
        {selectedSection ? (
          <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
            <div className="muted" style={{ fontSize: 11 }}>
              Tag: <code>&lt;{selectedSection.tag}&gt;</code> {selectedSection.idAttr ? `#${selectedSection.idAttr}` : ""}
            </div>
            <label style={{ fontSize: 11 }}>
              Nagłówek sekcji
              <input
                value={sectionHeadingEdit}
                onChange={(e) => setSectionHeadingEdit(e.target.value)}
                style={{ marginTop: 2 }}
              />
            </label>
            <button type="button" className="btn" style={{ marginTop: 2, fontSize: 12 }} onClick={applySectionHeading}>
              Zastosuj nagłówek
            </button>
          </div>
        ) : (
          <p className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>
            Wybierz sekcję w drzewie DOM po lewej, aby edytować nagłówek i kolejność.
          </p>
        )}
      </details>

      <details className="ows-inspector-group" open={ideStep === "design" || ideStep === "responsive"}>
        <summary>2. Układ, Kolory i Typografia</summary>
        <div style={{ marginTop: 8, display: "grid", gap: 6, fontSize: 11.5 }}>
          <label>
            Akcent / CTA
            <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} style={{ width: "100%", height: 28 }} />
          </label>
          <label>
            Kolor tła
            <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} style={{ width: "100%", height: 28 }} />
          </label>
          <label>
            Kolor tekstu
            <input type="color" value={textColor} onChange={(e) => setTextColor(e.target.value)} style={{ width: "100%", height: 28 }} />
          </label>
          <label>
            Czcionka
            <select value={fontFamily} onChange={(e) => setFontFamily(e.target.value)}>
              <option value="system-ui, -apple-system, sans-serif">System UI (Szybka)</option>
              <option value="'Inter', system-ui, sans-serif">Inter / Grotesque</option>
              <option value="'Georgia', serif">Editorial Serif</option>
              <option value="'JetBrains Mono', monospace">Technical Mono</option>
            </select>
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            <label>
              Szerokość max (px)
              <input type="number" value={maxWidthPx} onChange={(e) => setMaxWidthPx(e.target.value)} />
            </label>
            <label>
              Odstęp Y (px)
              <input type="number" value={sectionPaddingPx} onChange={(e) => setSectionPaddingPx(e.target.value)} />
            </label>
          </div>
          <button type="button" className="btn" disabled={!html} onClick={applyVisualOverrides}>
            Zastosuj styl wizualny
          </button>
        </div>
      </details>

      <details className="ows-inspector-group" open={ideStep === "seo"}>
        <summary>3. SEO, Social (OG) &amp; Pliki Google</summary>
        <div style={{ marginTop: 8, display: "grid", gap: 6, fontSize: 11.5 }}>
          <label>
            Tytuł strony (&lt;title&gt;)
            <input value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} placeholder="Np. Kawa Speciality Warszawa" />
          </label>
          <label>
            Opis meta (description)
            <textarea className="ta" style={{ minHeight: 54 }} value={seoDesc} onChange={(e) => setSeoDesc(e.target.value)} />
          </label>
          <label>
            Domena / Canonical
            <input value={seoDomain} onChange={(e) => setSeoDomain(e.target.value)} placeholder="twojastrona.pl" />
          </label>
          <label>
            Obrazek Open Graph (og:image URL)
            <input value={seoOgImg} onChange={(e) => setSeoOgImg(e.target.value)} placeholder="https://..." />
          </label>
          <button type="button" className="btn" disabled={!html} onClick={applySeoOverrides}>
            Zapisz tagi SEO
          </button>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="chip"
              onClick={() => downloadText(buildRobotsTxt(seoDomain || normalizeDomain(seoInfo?.meta.canonical || "")), "robots.txt", "text/plain")}
            >
              ⬇ robots.txt
            </button>
            <button
              type="button"
              className="chip"
              disabled={!html}
              onClick={() => downloadText(buildSitemapXml(seoDomain || normalizeDomain(seoInfo?.meta.canonical || ""), internalPaths), "sitemap.xml", "application/xml")}
            >
              ⬇ sitemap.xml
            </button>
          </div>
        </div>
      </details>

      <details className="ows-inspector-group">
        <summary>4. Wycena i Pakiety (Rynek PL)</summary>
        <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
          <button type="button" className="btn" disabled={busy} onClick={() => setQuote(estimateQuote(kind, brief))}>
            💰 Wyceń ({zl(estimateQuote(kind, brief).totalMin)}–{zl(estimateQuote(kind, brief).totalMax)})
          </button>
          {quote && (
            <div className="journal-card" style={{ padding: 8, fontSize: 11.5 }}>
              {quote.oneTime.map((l) => (
                <div key={l.label} style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                  <span>{l.label}</span>
                  <span className="muted">{zl(l.min)}–{zl(l.max)}</span>
                </div>
              ))}
              <button type="button" className="chip" style={{ marginTop: 6 }} onClick={() => copyWithToast(formatQuote(quote, brief), "Oferta cenowa skopiowana ✓")}>
                Kopiuj wycenę
              </button>
            </div>
          )}
          <button type="button" className="btn" disabled={busy} onClick={() => setPackages(quotePackages(kind, brief))}>
            📦 Pakiety Start / Pro / Premium
          </button>
          {packages && (
            <div style={{ display: "grid", gap: 6 }}>
              {packages.map((p) => (
                <div key={p.id} className="journal-card" style={{ padding: 8, fontSize: 11.5 }}>
                  <b>{p.name}</b> — {zl(p.price)}
                </div>
              ))}
              <button type="button" className="chip" onClick={() => copyWithToast(formatPackages(packages, brief), "Pakiety skopiowane ✓")}>
                Kopiuj pakiety
              </button>
            </div>
          )}
        </div>
      </details>
    </div>
  );

  const bottomDrawer = (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <strong>Bramka publikacji i jakości</strong>
          <span className={`ows-badge ${readiness.ready ? "is-ok" : "is-warn"}`}>
            {readiness.ready ? `GOTOWE (${readiness.score}/100)` : "ZABLOKOWANE"}
          </span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {readiness.checklist.map((item) => (
            <span key={item.id} className={`ows-badge ${item.ok ? "is-ok" : "is-danger"}`}>
              {item.ok ? "✓" : "✕"} {item.label}
            </span>
          ))}
        </div>
        {readiness.blockers.length > 0 && (
          <ul className="muted" style={{ fontSize: 11.5, margin: "6px 0 0", paddingLeft: 16 }}>
            {readiness.blockers.map((b, i) => <li key={i}>{b}</li>)}
          </ul>
        )}
      </div>

      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
          <strong>Optymalizacja AI &amp; CRO</strong>
          {croInfo && <span className="ows-badge is-accent">CRO: {croInfo.score}/100 ({croInfo.grade})</span>}
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button type="button" className="chip" disabled={!html || busy} onClick={() => void improve()}>
            ✨ Ulepsz jakość
          </button>
          {croInfo && croInfo.topFixes.length > 0 && (
            <button type="button" className="chip" disabled={!html || busy} onClick={() => void run(true, conversionFixInstruction(croInfo))}>
              🎯 Podnieś konwersję
            </button>
          )}
          {seoInfo && seoInfo.issues.length > 0 && (
            <button type="button" className="chip" disabled={!html || busy} onClick={() => void run(true, seoFixInstruction(seoInfo))}>
              🔍 Napraw SEO
            </button>
          )}
          {html && (
            <button type="button" className="chip" onClick={() => copyWithToast(clientHandoverMessage(brief.business), "Wiadomość do klienta skopiowana ✓")}>
              📨 Wiadomość przekazania
            </button>
          )}
        </div>
        <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>
          Historia edycji sesji: cofnij ({history.past.length}) · ponów ({history.future.length}) · stan {readiness.ready ? "spełnia wymogi" : "wymaga walidacji"}.
        </div>
      </div>
    </div>
  );

  return (
    <div className="sheet" onClick={onClose}>
      <div {...dialogTrap} className="panel panel-xl ows-hosted" role="dialog" aria-modal="true" aria-label="Kreator stron i sklepów" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="grabber" />
          <div className="panel-head-row">
            <h2>🌐 Kreator stron i sklepów</h2>
            <button type="button" className="panel-close" onClick={onClose} aria-label="Zamknij" title="Zamknij (Esc)">×</button>
          </div>
        </div>
        <div className="panel-body">
          <WorkspaceLayout
            moduleId="web"
            title="Kreator Stron & Sklepów IDE"
            subtitle={audit ? `Jakość ${audit.score}/100 · ${currentVp.label} · ${zoom}%` : "Środowisko projektowe 8 etapów"}
            breadcrumbs={["JARVIS", "Biznes", "Kreator Stron IDE"]}
            saveStatus={hasUnsavedChanges ? "dirty" : "saved"}
            leftLabel="Struktura i Sekcje"
            rightLabel="Inspektor"
            bottomLabel="Walidacja i SEO"
            defaultPanes={{ left: 270, right: 320, bottom: 165 }}
            toolbar={toolbarContent}
            left={leftPane}
            right={rightPane}
            bottom={bottomDrawer}
            onClose={onClose}
          >
            {/* 8-etapowy tor procesu IDE */}
            <div className="ows-step-bar" style={{ marginBottom: 10 }} role="tablist" aria-label="8 etapów tworzenia strony">
              {WEB_STUDIO_8_STEPS.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  role="tab"
                  aria-selected={ideStep === st.id}
                  className={`ows-step-pill${ideStep === st.id ? " is-active" : ""}`}
                  title={st.hint}
                  onClick={() => {
                    setIdeStep(st.id);
                    if (st.id === "responsive" && viewport === "desktop") setViewport("mobile");
                  }}
                >
                  {readiness.ready && st.id === "verify" ? <CheckCircle2 size={11} /> : null}
                  <span>{st.shortLabel}</span>
                </button>
              ))}
            </div>

            {demoFor && (
              <div className="row" style={{ borderLeft: "3px solid var(--oss-accent)", paddingLeft: 10, marginBottom: 10, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 12.5 }}>
                  🏢 <b>Demo dla:</b> {demoFor.company}
                  {demoFor.problems.length > 0 && <span className="muted"> · {demoFor.problems.length} wykrytych problemów</span>}
                </span>
                <button type="button" className="btn" style={{ width: "auto", marginTop: 0, padding: "4px 10px", fontSize: 12 }} onClick={() => setDemoFor(null)}>
                  Odepnij kontekst
                </button>
              </div>
            )}

            {(!html || ideStep === "brief") && (
              <div style={{ display: "grid", gap: 10, marginBottom: 12 }}>
                <div className="journal-card" style={{ padding: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>1. Typ witryny i system wizualny</div>
                  <div className="chips" style={{ flexWrap: "wrap", marginBottom: 8 }}>
                    {KINDS.map((k) => (
                      <button key={k.id} type="button" className={`chip ${kind === k.id ? "on" : ""}`} onClick={() => setKind(k.id)} disabled={busy}>
                        {k.label}
                      </button>
                    ))}
                  </div>
                  <div className="chips" style={{ flexWrap: "wrap" }}>
                    {STYLES.map((st) => (
                      <button key={st.id} type="button" className={`chip ${style === st.id ? "on" : ""}`} onClick={() => setStyle(st.id)} disabled={busy}>
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                <details className="ows-inspector-group" open={showBrief} onToggle={(e) => setShowBrief((e.target as HTMLDetailsElement).open)}>
                  <summary>Brief klienta (firma, cel, grupa docelowa, sekcje)</summary>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
                    <input placeholder="Firma / marka" value={brief.business || ""} onChange={(e) => setBriefField("business", e.target.value)} />
                    <input placeholder="Branża" value={brief.industry || ""} onChange={(e) => setBriefField("industry", e.target.value)} />
                    <input placeholder="Cel strony (np. pozyskać klientów)" value={brief.goal || ""} onChange={(e) => setBriefField("goal", e.target.value)} />
                    <input placeholder="Grupa docelowa" value={brief.audience || ""} onChange={(e) => setBriefField("audience", e.target.value)} />
                    <input placeholder="Kolory / branding" value={brief.colors || ""} onChange={(e) => setBriefField("colors", e.target.value)} />
                    <input placeholder="Kontakt (tel, e-mail)" value={brief.contact || ""} onChange={(e) => setBriefField("contact", e.target.value)} />
                    <input style={{ gridColumn: "1 / -1" }} placeholder="Wymagane sekcje (np. cennik, opinie, FAQ)" value={brief.sections || ""} onChange={(e) => setBriefField("sections", e.target.value)} />
                  </div>
                </details>

                <div className="journal-card" style={{ padding: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 12.5, fontWeight: 600 }}>🧠 Plan (Blueprint) i Strategia przed budową</span>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button type="button" className="chip" disabled={busy || planning || !canBuild} onClick={() => void plan()}>
                        {planning ? "⏳ Planuję…" : blueprint ? "↻ Przeplanuj" : "🧭 Zaplanuj"}
                      </button>
                      <button type="button" className="chip" disabled={busy || !canBuild} onClick={() => void analyze()}>
                        📊 Strategia AI
                      </button>
                    </div>
                  </div>
                  {blueprint && (
                    <div style={{ marginTop: 8, display: "grid", gap: 6 }}>
                      <pre style={{ whiteSpace: "pre-wrap", fontSize: 11.5, background: "var(--surface)", padding: 8, borderRadius: 6, margin: 0 }}>
                        {blueprintSummary(blueprint)}
                      </pre>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 11.5 }}>
                        <label>Ruch{" "}
                          <select value={blueprint.motionLevel} onChange={(e) => patchBlueprint({ motionLevel: e.target.value as MotionLevel })}>
                            <option value="none">brak</option><option value="subtle">subtelny</option><option value="rich">bogaty</option>
                          </select>
                        </label>
                        <label>3D{" "}
                          <select value={blueprint.threeDMode} onChange={(e) => patchBlueprint({ threeDMode: e.target.value as ThreeDMode })}>
                            <option value="off">OFF</option><option value="css">CSS 2.5D</option><option value="real">REAL</option><option value="auto">AUTO</option>
                          </select>
                        </label>
                        <label>Formularz{" "}
                          <select value={blueprint.formMode} onChange={(e) => patchBlueprint({ formMode: e.target.value as FormMode })}>
                            <option value="none">brak</option><option value="demo">demo</option><option value="connected">podłączony</option>
                          </select>
                        </label>
                      </div>
                    </div>
                  )}
                  {strategy && (
                    <textarea className="ta" style={{ minHeight: 88, marginTop: 8, fontSize: 12 }} value={strategy} onChange={(e) => setStrategy(e.target.value)} />
                  )}
                </div>

                {!html && (
                  <>
                    <div className="chips" style={{ flexWrap: "wrap" }}>
                      {ideas.map((i) => (
                        <button key={i} type="button" className="chip" onClick={() => setPrompt(i)} disabled={busy}>
                          {i.split(" — ")[0]}
                        </button>
                      ))}
                    </div>
                    <Guide title="ℹ Jak opublikować i jakie są widełki rynkowe">
                      <p>Wybierz szablon lub wpisz opis poniżej. Możesz też od razu złożyć stronę z bloków po lewej w zakładce „Sekcje”.</p>
                      {marketRanges().slice(0, 3).map((r) => (
                        <p key={r.kind}>{r.label}: {zl(r.min)}–{zl(r.max)}</p>
                      ))}
                    </Guide>
                  </>
                )}
              </div>
            )}

            {html && ideStep !== "brief" && (
              <div className="ows-canvas-stage">
                {view === "preview" ? (
                  <div
                    style={{
                      width: currentVp.widthCss,
                      maxWidth: "100%",
                      transform: zoom === 100 ? undefined : `scale(${zoom / 100})`,
                      transformOrigin: "top center",
                      transition: "width 0.15s ease",
                    }}
                  >
                    <iframe
                      title="podgląd"
                      srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src https: data: blob:; media-src data: blob:; connect-src 'none'; form-action 'none'">\n${html}`}
                      sandbox="allow-scripts"
                      style={{
                        width: "100%",
                        height: "52vh",
                        border: "1px solid var(--oss-line-strong)",
                        borderRadius: 10,
                        background: "#fff",
                      }}
                    />
                  </div>
                ) : (
                  <textarea
                    aria-label="Kod źródłowy HTML strony"
                    value={html}
                    onChange={(e) => setHtmlWithHistory(e.target.value, false)}
                    style={{
                      width: "100%",
                      height: "52vh",
                      background: "var(--bg)",
                      color: "var(--text)",
                      border: "1px solid var(--oss-line)",
                      borderRadius: 8,
                      padding: 10,
                      fontFamily: "var(--font-mono)",
                      fontSize: 12,
                    }}
                  />
                )}
              </div>
            )}

            {brokenDemo && (
              <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 8, border: "1px solid var(--oss-danger)", background: "rgba(255, 107, 107, 0.08)" }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: "var(--oss-danger)" }}>⚠ Nie udało się dokończyć strony</div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {brokenDemo.keptPrevious
                    ? "Nowa wersja była ucięta — zachowałem poprzednią dobrą stronę."
                    : "Dokument HTML był niekompletny — pobieranie i publikacja zostały zablokowane."}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                  <button type="button" className="btn" style={{ width: "auto", marginTop: 0 }} disabled={busy} onClick={() => void run(brokenDemo.editFlag)}>🔄 Ponów</button>
                  {!brokenDemo.keptPrevious && (
                    <button type="button" className="btn" style={{ width: "auto", marginTop: 0 }} disabled={busy} onClick={() => void retryRepair()}>🔧 Napraw ponownie</button>
                  )}
                  <button type="button" className="btn" style={{ width: "auto", marginTop: 0 }} onClick={() => setShowDiag((s) => !s)}>🔎 {showDiag ? "Ukryj" : "Pokaż"} diagnostykę</button>
                </div>
                {showDiag && (
                  <ul className="muted" style={{ fontSize: 11, margin: "8px 0 0", paddingLeft: 18 }}>
                    {brokenDemo.diagnostics.map((d, i) => <li key={i}>{d}</li>)}
                  </ul>
                )}
              </div>
            )}

            {/* Pasek poleceń AI zawsze pod ręką */}
            <div style={{ marginTop: 10, display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
              <textarea
                value={prompt}
                placeholder={html ? "Polecenie AI: zmień sekcję hero, dodaj cennik, popraw kolory…" : kind === "sklep" ? "Opisz sklep: produkty, koszyk, styl…" : "Opisz stronę, którą JARVIS ma zbudować…"}
                onChange={(e) => setPrompt(e.target.value)}
                className="ta"
                style={{ flex: "1 1 320px", minHeight: 54 }}
              />
              <button
                type="button"
                className="btn primary"
                style={{ width: "auto", minWidth: 160, marginTop: 0 }}
                onClick={() => void run(!!html)}
                disabled={busy || (html ? !prompt.trim() : !canBuild)}
              >
                {busy ? "Buduję…" : html ? "✏ Zastosuj zmianę" : strategy ? "✨ Zbuduj wg strategii" : kind === "sklep" ? "🛒 Zbuduj sklep" : "✨ Zbuduj stronę"}
              </button>
            </div>
            {err && <p className="muted" style={{ color: "var(--oss-danger)", marginTop: 6 }}>{err}</p>}
          </WorkspaceLayout>
        </div>
        <div className="panel-foot">
          <button type="button" className="btn" onClick={onClose}>Zamknij</button>
        </div>
      </div>
    </div>
  );
}
