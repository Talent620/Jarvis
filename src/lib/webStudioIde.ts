/**
 * JARVIS 7.0 — Silnik IDE Kreatora Stron i Sklepów (WebStudio 2.1)
 *
 * Zapewnia 8-etapowy proces projektowy, parsowanie sekcji DOM przez parse5,
 * przestawianie/usuwanie/wstawianie sekcji, łatki Inspektora (kolory/układ/SEO/nagłówek),
 * stos Undo/Redo, presety viewportu i zoomu oraz twardą bramkę gotowości do publikacji.
 *
 * 100% ES2019 / Chrome 79 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani at().
 */
import { parse } from "parse5";
import { validateSite } from "./siteValidator";
import { auditSite } from "./webgen";
import { assessSeo } from "./seoPreview";

export type WebIdeStepId =
  | "brief"
  | "structure"
  | "content"
  | "design"
  | "responsive"
  | "seo"
  | "verify"
  | "publish";

export interface WebIdeStepDef {
  id: WebIdeStepId;
  order: number;
  label: string;
  shortLabel: string;
  hint: string;
}

export const WEB_STUDIO_8_STEPS: WebIdeStepDef[] = [
  { id: "brief", order: 1, label: "1. Brief i cel", shortLabel: "1. Brief", hint: "Typ witryny, styl, brief klienta i strategia biznesowa" },
  { id: "structure", order: 2, label: "2. Struktura", shortLabel: "2. Struktura", hint: "Kolejność sekcji DOM, układ podstron i biblioteka bloków" },
  { id: "content", order: 3, label: "3. Treść", shortLabel: "3. Treść", hint: "Nagłówki, komunikaty wartości, CTA i sekcje ofertowe" },
  { id: "design", order: 4, label: "4. Design", shortLabel: "4. Design", hint: "Kolor akcentu, tło, typografia, szerokość kontenera" },
  { id: "responsive", order: 5, label: "5. Responsywność", shortLabel: "5. RWD", hint: "Weryfikacja układu na Desktop, Tablet (768px) i Mobile (375px)" },
  { id: "seo", order: 6, label: "6. SEO i optymalizacja", shortLabel: "6. SEO", hint: "Title, meta description, canonical, OpenGraph, robots.txt, sitemap" },
  { id: "verify", order: 7, label: "7. Podgląd i weryfikacja", shortLabel: "7. Weryfikacja", hint: "Audyt jakości HTML, CRO i dostępności przed wydaniem" },
  { id: "publish", order: 8, label: "8. Eksport / Publikacja", shortLabel: "8. Publikacja", hint: "Pobranie paczki HTML i publikacja po jawnej zgodzie" },
];

export type ViewportPresetId = "desktop" | "tablet" | "mobile";

export interface ViewportPreset {
  id: ViewportPresetId;
  label: string;
  widthCss: string;
}

export const VIEWPORT_PRESETS: Record<ViewportPresetId, ViewportPreset> = {
  desktop: { id: "desktop", label: "Desktop", widthCss: "100%" },
  tablet: { id: "tablet", label: "Tablet (768px)", widthCss: "768px" },
  mobile: { id: "mobile", label: "Mobile (375px)", widthCss: "375px" },
};

export const ZOOM_LEVELS = [75, 100, 125] as const;
export type ZoomLevel = (typeof ZOOM_LEVELS)[number];

export interface WebDomSection {
  index: number;
  tag: string;
  idAttr: string;
  heading: string;
  startOffset: number;
  endOffset: number;
}

export interface HtmlSectionPreset {
  id: string;
  label: string;
  html: string;
}

export const IDE_SECTION_PRESETS: HtmlSectionPreset[] = [
  {
    id: "hero-cta",
    label: "Hero z CTA",
    html: '<section id="hero-cta" style="padding:56px 24px;text-align:center;"><h2>Rozwiązanie, które pracuje na wynik</h2><p>Konkretna propozycja wartości, szybki kontakt i przejrzysta oferta w jednym miejscu.</p><a href="#kontakt" style="display:inline-block;padding:12px 24px;border-radius:8px;font-weight:700;text-decoration:none;background:#22d3ee;color:#06121d;">Umów rozmowę</a></section>',
  },
  {
    id: "features-3col",
    label: "Korzyści (3 kolumny)",
    html: '<section id="korzysci" style="padding:44px 24px;"><h2>Dlaczego klienci wybierają ten standard</h2><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin-top:16px;"><article style="padding:16px;border:1px solid rgba(148,163,184,.25);border-radius:10px;"><h3>Szybkie wdrożenie</h3><p>Jasny harmonogram prac od briefu do publikacji.</p></article><article style="padding:16px;border:1px solid rgba(148,163,184,.25);border-radius:10px;"><h3>Mierzalne efekty</h3><p>Optymalizacja pod konwersję, szybkość i SEO.</p></article><article style="padding:16px;border:1px solid rgba(148,163,184,.25);border-radius:10px;"><h3>Pełne wsparcie</h3><p>Stały rozwój oraz dokumentacja techniczna.</p></article></div></section>',
  },
  {
    id: "pricing-tiers",
    label: "Cennik (3 pakiety)",
    html: '<section id="cennik" style="padding:44px 24px;"><h2>Pakiety współpracy</h2><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin-top:16px;"><article style="padding:18px;border:1px solid rgba(148,163,184,.25);border-radius:10px;"><h3>Start</h3><p><strong>2 400 zł</strong> · Strona wizytówka i SEO</p></article><article style="padding:18px;border:2px solid #22d3ee;border-radius:10px;"><h3>Pro (Polecany)</h3><p><strong>4 900 zł</strong> · Pełny lejek + analityka</p></article><article style="padding:18px;border:1px solid rgba(148,163,184,.25);border-radius:10px;"><h3>Enterprise</h3><p><strong>8 900 zł</strong> · Sklep / integracje API</p></article></div></section>',
  },
  {
    id: "faq-details",
    label: "FAQ rozwijane",
    html: '<section id="faq" style="padding:40px 24px;"><h2>Najczęstsze pytania</h2><details style="margin:8px 0;"><summary>Ile trwa realizacja projektu?</summary><p>Standardowe wdrożenie trwa 5–10 dni roboczych.</p></details><details style="margin:8px 0;"><summary>Czy mogę samodzielnie edytować treści?</summary><p>Tak, sekcje są modułowe i gotowe do rozbudowy.</p></details></section>',
  },
  {
    id: "contact-rodo",
    label: "Kontakt + RODO",
    html: '<section id="kontakt" style="padding:44px 24px;"><h2>Skontaktuj się z nami</h2><form style="display:grid;gap:10px;max-width:520px;"><input type="text" placeholder="Imię i firma" required /><input type="email" placeholder="Adres e-mail" required /><textarea rows="3" placeholder="Opisz krótko swój cel"></textarea><label style="font-size:12px;"><input type="checkbox" required /> Akceptuję politykę prywatności i RODO.</label><button type="submit">Wyślij zapytanie</button></form></section>',
  },
];

const SECTION_TAGS = new Set(["header", "nav", "main", "section", "article", "aside", "footer"]);

interface P5Node {
  tagName?: string;
  nodeName?: string;
  value?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: P5Node[];
  sourceCodeLocation?: { startOffset: number; endOffset: number };
}

function collectPlainText(node: P5Node): string {
  if (!node) return "";
  if (typeof node.value === "string") return node.value;
  if (!Array.isArray(node.childNodes)) return "";
  let buf = "";
  for (let i = 0; i < node.childNodes.length; i++) {
    buf += collectPlainText(node.childNodes[i]);
  }
  return buf;
}

function findHeadingText(node: P5Node): string {
  if (!node) return "";
  const tag = (node.tagName || "").toLowerCase();
  if (tag === "h1" || tag === "h2" || tag === "h3") {
    const t = collectPlainText(node).replace(/\s+/g, " ").trim();
    if (t) return t;
  }
  if (!Array.isArray(node.childNodes)) return "";
  for (let i = 0; i < node.childNodes.length; i++) {
    const found = findHeadingText(node.childNodes[i]);
    if (found) return found;
  }
  return "";
}

function attrValue(node: P5Node, name: string): string {
  if (!Array.isArray(node.attrs)) return "";
  for (let i = 0; i < node.attrs.length; i++) {
    if (node.attrs[i].name.toLowerCase() === name.toLowerCase()) {
      return node.attrs[i].value || "";
    }
  }
  return "";
}

/**
 * Wyodrębnia sekcje najwyższego poziomu wewnątrz <body> (pomijając zagnieżdżone sekcje wewnątrz już zebranej),
 * dzięki czemu przesuwanie i usuwanie bloków zachowuje spójność dokumentu HTML.
 */
export function extractHtmlSections(html: string): WebDomSection[] {
  const src = String(html || "");
  if (!src.trim()) return [];
  const doc = parse(src, { sourceCodeLocationInfo: true }) as unknown as P5Node;
  const out: WebDomSection[] = [];

  function walk(node: P5Node, insideCollected: boolean): void {
    if (!node) return;
    const tag = (node.tagName || "").toLowerCase();
    const loc = node.sourceCodeLocation;
    const isStructural = SECTION_TAGS.has(tag) && loc && typeof loc.startOffset === "number" && typeof loc.endOffset === "number";
    if (!insideCollected && isStructural && tag !== "main") {
      const heading = findHeadingText(node) || attrValue(node, "aria-label") || `<${tag}>`;
      out.push({
        index: out.length,
        tag,
        idAttr: attrValue(node, "id"),
        heading: heading.slice(0, 72),
        startOffset: loc!.startOffset,
        endOffset: loc!.endOffset,
      });
      return;
    }
    if (Array.isArray(node.childNodes)) {
      for (let i = 0; i < node.childNodes.length; i++) {
        walk(node.childNodes[i], insideCollected);
      }
    }
  }

  walk(doc, false);
  return out;
}

export function moveHtmlSection(html: string, sectionIndex: number, direction: -1 | 1): string {
  const sections = extractHtmlSections(html);
  const targetIdx = sectionIndex + direction;
  if (sectionIndex < 0 || sectionIndex >= sections.length || targetIdx < 0 || targetIdx >= sections.length) {
    return html;
  }
  const a = sections[Math.min(sectionIndex, targetIdx)];
  const b = sections[Math.max(sectionIndex, targetIdx)];
  const blockA = html.slice(a.startOffset, a.endOffset);
  const blockB = html.slice(b.startOffset, b.endOffset);
  return (
    html.slice(0, a.startOffset) +
    blockB +
    html.slice(a.endOffset, b.startOffset) +
    blockA +
    html.slice(b.endOffset)
  );
}

export function removeHtmlSection(html: string, sectionIndex: number): string {
  const sections = extractHtmlSections(html);
  if (sectionIndex < 0 || sectionIndex >= sections.length) return html;
  const s = sections[sectionIndex];
  return html.slice(0, s.startOffset) + html.slice(s.endOffset);
}

export function insertHtmlSectionPreset(html: string, presetId: string): string {
  const preset = IDE_SECTION_PRESETS.find((p) => p.id === presetId);
  if (!preset) return html;
  const src = String(html || "");
  if (!src.trim()) {
    return `<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nowa strona</title><meta name="description" content="Projekt utworzony w JARVIS WebStudio IDE"></head><body>${preset.html}</body></html>`;
  }
  const footerIdx = src.toLowerCase().lastIndexOf("<footer");
  if (footerIdx >= 0) {
    return `${src.slice(0, footerIdx)}${preset.html}\n${src.slice(footerIdx)}`;
  }
  const bodyEnd = src.toLowerCase().lastIndexOf("</body>");
  if (bodyEnd >= 0) {
    return `${src.slice(0, bodyEnd)}${preset.html}\n${src.slice(bodyEnd)}`;
  }
  return `${src}\n${preset.html}`;
}

export interface InspectorPatch {
  title?: string;
  description?: string;
  canonical?: string;
  ogTitle?: string;
  ogImage?: string;
  accentColor?: string;
  bgColor?: string;
  textColor?: string;
  fontFamily?: string;
  maxWidthPx?: string;
  sectionPaddingPx?: string;
}

function escapeAttr(val: string): string {
  return val.split("&").join("&amp;").split('"').join("&quot;").split("<").join("&lt;").split(">").join("&gt;");
}

function upsertHeadMeta(html: string, nameOrProp: "name" | "property", key: string, content: string): string {
  const safe = escapeAttr(content.trim());
  const re = new RegExp(`<meta\\s+${nameOrProp}=["']${key}["'][^>]*>`, "i");
  const tag = `<meta ${nameOrProp}="${key}" content="${safe}">`;
  if (re.test(html)) return html.replace(re, tag);
  const headEnd = html.toLowerCase().indexOf("</head>");
  if (headEnd >= 0) return `${html.slice(0, headEnd)}  ${tag}\n${html.slice(headEnd)}`;
  return `<head>\n  ${tag}\n</head>\n${html}`;
}

export function applyInspectorPatch(html: string, patch: InspectorPatch): string {
  let out = String(html || "");
  if (!out.trim()) return out;

  if (typeof patch.title === "string") {
    const safeTitle = patch.title.split("<").join("").split(">").join("").trim();
    if (/<title>[\s\S]*?<\/title>/i.test(out)) {
      out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
    } else {
      const headEnd = out.toLowerCase().indexOf("</head>");
      if (headEnd >= 0) out = `${out.slice(0, headEnd)}  <title>${safeTitle}</title>\n${out.slice(headEnd)}`;
    }
  }
  if (typeof patch.description === "string") {
    out = upsertHeadMeta(out, "name", "description", patch.description);
  }
  if (typeof patch.ogTitle === "string") {
    out = upsertHeadMeta(out, "property", "og:title", patch.ogTitle);
  }
  if (typeof patch.ogImage === "string") {
    out = upsertHeadMeta(out, "property", "og:image", patch.ogImage);
  }
  if (typeof patch.canonical === "string") {
    const safeCanon = escapeAttr(patch.canonical.trim());
    const linkTag = `<link rel="canonical" href="${safeCanon}">`;
    if (/<link\s+rel=["']canonical["'][^>]*>/i.test(out)) {
      out = out.replace(/<link\s+rel=["']canonical["'][^>]*>/i, linkTag);
    } else {
      const headEnd = out.toLowerCase().indexOf("</head>");
      if (headEnd >= 0) out = `${out.slice(0, headEnd)}  ${linkTag}\n${out.slice(headEnd)}`;
    }
  }

  const styleRules: string[] = [];
  if (patch.bgColor || patch.textColor || patch.fontFamily) {
    const parts: string[] = [];
    if (patch.bgColor) parts.push(`background-color: ${patch.bgColor} !important;`);
    if (patch.textColor) parts.push(`color: ${patch.textColor} !important;`);
    if (patch.fontFamily) parts.push(`font-family: ${patch.fontFamily} !important;`);
    styleRules.push(`body { ${parts.join(" ")} }`);
  }
  if (patch.accentColor) {
    styleRules.push(`a, button, .btn, .cta { accent-color: ${patch.accentColor}; }`);
    styleRules.push(`:root { --accent: ${patch.accentColor}; --cyan: ${patch.accentColor}; }`);
  }
  if (patch.sectionPaddingPx || patch.maxWidthPx) {
    const secParts: string[] = [];
    if (patch.sectionPaddingPx) secParts.push(`padding-top: ${patch.sectionPaddingPx}px; padding-bottom: ${patch.sectionPaddingPx}px;`);
    if (patch.maxWidthPx) secParts.push(`max-width: ${patch.maxWidthPx}px; margin-left: auto; margin-right: auto;`);
    styleRules.push(`main, section { ${secParts.join(" ")} }`);
  }

  if (styleRules.length > 0) {
    const block = `<style id="jarvis-ide-overrides">\n${styleRules.join("\n")}\n</style>`;
    if (/<style id="jarvis-ide-overrides">[\s\S]*?<\/style>/i.test(out)) {
      out = out.replace(/<style id="jarvis-ide-overrides">[\s\S]*?<\/style>/i, block);
    } else {
      const headEnd = out.toLowerCase().indexOf("</head>");
      if (headEnd >= 0) out = `${out.slice(0, headEnd)}${block}\n${out.slice(headEnd)}`;
      else out = `${block}\n${out}`;
    }
  }

  return out;
}

export function updateSectionHeading(html: string, sectionIndex: number, newHeading: string): string {
  const sections = extractHtmlSections(html);
  if (sectionIndex < 0 || sectionIndex >= sections.length) return html;
  const s = sections[sectionIndex];
  const slice = html.slice(s.startOffset, s.endOffset);
  const safe = newHeading.split("<").join("&lt;").split(">").join("&gt;").trim();
  if (!safe) return html;
  const replaced = slice.replace(/<(h[1-3])([^>]*)>[\s\S]*?<\/\1>/i, `<$1$2>${safe}</$1>`);
  return html.slice(0, s.startOffset) + replaced + html.slice(s.endOffset);
}

export interface HtmlHistoryStack {
  past: string[];
  present: string;
  future: string[];
  max: number;
}

export function createHistoryStack(initial = "", max = 20): HtmlHistoryStack {
  return { past: [], present: initial, future: [], max };
}

export function pushHistory(stack: HtmlHistoryStack, nextHtml: string): HtmlHistoryStack {
  if (nextHtml === stack.present) return stack;
  const nextPast = stack.present ? [...stack.past, stack.present].slice(-stack.max) : stack.past.slice();
  return { ...stack, past: nextPast, present: nextHtml, future: [] };
}

export function undoHistory(stack: HtmlHistoryStack): HtmlHistoryStack {
  if (stack.past.length === 0) return stack;
  const prev = stack.past[stack.past.length - 1];
  return {
    ...stack,
    past: stack.past.slice(0, stack.past.length - 1),
    present: prev,
    future: [stack.present, ...stack.future].slice(0, stack.max),
  };
}

export function redoHistory(stack: HtmlHistoryStack): HtmlHistoryStack {
  if (stack.future.length === 0) return stack;
  const next = stack.future[0];
  return {
    ...stack,
    past: [...stack.past, stack.present].slice(-stack.max),
    present: next,
    future: stack.future.slice(1),
  };
}

export interface PublishReadinessReport {
  ready: boolean;
  score: number;
  blockers: string[];
  warnings: string[];
  checklist: { id: string; label: string; ok: boolean }[];
}

export function evaluateWebPublishReadiness(html: string): PublishReadinessReport {
  const src = String(html || "").trim();
  if (!src) {
    return {
      ready: false,
      score: 0,
      blockers: ["Brak wygenerowanego kodu HTML strony."],
      warnings: [],
      checklist: [
        { id: "html", label: "Dokument HTML wygenerowany", ok: false },
        { id: "structure", label: "Domknięta struktura bez ucięć", ok: false },
        { id: "title", label: "Tag <title> (SEO)", ok: false },
        { id: "meta", label: "Meta description", ok: false },
        { id: "sections", label: "Co najmniej 1 sekcja semantyczna", ok: false },
      ],
    };
  }

  const val = validateSite(src);
  const aud = auditSite(src);
  const seo = assessSeo(src);
  const sections = extractHtmlSections(src);

  const hasTitle = Boolean(seo.meta.title && seo.meta.title.trim().length >= 4);
  const hasDesc = Boolean(seo.meta.description && seo.meta.description.trim().length >= 12);
  const hasSections = sections.length >= 1;

  const blockers: string[] = [];
  if (!val.safeToDownload) {
    for (let i = 0; i < val.issues.length; i++) {
      if (val.issues[i].severity === "critical") blockers.push(val.issues[i].message);
    }
  }
  if (!hasTitle) blockers.push("Brak poprawnego tagu <title> w sekcji <head>.");
  if (!hasDesc) blockers.push("Brak opisu <meta name=\"description\"> (min. 12 znaków).");
  if (!hasSections) blockers.push("Brak semantycznej sekcji układu (<header>, <section>, <footer>).");

  const warnings = [
    ...val.issues.filter((i) => i.severity === "warning").map((i) => i.message),
    ...seo.issues,
  ];

  const checklist = [
    { id: "html", label: "Dokument HTML obecny", ok: true },
    { id: "structure", label: "Walidacja krytyczna HTML/CSP", ok: val.safeToDownload },
    { id: "title", label: "Tag <title> ustawiony", ok: hasTitle },
    { id: "meta", label: "Opis meta description ustawiony", ok: hasDesc },
    { id: "sections", label: `Sekcje semantyczne (${sections.length})`, ok: hasSections },
  ];

  return {
    ready: blockers.length === 0,
    score: aud.score,
    blockers,
    warnings,
    checklist,
  };
}
