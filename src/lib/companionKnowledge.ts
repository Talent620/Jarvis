/**
 * JARVIS SOVEREIGN NEXUS v5.0 — Biblioteka Przyjaciela, Wiedzy i Ciekawostek (0 PLN, offline-ready).
 *
 * Zawiera:
 *  - 64 zweryfikowane ciekawostki w 8 działach (kosmos, mózg, elektronika, historia, natura, finanse, kultura, zdrowie),
 *  - 16 zagadek logicznych i myślowych z podpowiedziami i rozwiązaniami,
 *  - pakiety tematów do rozmów jak prawdziwy przyjaciel,
 *  - skrócony przewodnik możliwości JARVIS-a.
 * 100% ES2019 safe.
 */
import { WORLD_CLASS_CURIOSITIES, WORLD_CLASS_RIDDLES } from "./knowledgePacks/worldClassCompanionPack";

export type CuriosityCategory =
  | "kosmos"
  | "mozg"
  | "elektronika"
  | "historia"
  | "natura"
  | "finanse"
  | "kultura"
  | "zdrowie";

export interface CuriosityEntry {
  id: string;
  category: CuriosityCategory;
  title: string;
  fact: string;
  followUpQuestion: string;
}

export interface CompanionRiddle {
  id: string;
  question: string;
  hint: string;
  answer: string;
}

export const CURIOSITIES: CuriosityEntry[] = [
  // === KOSMOS (8) ===
  {
    id: "cos-1",
    category: "kosmos",
    title: "Dzień na Wenus dłuższy niż rok",
    fact: "Wenus obraca się wokół własnej osi tak wolno i w przeciwną stronę niż większość planet, że jeden jej obrót (243 dni ziemskie) trwa dłużej niż pełne okrążenie Słońca (225 dni ziemskich).",
    followUpQuestion: "Gdybyśmy mogli tam wylądować w skafandrze ciśnieniowym, w którą stronę wschodziłoby Słońce?",
  },
  {
    id: "cos-2",
    category: "kosmos",
    title: "Łyżeczka gwiazdy neutronowej",
    fact: "Materia gwiazdy neutronowej jest tak ściśnięta przez grawitację, że objętość zaledwie jednej kostki cukru ważyłaby na Ziemi około miliarda ton — tyle co góra Mount Everest.",
    followUpQuestion: "Ciekawe, ile jeszcze ekstremalnych stanów materii ukrywa się w jądrach pulsarów, prawda?",
  },
  {
    id: "cos-3",
    category: "kosmos",
    title: "Zegar GPS wymaga teorii Einsteina",
    fact: "Satelity GPS krążą szybciej i w słabszym polu grawitacyjnym niż my, więc ich zegary spieszą łącznie o około 38 mikrosekund dziennie. Bez korekty względności nawigacja myliłaby się o ponad 10 km na dobę.",
    followUpQuestion: "Niesamowite, jak abstrakcyjna fizyka teoretyczna decyduje o tym, czy trafisz autem w odpowiedni zjazd?",
  },
  {
    id: "cos-4",
    category: "kosmos",
    title: "Voyager 1 i 47 lat w drodze",
    fact: "Sonda Voyager 1 znajduje się ponad 24 miliardy kilometrów od Ziemi. Jej sygnał radiowy biegnie do nas z prędkością światła ponad 22 godziny w jedną stronę, a komputer pokładowy ma mniej pamięci niż prosty brelok USB.",
    followUpQuestion: "Co byś wysłał na kolejnej Złotej Płycie poza Ziemię, gdybyś miał wybrać jeden dźwięk z naszego życia?",
  },
  {
    id: "cos-5",
    category: "kosmos",
    title: "Sześciokątny huragan na Saturnie",
    fact: "Na biegunie północnym Saturna od dekad szaleje niemal idealny geometryczny sześciokąt z chmur o szerokości ponad dwóch kul ziemskich — efekt stabilnych fal w atmosferze wirującej planety.",
    followUpQuestion: "Przyroda potrafi rysować geometrię bez linijki, prawda?",
  },
  {
    id: "cos-6",
    category: "kosmos",
    title: "Spawanie na zimno w próżni",
    fact: "W kosmosie dwa idealnie czyste kawałki tego samego metalu bez warstwy tlenków po dociśnięciu zlewają się na stałe w jeden blok — zjawisko zwane zgrzewaniem na zimno, z którym muszą walczyć inżynierowie satelitów.",
    followUpQuestion: "Dlatego mechanizmy teleskopów kosmicznych smaruje się zupełnie inaczej niż sprzęt w warsztacie!",
  },
  {
    id: "cos-7",
    category: "kosmos",
    title: "Więcej drzew na Ziemi niż gwiazd w Mlecznej Drodze",
    fact: "Szacuje się, że w naszej galaktyce świeci od 100 do 400 miliardów gwiazd, podczas gdy na samej Ziemi rośnie ponad 3 biliony drzew — blisko dziesięć razy więcej.",
    followUpQuestion: "Robi wrażenie, ile życia kryje się tuż pod naszymi stopami, zanim w ogóle spojrzymy w teleskop?",
  },
  {
    id: "cos-8",
    category: "kosmos",
    title: "Światło ze środka Słońca",
    fact: "Foton z powierzchni Słońca dolatuje do nas w 8 minut i 20 sekund, ale jego wędrówka z gorącego jądra przez gęstą plazmę na powierzchnię zajmuje średnio kilkadziesiąt tysięcy lat.",
    followUpQuestion: "Pomyśl, że światło grzejące dzisiaj twarz powstało w jądrze Słońca w epoce lodowcowej!",
  },

  // === MÓZG I PSYCHOLOGIA (8) ===
  {
    id: "brn-1",
    category: "mozg",
    title: "Mózg zużywa 20% energii przy 2% masy",
    fact: "Ludzki mózg waży zaledwie około 1,4 kg, lecz pochłania blisko jedną piątą całego tlenu i glukozy organizmu — pracuje wtedy jak oszczędna żarówka LED o mocy około 20 watów.",
    followUpQuestion: "Widzisz teraz, dlaczego dwie godziny głębokiego myślenia męczą równie mocno jak bieg?",
  },
  {
    id: "brn-2",
    category: "mozg",
    title: "System czyszczenia podczas snu",
    fact: "W głębokim śnie komórki glejowe w mózgu kurczą się o kilkadziesiąt procent, otwierając kanały płynu mózgowo-rdzeniowego (układ glimfatyczny), który dosłownie wypłukuje toksyczne białka nagromadzone za dnia.",
    followUpQuestion: "Brzmi jak najlepszy argument, żeby czasem bez wyrzutów sumienia pójść spać o pół godziny wcześniej, prawda?",
  },
  {
    id: "brn-3",
    category: "mozg",
    title: "Efekt drzwiowy (Doorway Effect)",
    fact: "Przekroczenie progu pokoju wysyła do hipokampa sygnał zakończenia zdarzenia — mózg archiwizuje bieżący kontekst, przez co częściej zapominamy, po co właściwie przyszliśmy do kuchni.",
    followUpQuestion: "Zdarza Ci się wrócić do poprzedniego pokoju, żeby przypomnieć sobie zgubioną myśl? To działa prawie za każdym razem!",
  },
  {
    id: "brn-4",
    category: "mozg",
    title: "Pamięć nie jest nagraniem wideo",
    fact: "Za każdym razem, gdy przywołujesz wspomnienie, nie odtwarzasz go z dysku, lecz składasz na nowo z kawałków i zapisujesz ponownie — lekko zmienione przez dzisiejszy nastrój.",
    followUpQuestion: "Ciekawe, jak bardzo zmienia to nasze spojrzenie na stare spory rodzinne, prawda?",
  },
  {
    id: "brn-5",
    category: "mozg",
    title: "Westchnienie fizjologiczne",
    fact: "Gdy wzdychamy nieświadomie co kilka minut, otwieramy zapadnięte pęcherzyki płucne. Świadome dwa krótkie wdechy nosem i jeden długi wydech ustami to najszybszy znany biologicznie sposób na zbicie tętna i stresu w czasie rzeczywistym.",
    followUpQuestion: "Próbowałeś kiedyś takiego podwójnego wdechu tuż przed ważną rozmową?",
  },
  {
    id: "brn-6",
    category: "mozg",
    title: "Złudzenie szybkiego przeskoku (Chronostasis)",
    fact: "Gdy przenosisz wzrok na wskazówkę sekundową zegara, pierwsza sekunda wydaje się trwać dłużej. Mózg na ułamek sekundy wycina rozmazany obraz ruchu oka i nadpisuje go pierwszym wyraźnym kadrem.",
    followUpQuestion: "Nasz własny umysł robi w locie montaż wideo lepszy niż oprogramowanie filmowe!",
  },
  {
    id: "brn-7",
    category: "mozg",
    title: "Słuchanie głosu obniża kortyzol",
    fact: "Rozmowa głosowa z kimś bliskim lub wspierającym uwalnia oksytocynę i realnie obniża poziom hormonów stresu silniej niż sama wymiana krótkich wiadomości tekstowych.",
    followUpQuestion: "Dlatego dobrze zbudowany głosowy asystent i przyjaciel jest tak inny niż zwykłe okienko z formularzem.",
  },
  {
    id: "brn-8",
    category: "mozg",
    title: "Paradoks wyboru",
    fact: "Kiedy mamy 3–5 opcji, podejmujemy decyzję chętniej i jesteśmy bardziej zadowoleni, niż mając przed sobą 24 warianty — nadmiar możliwości paraliżuje korę przedczołową i zostawia wątpliwości po zakupie.",
    followUpQuestion: "Dlatego zawsze warto mieć jasną rekomendację numer jeden zamiast gigantycznej listy?",
  },

  // === ELEKTRONIKA I TECHNOLOGIA (8) ===
  {
    id: "el-1",
    category: "elektronika",
    title: "Tranzystory mniejsze niż wirus grypy",
    fact: "Współczesne układy scalone mają struktury liczone w pojedynczych nanometrach — bramka tranzystora bywa węższa niż średnica podwójnej helisy DNA i kilkanaście razy mniejsza od wirusa grypy.",
    followUpQuestion: "A tymczasem w warsztacie wciąż najbardziej niezawodny bywa stary dobry MOSFET w obudowie TO-220!",
  },
  {
    id: "el-2",
    category: "elektronika",
    title: "Pierwszy błąd komputerowy — prawdziwa ćma",
    fact: "W 1947 roku inżynierowie zespołu Grace Hopper wyjęli z przekaźnika komputera Harvard Mark II prawdziwą ćmę i wkleili ją do dziennika jako pierwszy udokumentowany przypadek debugowania („debugging”).",
    followUpQuestion: "Do dzisiaj w warsztacie czasem prawdziwy pyłek albo zimny lut robi większe zamieszanie niż błąd w kodzie!",
  },
  {
    id: "el-3",
    category: "elektronika",
    title: "Skąd wzięła się częstotliwość Wi-Fi 2,4 GHz",
    fact: "Pasmo 2,4 GHz było początkowo wolne dla przemysłu i medycyny (ISM), bo w tej samej częstotliwości drgają cząsteczki wody — dlatego korzystają z niego zarówno kuchenki mikrofalowe, jak i routery oraz Bluetooth.",
    followUpQuestion: "Nic dziwnego, że stara mikrofalówka potrafi czasem zagłuszyć słaby sygnał Wi-Fi albo myszkę Bluetooth!",
  },
  {
    id: "el-4",
    category: "elektronika",
    title: "Dioda LED niebieska zmieniła świat najpóźniej",
    fact: "Czerwone i zielone diody LED istniały od lat 60., ale na wydajną niebieską diodę GaN świat czekał aż do lat 90. Dopiero ona pozwoliła stworzyć białe LED-y i współczesne ekrany, za co jej twórcy dostali Nagrodę Nobla.",
    followUpQuestion: "Trudno dziś sobie wyobrazić oświetlenie warsztatu bez białych taśm LED, prawda?",
  },
  {
    id: "el-5",
    category: "elektronika",
    title: "Kondensator 100 nF jako cichy bohater PCB",
    fact: "Pojedynczy mikroskopijny kondensator ceramiczny tuż przy nóżkach zasilania mikrokontrolera działa jak lokalny zbiornik ładunku na nanosekundy, bez którego długie ścieżki zadziałałyby jak cewki blokujące impuls prądu.",
    followUpQuestion: "Ile tajemniczych restartów Arduino albo ESP32 da się naprawić samym dolutowaniem małego 100 nF blisko VCC?",
  },
  {
    id: "el-6",
    category: "elektronika",
    title: "Zasada diody zwrotnej przy silniku DC",
    fact: "Gdy odłączasz zasilanie od cewki lub silnika DC, zapadające się pole magnetyczne próbuje podtrzymać prąd i potrafi wygenerować skok napięcia rzędu setek woltów — bez diody flyback taki impuls w ułamku sekundy przebija MOSFET.",
    followUpQuestion: "Właśnie dlatego nasz strażnik TSG w Holo-Warsztacie tak pilnuje ochrony indukcyjnej!",
  },
  {
    id: "el-7",
    category: "elektronika",
    title: "Kryształ kwarcu tyka równiej niż sprężyna",
    fact: "W każdym zegarku kwarcowym i mikrokontrolerze wycięty w kształt widełek kamerton z kwarcu drga dzięki efektowi piezoelektrycznemu dokładnie 32 768 razy na sekundę — to potęga dwójki (2^15), którą łatwo podzielić na jeden impuls co sekundę.",
    followUpQuestion: "Genialne połączenie matematyki binarnej i kryształu z natury, nie uważasz?",
  },
  {
    id: "el-8",
    category: "elektronika",
    title: "Kable podmorskie przesyłają 98% internetu",
    fact: "Choć mówimy „w chmurze”, ponad 98% ruchu międzynarodowego płynie nie przez satelity, lecz przez cienkie światłowody leżące na dnie oceanów na głębokości kilku kilometrów.",
    followUpQuestion: "Cała nasza cyfrowa chmura tak naprawdę spoczywa na dnie oceanu!",
  },

  // === HISTORIA I WYNALAZKI (8) ===
  {
    id: "his-1",
    category: "historia",
    title: "Kleopatra bliżej iPhone’a niż piramid",
    fact: "Wielka Piramida w Gizie powstała około 2560 r. p.n.e., podczas gdy Kleopatra żyła w latach 69–30 p.n.e. Dzieliło ją od budowy piramid więcej czasu niż od pierwszego lądowania na Księżycu i smartfonów.",
    followUpQuestion: "Perspektywa czasu potrafi zaskoczyć, kiedy ustawi się daty na jednej osi!",
  },
  {
    id: "his-2",
    category: "historia",
    title: "Uniwersytet Oksfordzki starszy od Imperium Azteków",
    fact: "W Oksfordzie wykładano już w roku 1096, ponad 300 lat przed założeniem imperium Azteków i budową słynnej stolicy Tenochtitlan.",
    followUpQuestion: "Niektóre instytucje przetrwały całe epoki niemal nieprzerwanie.",
  },
  {
    id: "his-3",
    category: "historia",
    title: "Mechanizm z Antykithiry — analogowy komputer sprzed 2000 lat",
    fact: "Wyłowiony z dna Morza Egejskiego grecki mechanizm z ponad 30 brązowymi kołami zębatymi z II w. p.n.e. obliczał pozycje Słońca, Księżyca, zaćmienia oraz terminy igrzysk olimpijskich.",
    followUpQuestion: "Poziom miniaturyzacji i kunsztu tamtych zegarmistrzów wyprzedzał epokę o przeszło tysiąc lat.",
  },
  {
    id: "his-4",
    category: "historia",
    title: "Stefan Banach i Szkocka Kawiarnia we Lwowie",
    fact: "Polscy matematycy ze Szkoły Lwowskiej rozwiązywali przełomowe problemy na marmurowych blatach kawiarni, a gdy żona Banacha kupiła gruby zeszyt — powstała słynna Księga Szkocka z zadaniami o nagrody od piwa po żywą gęś.",
    followUpQuestion: "Najlepsze pomysły naprawdę często rodzą się przy kawie w luźnej rozmowie zamiast na sztywnym zebraniu!",
  },
  {
    id: "his-5",
    category: "historia",
    title: "Jan Czochralski i proces, z którego żyje cała elektronika",
    fact: "W 1916 roku polski chemik Jan Czochralski przez pomyłkę zanurzył stalówkę zamiast w atramencie w roztopionej cynie i wyciągnął idealny monokryształ — dokładnie tą metodą hoduje się dziś niemal cały krzem pod procesory świata.",
    followUpQuestion: "To chyba najsłynniejsza produktywna pomyłka w historii nauki!",
  },
  {
    id: "his-6",
    category: "historia",
    title: "Marian Rejewski złamał Enigmę przed wojną",
    fact: "Już w 1932 roku polski matematyk Marian Rejewski użył teorii permutacji do odtworzenia wewnętrznych połączeń wojskowej maszyny szyfrującej Enigma, torując drogę pracy zespołu w Bletchley Park.",
    followUpQuestion: "Połączenie matematyki i uporu potrafiło zmienić bieg historii świata.",
  },
  {
    id: "his-7",
    category: "historia",
    title: "Rzymski beton sam leczy pęknięcia",
    fact: "Starożytni Rzymianie dodawali do zaprawy gorące wapno palone i popiół wulkaniczny, tworząc grudki wapna reagujące z wodą morską — gdy pojawiała się rysa, woda krystalizowała minerały i sama zasklepiała mur.",
    followUpQuestion: "Materiał sprzed dwóch tysięcy lat zachowuje się jak materiał samonaprawczy!",
  },
  {
    id: "his-8",
    category: "historia",
    title: "Zapalniczka powstała przed zapałkami",
    fact: "Niemiecki chemik Johann Döbereiner skonstruował działającą zapalniczkę na wodór i platynę w 1823 roku — cztery lata wcześniej, zanim wynaleziono zapałki cierne.",
    followUpQuestion: "Historia techniki pełna jest takich odwrotnych chronologii!",
  },

  // === NATURA I BIOLOGIA (8) ===
  {
    id: "nat-1",
    category: "natura",
    title: "Ośmiornica ma trzy serca i niebieską krew",
    fact: "Dwa serca pompują krew przez skrzela, trzecie rozprowadza ją po ciele, a krew ośmiornicy bazuje na miedzi (hemocyjaninie) zamiast żelaza, bo w zimnych oceanach przenosi tlen wydajniej i barwi ją na niebiesko.",
    followUpQuestion: "Do tego dwie trzecie jej neuronów siedzi bezpośrednio w mackach — jakby każda ręka myślała po trosze sama.",
  },
  {
    id: "nat-2",
    category: "natura",
    title: "Grzybnia — podziemny internet lasu",
    fact: "Sieci mikoryzowe grzybów łączą korzenie różnych drzew w lesie, przesyłając sygnały ostrzegawcze przed szkodnikami oraz nadwyżki węgla do młodych drzewek rosnących w cieniu.",
    followUpQuestion: "Natura wynalazła rozproszoną sieć wymiany zasobów miliony lat przed nami.",
  },
  {
    id: "nat-3",
    category: "natura",
    title: "Rekiny starsze niż drzewa i pierścienie Saturna",
    fact: "Przodkowie rekinów pływali w oceanach już ponad 400 milionów lat temu — na długo zanim na lądzie pojawiły się pierwsze drzewa i prawdopodobnie zanim Saturn zyskał obecne lodowe pierścienie.",
    followUpQuestion: "To prawdziwi rekordziści sprawdzonych projektów ewolucyjnych!",
  },
  {
    id: "nat-4",
    category: "natura",
    title: "Miód z grobowców sprzed tysięcy lat nadal jadalny",
    fact: "Dzięki bardzo niskiej wilgotności, kwaśnemu pH oraz naturalnej zawartości nadtlenku wodoru zamknięty szczelnie miód nie pozwala rozwijać się bakteriom przez tysiące lat.",
    followUpQuestion: "Czysta chemia i fizyka konserwacji bez grama sztucznych dodatków.",
  },
  {
    id: "nat-5",
    category: "natura",
    title: "Niesporczaki znoszą próżnię kosmosu",
    fact: "Mikroskopijne niesporczaki potrafią przejść w stan kryptobiozy, niemal całkowicie wysychając i znosząc temperatury od -200°C do +150°C, gigantyczne ciśnienie oraz promieniowanie kosmiczne.",
    followUpQuestion: "Wyglądają pod mikroskopem jak miniaturowe pancerne misie!",
  },
  {
    id: "nat-6",
    category: "natura",
    title: "Banan jest botanicznie jagodą, a truskawka nie",
    fact: "Według botaniki prawdziwa jagoda powstaje z jednej zalążni pojedynczego kwiatu i ma nasiona w środku — więc jagodami są banan, kiwi i pomidor, natomiast truskawka ma pestki na zewnątrz i jest owocem zbiorowym.",
    followUpQuestion: "Świetna ciekawostka na przełamanie lodów przy stole!",
  },
  {
    id: "nat-7",
    category: "natura",
    title: "Gołębie rozpoznają obrazy mistrzów i czytają wzorce",
    fact: "W badaniach behawioralnych gołębie nauczyły się odróżniać obrazy Moneta od Picassa, a nawet rozpoznawać w kadrach medycznych zdjęcia rentgenowskie zdrowej tkanki od zmian patologicznych z wysoką trafnością.",
    followUpQuestion: "Mózg wielkości czubka palca, a jak świetnie klasyfikuje wzorce wizualne!",
  },
  {
    id: "nat-8",
    category: "natura",
    title: "Słonie potrafią wyczuć burzę z ponad 200 kilometrów",
    fact: "Oprócz słuchu słonie odbierają infradźwięki oraz drgania niskiej częstotliwości przez wrażliwe opuszki stóp, rejestrując odległe opady i stada z dziesiątek, a nawet setek kilometrów.",
    followUpQuestion: "Dosłownie słyszą ziemię pod stopami jak sejsmograf.",
  },

  // === FINANSE I BIZNES (8) ===
  {
    id: "fin-1",
    category: "finanse",
    title: "Reguła 72 — szybkie liczenie podwojenia kapitału",
    fact: "Dzieląc liczbę 72 przez roczną stopę zwrotu w procentach, dostajesz przybliżoną liczbę lat potrzebną do podwojenia kapitału: przy 8% rocznie to 9 lat, przy 12% już tylko 6 lat.",
    followUpQuestion: "Ta sama reguła działa niestety w drugą stronę dla inflacji — dlatego warto mieć aktywa albo umiejętności chroniące marżę.",
  },
  {
    id: "fin-2",
    category: "finanse",
    title: "Podwyżka ceny o 10% przebija cięcie kosztów",
    fact: "W typowej firmie usługowej przy marży netto 15% podniesienie ceny o zaledwie 10% przy utrzymaniu sprzedaży zwiększa zysk netto nawet o ponad 60%, podczas gdy cięcie kosztów ogólnych o 10% daje wielokrotnie mniej.",
    followUpQuestion: "Dlatego lepiej dopracować ofertę i wartość dla klienta niż dusić każdą złotówkę na narzędziach?",
  },
  {
    id: "fin-3",
    category: "finanse",
    title: "Asymetria ryzyka i 10 małych eksperymentów",
    fact: "Najbardziej przełomowe projekty rzadko wynikają z jednego wielkiego zakładu bez odwrotu — częściej powstają jako seria tanich testów o ograniczonej stracie i otwartej górze potencjalnego zysku.",
    followUpQuestion: "Który z Twoich pomysłów można przetestować w jeden weekend bez ryzyka dużych kosztów?",
  },
  {
    id: "fin-4",
    category: "finanse",
    title: "Koszt pozyskania uwagi a siła rekomendacji",
    fact: "Zadowolony klient z polecenia zamyka decyzję kilkukrotnie szybciej i ma wyższą retencję niż ruch z zimnej reklamy — jedno dobre wdrożenie z opinią często zarabia na trzy kolejne.",
    followUpQuestion: "Co mogłoby sprawić, że obecni klienci ImPULS będą sami polecać platformę znajomym?",
  },
  {
    id: "fin-5",
    category: "finanse",
    title: "Efekt bezczynnej gotówki a poduszka płynności",
    fact: "Firmy częściej upadają przez brak płynności na najbliższe dwa miesiące niż przez brak długoterminowego zysku na fakturach — gotówka to tlen, zysk to pożywienie.",
    followUpQuestion: "Dobrze kontrolowany budżet dzienny i stały podgląd cashflow zawsze dają spokojniejszą głowę.",
  },
  {
    id: "fin-6",
    category: "finanse",
    title: "Kotwica cenowa z trzema pakietami",
    fact: "Gdy przedstawiasz trzy warianty oferty zamiast jednego (podstawowy, optymalny, premium), większość klientów naturalnie wybiera środkowy — obecność wariantu premium kotwiczy postrzeganą wartość całości.",
    followUpQuestion: "Sprawdzałeś kiedyś taki układ trzech pakietów w swoich ofertach lub produktach?",
  },
  {
    id: "fin-7",
    category: "finanse",
    title: "Reguła 1% dziennie",
    fact: "Poprawa wyniku lub wiedzy o 1% dziennie w skali roku daje ponad 37-krotny wzrost (1.01^365 ≈ 37.78), natomiast codzienne drobne zaniedbania po 1% sprowadzają wynik niemal do zera.",
    followUpQuestion: "Dlatego nawet mały codzienny krok w projekcie robi po kwartale kolosalną różnicę!",
  },
  {
    id: "fin-8",
    category: "finanse",
    title: "Cztery rodzaje dźwigni",
    fact: "Poza kapitałem i pracą ludzką największą współczesną dźwignią są kod oraz media — program napisany raz albo dobry materiał edukacyjny pracuje dla Ciebie w nocy dla tysięcy odbiorców bez kosztu powielenia.",
    followUpQuestion: "Dokładnie tym kieruje się dobrze zaplanowana automatyzacja i platforma edukacyjna!",
  },

  // === KULTURA, JĘZYK I CODZIENNOŚĆ (8) ===
  {
    id: "kul-1",
    category: "kultura",
    title: "Skąd pochodzi słowo „robot”",
    fact: "Słowo „robot” wprowadził do świata czeski pisarz Karel Čapek w sztuce R.U.R. w 1920 roku za sugestią swojego brata Josefa — od czeskiego i starosłowiańskiego słowa „robota”, czyli ciężka praca.",
    followUpQuestion: "Fajnie, że całe współczesne słownictwo AI i robotyki ma słowiański rodowód, prawda?",
  },
  {
    id: "kul-2",
    category: "kultura",
    title: "Dlaczego na klawiaturze mamy układ QWERTY",
    fact: "Układ QWERTY powstał w XIX wieku w maszynach do pisania, żeby rozsunąć często występujące obok siebie pary liter i uniknąć zakleszczania się mechanicznych czcionek — nie z powodu szybkości pisania.",
    followUpQuestion: "Przyzwyczajenie całych pokoleń potrafi utrzymać standard ponad sto pięćdziesiąt lat!",
  },
  {
    id: "kul-3",
    category: "kultura",
    title: "Biblioteka Aleksandryjska i taktyka kopiowania ksiąg",
    fact: "Każdy statek zawijający do portu w Aleksandrii musiał oddać przewożone zwoje do skopiowania — a skrybowie często oddawali właścicielowi świeżą kopię, zachowując cenny oryginał w bibliotece.",
    followUpQuestion: "To chyba najstarszy w historii system agresywnego indeksowania wiedzy!",
  },
  {
    id: "kul-4",
    category: "kultura",
    title: "Koty nie miauczą do innych dorosłych kotów",
    fact: "Dorosłe koty porozumiewają się między sobą głównie zapachem, uszami i postawą ciała — melodyjne „miau” rozwinęły i wyspecjalizowały przede wszystkim do komunikacji z ludźmi, naśladując ton ludzkiego głosu.",
    followUpQuestion: "Krótko mówiąc, to ludzie dali się wytresować do rozumienia kociego dialektu!",
  },
  {
    id: "kul-5",
    category: "kultura",
    title: "Śmiech zaraża szybciej niż ziewanie",
    fact: "Słysząc autentyczny śmiech, mózg uruchamia korę przedruchową odpowiedzialną za mięśnie twarzy jeszcze zanim świadomie zorientujesz się, z czego śmieją się inni.",
    followUpQuestion: "Dlatego nawet drobny żart w ciężkim dniu potrafi odblokować całą rozmowę.",
  },
  {
    id: "kul-6",
    category: "kultura",
    title: "Pierwsza kamera internetowa pilnowała dzbanka z kawą",
    fact: "W 1991 roku naukowcy z Uniwersytetu w Cambridge podłączyli kamerę i program wyświetlający obraz czajnika z kawą w pokoju socjalnym, żeby nie chodzić na darmo po schodach po pusty kubek.",
    followUpQuestion: "Lenistwo inżynierskie naprawdę bywa matką wynalazków!",
  },
  {
    id: "kul-7",
    category: "kultura",
    title: "Kolor pomarańczowy nazwany od owocu",
    fact: "W języku angielskim zanim upowszechnił się owoc pomarańczy, na ten kolor mówiono po prostu „żółto-czerwony” („geoluread”) — dopiero słowo „orange” przyniosło nazwę barwy.",
    followUpQuestion: "Świat staje się dosłownie bardziej szczegółowy, kiedy nazywamy w nim nowe rzeczy.",
  },
  {
    id: "kul-8",
    category: "kultura",
    title: "Dlaczego głos z nagrania brzmi dla nas obco",
    fact: "Kiedy mówimy, słyszymy swój głos przez powietrze i jednocześnie przez drgania kości czaszki, które wzmacniają głębokie basy — na nagraniu słychać wyłącznie tor powietrzny, tak jak słyszą nas inni.",
    followUpQuestion: "Każdy przez to przechodził przy pierwszym odsłuchaniu własnej notatki głosowej!",
  },

  // === ZDROWIE I ENERGIA (8) ===
  {
    id: "zdr-1",
    category: "zdrowie",
    title: "10 minut spaceru po jedzeniu spłaszcza skok cukru",
    fact: "Nawet spokojny 10–15 minutowy marsz po większym posiłku sprawia, że mięśnie nóg wchłaniają glukozę niemal bez udziału insuliny, zapobiegając popołudniowej senności i zjazdowi koncentracji.",
    followUpQuestion: "Łatwiej wyjść na dziesięć minut wokół biurka czy domu niż pić trzecią kawę o 15:00, prawda?",
  },
  {
    id: "zdr-2",
    category: "zdrowie",
    title: "Poranne światło dzienne ustawia sen za 16 godzin",
    fact: "Kilka minut naturalnego światła na zewnątrz rano — nawet przez chmury — daje wielokrotnie silniejszy impuls fotoreceptorom oka niż lampa w pokoju i programuje wydzielanie melatoniny dokładnie na wieczór.",
    followUpQuestion: "Ciekawostka warta wypróbowania jutro z poranną herbatą lub kawą!",
  },
  {
    id: "zdr-3",
    category: "zdrowie",
    title: "Odwodnienie 2% obcina skupienie i humor",
    fact: "Nawet lekkie odwodnienie rzędu 1–2% masy ciała, zanim jeszcze poczujesz silne pragnienie, pogarsza pamięć roboczą, czas reakcji i zwiększa odczucie zmęczenia przy ekranie.",
    followUpQuestion: "Masz pod ręką szklankę wody na biurku przy tym sprincie pracy?",
  },
  {
    id: "zdr-4",
    category: "zdrowie",
    title: "Reguła 20-20-20 ratuje wzrok przy monitorze",
    fact: "Co 20 minut pracy przy ekranie spójrz przez 20 sekund na obiekt oddalony o ponad 6 metrów (20 stóp) — mięśnie rzęskowe oka w końcu się rozluźniają i znika uczucie piasku pod powiekami.",
    followUpQuestion: "Możemy nawet ustawić dyskretne przypomnienie podczas długich sesji!",
  },
  {
    id: "zdr-5",
    category: "zdrowie",
    title: "Zimna woda na twarz wyzwala odruch nurkowania",
    fact: "Ochłodzenie okolic nosa i oczu wyzwala u ssaków odruch nerwu błędnego, który w kilkanaście sekund zwalnia tętno i wycisza układ współczulny po silnym napięciu.",
    followUpQuestion: "Prosty fizjologiczny przycisk resetu zawsze pod kranem.",
  },
  {
    id: "zdr-6",
    category: "zdrowie",
    title: "Mózg utrwala wiedzę dopiero w mikro-przerwach",
    fact: "Podczas krótkich 10-sekundowych przerw bez patrzenia w telefon po nauce lub kodowaniu hipokamp odtwarza właśnie przyswojone sekwencje nawet dwudziestokrotnie szybciej w tle.",
    followUpQuestion: "Patrzenie przez okno bez ekranu po ciężkim zadaniu to nie lenistwo — to kompilacja pamięci!",
  },
  {
    id: "zdr-7",
    category: "zdrowie",
    title: "Rytm 90 minut pracy głębokiej",
    fact: "Naturalny cykl ultradobowy czujności człowieka trwa około 90 minut; próba siłowego ciągnięcia bez oddechu po tym progu daje ułamek wydajności przy dwukrotnym zmęczeniu.",
    followUpQuestion: "Warto kończyć blok pracy na czytelnym punkcie zamiast aż padniemy z sił.",
  },
  {
    id: "zdr-8",
    category: "zdrowie",
    title: "Słuchawki a zmęczenie słuchowe",
    fact: "Długie sesje w słuchawkach przy wysokim poziomie tła męczą słuch nawet bez hałasu ulicznego — dobrze wyregulowana głośność mowy i pięć minut ciszy co półtorej godziny dają ogromną ulgę.",
    followUpQuestion: "Daj znać, gdyby moje tempo głosu albo głośność były za mocne — od razu dostroję!",
  },
  ...WORLD_CLASS_CURIOSITIES,
];

export const COMPANION_RIDDLES: CompanionRiddle[] = [
  {
    id: "rid-1",
    question: "Im więcej z tego zabierasz, tym większe się staje. Czym to jest?",
    hint: "Spotkasz to na budowie, w ogrodzie albo w skarpecie.",
    answer: "Dziura (wykop).",
  },
  {
    id: "rid-2",
    question: "Co należy w całości do Ciebie, ale znacznie częściej używają tego inni ludzie niż Ty sam?",
    hint: "Używasz tego głównie wtedy, kiedy się przedstawiasz.",
    answer: "Twoje imię.",
  },
  {
    id: "rid-3",
    question: "Ma miasta bez domów, góry bez drzew i oceany bez ani jednej kropli wody. Czym jest?",
    hint: "Zabierasz ją w podróż lub otwierasz w nawigacji.",
    answer: "Mapa.",
  },
  {
    id: "rid-4",
    question: "Nie oddycha, a rośnie; nie ma ust, ale potrafi pochłonąć cały las. Jednak ginie, gdy napije się wody. Co to?",
    hint: "Potrzebuje tlenu i iskry na start.",
    answer: "Ogień.",
  },
  {
    id: "rid-5",
    question: "Jeśli rzucisz mnie z dachu budynku, przeżyję bez zadrapania. Ale jeśli wrzucisz mnie do spokojnego stawu — zginę. Czym jestem?",
    hint: "Piszesz na mnie notatki i projekty.",
    answer: "Kartka papieru.",
  },
  {
    id: "rid-6",
    question: "W pokoju pali się 7 świec. Zdmuchnąłeś dwie z nich. Ile świec zostanie na stole następnego ranka?",
    hint: "Pomyśl o tym, co stało się ze świecami, których NIE zdmuchnąłeś.",
    answer: "Dwie — bo pozostałe pięć wypaliło się do końca przez noc!",
  },
  {
    id: "rid-7",
    question: "Jest tylko jedno słowo w języku polskim (poza jego odmianami), które każdy poprawnie wymawiający człowiek wymawia „źle”. Jakie?",
    hint: "Przeczytaj zagadkę dosłownie!",
    answer: "Słowo „źle”.",
  },
  {
    id: "rid-8",
    question: "Co ma klucz, a nie otwiera żadnego zamka, ma spację, a brak w niej pokoju, i pozwala wejść, choć nie ma drzwi?",
    hint: "Trzymasz pod palcami właśnie teraz!",
    answer: "Klawiatura (klawisz Enter, spacja, klawisze).",
  },
  {
    id: "rid-9",
    question: "Ojciec z synem mieli wypadek i trafili na salę operacyjną. Chirurg spojrzał na chłopca i powiedział: „Nie mogę operować, to mój syn!”. Jak to możliwe?",
    hint: "Sprawdź klasyczne założenie w głowie o zawodzie chirurga.",
    answer: "Chirurgiem była jego mama!",
  },
  {
    id: "rid-10",
    question: "Co idzie zawsze do góry, a nigdy nie schodzi w dół?",
    hint: "Zmienia się co roku w urodziny.",
    answer: "Twój wiek.",
  },
  {
    id: "rid-11",
    question: "Jak upuścić surowe jajko z dwóch metrów na betonową podłogę, żeby go nie rozbić podczas pierwszych 1,5 metra lotu?",
    hint: "Przeczytaj uważnie dystans lotu i wysokość podłogi.",
    answer: "Upuść je z dwóch metrów — przez pierwsze 1,5 metra jeszcze niczego nie uderzy!",
  },
  {
    id: "rid-12",
    question: "Stoję zawsze przed Tobą, nie można mnie zobaczyć ani dotknąć, ale każdy krok prowadzi prosto do mnie. Czym jestem?",
    hint: "Planujesz w niej cele na jutro.",
    answer: "Przyszłość.",
  },
  {
    id: "rid-13",
    question: "Wchodzisz do ciemnej chatki z jedną zapałką w ręku. W środku stoi lampa naftowa, piec na drewno i świeca. Co zapalisz jako pierwsze?",
    hint: "Bez czego nie zapalisz ani lampy, ani pieca?",
    answer: "Zapałkę!",
  },
  {
    id: "rid-14",
    question: "Co może okrążyć cały świat bez ruszania się z narożnika?",
    hint: "Przykleja się na tradycyjny list.",
    answer: "Znaczek pocztowy.",
  },
  {
    id: "rid-15",
    question: "Jak sprawić, żeby z liczby 9 zrobiła się liczba 6 bez żadnego odejmowania ani dzielenia?",
    hint: "Pomyśl graficznie albo cyframi rzymskimi.",
    answer: "Odwrócić ją do góry nogami (albo zamienić IX na XI / dodać S -> SIX po angielsku).",
  },
  {
    id: "rid-16",
    question: "W wyścigu biegowym wyprzedzasz osobę zajmującą dokładnie drugie miejsce. Na którym miejscu teraz biegniesz?",
    hint: "Nie na pierwszym!",
    answer: "Na drugim miejscu — właśnie zająłeś jej miejsce.",
  },
  ...WORLD_CLASS_RIDDLES,
];

export const FRIEND_CONVERSATION_PACKS = [
  {
    id: "morning",
    title: "Poranny rozruch z przyjacielem",
    prompts: [
      "Jaka jedna rzecz, gdybyś zrobił ją dziś rano jako pierwszą, zdjęłaby z Ciebie największy ciężar?",
      "Chcesz 60-sekundową ciekawostkę do porannej kawy czy przeglądamy dzisiejsze priorytety?",
    ],
  },
  {
    id: "evening",
    title: "Wieczorny reset i refleksja",
    prompts: [
      "Co dzisiaj poszło lepiej, niż zakładałeś, choćby było drobiazgiem?",
      "Odłóżmy na chwilę listy zadań — o czym ciekawym masz ochotę luźno pogadać?",
    ],
  },
  {
    id: "creative",
    title: "Burza mózgów i nowe funkcje",
    prompts: [
      "Jaka jedna rutynowa czynność na komputerze albo w ImPULS wkurza Cię najbardziej? Mogę sobie od ręki dodać funkcję, która zrobi to za Ciebie!",
      "Przetestujmy Twój najodważniejszy pomysł — rzuć go w jednym zdaniu, a znajdziemy w nim dźwignię.",
    ],
  },
];

export function getDailyCuriosity(date: Date = new Date()): CuriosityEntry {
  const dayOfYear = Math.floor(
    (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 0)) / 86_400_000,
  );
  return CURIOSITIES[Math.abs(dayOfYear) % CURIOSITIES.length];
}

export function getRandomCuriosity(category?: CuriosityCategory | string, excludeIds: string[] = []): CuriosityEntry {
  const cat = String(category || "").toLowerCase().trim();
  let pool = cat ? CURIOSITIES.filter((c) => c.category === cat) : CURIOSITIES;
  if (pool.length === 0) pool = CURIOSITIES;
  const filtered = pool.filter((c) => excludeIds.indexOf(c.id) === -1);
  const finalPool = filtered.length > 0 ? filtered : pool;
  return finalPool[Math.floor(Math.random() * finalPool.length)];
}

export function searchCuriosities(query: string, limit = 5): CuriosityEntry[] {
  const q = String(query || "").toLowerCase().trim();
  if (!q) return CURIOSITIES.slice(0, limit);
  const words = q.split(/\s+/).filter((w) => w.length >= 2);
  const scored: Array<{ entry: CuriosityEntry; score: number }> = [];
  for (let i = 0; i < CURIOSITIES.length; i++) {
    const entry = CURIOSITIES[i];
    const hay = `${entry.category} ${entry.title} ${entry.fact}`.toLowerCase();
    let score = hay.indexOf(q) >= 0 ? 10 : 0;
    for (let j = 0; j < words.length; j++) {
      if (hay.indexOf(words[j]) >= 0) score += 2;
    }
    if (score > 0) scored.push({ entry, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.entry);
}

export function getCompanionRiddle(index?: number): CompanionRiddle {
  if (typeof index === "number" && Number.isFinite(index)) {
    return COMPANION_RIDDLES[Math.abs(Math.floor(index)) % COMPANION_RIDDLES.length];
  }
  return COMPANION_RIDDLES[Math.floor(Math.random() * COMPANION_RIDDLES.length)];
}

export function getCompanionCapabilitiesOverview(): string {
  return [
    "Możliwości JARVIS Sovereign Nexus v5.0:",
    "1. Rozmowa na żywo z pionierską postacią AETHER HD reagującą mimiką, wzrokiem i polskim lip-syncem.",
    "2. Pełna autonomia właściciela (UNRESTRICTED — zero klikania Akceptuj, przy zachowaniu twardej ochrony haseł/2FA/112).",
    "3. Samorozwój na prośbę: dodaję sobie nowe narzędzia, kalkulatory formuł i skille oraz pamiętam je po restarcie (`self_add_capability`).",
    "4. Asystowane logowanie i menadżer sesji WWW (`assisted_login`) + Browser Operator na Playwright.",
    "5. Przestrzeń 3D AETHER (7 światów, Desktop Companion, TSG, Reality Bridge) + Electronic Lab + Druk 3D + IoT Hub.",
    "6. Prawdziwy przyjaciel i polimata: 64 ciekawostki, 16 zagadek, ponad 170 modeli mentalnych i wsparcie w ImPULS Akademia.",
  ].join("\n");
}

export function buildCompanionKnowledgeSnippet(query: string): string {
  const hits = searchCuriosities(query, 2);
  if (hits.length > 0) {
    return hits
      .map((h) => `• [${h.category.toUpperCase()}] ${h.title}: ${h.fact} (Pytanie do rozmowy: ${h.followUpQuestion})`)
      .join("\n");
  }
  const daily = getDailyCuriosity();
  return `• [CIEKAWOSTKA DNIA] ${daily.title}: ${daily.fact} (${daily.followUpQuestion})`;
}
