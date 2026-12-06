import type { JarvisPlugin, PluginAPI } from "../PluginRegistry";
import { store, uid } from "../../lib/store";

// === Wtyczka: Checklisty Niezawodności (Atul Gawande Protocol) ===
// Gotowe, sprawdzone listy kontrolne wysokiej niezawodności (podróż, wdrożenie produkcyjne,
// start z klientem, przegląd tygodnia, reakcja na awarię, rozruch poranny), wstawiane jednym
// poleceniem prosto do Zadań JARVIS-a. S9 / ES2019 safe.

const TEMPLATES: Record<string, { title: string; items: string[] }> = {
  podroz: {
    title: "✈️ Checklista podróży / wyjazdu",
    items: [
      "Dokumenty: dowód / paszport, prawo jazdy, bilety offline i ubezpieczenie",
      "Zasilanie: ładowarka do telefonu i laptopa, powerbank (naładowany), kabel USB",
      "Zdrowie: stałe leki, plastry, środek przeciwbólowy, woda na drogę",
      "Finanse: karta fizyczna + gotówka awaryjna + powiadomienia bankowe",
      "Dom przed wyjściem: okna zamknięte, żelazko/płyta wyłączone, śmieci wyniesione, klucze",
    ],
  },
  wdrozenie: {
    title: "🚀 Checklista wdrożenia / publikacji kodu",
    items: [
      "Skan sekretów: zero kluczy API, tokenów i plików .env w commicie",
      "Jakość: lint, pełna kompilacja typów (tsc) i zestaw testów na zielono",
      "Kopia i plan odwrotu (Rollback): zapisany poprzedni działający SHA / backup bazy",
      "Kompatybilność wsteczna: migracje danych nie psują istniejących użytkowników",
      "Weryfikacja po starcie: healthcheck, logi błędów i test ścieżki krytycznej",
    ],
  },
  klient: {
    title: "🤝 Checklista otwarcia projektu z klientem",
    items: [
      "Cel i definicja sukcesu (Definition of Done) spisane i potwierdzone",
      "Zakres, wyłączenia z zakresu oraz harmonogram kamieni milowych ustalone",
      "Umowa / zamówienie podpisane + zaliczka zaksięgowana na koncie",
      "Dostępy techniczne, materiały wejściowe i osoba decyzyjna po stronie klienta",
      "Termin pierwszego krótkiego statusu wpisany w kalendarz",
    ],
  },
  tydzien: {
    title: "🧭 Przegląd Tygodnia (Weekly Review GTD)",
    items: [
      "Opróżnij głowę i skrzynki odbiorcze — zamień luźne sprawy na konkretne zadania",
      "Przejrzyj kalendarz: miniony tydzień (niedomknięte wątki) i kolejne 14 dni",
      "Sprawdź finanse, faktury i otwarte szanse sprzedażowe (follow-upy)",
      "Wybierz maksymalnie 3 najważniejsze wyniki na nadchodzący tydzień",
      "Zaplanuj czas na regenerację, ruch i bliskich zanim kalendarz się zapełni",
    ],
  },
  awaria: {
    title: "🧯 Protokół Reakcji Kryzysowej / Awarii",
    items: [
      "Krok 1 (Stabilizacja): zatrzymaj krwawienie — wycofaj ostatnią zmianę lub włącz tryb awaryjny",
      "Krok 2 (Komunikacja): poinformuj zainteresowanych krótko i uczciwie o statusie",
      "Krok 3 (Dowody): zabezpiecz logi i komunikaty błędów zanim znikną po restarcie",
      "Krok 4 (Korzeń): ustal przyczynę źródłową (5× Dlaczego) i zweryfikuj poprawkę testem",
      "Krok 5 (Odporność): dodaj automatyczny bezpiecznik, by ten sam błąd nigdy nie wrócił",
    ],
  },
  poranek: {
    title: "🌅 Poranny Rozruch Wysokiej Energii",
    items: [
      "Szklanka wody z elektrolitami zaraz po przebudzeniu (przed kawą i telefonem)",
      "5–10 minut światła dziennego i krótkiego ruchu / rozciągania",
      "Wyznaczenie JEDNEGO najważniejszego zadania dnia (zanim otworzysz komunikatory)",
      "Pierwszy 60–90 min blok głębokiej pracy bez powiadomień",
    ],
  },
};

const checklistsPlugin: JarvisPlugin = {
  id: "checklists",
  name: "Checklisty Niezawodności (Podróż, Wdrożenie, Klient, Awaria)",
  version: "1.0.0",

  register(api: PluginAPI): void {
    api.registerTool(
      "list",
      "Pokaż dostępne szablony niezawodnych list kontrolnych (podroz, wdrozenie, klient, tydzien, awaria, poranek).",
      { type: "object", properties: {}, required: [] },
      () => {
        return [
          "📋 Dostępne szablony Checklist Niezawodności:",
          ...Object.entries(TEMPLATES).map(([k, v]) => `- \`${k}\` → ${v.title} (${v.items.length} pkt)`),
          "Użyj `checklists_apply` z wybranym `template`, aby dodać punkty do Zadań.",
        ].join("\n");
      },
    );

    api.registerTool(
      "apply",
      "Wstaw gotową listę kontrolną (podroz | wdrozenie | klient | tydzien | awaria | poranek) lub własną listę kroków bezpośrednio do Zadań JARVIS-a.",
      {
        type: "object",
        properties: {
          template: {
            type: "string",
            description: "Klucz szablonu: podroz, wdrozenie, klient, tydzien, awaria lub poranek",
          },
          prefix: {
            type: "string",
            description: "Opcjonalny dopisek kontekstowy (np. 'Wyjazd Kraków' lub 'Release v2.1')",
          },
        },
        required: ["template"],
      },
      (rawInput) => {
        const inp = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
        const template = inp.template;
        const prefix = inp.prefix;
        const key = String(template || "")
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/ł/g, "l")
          .trim();
        const tpl = TEMPLATES[key];
        if (!tpl) {
          return `Nieznany szablon „${String(template ?? "")}”. Dostępne: ${Object.keys(TEMPLATES).join(", ")}.`;
        }
        const tag = prefix ? `[${String(prefix).trim().slice(0, 60)}] ` : "";
        const now = Date.now();
        const created = tpl.items.map((item, idx) => ({
          id: uid(),
          title: `${tag}${item}`,
          done: false,
          createdAt: now + idx,
        }));
        store.setData((d) => {
          d.tasks = [...created, ...(d.tasks || [])];
        });
        api.sendToast(`📋 Dodano ${created.length} pkt z: ${tpl.title}`);
        return `✅ Dodano ${created.length} zadań z listy **${tpl.title}**:\n${created.map((t, i) => `${i + 1}. ${t.title}`).join("\n")}`;
      },
    );
  },
};

export default checklistsPlugin;
