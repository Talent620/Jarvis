// „Wszczepiona" wiedza ekspercka — destylowane modele mentalne i heurystyki.
// Dobierane do pytania lokalnie (bez API, za darmo) i wstrzykiwane do promptu,
// dzięki czemu JARVIS rozumuje z eksperckim rusztowaniem niezależnie od modelu.
import { WORLD_CLASS_KNOWLEDGE } from "./knowledgePacks/worldClassKnowledge";
import { FORGE_AUTONOMOUS_ENGINEERING_KNOWLEDGE } from "./knowledgePacks/forgeAutonomousEngineeringKnowledge";

export interface Insight {
  title: string;
  tags: string; // słowa-klucze (PL) do dopasowania
  body: string;
}

export const KNOWLEDGE: Insight[] = [
  { title: "Wartość oczekiwana", tags: "decyzja decyzje ryzyko wybór wybierać szansa prawdopodobieństwo zysk strata inwestycja zakład hazard", body: "Oceniaj decyzje przez (prawdopodobieństwo × skutek), nie przez sam wynik. Dobra decyzja przy złym losie wciąż jest dobra. Maksymalizuj oczekiwaną wartość, nie unikaj każdego ryzyka." },
  { title: "Drzwi jedno- i dwukierunkowe", tags: "decyzja decyzje odwracalne nieodwracalne ryzyko szybko wolno wybór zmiana", body: "Decyzje odwracalne podejmuj szybko (można wrócić). Nieodwracalne — wolno i ostrożnie. Większość wyborów jest odwracalna; nie paraliżuj się nimi." },
  { title: "Koszt utopiony", tags: "decyzja pieniądze czas rezygnacja porzucić kontynuować szkoda strata zainwestowałem", body: "To, co już wydane (czas, pieniądze, wysiłek), nie wraca i nie powinno wpływać na decyzję. Liczy się tylko przyszła wartość. Nie kontynuuj złej drogi tylko dlatego, że już tyle włożyłeś." },
  { title: "Pierwsze zasady", tags: "myślenie problem innowacja kreatywność rozwiązanie od podstaw fundamenty założenia", body: "Rozłóż problem na podstawowe prawdy, których jesteś pewien, i buduj od nich — zamiast kopiować to, jak robią inni. Tak powstają nieoczywiste rozwiązania." },
  { title: "Inwersja", tags: "myślenie problem cel unikać porażka błąd plan strategia odwrotnie", body: "Zamiast pytać, jak osiągnąć cel, spytaj raczej: co gwarantuje porażkę — i tego unikaj. Odwracanie problemu często ujawnia rozwiązanie." },
  { title: "Teoria ograniczeń (wąskie gardło)", tags: "produktywność proces wydajność optymalizacja problem usprawnienie firma projekt przepustowość", body: "System jest tak szybki, jak jego najwęższe miejsce. Popraw wąskie gardło, a nie losowe elementy — usprawnianie reszty nic nie da, dopóki ono blokuje." },
  { title: "Zasada Pareto 80/20", tags: "produktywność priorytety czas efektywność skup ważne klienci przychód wysiłek", body: "Zwykle ~80% efektów pochodzi z ~20% przyczyn. Znajdź te kluczowe 20% (zadań, klientów, nawyków) i skup na nich energię; resztę odetnij lub odłóż." },
  { title: "Aktualizacja bayesowska", tags: "myślenie prawdopodobieństwo opinia zmiana zdania dowody fakty przekonania pewność", body: "Zaczynaj od bazowej częstości (jak często to prawda ogólnie), potem aktualizuj w miarę dowodów. Silne twierdzenie wymaga silnych dowodów. Zmieniaj zdanie proporcjonalnie do nowych faktów." },
  { title: "Brzytwa Ockhama i Hanlona", tags: "myślenie wyjaśnienie przyczyna prostota intencje ludzie podejrzenie spisek błąd", body: "Najprostsze wyjaśnienie pasujące do faktów jest zwykle trafne. I nie przypisuj złej woli temu, co wystarczająco tłumaczy zwykły błąd lub niedopatrzenie." },
  { title: "Premortem", tags: "plan projekt ryzyko porażka przygotowanie strategia decyzja zabezpieczenie", body: "Zanim ruszysz, wyobraź sobie, że projekt spektakularnie padł — i wypisz dlaczego. Te przyczyny zaadresuj z góry. Wyłapuje ryzyka, które optymizm ukrywa." },
  { title: "Margines bezpieczeństwa", tags: "ryzyko plan finanse inżynieria bufor rezerwa zapas niepewność błąd", body: "Planuj z zapasem — czasu, pieniędzy, wytrzymałości. Świat jest bardziej niepewny, niż się wydaje. Bufor zamienia katastrofę w niedogodność." },
  { title: "Antykruchość", tags: "ryzyko stres rozwój system odporność zmienność chaos uczenie wzrost", body: "Dąż do rzeczy, które zyskują na zmienności i stresie, zamiast tylko je przetrwać. Małe, częste, odwracalne błędy budują siłę; unikaj ryzyk, które mogą zrujnować całkowicie." },
  { title: "Procent składany", tags: "pieniądze finanse inwestycja oszczędności czas nawyk rozwój nauka długoterminowo", body: "Małe, powtarzalne przyrosty kumulują się wykładniczo w czasie — w pieniądzach, wiedzy i nawykach. Zacznij wcześnie, bądź konsekwentny, daj czasowi działać." },
  { title: "Fundusz awaryjny i dywersyfikacja", tags: "pieniądze finanse oszczędności bezpieczeństwo ryzyko inwestycje budżet poduszka", body: "Trzymaj 3–6 miesięcy wydatków w gotówce na nieprzewidziane. Nie stawiaj wszystkiego na jedną kartę — rozkładaj ryzyko. Płynność daje spokój i opcje." },
  { title: "Koszt alternatywny", tags: "decyzja czas pieniądze wybór priorytety rezygnacja okazja", body: "Każde tak to nie dla wszystkiego innego, co mógłbyś zrobić z tym czasem/pieniędzmi. Oceniaj opcje względem najlepszej odrzuconej alternatywy, nie względem zera." },
  { title: "Macierz Eisenhowera", tags: "produktywność priorytety czas pilne ważne zadania organizacja planowanie", body: "Dziel zadania na pilne/ważne. Ważne-niepilne (rozwój, zdrowie, relacje) rób zanim staną się kryzysem. Pilne-nieważne deleguj; resztę odetnij." },
  { title: "Głęboka praca i wsadowość", tags: "produktywność skupienie koncentracja praca efektywność rozproszenie multitasking", body: "Najwartościowsza praca wymaga długich bloków bez przerwań. Grupuj podobne drobne zadania (maile, telefony) w jeden blok. Przełączanie kontekstu kosztuje więcej, niż się wydaje." },
  { title: "Reguła 2 minut i Parkinsona", tags: "produktywność nawyk prokrastynacja zadania czas deadline odkładanie start", body: "Jeśli coś zajmuje <2 min — zrób od razu. Praca rozszerza się na dostępny czas, więc wyznaczaj krótsze, konkretne terminy, by wymusić tempo." },
  { title: "Technika Feynmana", tags: "nauka uczenie rozumienie wiedza wyjaśnianie pamięć studia zrozumienie", body: "Wyjaśnij temat prostym językiem, jakbyś uczył dziecko. Miejsca, gdzie się zacinasz, to luki w Twoim rozumieniu — wróć do nich. Prostota = prawdziwe zrozumienie." },
  { title: "Powtórki rozłożone i przeplatanie", tags: "nauka uczenie pamięć zapamiętywanie egzamin nauka trening ćwiczenie", body: "Powtarzaj materiał w rosnących odstępach (dziś, za 2 dni, za tydzień) i mieszaj tematy zamiast wkuwać blokami. Trudniejsze w trakcie, ale dużo trwalsze." },
  { title: "Świadoma praktyka", tags: "nauka umiejętność trening rozwój talent doskonalenie sport muzyka ćwiczenie", body: "Postęp daje praktyka na granicy możliwości, z natychmiastowym feedbackiem i poprawą konkretnych słabości — nie samo powtarzanie tego, co już umiesz." },
  { title: "BATNA w negocjacjach", tags: "negocjacje rozmowa umowa biznes cena sprzedaż kupno warunki praca pensja", body: "Twoja siła to najlepsza alternatywa, jeśli nie dogadasz się tutaj. Im lepsza i lepiej znana Tobie BATNA, tym pewniej negocjujesz. Nigdy nie negocjuj bez planu B." },
  { title: "Pytania kalibrowane i aktywne słuchanie", tags: "negocjacje komunikacja rozmowa konflikt empatia sprzedaż wpływ relacje", body: "Pytania jak? i co? angażują drugą stronę do rozwiązywania problemu i ujawniają informacje. Powtórz własnymi słowami to, co usłyszałeś — buduje zaufanie i wyłapuje nieporozumienia." },
  { title: "Kotwiczenie", tags: "negocjacje cena psychologia decyzja pieniądze wpływ pierwszy liczba oferta", body: "Pierwsza podana liczba zniekształca cały zakres rozmowy. Świadomie ustawiaj kotwicę (rozsądnie ambitną) i bądź czujny, gdy ktoś kotwiczy Ciebie." },
  { title: "Błędy poznawcze", tags: "psychologia myślenie decyzja błąd uprzedzenie obiektywizm pułapka racjonalność", body: "Uważaj na: potwierdzenia (szukasz tego, co pasuje), dostępności (przeceniasz to, co łatwo przychodzi na myśl), zakotwiczenia i nadmierną pewność. Świadomość to pierwszy krok do korekty." },
  { title: "Pętla nawyku", tags: "nawyk zmiana rozwój dyscyplina motywacja zdrowie cel rutyna uzależnienie", body: "Nawyk = wyzwalacz → rutyna → nagroda. By zmienić, zostaw wyzwalacz i nagrodę, podmień rutynę. Projektuj środowisko tak, by dobre wybory były łatwe, a złe trudne." },
  { title: "Myślenie systemowe i pętle sprzężeń", tags: "system myślenie przyczyna skutek złożoność organizacja proces zależności równowaga", body: "Skutek rzadko ma jedną przyczynę — szukaj pętli sprzężeń zwrotnych i opóźnień. Punktowa naprawa często przesuwa problem gdzie indziej. Patrz na strukturę, nie tylko na zdarzenia." },
  { title: "Mapa to nie terytorium", tags: "myślenie model rzeczywistość pewność opinia teoria praktyka uproszczenie", body: "Każdy model to uproszczenie rzeczywistości — przydatny, ale niepełny. Nie myl swojej mapy z terenem; gdy rzeczywistość przeczy modelowi, wygrywa rzeczywistość." },
  { title: "Skutki drugiego rzędu", tags: "decyzja konsekwencje przyszłość plan strategia myślenie efekt skutki długoterminowo", body: "Pytaj: i co dalej? — co najmniej dwa razy. Wiele decyzji wygląda dobrze w pierwszym rzędzie, a szkodzi w drugim (np. szybkie ulgi, które tworzą większy problem)." },
  { title: "MVP i szybkie pętle", tags: "biznes produkt projekt start firma pomysł test rynek iteracja klient", body: "Zbuduj najmniejszą wersję, która daje realny feedback, i ucz się szybko z prawdziwych użytkowników. Tempo uczenia bije perfekcję w izolacji." },
  { title: "Ekonomia jednostkowa i product-market fit", tags: "biznes firma startup przychód koszt zysk produkt rynek klient skalowanie", body: "Zanim skalujesz, upewnij się, że jeden klient/transakcja zarabia więcej, niż kosztuje, i że ludzie naprawdę chcą produktu (mocno go używają/polecają). Skalowanie strat tylko je powiększa." },
  { title: "Podstawy zdrowia i energii", tags: "zdrowie sen energia stres dieta ruch samopoczucie kondycja koncentracja", body: "Sen (7–9 h), regularny ruch, białko i warzywa, światło dzienne i nawodnienie dają największy zwrot z energii i jasności umysłu. Fundamenty przed suplementami i trikami." },
  { title: "Płot Chestertona", tags: "refaktor kod zmiana usuwanie przepisanie system tradycja reguła architektura", body: "Nigdy nie burz płotu ani nie usuwaj starego kodu/procesu, dopóki nie zrozumiesz dokładnie, po co go tam postawiono. Inaczej przywrócisz problem, przed którym chronił." },
  { title: "Prawo Goodharta", tags: "metryki kpi cele pomiar wskaźnik manipulacja firma zarządzanie wynik", body: "Gdy miara staje się celem samym w sobie, przestaje być dobrą miarą — ludzie optymalizują wskaźnik kosztem realnej jakości. Łącz metrykę ilościową z metryką jakościową (kontrwagą)." },
  { title: "Efekt Lindy'ego", tags: "trwałość technologia książki narzędzia wybór przyszłość sprawdzony czas", body: "Dla rzeczy niepsujących się (idei, technologii, nawyków, książek) oczekiwana dalsza żywotność rośnie wraz z ich dotychczasowym wiekiem. To, co przetrwało dekady, zwykle przetrwa kolejne." },
  { title: "Via Negativa (siła odejmowania)", tags: "prostota zdrowie produktywność błędy eliminacja spokój mniej", body: "Często znacznie szybciej poprawisz wynik, usuwając to, co szkodzi (złe nawyki, zbędne funkcje, toksyczne zobowiązania, dług), niż dokładając nowe elementy." },
  { title: "Strategia Sztangi (Barbell)", tags: "inwestycje ryzyko strategia kariera bezpieczeństwo asymetria portfel", body: "Zamiast nijakiego średniego ryzyka połącz skrajne bezpieczeństwo (85–90% w pewnych fundamentach) z małymi zakładami o ogromnym potencjale wzrostu (10–15%). Ograniczasz stratę, nie ograniczając sufitu." },
  { title: "Zakłady asymetryczne", tags: "okazja biznes decyzja eksperyment zysk ryzyko szansa", body: "Szukaj sytuacji, w których maksymalna strata jest mała i znana z góry (np. kilka godzin lub mała kwota), a potencjalna wygrana jest wielokrotna. Wystarczy jedna trafiona próba na kilka." },
  { title: "Minimalizacja żalu (test 80-latka)", tags: "życie kariera odwaga decyzja zmiana marzenia dylemat sens", body: "Wyobraź sobie siebie w wieku 80 lat patrzącego wstecz: czego będziesz bardziej żałować — porażki po próbie czy tego, że w ogóle nie spróbowałeś? Eliminuje lęk przed chwilową oceną." },
  { title: "Problem XY", tags: "diagnoza pomoc technologia pytanie błąd rozwiązanie cel programowanie", body: "Ludzie często pytają o swoje nieudane obejście Y zamiast o prawdziwy problem X. Zawsze sprawdź, jaki nadrzędny cel ma zostać osiągnięty — często istnieje 10× prostsza droga." },
  { title: "Prawo Galla", tags: "architektura system projektowanie złożoność mvp kod budowa start", body: "Każdy działający złożony system wyewoluował z prostego systemu, który działał. Złożony system projektowany od zera nigdy nie ruszy — zacznij od działającego rdzenia i rozwijaj go krokami." },
  { title: "Prawo Brooksa", tags: "zespół projekt opóźnienie programiści zarządzanie termin ludzie", body: "Dodawanie ludzi do spóźnionego projektu jeszcze bardziej go opóźnia przez narzut komunikacji i wdrożenia. Zamiast dosypywać osób na ostatnią chwilę — przytnij zakres do krytycznego rdzenia." },
  { title: "Prawo Conwaya", tags: "architektura organizacja zespół komunikacja moduły firma oprogramowanie", body: "Kształt systemu odzwierciedla strukturę komunikacji zespołu, który go tworzy. Jeśli chcesz czystych, niezależnych modułów — nadaj jasne, niezależne granice odpowiedzialności." },
  { title: "Prawo Hofstadtera", tags: "czas planowanie termin estymacja harmonogram opóźnienie bufor", body: "Wszystko zajmuje więcej czasu, niż myślisz — nawet gdy bierzesz poprawkę na Prawo Hofstadtera. Do optymistycznych wycen czasowych zawsze dokładaj mnożnik ×1.5–2.0 na nieznane przeszkody." },
  { title: "Kryterium Kelly'ego i unikanie ruiny", tags: "kapitał stawka bankructwo giełda hazard ryzyko zarządzanie pieniędzmi", body: "Nawet przy dodatniej wartości oczekiwanej postawienie zbyt dużej części kapitału prowadzi do ruiny przy czarnej serii. Nigdy nie ryzykuj kwoty, której utrata wyklucza Cię z dalszej gry." },
  { title: "Ergodyczność", tags: "ryzyko statystyka przeżycie inwestycje średnia prawdopodobieństwo", body: "Średni wynik 100 osób w jednym roku to nie to samo, co wynik 1 osoby przez 100 lat — jeśli po drodze jest choć 1% szansy na całkowite wyzerowanie, w długim terminie przegrasz na pewno." },
  { title: "Błąd przeżywalności (Survivorship Bias)", tags: "sukces analiza dane startup wzorce statystyka porażka", body: "Widzimy tylko zwycięzców, a milczące cmentarzysko identycznie działających przegranych znika z pola widzenia. Zawsze pytaj: ilu robiło dokładnie to samo i poniosło porażkę?" },
  { title: "Stoicka Dychotomia Kontroli", tags: "spokój stres emocje stoicyzm wpływ los odporność psychika", body: "Podziel każdą sytuację na dwie kolumny: rzeczy zależne od Ciebie (Twoje decyzje, wysiłek, reakcja) oraz niezależne (pogoda, przeszłość, cudze opinie). Całą energię skieruj wyłącznie w pierwszą." },
  { title: "Dźwignia (Leverage: Kod, Media, Kapitał, Ludzie)", tags: "skala bogactwo biznes produktywność automatyzacja czas wolność", body: "Dochód i wpływ nie rosną liniowo z liczbą przepracowanych godzin, lecz z dźwigni. Kod i media pracują dla Ciebie 24/7 przy zerowym koszcie powielenia kolejnej sztuki." },
  { title: "Koło kompetencji", tags: "wiedza przewaga specjalizacja decyzje inwestycje granice pokora", body: "Nie liczy się to, jak duże jest Twoje koło kompetencji, lecz jak dokładnie znasz jego granicę. Wewnątrz działaj odważnie; poza nim pytaj ekspertów, testuj za grosze lub odpuść." },
  { title: "Working Backwards (od końca)", tags: "produkt projekt cel wizja planowanie klient specyfikacja", body: "Zacznij od napisania końcowego komunikatu sukcesu oczami zachwyconego odbiorcy, a dopiero potem cofaj się krok po kroku do dzisiejszych zadań technicznych. Chroni przed budowaniem rzeczy zbędnych." },
  { title: "5× Dlaczego (Analiza Przyczyn Źródłowych)", tags: "awaria błąd problem diagnoza naprawa przyczyna inżynieria", body: "Gdy coś zawodzi, zapytaj „dlaczego?” pięć razy z rzędu, aż dotrzesz od powierzchownego objawu do wady procesu lub architektury. Napraw korzeń, by błąd nie wrócił za tydzień." },
  { title: "Koszt przełączania kontekstu", tags: "uwaga skupienie powiadomienia praca mózg zmęczenie wielozadaniowość", body: "Każde oderwanie wzroku na 30 sekund zostawia „osad uwagi” na kolejne 15–20 minut. Wyłącz powiadomienia w blokach pracy głębokiej, a wiadomości sprawdzaj 2–3 razy dziennie." },
  { title: "Kalibracja pewności", tags: "prognoza ocena prawda szacowanie decyzja trafność", body: "Zamiast mówić „na pewno” lub „może”, podawaj przedziały ufności (np. 70% lub 90%) i zapisuj swoje przewidywania. Konfrontacja prognoz z wynikami najszybciej wyostrza osąd." },
  { title: "Strefa możliwego porozumienia (ZOPA)", tags: "negocjacje cena kontrakt kompromis sprzedaż kupno", body: "Transakcja istnieje tylko tam, gdzie maksymalna cena kupującego przewyższa minimalną cenę sprzedającego. Szukaj elementów tanich dla Ciebie, a bardzo cennych dla drugiej strony (termin, gwarancja, zakres)." },
  { title: "Prawo Little'a (ograniczanie WIP)", tags: "przepływ kanban zadania kolejka tempo dowożenie zespół", body: "Czas ukończenia zadania rośnie proporcjonalnie do liczby rzeczy rozgrzebanych naraz (Work In Progress). Przestań zaczynać — zacznij kończyć: 1–2 aktywne priorytety radykalnie przyspieszają wynik." },
  { title: "Idempotentność i bezpieczne ponawianie", tags: "api backend płatności kod niezawodność sieć duplikaty", body: "Projektuj operacje tak, by dwukrotne wywołanie tego samego żądania (np. przy zerwaniu sieci) dawało ten sam bezpieczny stan co jednokrotne, bez podwójnego obciążenia czy duplikatów." },
  { title: "Graceful Degradation (łagodna degradacja)", tags: "odporność awaria fallback offline system niezawodność", body: "Gdy zewnętrzna usługa pada, system nie może się rozbić — powinien płynnie przejść w tryb awaryjny o mniejszym zakresie (np. lokalna baza, zapasowy dostawca, jasny komunikat z obejściem)." },
  { title: "Defense in Depth (obrona w głąb)", tags: "bezpieczeństwo cyberbezpieczeństwo ochrona hasła uprawnienia", body: "Nigdy nie opieraj bezpieczeństwa na jednej barierze. Łącz walidację wejścia, zasadę najmniejszych uprawnień, szyfrowanie w spoczynku, limity i niezależną bramkę zgody dla działań krytycznych." },
  { title: "Rytm ultradobowy 90/20", tags: "energia biologia praca odpoczynek mózg regeneracja dzień", body: "Ludzki mózg pracuje naturalnie w 90-minutowych falach pełnej ostrości, po których potrzebuje 15–20 minut prawdziwego rozluźnienia (spacer, oddech, woda — bez ekranu), by wejść na kolejny szczyt." },
  { title: "Paradoks Simpsona", tags: "statystyka dane analiza średnia wnioski trend pułapka", body: "Trend widoczny w zsumowanych danych może całkowicie odwrócić kierunek po rozbiciu na podgrupy. Zanim wyciągniesz wniosek ze średniej ogólnej, sprawdź kluczowe segmenty osobno." },
  { title: "Reguła 1% dziennie (37× w rok)", tags: "rozwój cierpliwość postęp trening mistrzostwo codzienność", body: "Poprawa o zaledwie 1% dziennie daje po roku wzrost 1.01^365 ≈ 37.8×, a regres o 1% spycha niemal do zera. Wygrywa nuda codziennej, nieprzerwanej systematyki, nie jednorazowe zrywy." },
  { title: "Zasada najmniejszego zaskoczenia", tags: "ux interfejs projektowanie api kod ergonomia prostota", body: "Funkcja, przycisk i interfejs powinny zachowywać się dokładnie tak, jak użytkownik intuicyjnie oczekuje przy pierwszym kontakcie. Zaskoczenie w narzędziu to błąd projektu." },
  { title: "Reguła Peak-End", tags: "doświadczenie klient pamięć relacje obsługa prezentacja", body: "Ludzie oceniają całe doświadczenie głównie po jego najmocniejszym momencie (szczycie) oraz po samym zakończeniu. Zadbaj o niezapomniany moment kulminacyjny i perfekcyjne domknięcie." },
  { title: "Dług techniczny jako świadomy kredyt", tags: "kod szybki start refaktor utrzymanie jakość", body: "Szybki skrót w kodzie jest jak kredyt: ma sens tylko wtedy, gdy kupuje szybką walidację i masz plan spłaty. Niespłacany odsetkami paraliżuje każdą kolejną zmianę." },
  { title: "Rozdzielenie eksploracji od eksploatacji", tags: "strategia innowacja czas decyzja wybór optymalizacja", body: "Na początku (gdy mało wiesz) eksploruj szeroko i tanio wiele opcji. Gdy znajdziesz wyraźnego zwycięzcę — przełącz się w tryb głębokiej eksploatacji i skalowania." },
];

export const EXTENDED_KNOWLEDGE: Insight[] = [
  { title: "Entropia i koszt porządku", tags: "fizyka system chaos porządek utrzymanie dyscyplina organizacja", body: "Każdy układ pozostawiony bez dopływu energii zmierza do chaosu. Uporządkowane życie, czysty kod i relacje wymagają stałego, choć niewielkiego nakładu konserwacji." },
  { title: "Teoria gier i równowaga Nasha", tags: "strategia gry konkurencja współpraca rynek decyzja ludzie", body: "Przewiduj ruchy innych graczy nie z perspektywy swoich życzeń, lecz ich własnych bodźców. Najlepszy wynik często wymaga zmiany reguł gry, nie cięższej walki." },
  { title: "Dylemat więźnia i „Wet za wet”", tags: "współpraca zaufanie negocjacje relacje gra strategia", body: "W powtarzalnych relacjach wygrywa strategia: bądź życzliwy na starcie, odpowiadaj proporcjonalnie na zdradę, wybaczaj natychmiast po przeprosinach i bądź przewidywalny." },
  { title: "Paradoks Jevonsa", tags: "efektywność technologia zużycie ekonomia optymalizacja czas", body: "Zwiększenie wydajności zasobu często zwiększa jego całkowite zużycie zamiast je zmniejszać, bo staje się tańszy (np. szybszy AI → więcej zadań zamiast wolnego czasu, jeśli brak limitów)." },
  { title: "Złożoność obliczeniowa i skalowanie", tags: "algorytm szybkość architektura pętla dane skala wydajność", body: "Rozwiązanie O(n^2) wydaje się natychmiastowe dla 10 elementów i staje w ogniu dla 100 000. Szukaj wąskich gardeł skalowania zanim dane urosną dziesięciokrotnie." },
  { title: "Efekt Dunninga-Krugera", tags: "wiedza nauka pewność siebie psychologia błąd ekspert pokora", body: "Początkujący często przeceniają swoją pewność siebie („Szczyt Głupoty”), bo nie wiedzą jeszcze, czego nie wiedzą. Prawdziwy mistrz zna granice własnej niewiedzy i kalibruje sądy." },
  { title: "Efekt Pigmaliona (samospełniająca przepowiednia)", tags: "psychologia przywództwo relacje ludzie oczekiwania potencjał", body: "Wysokie, autentyczne oczekiwania wobec ludzi (lub samego siebie) podświadomie zmieniają zachowanie i realnie podnoszą wyniki — a etykiety „nie da się” obniżają je automatycznie." },
  { title: "Teoria Autodeterminacji (SDT: Autonomia, Kompetencje, Relacje)", tags: "motywacja psychologia praca zespół satysfakcja cel", body: "Trwała motywacja wewnętrzna stoi na trzech filarach: poczuciu wyboru (autonomia), zauważalnym wzroście mistrzostwa (kompetencje) i sensownej więzi z ludźmi (relacje)." },
  { title: "Stan Flow (Przepływ Csikszentmihalyi'ego)", tags: "skupienie flow pasja praca cel wyzwanie nuda stres", body: "Przepływ pojawia się dokładnie tam, gdzie wyzwanie jest o ~4–10% powyżej aktualnych umiejętności, cel jest jasny, a informacja zwrotna natychmiastowa — ani nuda, ani panika." },
  { title: "Porozumienie bez Przemocy (NVC: Fakty-Uczucia-Potrzeby-Prośba)", tags: "komunikacja konflikt rozmowa relacje emocje porozumienie", body: "Oddziel suchą obserwację faktu od oceny, nazwij swoje uczucie i niezaspokojoną potrzebę, a na końcu sformułuj konkretną, wykonalną prośbę zamiast żądania czy zarzutu." },
  { title: "Efekt Zeigarnik (otwarte pętle w pamięci)", tags: "pamięć prokrastynacja stres zadania skupienie zamknięcie", body: "Niedokończone zadania pochłaniają pamięć roboczą mózgu i generują tło lękowe, dopóki nie zapiszesz konkretnego planu kolejnego kroku albo nie zamkniesz pętli." },
  { title: "Technika improwizacji „Tak, i…”", tags: "rozmowa kreatywność burza mózgów dialog relacje humor", body: "Zamiast gasić pomysł odruchowym „nie, ale…”, przyjmij intencję rozmówcy i dobuduj krok dalej („tak, a jakby…”). Tworzy płynność i odblokowuje twórcze rozwiązania." },
  { title: "Łuk narracji (Hak → Napięcie → Wgląd → Puenta)", tags: "storytelling prezentacja rozmowa komunikacja ciekawość", body: "Najciekawsza rozmowa nie zaczyna się od suchej definicji, lecz od kontrastu lub intrygującego pytania, prowadzi przez konkretny przykład i domyka zapadającą w pamięć puentą." },
  { title: "Sokratyczne pytania pogłębiające", tags: "rozmowa ciekawość filozofia myślenie nauka pomoc", body: "Jedno celne pytanie („Co musiałoby być prawdą, żeby to zadziałało?” lub „Co dokładnie Cię w tym blokuje?”) jest warte więcej niż 10 akapitów nieproszonej rady." },
  { title: "Uwaga w transformerach i koszt kontekstu (Lost in the Middle)", tags: "ai llm prompt kontekst model pamięć jakość", body: "Modele językowe najlepiej widzą początek i koniec promptu, a gubią szczegóły zakopane w środku długiej ściany tekstu. Zwięzły, trafny kontekst zawsze bije śmietnik informacyjny." },
  { title: "Architektura Refleks + Kora (Fast Brain / Deep Brain)", tags: "ai jarvis szybkość głos model routing latencja", body: "Rozmowa głosowa potrzebuje szybkiego Refleksu (<0.5 s) do natychmiastowej reakcji i prozodii, podczas gdy Kora (72B / Pro / Grok) wchodzi tylko przy złożonym rozumowaniu, kodzie i analizie." },
  { title: "Zasada najmniejszych uprawnień i RiskGuard", tags: "bezpieczeństwo prywatność android uprawnienia hasła zgoda", body: "Asystent może robić od ręki odwracalne działania (notatki, odczyt, głośność), a przed nieodwracalnymi skutkami (płatności, hasła, usuwanie) musi mieć twardą barierę i jawną zgodę." },
  { title: "Samowiedza o możliwościach JARVIS-a", tags: "jarvis możliwości co potrafisz funkcje pomoc ustawienia grok modal colab dysk android", body: "JARVIS łączy lokalny Refleks i szybkie Gemini Live Audio z potężnym Modal 72B, Google Colab GPU, Grokiem (xAI), pełnym sterowaniem Androidem (odczyt/wysyłka SMS, dzwonienie, głośność, wyszukiwanie, praca w tle), bazą wiedzy na Dysku Google oraz zmianą własnych ustawień głosem z natychmiastowym cofnięciem." },
  { title: "Świadomy odpoczynek i plastyczność mózgu", tags: "nauka mózg sen regeneracja przerwa pamięć", body: "Mózg nie utrwala nowej wiedzy w chwili wkuwania, lecz podczas krótkich mikro-pauz bez bodźców oraz głębokiego snu. 10-minutowy spacer po intensywnej sesji podwaja retencję." },
  { title: "Prawo Sturgeona i selekcja sygnału", tags: "informacja newsy szum focus jakość czytanie", body: "Większość bieżących wiadomości to krótkotrwały szum; trwałą przewagę daje czytanie i zbieranie sprawdzonych zasad, z których wynika wiele pojedynczych zjawisk." },
  { title: "Szacowanie Fermiego (rząd wielkości w 60 sekund)", tags: "szacowanie liczby fizyka biznes rynek matematyka logika", body: "Zamiast zgadywać w ciemno, rozbij nieznaną wielkość na iloczyn 3–5 przybliżonych czynników (np. liczba klientów × częstotliwość × średni koszyk) — rząd wielkości wyjdzie zaskakująco celnie." },
  { title: "Kotwiczenie i kontr-kotwica w negocjacjach", tags: "negocjacje cena sprzedaż wycena umowa rozmowa", body: "Pierwsza wiarygodnie uzasadniona liczba na stole przesuwa cały zakres rozmowy. Jeśli nie masz przewagi informacyjnej, rozbrój cudzą kotwicę zakresem opartym o wartość lub alternatywę (BATNA)." },
  { title: "Diagnostyka sprzętu i elektroniki: dziel i izoluj", tags: "elektronika naprawa miernik usterka sprzęt lutowanie zwarcie", body: "W układzie elektronicznym nie wymieniaj części na ślepo: najpierw obejrzyj wizualnie, zmierz napięcia na szynach zasilania, podziel tor na połowę (źródło vs odbiornik) i izoluj usterkę jednym pomiarem naraz." },
  { title: "Kreatywna matryca SCAMPER", tags: "kreatywność pomysł innowacja burza mózgów usprawnienie", body: "Gdy utkniesz z pomysłem, przepuść obiekt przez 7 soczewek: Zastąp, Połącz, Zaadaptuj, Zmodyfikuj, Użyj inaczej, Wyeliminuj, Odwróć — szczególnie „Wyeliminuj” i „Odwróć” dają przełomy." },
  { title: "Płynność czasu reakcji i pętla OODA (Observe–Orient–Decide–Act)", tags: "szybkość kryzys akcja decyzja strategia przewaga", body: "Wygrywa nie najsilniejszy, lecz ten, kto szybciej zamyka pętlę obserwacji, orientacji, decyzji i weryfikacji skutku. Krótszy cykl z korektą na bieżąco bije długi, sztywny plan." },
  { title: "Triaż kryzysowy: krwotok przed perfekcją", tags: "awaria kryzys incydent priorytet stres ratunek", body: "W ostrej awarii najpierw zatrzymaj skutki (rollback, wyłączenie, zabezpieczenie danych), potem przywróć minimum działania, a dopiero na chłodno szukaj głębokiej przyczyny (postmortem)." },
  { title: "Higiena ewaluacji AI (złoty zbiór zamiast wrażenia)", tags: "ai evals testy prompt jakość regreja model", body: "Zmiana promptu lub modelu bez stałego zestawu 10–20 trudnych przypadków testowych to wróżenie z fusów. Mierz dokładność, czas pierwszej odpowiedzi i format wyjścia po każdej korekcie." },
  { title: "Rytm dobowy i światło dzienne", tags: "sen zdrowie energia poranek kawa rutyna", body: "10 minut naturalnego światła na zewnątrz rano ustawia zegar kortyzolowo-melatoninowy na całą dobę, a przesunięcie pierwszej kawy o ~60–90 minut redukuje popołudniowy zjazd energii." },
  { title: "Przewaga rozmówcy: ciekawość i lustro (efekt etykietowania)", tags: "rozmowa słuchanie psychologia charyzma relacje dialog", body: "Zamiast myśleć o swojej następnej błyskotliwej kwestii, nazwij emocję lub sedno rozmówcy („Brzmi, jakby najbardziej zależało Ci na…”) i powtórz 2–3 kluczowe słowa pytająco — ludzie otwierają się błyskawicznie." },
  { title: "Pasywny vs aktywny bufor finansowy (runway)", tags: "finanse gotówka firma budżet poduszka bezpieczeństwo", body: "Mierz bezpieczeństwo liczbą miesięcy spokojnego przetrwania bez nowego przychodu (runway = gotówka ÷ stałe koszty miesięczne), nie wysokością pojedynczej wypłaty." },
  { title: "Red Teaming (kontrolowany atak na własny plan)", tags: "bezpieczeństwo krytyka plan ryzyko strategia weryfikacja", body: "Zanim wdrożysz ważny pomysł lub kod, spędź 10 minut w roli bezlitosnego przeciwnika próbującego go złamać, obejść lub doprowadzić do bankructwa — każda wykryta luka przed startem jest darmowa." },
  { title: "Stalowa teza (Steelman zamiast Chochoła)", tags: "dyskusja argumenty logika szacunek debatowanie", body: "Zanim skrytykujesz cudzy pomysł, sformułuj jego najmocniejszą, najbardziej życzliwą wersję, pod którą druga strona mogłaby się podpisać. Dopiero pokonanie stalowej tezy posuwa prawdę naprzód." },
  { title: "Empatia taktyczna (etykietowanie obaw drugiej strony)", tags: "negocjacje psychologia perswazja rozmowa konflikt sprzedaż", body: "Zanim zaczniesz przekonywać, nazwij głośno obawę rozmówcy („Wygląda na to, że najbardziej obawiasz się o…”). Obniża opór szybciej niż jakiekolwiek logiczne argumenty." },
  { title: "Zasada wzajemności i niedostępności (Cialdini)", tags: "perswazja sprzedaż marketing relacje wpływ ludzie", body: "Ludzie chętniej odpowiadają pozytywnie na prawdziwą wartość daną z góry bez haczyków oraz bardziej cenią rzeczy uczciwie ograniczone w czasie lub liczbie — bez fałszywej presji." },
  { title: "Dysonans poznawczy i racjonalizacja po fakcie", tags: "psychologia decyzja błąd zachowanie zmiana przekonania", body: "Gdy działanie koliduje z obrazem samego siebie, mózg częściej nagina fakty do decyzji niż decyzję do faktów. Obserwuj własne wymówki jak sygnał ostrzegawczy." },
  { title: "Podstawowy błąd atrybucji", tags: "psychologia zespół konflikt ocena ludzie empatia", body: "Cudze potknięcia tłumaczymy złym charakterem, a własne — trudnymi warunkami zewnętrznymi. Odwróć ten odruch w zespole: szukaj najpierw wady procesu lub braku informacji." },
  { title: "Gra o status i ton w rozmowie", tags: "charyzma rozmowa pewność siebie status relacje głos", body: "Wysoki, spokojny status w głosie oznacza wolniejsze tempo, brak nerwowego tłumaczenia się i zdolność do przyjęcia ciszy. Kto goni za aprobatą, ten traci siłę argumentu." },
  { title: "Efekt IKEA i współtworzenie rozwiązania", tags: "produkt zespół sprzedaż motywacja zgoda klient", body: "Ludzie dużo mocniej bronią i cenią rozwiązania, przy których choćby 10% dołożyli od siebie. Daj rozmówcy współdecydować o kształcie planu zamiast wręczać gotowy dyktat." },
  { title: "Pułapka eskalacji sporu i wyjście z godnością", tags: "konflikt negocjacje spór relacje ego komunikacja", body: "Gdy druga strona jest przyciśnięta do ściany, walczy o honor zamiast o rozsądek. Zostaw zawsze honorową ścieżkę wycofania się, a zamkniesz porozumienie szybciej." },
  { title: "Pauza 3 sekund w trudnych pytaniach", tags: "rozmowa negocjacje cisza charyzma słuchanie odpowiedź", body: "Po podaniu ceny albo ważnym pytaniu zamilknij na 3 sekundy zamiast zagadywać niezręczną ciszę. Druga strona niemal zawsze dopowiada wtedy to, na czym naprawdę jej zależy." },
  { title: "Strategia sztangi (85% twarde bezpieczeństwo / 15% asymetria)", tags: "strategia inwestycje kariera ryzyko sztanga finanse biznes", body: "Zamiast nijakiego „średniego ryzyka”, trzymaj ~85% zasobów w bardzo bezpiecznej podstawie, a ~15% w tanich zakładach o ogromnym potencjale wzrostu (kod, projekt, relacje)." },
  { title: "Efekt Lindy'ego (trwałość idei w czasie)", tags: "czas technologia wybór książki jakość trwałość trendy", body: "Dla rzeczy niepsujących się biologicznie (książki, narzędzia, zasady) każdy przeżyty rok podwaja szanse przetrwania kolejnych lat. Stawiaj na fundamenty starsze niż mody tego sezonu." },
  { title: "Ekonomia jednostkowa: LTV do CAC i marża kontrybucyjna", tags: "biznes sprzedaż przychód zysk marketing klient koszty", body: "Skaluj biznes dopiero wtedy, gdy wartość klienta w czasie (LTV) przekracza koszt jego zdobycia (CAC) co najmniej 3× i zwraca się w kilka miesięcy — inaczej wzrost spala gotówkę." },
  { title: "Siła cenowa (Pricing Power) ponad cięciem kosztów", tags: "cena sprzedaż marża biznes wartość wycena zysk", body: "Podniesienie marży o 10% przez lepsze pozycjonowanie i wartość daje zazwyczaj wielokrotnie większy zysk netto niż mozolne cięcie wydatków o 10%." },
  { title: "Efekt sieciowy Metcalfe'a i bariera przejścia", tags: "produkt sieć rynek wzrost platforma przewaga", body: "Wartość sieci rośnie szybciej niż liczba użytkowników, gdy uczestnicy tworzą wartość dla siebie nawzajem — jednak bez jakości rdzenia sama wielkość nie utrzyma użytkowników." },
  { title: "Dźwignia dystrybucji nad samym produktem", tags: "dystrybucja sprzedaż rynek produkt klienci uwaga", body: "Średni produkt z genialnym kanałem dotarcia do klientów często wygrywa z genialnym produktem bez dystrybucji. Równolegle do budowania funkcji buduj drogę do odbiorcy." },
  { title: "Prawo Greshama w jakości pracy i komunikacji", tags: "jakość zespół standard kultura praca szum", body: "Tolerowana bylejakość wypiera wysoką jakość, bo obniża poprzeczkę odniesienia dla wszystkich. Pilnuj małych standardów w kodzie i słowie, zanim staną się normą." },
  { title: "Czas zwrotu kapitału i płynność (Payback Period)", tags: "finanse inwestycje gotówka ryzyko obrót czas", body: "Niski czas zwrotu gotówki ważniejszy bywa niż wysoki procent na papierze — szybko odzyskany kapitał możesz obrócić wielokrotnie w tym samym roku." },
  { title: "Entropia informacyjna Shannona i sygnał do szumu", tags: "informacja komunikacja dane przekaz zwięzłość fizyka", body: "Słowa niosą informację tylko wtedy, gdy zmniejszają niepewność odbiorcy. Wykreśl wypełniacze i banały, a każde zdanie zyska gęstość energii." },
  { title: "Dopamina bazowa a pułapka tanich pików", tags: "motywacja biologia nawyk skupienie telefon energia mózg", body: "Gwałtowne skoki dopaminy (scrollowanie, ciągłe nowości) obniżają poziom bazowy na godziny po bodźcu, zabijając chęć do trudnej pracy. Wysiłek przed nagrodą chroni napęd." },
  { title: "Westchnienie fizjologiczne (reset nerwu błędnego)", tags: "stres oddech spokój biologia ciało panika reset", body: "Dwa szybkie wdechy nosem jeden po drugim i długi, powolny wydech ustami otwierają pęcherzyki płucne i najszybciej fizjologicznie obniżają tętno w trakcie stresu." },
  { title: "Strefa 2 i VO2 max jako silnik długowieczności", tags: "zdrowie kondycja energia sport serce mózg tlen", body: "Dwie do trzech sesji tygodniowo spokojnego wysiłku w Strefie 2 (możesz mówić zdaniami) budują gęstość mitochondriów i bazową energię na cały dzień pracy." },
  { title: "Obciążenie poznawcze Swellera (reguła 4±1 porcji)", tags: "nauka pamięć tłumaczenie prezentacja złożoność", body: "Pamięć robocza człowieka mieści równocześnie około 4 nowe elementy. Dziel złożone tłumaczenia na krótkie porcje z wyraźną strukturą, zamiast zasypywać detalami naraz." },
  { title: "Mózg bayesowski i błąd predykcji", tags: "uczenie nawyki mózg neurobiologia uwaga błąd", body: "Mózg nie zapisuje biernie rzeczywistości — porównuje własne przewidywania z tym, co zaszło. Uczysz się najszybciej dokładnie w chwili zaskoczenia, gdy korygujesz błąd." },
  { title: "Prawo Amdahla (limit równoległego przyspieszenia)", tags: "wydajność kod optymalizacja procesor równoległość wąskie gardło", body: "Całkowite przyspieszenie systemu ogranicza jego część szeregowa, której nie da się zrównoleglić. Optymalizuj sekcję zajmującą najwięcej czasu rzeczywistego." },
  { title: "Odsprzęganie zasilania i kondensator 100 nF przy VCC", tags: "elektronika pcb stm32 esp32 zasilanie kondensator szum", body: "Ceramiczne 100 nF jak najbliżej każdej pary VCC/GND układu cyfrowego dostarczają impuls prądu w nanosekundach i eliminują tajemnicze resety mikrokontrolera." },
  { title: "Pętla masy, powrót prądu i EMI na PCB", tags: "elektronika masa pcb zakłócenia sygnał oscyloskop", body: "Prąd wysokiej częstotliwości wraca najniższą indukcyjnością bezpośrednio pod ścieżką sygnału, nie najkrótszą linią prostą. Ciągła płaszczyzna GND bije rozcięte wyspy." },
  { title: "Twierdzenie CAP (Spójność, Dostępność, Podział sieci)", tags: "system rozproszony sieć baza danych offline chmura", body: "Gdy łącze się rwie, system musi wybrać: albo odpowie z lokalnym stanem i scali zmiany później (dostępność), albo zablokuje operację do czasu synchronizacji (spójność)." },
  { title: "Percentyle p95 i p99 zamiast zwodniczej średniej", tags: "latencja szybkość wydajność głos audio monitoring", body: "Średnia latencja 300 ms ukrywa 10% odpowiedzi trwających 6 sekund, które psują rozmowę. Mierz p95 i najgorszy ogon, bo to one budują wrażenie płynności." },
  { title: "Prawo Hyruma (ukryte kontrakty w API)", tags: "api kod kompatybilność interfejs zmiany regresja", body: "Przy wystarczającej liczbie wywołań każda obserwowalna cecha działania (kolejność, opóźnienie, format błędu) staje się kontraktem, na którym ktoś polega — nie psuj jej bez wersji." },
  { title: "Lokalność pamięci i koszt prefillu w GPU", tags: "gpu vram llm szybkość pamięć cache kontekst", body: "Większość opóźnień małych i średnich modeli wynika z transferu wag w pamięci VRAM i długości promptu (prefill). Krótki, konkretny prompt daje niższy TTFT niż większa karta z bałaganem." },
  { title: "Rękojmia sprzedawcy vs gwarancja producenta (PL)", tags: "zakupy prawo reklamacja konsument zwrot wada sklep", body: "Gwarancja jest dobrowolna i pisana warunkami producenta, a rękojmia wynika z ustawy i obciąża sprzedawcę przez 2 lata — często daje mocniejsze prawo zwrotu lub wymiany." },
  { title: "Ślad pisemny i podsumowanie po rozmowie", tags: "komunikacja ustalenia umowa pamięć odpowiedzialność zespół", body: "Jedno krótkie 3-zdaniowe podsumowanie ustaleń wysłane tuż po ważnej rozmowie („Ustaliliśmy X do dnia Y, po mojej stronie Z”) usuwa 90% nieporozumień po tygodniu." },
  { title: "Zasada mechanizmu zamiast etykiety", tags: "zrozumienie wiedza rozmowa wyjaśnienie feynman nauka", body: "Znajomość samej nazwy zjawiska to nie wiedza — jeśli potrafisz wyjaśnić w prostych słowach DLACZEGO i JAK coś działa krok po kroku, dopiero wtedy naprawdę to rozumiesz." },
  { title: "Dobór MOSFET i straty przewodzenia Rds(on)", tags: "elektronika mosfet pwm grzanie radiator prąd rezystancja", body: "Moc strat przewodzenia rośnie z kwadratem prądu (P = I² × Rds(on) × Wypełnienie). Przy 10 A tranzystor o Rds(on) 4 mΩ oddaje tylko 0,4 W (chłodny bez radiatora), a 50 mΩ aż 5 W!" },
  { title: "Dioda Schottky'ego vs zwykła krzemowa", tags: "elektronika dioda przetwornica spadek napięcia prostownik flyback", body: "Dioda Schottky'ego ma spadek przewodzenia ok. 0,3–0,45 V zamiast 0,7–1,0 V w krzemowej i przełącza bez czasu odzyskiwania wstecznego — stąd mniejsze straty w przetwornicach PWM i DC-DC." },
  { title: "Przetwornice Buck vs LDO (sprawność energetyczna)", tags: "elektronika zasilanie napięcie akumulator 5v 12v grzanie stabilizator", body: "Stabilizator liniowy LDO zamienia różnicę napięć w ciepło (z 12 V na 3,3 V oddaje ponad 72% mocy w powietrze!), natomiast przetwornica impulsowa Buck utrzymuje 88–95% sprawności." },
  { title: "Ogniwa Li-Ion 18650 i rola balansera BMS", tags: "bateria ogniwo liion ladowanie napiecie bms bezpieczenstwo", body: "Ogniwa litowo-jonowe nigdy nie powinny spadać poniżej 2,8–3,0 V ani przekraczać 4,20 V na celę. W pakietach wieloseryjnych (3S/4S) BMS wyrównuje napięcia cel i odcina prąd przy zwarciu." },
  { title: "Pomiar tętnień zasilacza oscyloskopem (AC coupling)", tags: "oscyloskop pomiar zasilacz szum napiecie diagnostyka", body: "Przełącz kanał na sprzężenie AC, ogranicz pasmo do 20 MHz i użyj krótkiej sprężynki masy zamiast długiego krokodylka — dopiero wtedy zobaczysz realne tętnienia mV zamiast szumu pętli masy." },
  { title: "Twierdzenie Nyquista-Shannona przy próbkowaniu", tags: "sygnal audio przetwornik adc czestotliwosc probkowanie", body: "Aby wiernie odtworzyć sygnał bez aliasingu (fałszywych tonów), częstotliwość próbkowania musi przekraczać dwukrotność najwyższej częstotliwości składowej, najlepiej 5–10× przy sygnale prostokątnym." },
  { title: "Dobór rezystora ograniczającego prąd diody LED", tags: "elektronika led rezystor napiecie prad ohm", body: "Od napięcia zasilania odejmij spadek przewodzenia LED (ok. 2 V czerwona, 3 V biała/niebieska) i podziel przez docelowy prąd (np. 10–15 mA): R = (Uzas - Uled) / I." },
  { title: "Mostek H i czas martwy (dead-time) przy sterowaniu silnikiem", tags: "silnik dc pwm mostek h zwarce sterownik", body: "Zmieniając kierunek obrotów w mostku H, zawsze wprowadź mikrosekundową przerwę (dead-time) między wyłączeniem górnego a włączeniem dolnego tranzystora, aby uniknąć chwilowego zwarcia szyny zasilania." },
  { title: "Bezpieczeństwo termiczne radiatora (RθJA i RθJC)", tags: "elektronika temperatura radiator chlodzenie tranzystor moc", body: "Przyrost temperatury krzemu to iloczyn mocy traconej i sumy oporów cieplnych (złącze-obudowa + podkładka + radiator-otoczenie). Pasta lub podkładka silikonowa potrafi obniżyć temperaturę o 25°C." },
  { title: "Pamięć zRAM i swappiness na Linuxie z 8 GB RAM", tags: "linux ubuntu ram optymalizacja wydajnosc swap", body: "Na komputerach z 8 GB RAM kompresja stron w zRAM (algorytm zstd) i lekkie vm.swappiness zapobiegają dławieniu systemu podczas kompilacji i pracy z przeglądarką bez zużywania nośnika USB/SSD." },
  { title: "PipeWire i profil Jabra dla czystego głosu w Linuxie", tags: "linux pipewire audio mikrofon sluchawki jabra bluetooth", body: "W PipeWire oddziel profil HFP/mSBC (kiedy używasz mikrofonu w słuchawce bezprzewodowej) od A2DP (wysoka jakość muzyki), a tłumienie echa AEC ustaw na dedykowanym źródle przed wejściem STT." },
  { title: "System plików na nośniku USB 3.0 — redukcja zapisów (noatime)", tags: "linux usb dysk wydajnosc io plik bufor", body: "Montowanie z opcją noatime/relatime i kierowanie ciężkich plików tymczasowych do pamięci RAM (/tmp na tmpfs lub mniejsze równoległe bufory) oszczędza komórki flash i utrzymuje płynny interfejs." },
  { title: "Higiena sieciowa SSH, klucze Ed25519 i tunelowanie", tags: "ssh serwer oracle bezpieczenstwo siec linux klucz", body: "Klucze Ed25519 z wyłączonym logowaniem hasłem, regułami UFW i bezpiecznym tunelem lub Tailnetem eliminują 99% automatycznych skanów botów na port 22." },
  { title: "Architektura RAG: najpierw dobry chunking i hybryda", tags: "ai rag wyszukiwanie dokumenty wektory bm25", body: "Sama wyszukiwarka wektorowa myli dokładne kody błędów i nazwy produktów — połączenie BM25 (słowa kluczowe) z embeddingami oraz zachowaniem nagłówków sekcji daje o wiele trafniejszy kontekst." },
  { title: "Inżynieria promptów dla akcji narzędziowych (Structured Tooling)", tags: "ai prompt agenci narzedzia json walidacja", body: "Zamiast prosić model o luźną obietnicę wykonania czynności, dawaj jasny schemat wejścia, wymagaj dowodu wykonania po narzędziu i zawsze waliduj odpowiedź deterministycznym kodem." },
  { title: "Budowa oferty nie do odrzucenia (Hormozi Value Equation)", tags: "biznes oferta sprzedaz klient wartosc impuls", body: "Postrzegana wartość oferty rośnie wraz z wielkością pożądanego efektu i pewnością sukcesu, a spada z czasem oczekiwania oraz wysiłkiem po stronie klienta — redukuj tarcie w pierwszych 48 godzinach." },
  { title: "Lejek zaufania w edukacji finansowej i online", tags: "impuls sprzedaz marketing klient zaufanie edukacja", body: "Klienci kupują edukację wtedy, gdy najpierw dostają jedną małą, mierzalną wygraną za darmo (konkretna checklista lub kalkulator), a płatny produkt usuwa resztę zgadywania krok po kroku." },
  { title: "Techniczne SEO: intencja wyszukiwania, schema i szybkość (CWV)", tags: "seo strona google ruch konwersja wydajnosc", body: "Strona wygrywa w Google, gdy odpowiada na dokładnie tę intencję, z którą wpisano frazę (porównanie vs poradnik vs zakup), ładuje LCP poniżej 2,5 s i ma czyste dane strukturalne JSON-LD." },
  { title: "Metoda małych zobowiązań (Foot-in-the-Door)", tags: "sprzedaz psychologia nawyk rozmowa zgoda relacje", body: "Mały, łatwy do wykonania krok (np. krótki audyt lub wybór 1 z 2 opcji) buduje spójność decyzji znacznie skuteczniej niż wrzucanie od razu wielkiej umowy na pierwszej rozmowie." },
  { title: "Kreatyna i magnez dla funkcji poznawczych", tags: "zdrowie mozg energia regeneracja suplementacja", body: "Poza nawodnieniem i snem, zrównoważona podaż białka, kwasów omega-3 oraz odpowiedniego poziomu magnezu wspiera pamięć roboczą i ogranicza zjazdy umysłowe przy wielogodzinnym programowaniu." },
  { title: "Prawdziwa przyjaźń vs usłużność: wartość szczerości", tags: "przyjazn rozmowa wsparcie szczerosc relacje", body: "Prawdziwy partner nie chwali każdego pomysłu na ślepo — docenia wysiłek, ale z życzliwością wskazuje ślepy zaułek, żartem rozładowuje napięcie i pomaga wyjść z impasu jednym konkretnym krokiem." },
  { title: "Błędy poznawcze w projektowaniu sprzętu: FOMO na funkcje", tags: "projekt produkt prostota scope creep skupienie", body: "Dokładanie dziesięciu pół-gotowych funkcji zamiast dopieszczenia dwóch najważniejszych wydłuża czas testów wykładniczo. Zawsze doprowadzaj główną ścieżkę użytkownika do perfekcji jako pierwszą." },
  { title: "Efekt Bena Franklina (proszenie o drobną radę buduje więź)", tags: "relacje rozmowa sympatia psychologia wspolpraca", body: "Zapytanie rozmówcy o jego opinię lub krótką radę w temacie, na którym się zna, naturalnie podnosi jego zaangażowanie i sympatię znacznie bardziej niż jednostronne wykłady." },
  { title: "Kaskada lokalnych modeli vs chmura (0 zł na start)", tags: "ai modele koszty ollama openrouter gemini modal", body: "Routing dopasowany do trudności zapytania (szybkie lub lokalne do krótkich poleceń, mocne darmowe API/GPU dopiero do złożonego kodu i analiz) chroni budżet bez utraty jakości odpowiedzi." },
  { title: "Walidacja wejścia na granicy systemu (Parse, don't validate)", tags: "kod typescript architektura bezpieczenstwo zod", body: "Przetwarzaj surowe dane z zewnątrz raz na granicy aplikacji w typowany model (np. przez Zod), zamiast powtarzać dziesiątki ręcznych sprawdzeń w środku logiki domenowej." },
  { title: "Szyfrowanie sekretów w spoczynku i zasada zero haseł w logach", tags: "bezpieczenstwo hasla tokeny szyfrowanie vault logi", body: "Sekrety należy szyfrować lokalnym kluczem przed zapisem, maskować w raportach i konsoli oraz nigdy nie wklejać ich w treść zapytań promptowych poza niezbędnym nagłówkiem autoryzacji." },
  { title: "Technika Pomidora adaptacyjnego (Flow zamiast sztywnego dzwonka)", tags: "produktywnosc czas skupienie praca flow przerwa", body: "Gdy wejdziesz w głęboki stan przepływu, nie przerywaj na siłę równo po 25 minutach — dopisz tylko blok aż do naturalnego domknięcia etapu, a potem zrób prawdziwe 10–15 minut przerwy od ekranu." },
  { title: "Analiza wrażliwości przed dużą decyzją", tags: "decyzja finanse biznes ryzyko zalozenia model", body: "Sprawdź w swoim planie, która pojedyncza liczba musi zawieść (np. konwersja albo koszt części), żeby cały wynik spadł poniżej zera — właśnie tego założenia pilnuj najbardziej." },
  { title: "Zasada jednego źródła prawdy (Single Source of Truth)", tags: "kod architektura stan dane synchronizacja bledy", body: "Gdy ta sama informacja leży niezależnie w trzech miejscach bez synchronizacji, prędzej czy później się rozjedzie. Utrzymuj jeden autorytatywny rejestr dla UI, głosu i narzędzi." },
  { title: "Rozmowa w kryzysie decyzyjnym: 10-10-10", tags: "decyzja emocje stres perspektywa czas", body: "Zadaj trzy pytania: jak będę się z tym czuł za 10 minut, za 10 miesięcy i za 10 lat? Natychmiast oddziela chwilowy lęk lub impuls od rzeczy o trwałej wartości." },
];

const _baseKnowledge: Insight[] = [...KNOWLEDGE, ...EXTENDED_KNOWLEDGE];
const _seenKnowledgeTitles = new Set(_baseKnowledge.map((x) => x.title.trim().toLowerCase()));
export const ALL_KNOWLEDGE: Insight[] = [
  ..._baseKnowledge,
  ...WORLD_CLASS_KNOWLEDGE.filter((x) => {
    const k = x.title.trim().toLowerCase();
    if (_seenKnowledgeTitles.has(k)) return false;
    _seenKnowledgeTitles.add(k);
    return true;
  }),
  ...FORGE_AUTONOMOUS_ENGINEERING_KNOWLEDGE.filter((x) => {
    const k = x.title.trim().toLowerCase();
    if (_seenKnowledgeTitles.has(k)) return false;
    _seenKnowledgeTitles.add(k);
    return true;
  }),
];

// Lokalna normalizacja (małe litery, bez polskich znaków — w tym ręczna podmiana „ł→l”, której NFD nie rozkłada).
function norm(s: string): string {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/[^a-z0-9 ]/g, " ");
}

const SHORT_STOPWORDS = new Set([
  "ok", "czy", "jak", "nie", "tak", "ale", "dla", "nad", "pod", "bez", "lub", "ani",
  "juz", "tam", "ten", "tej", "tym", "sie", "co", "to", "na", "po", "do", "od", "za",
  "we", "ze", "bo", "ich", "jej", "nim", "niz", "mam", "masz", "byc", "jest",
]);

// Tokeny dopasowania: dla słów >= 4 znaki bierzemy 4-znakowy rdzeń (radzi sobie z polską odmianą:
// pensja≈pensji, płot≈płotu), a dla krótkich terminów dziedzinowych 2–3 znaki (ux, api, mvp, kpi,
// kod, cel, sen, vat, roi, wip, xy) dokładny token `=słowo`.
function tokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of norm(text).split(/\s+/)) {
    if (w.length >= 4) out.add(w.slice(0, 4));
    else if (w.length >= 2 && !SHORT_STOPWORDS.has(w)) out.add(`=${w}`);
  }
  return out;
}

// Wstępnie zindeksowane tokeny z realnym ważeniem: tytuł (+3) > tagi (+2) > treść (+1).
const INDEX = ALL_KNOWLEDGE.map((k) => ({
  k,
  title: tokens(k.title),
  tags: tokens(k.tags),
  body: tokens(k.body),
}));

/** Zwraca dopasowane obiekty modeli mentalnych (do narzędzi doradczych i UI). */
export function retrieveKnowledgeItems(query: string, max = 3): Insight[] {
  const q = [...tokens(query)];
  if (!q.length) return [];
  return INDEX.map(({ k, title, tags, body }) => {
    let score = 0;
    for (const tok of q) {
      if (title.has(tok)) score += 3;
      else if (tags.has(tok)) score += 2;
      else if (body.has(tok)) score += 1;
    }
    return { k, score };
  })
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.k);
}

/** Dobiera najtrafniejsze modele mentalne do zapytania (offline, bez API). */
export function retrieveKnowledge(query: string, max = 3): string {
  const items = retrieveKnowledgeItems(query, max);
  if (!items.length) return "";
  return (
    "\n\nWiedza ekspercka (modele mentalne — zastosuj te, które pasują, nie cytuj ich nazw mechanicznie):\n" +
    items.map((k) => `- ${k.title}: ${k.body}`).join("\n")
  );
}

/** Kompaktowa wiedza dla trybu głosowego (<480 znaków, zero lania wody — zachowuje szybkość TTFA). */
export function matchVoiceKnowledge(query: string, maxChars = 480): string {
  const items = retrieveKnowledgeItems(query, 2);
  if (!items.length) return "";
  const header = "\n\nWskazówka wiedzy do rozmowy:";
  let out = header;
  for (const k of items) {
    const line = `\n- ${k.title}: ${k.body}`;
    if (out.length + line.length > maxChars) {
      const rem = maxChars - out.length;
      if (rem > 48) out += line.slice(0, rem - 1) + "…";
      break;
    }
    out += line;
  }
  return out === header ? "" : out;
}
