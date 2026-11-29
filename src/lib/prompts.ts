// === Biblioteka promptów / szybkie startery (jak ChatGPT/LibreChat) ===
// Gotowe, kompletne polecenia do jednego tknięcia z ⌘K — od razu ruszają z robotą.
export interface Preset { id: string; title: string; icon: string; kw: string; text: string }

export const PRESETS: Preset[] = [
  { id: "p_brief", title: "Odprawa dnia — co dziś najważniejsze?", icon: "🌅", kw: "odprawa dzien plan priorytet poranek",
    text: "Zrób mi krótką odprawę dnia: co dziś najważniejsze, co zaległe, na czym się skupić. Zwięźle, po polsku." },
  { id: "p_tasks", title: "Uporządkuj moje zadania", icon: "✅", kw: "zadania kolejnosc priorytet gtd uporzadkuj",
    text: "Spójrz na moje zadania i zaproponuj najlepszą kolejność na dziś z krótkim uzasadnieniem." },
  { id: "p_earn", title: "3 sposoby, żebym dziś zarobił", icon: "💡", kw: "zarobek pieniadze pomysl dochod biznes",
    text: "Zaproponuj 3 konkretne, wykonalne dziś sposoby, żebym zarobił — dopasowane do tego, co o mnie wiesz." },
  { id: "p_mail", title: "Napisz profesjonalnego maila", icon: "📧", kw: "mail email pismo oferta napisz",
    text: "Pomóż mi napisać profesjonalnego maila. Najpierw dopytaj o adresata, cel i ton, potem przygotuj treść." },
  { id: "p_learn", title: "Naucz mnie czegoś w 10 minut", icon: "🧠", kw: "nauka ucz wiedza mikro lekcja",
    text: "Zaproponuj jedną wartościową rzecz do nauczenia się dziś w 10 minut i przeprowadź mnie przez nią krok po kroku." },
  { id: "p_research", title: "Research tematu ze źródłami", icon: "🔎", kw: "research badanie zrodla szukaj analiza",
    text: "Zrób dokładny research tematu, który podam, i podaj wnioski ze źródłami [1][2]. Zacznij od dopytania o temat." },
  { id: "p_social", title: "Pomysł na post na social media", icon: "📱", kw: "social media post content marketing tresc",
    text: "Zaproponuj angażujący post na social media o mojej branży, z hakiem na początku i wezwaniem do działania." },
  { id: "p_doctor", title: "Zdiagnozuj i napraw błąd (Doktor Błędów)", icon: "🩺", kw: "blad error naprawa diagnoza log stack trace problem",
    text: "Przeskanuj zdrowie JARVIS-a oraz ostatnie błędy narzędziem system_health_repair, a jeśli podam Ci zaraz komunikat błędu lub log — wskaż dokładną przyczynę i natychmiastowe rozwiązanie krok po kroku." },
  { id: "p_decide", title: "Rozstrzygnij trudną decyzję (Macierz + EV + Pre-Mortem)", icon: "⚖", kw: "decyzja wybor dylemat macierz ryzyko strategia",
    text: "Pomóż mi podjąć trudną decyzję jak Architekt Decyzji: dopytaj krótko o opcje i cel, policz Macierz Decyzji i Wartość Oczekiwaną (decision_matrix), wykonaj Pre-Mortem i daj jednoznaczną rekomendację." },
  { id: "p_negotiate", title: "Przygotuj mnie do negocjacji (BATNA + Skrypt)", icon: "🤝", kw: "negocjacje podwyzka cena rabat rozmowa batna voss",
    text: "Przygotuj dla mnie Playbook Negocjacyjny (negotiation_playbook): dopytaj o mój cel kwotowy, próg odejścia i sytuację, a potem wylicz kotwicę, drabinę ustępstw i gotowy skrypt rozmowy." },
  { id: "p_contract", title: "Prześwietl umowę lub ofertę pod kątem pułapek", icon: "📄", kw: "umowa kontrakt klauzule prawo oferta ryzyko kary",
    text: "Prześwietl tekst umowy lub oferty, który zaraz wkleję, narzędziem text_intelligence (contract_audit): wypunktuj wszystkie pułapki i podaj bezpieczne brzmienie poprawek." },
  { id: "p_feynman", title: "Wyjaśnij po mistrzowsku metodą Feynmana", icon: "🎓", kw: "feynman wyjasnij wytlumacz zrozumienie nauka analogia",
    text: "Wyjaśnij mi wybrany temat metodą Feynmana (feynman_tutor): w 1 prostym zdaniu, przez życiową analogię i głęboki mechanizm bez żargonu. Najpierw zapytaj, jaki temat bierzemy na warsztat." },
  { id: "p_bio", title: "Ułóż plan szczytowej energii na dziś (Biorytm 90/20)", icon: "🧬", kw: "energia biorytm kawa sen skupienie woda produktywnosc",
    text: "Wylicz mój plan energii na dziś narzędziem biorhythm_pulse (fale głębokiej pracy 90/20, limit ostatniej kawy, nawodnienie i szybki reset napięcia)." },
];
