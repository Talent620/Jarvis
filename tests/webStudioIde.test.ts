import { describe, expect, it } from "vitest";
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
} from "../src/lib/webStudioIde";
import { invokeAction } from "../src/lib/capabilityGateway";
import { WEB_STEPS } from "../src/lib/webStudioFlow";

const SAMPLE_HTML = `<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="utf-8">
  <title>Kawa Speciality Warszawa — Sklep Rzemieślniczy</title>
  <meta name="description" content="Świeżo palona kawa ziarnista z dostawą w 24h dla biur i kawiarni.">
</head>
<body>
  <header id="top"><h1>Palarnia Kawy</h1></header>
  <section id="oferta"><h2>Nasza oferta ziaren</h2><p>Arabica 100%</p></section>
  <section id="cennik"><h2>Cennik i abonament</h2><p>Od 89 zł</p></section>
  <footer id="stopka"><p>© Palarnia</p></footer>
</body>
</html>`;

describe("WebStudio 2.1 IDE — silnik projektowy i bramka publikacji", () => {
  it("1. utrzymuje kompatybilność wsteczną 4 kroków WEB_STEPS oraz udostępnia 8 kroków IDE", () => {
    expect(WEB_STEPS).toHaveLength(4);
    expect(WEB_STUDIO_8_STEPS).toHaveLength(8);
    expect(WEB_STUDIO_8_STEPS[0].id).toBe("brief");
    expect(WEB_STUDIO_8_STEPS[7].id).toBe("publish");
  });

  it("2. definiuje presety viewportu Desktop/Tablet/Mobile i zoomy 75/100/125", () => {
    expect(VIEWPORT_PRESETS.desktop.widthCss).toBe("100%");
    expect(VIEWPORT_PRESETS.tablet.widthCss).toBe("768px");
    expect(VIEWPORT_PRESETS.mobile.widthCss).toBe("375px");
    expect(Array.from(ZOOM_LEVELS)).toEqual([75, 100, 125]);
  });

  it("3. parsuje sekcje DOM z nagłówkami i identyfikatorami", () => {
    const secs = extractHtmlSections(SAMPLE_HTML);
    expect(secs.map((s) => s.idAttr)).toEqual(["top", "oferta", "cennik", "stopka"]);
    expect(secs[1].heading).toBe("Nasza oferta ziaren");
  });

  it("4. przesuwa sekcję w dół i w górę bez utraty struktury HTML", () => {
    const movedDown = moveHtmlSection(SAMPLE_HTML, 1, 1);
    const secsDown = extractHtmlSections(movedDown);
    expect(secsDown.map((s) => s.idAttr)).toEqual(["top", "cennik", "oferta", "stopka"]);

    const movedBack = moveHtmlSection(movedDown, 2, -1);
    const secsBack = extractHtmlSections(movedBack);
    expect(secsBack.map((s) => s.idAttr)).toEqual(["top", "oferta", "cennik", "stopka"]);
  });

  it("5. ignoruje wyjście poza zakres podczas przesuwania skrajnej sekcji", () => {
    expect(moveHtmlSection(SAMPLE_HTML, 0, -1)).toBe(SAMPLE_HTML);
    expect(moveHtmlSection(SAMPLE_HTML, 3, 1)).toBe(SAMPLE_HTML);
  });

  it("6. usuwa wybraną sekcję z DOM", () => {
    const removed = removeHtmlSection(SAMPLE_HTML, 2);
    const secs = extractHtmlSections(removed);
    expect(secs.map((s) => s.idAttr)).toEqual(["top", "oferta", "stopka"]);
  });

  it("7. wstawia gotową sekcję przed stopką lub tworzy bazowy dokument", () => {
    const withFaq = insertHtmlSectionPreset(SAMPLE_HTML, "faq-details");
    const secs = extractHtmlSections(withFaq);
    expect(secs[secs.length - 1].idAttr).toBe("stopka");
    expect(secs.some((s) => s.idAttr === "faq")).toBe(true);

    const fresh = insertHtmlSectionPreset("", IDE_SECTION_PRESETS[0].id);
    expect(fresh).toContain("<!DOCTYPE html>");
    expect(fresh).toContain("hero-cta");
  });

  it("8. aktualizuje nagłówek zaznaczonej sekcji i escapuje tagi HTML", () => {
    const next = updateSectionHeading(SAMPLE_HTML, 1, "Nowa <Kawa> Premium");
    const secs = extractHtmlSections(next);
    expect(secs[1].heading).toContain("Nowa");
    expect(next).not.toContain("<Kawa>");
  });

  it("9. nakłada łatki Inspektora na SEO (<title>, description, canonical, og:image) i style CSS", () => {
    const patched = applyInspectorPatch(SAMPLE_HTML, {
      title: "Palarnia Kawy Pro",
      description: "Najlepsza kawa dla biznesu i gastronomii w całej Polsce.",
      canonical: "https://palarnia.pl",
      ogImage: "https://palarnia.pl/og.jpg",
      accentColor: "#ff9900",
      bgColor: "#111827",
      maxWidthPx: "1140",
    });
    expect(patched).toContain("<title>Palarnia Kawy Pro</title>");
    expect(patched).toContain('rel="canonical" href="https://palarnia.pl"');
    expect(patched).toContain('property="og:image" content="https://palarnia.pl/og.jpg"');
    expect(patched).toContain("jarvis-ide-overrides");
    expect(patched).toContain("#ff9900");
  });

  it("10. utrzymuje stos Undo / Redo i obcina przyszłość po nowej edycji", () => {
    let st = createHistoryStack("<h1>V1</h1>", 5);
    st = pushHistory(st, "<h1>V2</h1>");
    st = pushHistory(st, "<h1>V3</h1>");
    expect(st.present).toBe("<h1>V3</h1>");

    st = undoHistory(st);
    expect(st.present).toBe("<h1>V2</h1>");
    st = redoHistory(st);
    expect(st.present).toBe("<h1>V3</h1>");

    st = undoHistory(st);
    st = pushHistory(st, "<h1>V2b</h1>");
    expect(st.future).toEqual([]);
    expect(st.present).toBe("<h1>V2b</h1>");
  });

  it("11. blokuje gotowość do publikacji dla pustej strony", () => {
    const rep = evaluateWebPublishReadiness("");
    expect(rep.ready).toBe(false);
    expect(rep.blockers.length).toBeGreaterThan(0);
  });

  it("12. blokuje gotowość do publikacji bez tagu <title> lub meta description", () => {
    const noSeo = "<!DOCTYPE html><html><head></head><body><section><h1>Tytuł</h1></section></body></html>";
    const rep = evaluateWebPublishReadiness(noSeo);
    expect(rep.ready).toBe(false);
    expect(rep.blockers.some((b) => b.includes("title"))).toBe(true);
    expect(rep.blockers.some((b) => b.includes("description"))).toBe(true);
  });

  it("13. odblokowuje publikację dopiero gdy walidacja krytyczna, SEO i sekcje są spełnione", () => {
    const rep = evaluateWebPublishReadiness(SAMPLE_HTML);
    expect(rep.ready).toBe(true);
    expect(rep.blockers).toEqual([]);
    expect(rep.checklist.every((c) => c.ok)).toBe(true);
  });

  it("14. rejestruje akcję web.publishSiteOs w Capability Gateway z wymogiem jawnej zgody", async () => {
    const blocked = await invokeAction("web.publishSiteOs", { id: "p1", name: "Test", ready: true }, { origin: "chat" });
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe("APPROVAL_REQUIRED");

    const approved = await invokeAction(
      "web.publishSiteOs",
      { id: "p1", name: "Test", ready: true },
      { origin: "ui", approved: true },
    );
    expect(approved.ok).toBe(true);
    expect(approved.status).toBe("EXECUTED");
  });
});
