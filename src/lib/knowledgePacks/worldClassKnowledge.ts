/**
 * JARVIS 7.0 — World-Class Knowledge Pack (wygenerowane darmowo przez NVIDIA NIM 550B / Qwen4-35B).
 * Automatycznie indeksowane przez src/lib/knowledge.ts (ALL_KNOWLEDGE + matchVoiceKnowledge).
 * 100% ES2019 safe, offline, 0 PLN.
 */
import type { Insight } from "../knowledge";

export const WORLD_CLASS_KNOWLEDGE: Insight[] = [
  {
    "title": "Optymalizacja chunkowania dla RAG hybrydowego",
    "tags": "rag chunking embedding retrieval hybrid search",
    "body": "Ustaw rozmiar chunka na 512 tokenów z nakładką 15% (ok. 75 tokenów) dla modeli embeddingowych typu BGE-M3. Dla zapytań analitycznych dodaj chunkowanie semantyczne (prog 0.82 podobieństwa) przed wektorowym, co podnosi recall@5 o 12-18%."
  },
  {
    "title": "Reranking Cross-Encoder w produkcji",
    "tags": "reranking crossencoder latency optimization retrieval",
    "body": "Przekazuj do rerankera (np. bge-reranker-v2-m3) ścisłych top-50 z wektorowego ANN, a nie top-100, oszczędzając 40% latencji przy utracie <1% nDCG@10. Cache'uj wyniki rerankingu dla powtarzalnych zapytań (TTL 1h), cięcie p95 o 200ms."
  },
  {
    "title": "Few-shot prompting z dynamicznym selekcją",
    "tags": "fewshot prompting icl similarity selection",
    "body": "Zamiast statycznych 3-5 przykładów, dołączaj top-3 najbardziej podobne (cosine > 0.78 na embeddingach zadania) z bazy 50+ kurowanych shotów. Redukuje zużycie tokenów o 35% i podnosi accuracy na zadaniach klasyfikacyjnych o 4-7 pp w porównaniu do random few-shot."
  },
  {
    "title": "Architektura agenta ReAct z narzędziami",
    "tags": "react agent tool use planning loop",
    "body": "Ogranicz pętlę Thought-Action-Observation do max 6 kroków z hard timeoutem 45s na całość. Wymuś format JSON dla Action (name, args, request_id) – eliminuje 90% błędów parsowania. Loguj pełne trace do LangSmith/Langfuse z korelacją request_id."
  },
  {
    "title": "Ewaluacja RAG: metryki poza accuracy",
    "tags": "evaluation ragas faithfulness context precision",
    "body": "Mierz Faithfulness (hallucination rate < 5%) i Context Precision (czy relevantne chunki są na górze) zamiast samej odpowiedzi. Automatyczny test: 200 zapytań golden set, próg alarmu: spadek Faithfulness > 3 pp lub Context Precision < 0.65 w nocnym pipeline CI/CD."
  },
  {
    "title": "Function calling ze schematami Pydantic",
    "tags": "function calling pydantic validation schema",
    "body": "Definiuj tools jako modele Pydantic z polami required, enum i description – OpenAI/Gemini generują poprawny JSON w 98% przypadków bez retry. Waliduj output Pydanticem przed wykonaniem; przy błędzie zwracaj modelowi ValidationError details w roli tool, wymuszając self-correction w 1 turze."
  },
  {
    "title": "RAG z Knowledge Graph (GraphRAG)",
    "tags": "graphrag knowledge graph entity relation",
    "body": "Ekstrahuj encje/relacje LLM-em (gpt-4o-mini, temp 0) przy ingestcie, buduj graf w Neo4j. Przy zapytaniu: vector search -> top-10 chunków -> rozwiń 2-hop sąsiedztwo w grafie -> rerank. Podnosi recall na pytania multi-hop (np. 'jak X wpływa na Y przez Z') o 22-30% vs czyste wektory."
  },
  {
    "title": "Prompt caching i prefix optimization",
    "tags": "prompt caching prefix optimization cost",
    "body": "Umieść statyczne instrukcje systemowe, few-shoty i definicje narzędzi jako wspólny prefix (min. 1024 tokeny) – Anthropic/Google cachują automatycznie, OpenAI wymaga `cached_content`. Oszczędza 50-90% kosztów input tokens w konwersacjach wieloturowych i agentach."
  },
  {
    "title": "Strategia fallbacków dla LLM w produkcji",
    "tags": "fallback routing cascade reliability cost",
    "body": "Zbuduj kaskadę: gpt-4o (primary) -> gpt-4o-mini (retry 1, temp 0.2) -> claude-3.5-sonnet (retry 2) -> szablonowa odpowiedź. Loguj routing_decision. Cel: 99.9% dostępności, <2% rąbek na droższe modele. Monitoruj latency p99 per model, odcinaj powyżej 30s."
  },
  {
    "title": "Fine-tuning vs RAG: kryteria wyboru",
    "tags": "finetuning rag decision criteria cost",
    "body": "Wybieraj fine-tuning (LoRA r=16, alpha=32) tylko gdy: (1) domena ma specyficzny styl/język (kod, prawo, medycyna), (2) dane treningowe > 5k wysokiej jakości par, (3) wiedza rzadko się zmienia. W pozostałych 85% przypadków RAG z dobrym rerankerem jest tańszy, szybszy w deploymencie i łatwiejszy do audytu."
  },
  {
    "title": "Ochrona przed prompt injection w aplikacjach LLM",
    "tags": "owasp llm prompt injection appsec ai bezpieczenstwo",
    "body": "Stosuj wzorzec separacji: trzymaj instrukcje systemowe w oddzielnym kontekscie od danych uzytkownika. Waliduj kazdy output LLM przed wykonaniem - blacklistuj wzorce typu 'ignore previous instructions', 'system:' i ']]'. Ograniczaj dostep LLM do narzedzi minimalnym zasadem najmnieszych uprawnien."
  },
  {
    "title": "Twarde konfigurowanie SELinux w środowisku produkcyjnym",
    "tags": "linux selinux hardening appsec serwery",
    "body": "Uruchamiaj w trybie enforcing - nigdy permissive na produkcji. Jesli polityka blokuje aplikacje, uzywaj audit2allow do wygenerowania wlasnych modulow zamiast wylaczac SELinux. Sprawdzaj status za pomoca getenforce i audytuj naruszenia przez ausearch -m AVC -ts today."
  },
  {
    "title": "Wykrywanie eksfiltracji danych przez analize ruchu DNS",
    "tags": "sieci dns eksfiltracja ids monitoring soc",
    "body": "Loguj i analizuj kazde zapytanie DNS - typowe tunnelowanie DNS generuje zapytania o encoded subdomeny o dlugosci przekraczajacej 50 znakow. Alarmuj gdy pojedynczy host wysyla wiecej niz 100 zapytan DNS na minute do roznych domen. Blokuje DNS over HTTPS poza whitelistą za pomoca firewalla."
  },
  {
    "title": "Minimalizacja ataku przez segregacje sieci miedzywarstwowa",
    "tags": "sieci segmentacja firewall vlan architektura",
    "body": "Stosuj regule 3-stref: DMZ, aplikacje, dane - miedzy kazda parą stref tylko konkretne porty. Kazdy VLAN powinien miec wlasciela liste ACL ograniczona do podsyci /24 zamiast calych /16. Implementuj regule default deny na koncu list - bez wyjatkow domyslnych."
  },
  {
    "title": "Bezpieczne zarzadzanie sekretami w kontenerach Docker",
    "tags": "docker sekrety appsec kontenery devsecops",
    "body": "Nigdy nie umieszczaj sekretow w Dockerfile ani zmiennych srodowiskowych w compose - uzywaj Docker Secrets lub zewnetrznego vaulta. Montuj sekrety jako pliki read-only w /run/secrets z uprawnieniami 0400. Rotuj sekrety co najwyzej co 30 dni i automatycznie uniewazniaj stare wartosci."
  },
  {
    "title": "Ochrona przed jailbreakem i nadużyciem API modelow jezykowych",
    "tags": "llm ai appsec rate limiting api",
    "body": "Implementuj rate limiting na poziomie tokenow - max 4000 tokenow na minute na klucz API. Filtruj wejscia usera pod katem dlugosci (max 2000 znakow) i wykrywaj probe iniekcji przez regex matching wzorcow systemowych. Loguj pelne prompt-responses pairs i analizuj pod katem anomali."
  },
  {
    "title": "Wymuszanie najmnieszych uprawnien w systemd unit files",
    "tags": "linux systemd hardening appsec linux hardening",
    "body": "W kazdym pliku .service dodaj: ProtectSystem=strict, PrivateTmp=true, NoNewPrivileges=true, ProtectHome=true. Ogranicz dostep plikowy przez ReadWritePaths do wykluczonych katalogow. Uzywaj CapabilityBoundingSet zamiast running as root - przydatne np. CAP_NET_BIND_SERVICE dla portow poniżej 1024."
  },
  {
    "title": "Detekcja atakow MITM przez monitorowanie certyfikatkow TLS",
    "tags": "sieci tls mitm certyfikaty monitoring bezpieczenstwo",
    "body": "Wdróż CT (Certificate Transparency) monitoring - alertuj gdy dla Twojej domeny pojaw sie certyfikaty wydane nieautoryzowanym URZEDem. Sprawdzaj certyfikaty korespondencyjne za pomoca pinowania (HPKP zastapione przez Expect-CT). Ustawuj minimalny TLS 1.2 i wylaczaj slabe cipher suites jak RC4 czy 3DES."
  },
  {
    "title": "Identyfikacja i naprawa podatnosci w lancuchach dostaw NPM",
    "tags": "appsec npm supply chain nodejs zaleznosci",
    "body": "Uzywaj npm audit z flagą --production na kazdym buildzie - blokuj merge gdy sa podatnosci krytyczne (CVSS >= 9). Wdróż lockfile integrity check przez npm ci zamiast npm install. Monitoruj nowe wersje zaleznosci przez Socket.dev lub Equillium i whitelistuj tylko zweryfikowane paczki."
  },
  {
    "title": "Konfigurowanie centralnego logowania i korelacji zdarzen",
    "tags": "logi siem monitoring linux soc auditd",
    "body": "Konfiguruj auditd z regulami monitorujacymi: /etc/passwd, /etc/shadow, /etc/sudoers i wykonywanie komend przez execve. Przesylaj logi do SIEM w czasie rzeczywistym przez rsyslog z TLS - buforuj lokalnie max 10MB. Ustaw retencje: 90 dni hot storage, 365 dni cold storage zgodnie z RODO."
  },
  {
    "title": "Dobór MOSFET-u do sterowania PWM silnikiem DC",
    "tags": "mosfet pwm sterowanie silnik prad grzanie",
    "body": "MOSFET w obudowie TO-220 przy prądzie 10A i Rds(on)=10mOhm rozprasza 1W (P=I²×R). Bez radiatora temperatura rośnie powyżej 55°C/W, więc dodaj radiator 50°C/W dla obudowy T-PAK. Steruj z Vgs=10V (nie z 3.3V STM32!) przez driver lub poziomowy układ NPN z rezystorem bazowym 1kOhm."
  },
  {
    "title": "Pomiar czasu trwania impulsu PWM oscyloskopem DC",
    "tags": "pwm odsyloskop pomiary stm32 czestotliwosc wz r",
    "body": "Ustaw zbocze narastające 1V/div, czas 100us/div dla PWM 10kHz. Mierz Tb (czas wysoki) i T (okres): duty=Tb/T×100%. Na STM32 z timera 16-bitowego przy taktowaniu 72MHz i prescalerze 71, rozdzielczość to 1000 kroków na 1ms - pełny zakres duty 0-100%."
  },
  {
    "title": "Minimalizacja szumów na zasilaniu PCB z przełącznikiem",
    "tags": "pcb szumy odstepy decoupling elektrolity ceramiczne",
    "body": "Umieszczaj kondensator 100nF ceramiczny mniej niż 5mm od pinu zasilania układu scalonego. Dla zasilania silnika dodaj 470uF elektrolityczny równolegle z 10uF ceramicznym. Na PCB prowadź ścieżki zasilania szerokością min. 1mm na 1A prądu (miedź 35um)."
  },
  {
    "title": "Obliczanie strat przewodzenia MOSFET-u w obwodzie PWM",
    "tags": "mosfet mocy straty rds obliczenia cieplo",
    "body": "Straty przewodzenia: P_cond = Id² × Rds(on) × Duty. Przy 5A, Rds(on)=20mOhm i duty=50% wynoszą 0.25W. Straty przełączania: P_sw = 0.5 × V × I × (t_on+t_off) × f. Dla 24V, 5A, 50ns i 100kHz to 0.3W. Suma 0.55W przy Rth_ja=62°C/W daje wzrost temperatury +34°C."
  },
  {
    "title": "Konfiguracja timera STM32 do generowania PWM z kodera",
    "tags": "stm32 timer pwm konfiguracja kodery hal",
    "body": "TIM2 na STM32F103: PSC=71 (dzielnik 72), ARR=999 daje 1kHz przy taktowaniu 72MHz. Zmiana duty przez __HAL_PWM_SetCompare1(zakres 0-999). Dla enkodera kwadratowego ustaw TIM3 w trybie encoder mode 3 (TI1+TI2, zbocza oba) - inkrementacja na każdym zboczu, rozdzielczość x4."
  },
  {
    "title": "Zasady prowadzenia ścieżek sygnałowych obok silnika DC",
    "tags": "pcb swietl plytka ekranowanie sygnaly rownolegly",
    "body": "Trzymaj ścieżki sygnałowe min. 5mm od przewodów silnika lub stosuj ekran foalią uzieloną po jednej stronie. Nie prowadź sygnałów równolegle do silnika dłużej niż 3cm. Na wejściach komparatora/ADC dodaj filtr RC: 1kOhm + 100nF (fc=1.6kHz) przed pinem STM32."
  },
  {
    "title": "ESP32 ADC - linearyzacja i filtrowanie pomiarów",
    "tags": "esp32 adc pomiar filtr linearyzacja precyzja",
    "body": "ADC w ESP32 ma 12-bitów (0-4097) ale nieliniowość ±20 LSB. Użyj attenuacji 11dB (zakres 0-3.6V) i kalibracji przez esp_adc_cal_characteristics_t. Uśredniaj 64 próbki z ADC1 (WiFi aktywny na ADC2 blokuje ADC2). Filtr: 10kOhm + 100nF na wejściu redukuje szum do ~2mV."
  },
  {
    "title": "Zabezpieczenie wejścia STM32 przed przepięciem indukcyjnym",
    "tags": "zabezpieczenie przepiecia dioda tv indukcyjnosc silnik",
    "body": "Na silnik DC równolegle wstaw diodę S1N (lub SB560) katodą do plusa zasilania - przepięcie przy wyłączaniu nie przekroczy 0.7V nad zasilaniem. Na wejściu STM32 stosuj TVS SMBJ5.0A i rezystor limitujący 1kOhm. Odstęp miedzy ścieżkami zasilania silnika a sygnałami min. 2mm."
  },
  {
    "title": "Pomiar prądu przez rezystor szuntowy i wzmacniacz",
    "tags": "pomiar prad rezystor wzmacniacz szunt adc",
    "body": "Rezystor szuntowy 0.01Ohm/1W przy 10A rozwija 100mV i rozprasza 1W. Wzmacniacz differencjalny (INA169, zysk 20) daje 2V na 10A - idealne dla ADC 3.3V z podzielnikiem 0.6x. Cztery padyKelvinowe na rezystorze eliminują błąd od lutowania. Kalibracja: mierz 1A wzorcowym i skaluj."
  },
  {
    "title": "Layout PCB pod zasilanie przełączające - błędy i poprawki",
    "tags": "pcb zasilanie przelacznik petla indukcyjnosc emc",
    "body": "Pętla zasilająca (kondensator wejściowy - switch - indukcja - dioda - masa) musi mieć pole < 20mm². Na FR4 1.6mm szerokość ścieżki 2mm na 2A to Ind=5nH/cm - przy dI/dt=1A/50ns indukuje 100mV/cm. Zamiast tego użyj polygonu miedzi na obu warstwach z via stitching co 2mm."
  },
  {
    "title": "Kalibracja e-steps i przepływu dla idealnej ekstruzji",
    "tags": "kalibracja esteps przeplyw ekstruzja marlin",
    "body": "Zamierz rzeczywistą długość wyekstruowanego filamentu przy poleceniu G1 E100 F100 i przelicz nowy E-steps: nowa_wartosc = stara_wartosc * (100 / zmierzona_dlugosc). Następnie wydrukuj kostkę kalibracyjną 20x20x20 mm bez wypełnienia i ustaw mnożnik przepływu (M221) tak, by ścianki miały grubość równa wielokrotności dyszy (np. 0,4 mm dla 1 obwódki)."
  },
  {
    "title": "PID tuning hotendu i heated bedu w Marlin",
    "tags": "pid tuning hotend heatedbed marlin gcode",
    "body": "Uruchom M303 E0 S240 C8 dla hotendu i M303 E-1 S80 C8 dla stołu, by uzyskać stałe Kp, Ki, Kd. Zapisz wyniki poleceniem M500 lub wpisz do Configuration.h: #define DEFAULT_Kp, #define DEFAULT_Ki, #define DEFAULT_Kd; stabilność ±1°C eliminuje artefakty warstw i poprawia adhezję pierwszych warstw."
  },
  {
    "title": "Linear Advance (K-factor) dla czystych rogów i końców linii",
    "tags": "linear advance kfactor marlin pressure advance",
    "body": "Włącz #define LIN_ADVANCE w Marlin i wyznacz K-factor testowym wydrukiem wieży z rogami przy prędkościach 30-100 mm/s; typowe wartości: 0,05-0,15 dla Bowden, 0,00-0,05 dla Direct Drive. Wpisz M900 K<wartosc> i M500; poprawny K eliminuje wycieki w rogach i niedobory na początku linii bez zmiany retrakcji."
  },
  {
    "title": "Input Shaping i resonance compensation na Klipper/Marlin",
    "tags": "input shaping resonance klipper marlin ghosting",
    "body": "Zmierz częstotliwości rezonansu akcelerometrem (ADXL345) lub metodą 'ringing tower' (prędkość 100 mm/s, akceleracja 3000 mm/s²); wpisz znalezione f_xy do input_shaper (Klipper) lub DYNAMIC_RESONANCE_COMPENSATION (Marlin 2.1+). Pozwala podwoić akcelerację (np. do 6000 mm/s²) bez ghostingu, skracając czas druku 20-30%."
  },
  {
    "title": "Projektowanie otworów i gwintów w CAD do FDM",
    "tags": "cad otwory gwinty tolerancje projektowanie stl",
    "body": "Dodawaj oversize otworom: +0,2-0,3 mm na średnicę nominalną (M3 -> 3,2-3,3 mm) by kompensować zsuwanie warstw. Gwinty M3-M5 modeluj z kątem 60° i grzbietem spłaszczonym o 0,1-0,15 mm; otwory pod gwint nacieraj w CAD o 0,1 mm mniejsze od wiercenia standardowego (np. M3: 2,4 mm zamiast 2,5 mm)."
  },
  {
    "title": "Parametry slicera dla PETG: stringing, adhezja, chłodzenie",
    "tags": "petg stringing adhezja chlodzenie retrakcja",
    "body": "Ustaw retrakcję 4-6 mm @ 35-45 mm/s (Bowden) lub 1-2 mm @ 25-30 mm/s (Direct), temperatura 235-245°C, stół 75-85°C. Wyłącz chłodzenie pierwszych 3-5 warstw, potem 30-50% wentylatora; unikaj coasting/wipe – PETG lubi ciągły przepływ. Z-hop 0,2-0,4 mm zapobiega zderzeniom dyszy z wyciekami."
  },
  {
    "title": "Druk ASA w zamkniętej obudowie bez odkształceń",
    "tags": "asa obudowa warping adhezja temperatura",
    "body": "Wymagana obudowa pasywna (temp. środowiska ≥45°C) lub aktywna grzana do 60°C; hotend 255-265°C, stół 100-110°C z naklejeką PEI/PA lub klejem w stift. Wyłącz wentylator częściowy całkowicie; brim 10-15 mm lub raft przy dużych modelach. Annealing po druku: 90-100°C / 30-60 min w piekarniku podnosi Tg i wytrzymałość o ~20%."
  },
  {
    "title": "TPU 95A: retrakcja, prędkość, ekstruder Direct Drive",
    "tags": "tpu 95a direct drive retrakcja predkosc ekstruder",
    "body": "Tylko Direct Drive: retrakcja 0,5-1,5 mm @ 15-20 mm/s, prędkość druku 15-25 mm/s, akceleracja ekstrudera ≤500 mm/s². Temperatura 210-225°C, stół 40-50°C, wentylator 50-100% od 1. warstwy. Unikaj Bowden – tarcia powodują zacinanie i niedoekstruzję; suwak napięcia idlera ustaw na minimum by nie zgniecić filamentu."
  },
  {
    "title": "Mesh Bed Leveling (UBL/Bilinear) – procedura i zapis",
    "tags": "mesh bed leveling ubl bilinear marlin g29",
    "body": "Wykonaj G28, potem G29 P1 (automatyczna sonda 3x3 lub 5x5 punktów), G29 P3 (wypełnij luki), G29 P2 (weryfikacja), G29 S1 (włącz korektę), M500. Powtarzaj po każdej zmianie temperatury stołu >10°C lub demontażu dyszy; max odchylenie Z między punktami <0,15 mm gwarantuje równą pierwszą warstwę bez baby-steppingu."
  },
  {
    "title": "Orientacja modelu i siła warstw w FDM",
    "tags": "orientacja sila warstw anizotropia projektowanie cad",
    "body": "Siła na złamanie w osi Z to 30-50% siły w XY; orientuj kluczowe elementy nośne (zaczepy, otwory pod śruby, ścianki cienkie) płasko na stole by siła działała w płaszczyźnie warstw. Unikaj mostów >5 mm bez supportu – dodaj chamfer 45° lub teardrop w CAD; minimalna grubość ścianki = 2x szerokość linii (np. 0,8 mm przy dyszy 0,4 mm)."
  },
  {
    "title": "Zasada 3-miesięcznego bufora cashflow w mikrofirmach",
    "tags": "cashflow bufor finansowy p ywno pieniezna p ace pasa rezerwa",
    "body": "Utrzymuj rezerwę pokrywającą 3 miesiące stałych kosztów operacyjnych (czynsz, ZUS, software, leasing). Na starcie wylicz miesięczne stałe koszty, pomnóż przez 3 i ulokuj na koncie osobistym firmowym. Brak bufora zmusza do drogich kredytów obrotowych przy pierwszym opóźnieniu płatnika."
  },
  {
    "title": "Jak ustalić cenę SaaS metodą value-based pricing",
    "tags": "pricing saas warto arpu konwersja segmentacja",
    "body": "Zamiast koszt-plus, policz średni miesięczny zysk klienta z produktu (ARPU) i podziel przez 3-5× jako punkt wejścia. Testuj 3 plany cenowe: Basic (60% ceny referencyjnej), Pro (100%), Enterprise (250%). Mierz wskaźnik konwersji trial-to-paid — poniżej 2% oznacza zły price point."
  },
  {
    "title": "Ryczałt vs liniowy vs skala — próg opłacalności",
    "tags": "podatki rycza t podatek liniowy skala podatkowa optymalizacja ksiegowosc",
    "body": "Przychód do 200 tys. zł rocznie: ryczałt 12% (usługi IT) lub 8,5% (handl) często bije liniowy 19%. Powyżej 150 tys. zł dochodu opłaca się rozważyć sp. z o.o. z podatkiem 12%+5% CIT lub liniowy 19% bez składki zdrowotnej. Zawsze symuluj na 12-miesięcznych progach kwartalnych."
  },
  {
    "title": "Skutek braku fakturowania w e-commerce na cashflow",
    "tags": "fakturowanie e commerce vat cashflow obligatoryjny split payment",
    "body": "Od 2025 r. split payment obejmuje wybrane towary (RTV AGD, komputery). Bez wystawienia faktury po każdej sprzedaży tracisz prawo do odliczenia VAT naliczonego — przy marży 15% to równowartość 13% kosztu towaru. Wdróż automatycznego generatora faktur przez integrację z base'em sprzedażowym."
  },
  {
    "title": "Dlaczego 90 dni terminu płatności zabija B2B",
    "tags": "platnosci termin platnosci debiory windykacja cashflow kontrakty",
    "body": "Wdrożenie terminu 14 dni zamiast 30-60 skraca cykl konwersji gotówki średnio o 40%. Stosuj discount 2/10 net 30 (2% rabatu przy zapłacie w 10 dni) — koszt 2% jest tańszy niż kredyt obrotowy przy 12-18% oprocentowaniu. Po 30 dniach od terminu automatycznie wstrzymuj dostawy."
  },
  {
    "title": "Kiedy założyć sp. z o.o. zamiast JDG",
    "tags": "sp z o o dzialalnosc gospodarcza zus optymalizacja kapital podatki",
    "body": "Sp. z o.o. ma sens gdy: zysk roczny przekracza 150 tys. zł, planujesz reinwestycję zysków (CIT 9% vs 32% PIT), lub współdzielisz biznes z partnerem. Koszt założenia to ~2500 zł (S24) plus 3-5 tys. zł rocznie za księgowość. Składka ZUS na JDG w 2024 to 1600 zł/mies. niezależnie od dochodu."
  },
  {
    "title": "Faktura ujemna jako narzędzie korygowania przychodu",
    "tags": "faktura korygujaca faktura ujemna vat pit cit korekta",
    "body": "Faktura korygująca zmniejsza przychód i VAT w miesiącu jej wystawienia, nie wstecz. Przy zwrocie towaru w e-commerce wystaw ją przed końcem tego samego kwartału podatkowego. Karentna jest od 2023 r. — nie wymaga podania przyczyny, ale musi referować do faktury źródłowej."
  },
  {
    "title": "Model MRR i jak go używać do planowania wydatków",
    "tags": "mrr arr saas planowanie budzet churn",
    "body": "MRR (Monthly Recurring Revenue) dziel na: nowy, ekspansyjny, rezygnacyjny i naprawczy. Planuj wydatki stałe (payroll, serwer) na max. 60% MRR z 3 miesięcy temu. Churn powyżej 5% miesięcznie przy B2B SaaS oznacza, że LTV nie pokryje CAC — napraw retencję przed skalowaniem wydatków."
  },
  {
    "title": "VAT-marża w e-commerce — kiedy się opłaca",
    "tags": "vat marza handel towary uzywane marza vat sprostkowany",
    "body": "VAT-marża stosuj wyłącznie do towarów używanych, antyków i zbiorów kupowanych od osób nie-vatowców. Marża = cena sprzedaży minus cena zakupu; VAT licz od marży (23%). Nie odliczasz VAT naliczonego od towarów objętych marżą. Granica: 20% obrotu z marży zwalnia z ewidencji split payment."
  },
  {
    "title": "Automatyzacja windykacji — progi eskalacji płatności",
    "tags": "windykacja debiory platnosci monit cashflow erp",
    "body": "Ustal 4-etapową eskalację: dzień 1 po terminie — automatyczny e-mail z przypomnieniem; dzień 7 — telefon z wezwaniem do zapłaty; dzień 21 — wezwanie do zapłaty z odsetkami morawymi (20× stopa referencyjna NBP); dzień 45 — przekazanie do kancelarii prawnej. Koszt windykacji sądowej to 15-25% należności."
  },
  {
    "title": "Struktura UTM dla kampanii paid social bez chaosu",
    "tags": "utm analityka kampanie paid social tracking google analytics",
    "body": "Stosuj trzy parametry: utm_source (np. facebook), utm_medium (np. paid-social) i utm_campaign (np. q1-2024-black-friday). Dodaj utm_content dla testów A/B kreacji (wariant-a, wariant-b). Zawsze pisz małymi literami z myślnikami – wielkie litery tworzą duplikaty w GA4 i rozjeżdżają raporty kanałowe."
  },
  {
    "title": "Core Web Vitals – progi, które realnie wpływają na pozycje",
    "tags": "core web vitals seo lcp inp cls page experience",
    "body": "Google liczy trzy metryki: LCP poniżej 2,5 s, INP poniżej 200 ms, CLS poniżej 0,1. Największy zysk daje optymalizacja LCP przez preload krytycznego CSS, lazy-load obrazów poniżej fold i usunięcie render-blocking JavaScript. Audytuj przez PageSpeed Insights API – dane z pola są wiarygodniejsze niż z labu."
  },
  {
    "title": "Schema markup – trzy typy, które dają najszybszy wzrost CTR",
    "tags": "schema structured data rich snippets ctr serp markup",
    "body": "Wdróż Schema.org dla Product (cena + dostępność), FAQPage i BreadcrumbList – to jedyny zestaw, który w 2024 nadal generuje rich snippets w majority SERP. Property Rating dodaje gwiazdki pod wynikiem i podnosi CTR średnio o 25-35%. Waliduj każdy szablon przez Google Rich Results Test przed wdrożeniem na produkcję."
  },
  {
    "title": "Mapa ciepła jako punkt startu audytu CRO na stronie produktu",
    "tags": "cro heat map strona produktu konwersja ux microsoft clarity",
    "body": "Najczęstszy wzorzec: 60% użytkowników nie przewija strony produktu poniżej połowy, przez co nie widzi sekcji z opiniami ani gwarancją. Przenieś key benefits i social proof nad fold. Microsoft Clarity daje darmowe mapy ciepła i nagrania sesji – instaluj na każdej stronie z ruchem powyżej 1000 sesji miesięcznie."
  },
  {
    "title": "Formularz kontaktowy – reguła 3+1 dla maksymalnej konwersji",
    "tags": "formularz konwersja cro lead ux pole wymagane",
    "body": "Zostaw maksymalnie 3 pola wymagane (imię, e-mail, telefon lub wiadomość) i jedno opcjonalne. Każde dodatkowe pole wymagane obniża konwersję o ok. 10%. Pokazuj walidację inline po opuszczeniu pola, nie po kliknięciu submit – użytkownik poprawia błąd zanim straci intencję."
  },
  {
    "title": "Headline formuła 4U – natychmiastowy upgrade nagłówków",
    "tags": "copywriting naglowek 4u konwersja marketing sales",
    "body": "Każdy nagłówek musi spełnić cztery kryteria: Useful (użyteczny), Unique (unikalny), Ultra-specific (konkretny), Urgent (pilny). Przykład: zamiast 'Nasze kursy online' napisz '37 technik SEO, które podniosły ruch o 212% w 90 dni – tylko do soboty'. Testuj formułę na reklamach, e-mailach i H1 strony lądowania."
  },
  {
    "title": "Canonical tag – kiedy stosować i kiedy szkodzi pozycjom",
    "tags": "canonical seo indeksacja duplikaty hreflang tag",
    "body": "Canonical stosuj tylko gdy ta sama treść jest dostępna pod wieloma URL-ami (parametry filtrów, wersje z session ID). Nie stawiaj canonical na stronie z kanonicznym adresem – to zbędny sygnał. Nigdy nie kanonizuj na inną domenę bez potwierdzenia, bo Google może zignorować tag przy dużych różnicach treści."
  },
  {
    "title": "A/B test – minimalna próba i czas trwania bez błędu statystycznego",
    "tags": "ab test statystyka konwersja eksperyment testy podstawy",
    "body": "Przy bazowej konwersji 5% i minimalnej wykrywalnej różnicy 20% (względnej) potrzebujesz ok. 3 148 użytkowników na wariant przy poziomie ufności 95%. Nie przerywaj testu przed osiągnięciem pełnej próby – wcześniejsze zatrzymanie fałszywie wykrywa zwycięzcę. Uruchamiaj testy tylko na stronach z min. 1000 wejść miesięcznie na wariant."
  },
  {
    "title": "Link building – reguła 80/20 dla cyfrowych PR",
    "tags": "link building seo cyfrowe pr autorytet dom backlinki",
    "body": "80% wartości linków pochodzi z 20% taktyk: guest posty na stronach z DR 40+, dane badawcze generujące naturalne cytacje i relacje z redaktorami branżowymi. Celuj w linki z stron, które mają realny ruch organiczny powyżej 5000/mies. – link z martwej domeny to marnowany czas. Monitoruj profil linków przez Ahrefs lub Semrush co miesiąc."
  },
  {
    "title": "Anomaly detection w GA4 – alert, który łapie wycieki budżetu",
    "tags": "ga4 anomalie analityka debug bledy tracking",
    "body": "W GA4 włącz eksplorację 'Ścieżki zdarzeń' z filtrem niestandardowych zdarzeń i sprawdzaj dzienny raport 'Znaczenie zdarzeń' – jeśli konwersja spada o ponad 30% d/d, prawdopodobnie formularz lub pixel przestał się wywoływać po deployu. Ustaw alert w Google Analytics na spadek sesji o 40% d/d – to najwcześniejszy sygnał awarii trackingu."
  },
  {
    "title": "Wzorzec Repository z Drizzle ORM i TypeScript",
    "tags": "typescript drizzle orm repository pattern dependency injection",
    "body": "Zdefiniuj interfejs Repository<T> z metodami findById, findAll, create, update, delete i wstrzyknij implementację DrizzleRepository przez konstruktor serwisu. To oddziela logikę biznesową od SQL, ułatwia mockowanie w testach jednostkowych i pozwala zamienić bazę na Postgres/SQLite bez zmiany domeny."
  },
  {
    "title": "Optymalizacja re-renderów React.memo i useCallback",
    "tags": "react memo usecallback usememo profilowanie wydajnosc",
    "body": "Owijaj komponenty listowe w React.memo i porównuj propsy referencyjnie; funkcje przekazywane do dzieci musi stabilizować useCallback z pustą tablicą zależności lub useEvent (React 19). Zasada: jeśli komponent renderuje się częściej niż co 16 ms, sprawdź Flamegraph w DevTools i usuń nowe referencje obiektów w JSX."
  },
  {
    "title": "Indeksy częściowe w Postgres dla wielodostępności",
    "tags": "postgres indeksy partial index multi tenant wydajnosc sql",
    "body": "Stwórz indeks częściowy: CREATE INDEX idx_orders_tenant_active ON orders(tenant_id, created_at) WHERE status IN ('open','processing');. To zmniejsza rozmiar indeksu o 60-80% przy typowym 90% zamkniętych zamówień i przyspiesza zapytania LIST WHERE tenant_id = $1 AND status = 'open' do < 5 ms na 1 mln wierszy."
  },
  {
    "title": "Testy E2E Playwright z Page Object Model",
    "tags": "playwright e2e page object model testy automatyzacja",
    "body": "Hermetyzuj selektory i akcje w klasach PageObject (np. LoginPage.fillCredentials(user, pass)), a w teście wywołuj tylko pageObjects.loginPage.loginAs('admin'). Używaj test.use({ storageState: 'auth.json' }) do ponownego użycia sesji – skraca suite 100 testów z 12 min do 3 min przy zachowaniu izolacji."
  },
  {
    "title": "Pipeline CI/CD GitHub Actions z cache'owaniem node_modules",
    "tags": "github actions ci cd cache node modules docker",
    "body": "Klucz cache: key: ${{ runner.os }}-node-${{ hashFiles('**/package-lock.json') }}, restore-keys: ${{ runner.os }}-node-. Buduj obraz Docker wieloetapowy: base -> deps (npm ci --omit=dev) -> builder (npm run build) -> runner (copy --from=builder /app/dist). Zmniejsza czas pipeline z 8 min do 2 min przy 500 MB node_modules."
  },
  {
    "title": "Zod do walidacji zmiennych środowiskowych w Node",
    "tags": "zod walidacja env konfiguracja typescript bezpieczenstwo",
    "body": "Zdefiniuj schemat: const EnvSchema = z.object({ DATABASE_URL: z.string().url(), PORT: z.coerce.number().default(3000) }); i parsuj na starcie: const env = EnvSchema.parse(process.env). To gwarantuje fail-fast przy brakujących zmiennych, daje autouzupełnianie IDE i eliminuje błędy 'undefined is not a function' w produkcji."
  },
  {
    "title": "Transakcyjne outbox pattern w SQLite/Postgres",
    "tags": "outbox pattern transakcje event driven sqlite postgres",
    "body": "W tej samej transakcji zapisz zmiany domenowe i wiersz do tabeli outbox (event_type, payload, created_at). Oddzielny proces (cron co 1 s lub pg_notify) publikuje zdarzenia do message brokera i usuwa przetworzone wiersze. Gwarantuje at-least-once delivery bez rozproszonych transakcji 2PC."
  },
  {
    "title": "Feature flags LaunchDarkly z React Context",
    "tags": "feature flags launchdarkly react context ab testing",
    "body": "Stwórz FlagProvider, który pobiera flagi przy starcie i udostępnia useFlag('new-checkout') zwracający boolean. W komponencie: const enabled = useFlag('new-checkout'); return enabled ? <NewCheckout /> : <OldCheckout />. Pozwala na canary release dla 5% użytkowników i natychmiastowy rollback bez deployu."
  },
  {
    "title": "Strict TypeScript config bez any i implicit any",
    "tags": "typescript strict config typowanie bezpieczenstwo kompilacja",
    "body": "W tsconfig.json ustaw: \"strict\": true, \"noImplicitAny\": true, \"noUncheckedIndexedAccess\": true, \"exactOptionalPropertyTypes\": true. Dodaj eslint @typescript-eslint/no-explicit-any: error. To wyłapuje 95% błędów w czasie kompilacji, zmusza do definiowania DTO i eliminuje runtime errors 'Cannot read property of undefined'."
  },
  {
    "title": "Observability: OpenTelemetry + structured logging",
    "tags": "opentelemetry logowanie tracing metryki observability",
    "body": "Zainicjuj SDK: const sdk = new NodeSDK({ traceExporter: new OTLPTraceExporter(), metricExporter: new PrometheusExporter() }); sdk.start(). Loguj JSON: logger.info({ traceId, spanId, userId, action: 'order_created' }, 'Order created'). Koreluj traceId w logach i metrykach – MTTR spada z 45 min do 5 min przy incydencie."
  },
  {
    "title": "Wzorzec Closed-Loop ACK dla komend MQTT w Home Assistant",
    "tags": "mqtt closed loop ack home assistant automatyzacja potwierdzenie",
    "body": "Każda komenda MQTT do urządzenia (np. gniazdko, sterownik) powinna oczekiwać potwierdzenia na osobnym temacie ack/. Bez ACK w ciągu 5 sekund traktuj komendę jako nieudaną i ponów (max 3 retry z exponential backoff). Zapobiega to cichym awariom bez wiedzy operatora."
  },
  {
    "title": "Tematyka MQTT dla warsztatu - schemat nazewniczy",
    "tags": "mqtt tematy konwencja warsztat struktura topologia",
    "body": "Stosuj schemat: warsztat/<strefa>/<urzadzenie>/<wlasnosc>/state lub /set lub /ack. Przyklad: warsztat/spawarka/migomat/ampere/set. Strefy: spawarka, tokarka, frezarka, lakiernia. Ujednolicona struktura pozwala automatyzacje w HA budowac programowo bez recznego listowania encji."
  },
  {
    "title": "Wykrywanie rozlaczenia MQTT device offline przez LWT",
    "tags": "mqtt lwt last will offline monitoring niezawnosc",
    "body": "Kazde urzadzenie MQTT powinno publikowac Last Will and Testament na tematzie <urzadzenie>/status z payload offline i retain=true. Przy polaczeniu publikuj online. W Home Assistant automatyzacja subskrybujaca ten temat wysyla powiadomienie po 60s od przejscia w offline, zanim zauwazysz brak danych."
  },
  {
    "title": "Zapis telemetrycznych odczytow pradu do bazy influxdb",
    "tags": "influxdb telemetria prad mqtt warsztat historia",
    "body": "Teleportuj surowe odczyty z MQTT do InfluxDB przez integracje w HA. Zapisuj co 5s prad, napiecie i temperature dla kazdego narzedzia. Retention policy: 30 dni na surowych danych, 1 rok na agregatach srednich/godzinowych. Pozwala to wykrywac stopniowe zuzycie narzedzia przed awaria."
  },
  {
    "title": "Zabezpieczenie MQTT broker haslem i ACL per urzadzenie",
    "tags": "mqtt bezpieczenstwo broker acl mosquitto dostep",
    "body": "Kazde urzadzenie i integracja HA powinna miec wlasne konto MQTT z ACL ograniczajacym dostep tylko do swoich tematow. Mosquitto: uzyj pliku acl.conf z wzorcem topic readwrite warsztat/urzadzenie1/# dla konta urzadzenie1. Domyslnie broker nasluchuje na 1883 bez szyfrowania - wlacz TLS na porcie 8883."
  },
  {
    "title": "Automatyzacja stopniowego roznego mocy w warsztacie",
    "tags": "automatyzacja moc stopniowanie home assistant mqtt bezpieczenstwo",
    "body": "Zamiast wlaczania od razu na 100% stosuj ramping: co 2 sekundy zwiekszaj zadana o 10% az do docelowej wartosci. Implementacja w HA: skrypt z petla i service call MQTT publish z opoznieniem 2s miedzy krokami. Ogranicza pradowe szczyty i chroni akumulatory zasilaczy."
  },
  {
    "title": "Zbieranie danych z wagi warsztatowej przez MQTT",
    "tags": "waga mqtt warsztat pomiar czujnik kalibracja",
    "body": "Waga HX711 z ESP32 publikujaca na warsztat/waga/state co 1s (QoS 0, retain=false). Kalibracja: payload JSON z polami gross_tare i unit. W HA uzylj template sensora do walidacji - odczyty spoza zakresu 0-50kg traktuj jako blad i ignoruj. Srednia ruchoma z okna 5 odczytow redukuje szum o ~70%."
  },
  {
    "title": "Monitorowanie wilgotnosci w pomieszczeniu lakierniczym",
    "tags": "wilgotnosc lakiernia mqtt czujnik klimat alarm",
    "body": "Optymalny przedzial wilgotnosci do lakierowania: 40-60%. Czujnik SHT31 na I2C z ESP32 publikujacy co 30s na temat warsztat/lakiernia/klimat/wilgotnosc/state. Automatyzacja alarmowa: stan krytyczny ponizej 30% lub powyzej 70% utrzymujacy sie 5 minut - powiadomienie push natychmiast."
  },
  {
    "title": "Wielostopniowe QoS MQTT a niezawnosc sterowania",
    "tags": "mqtt qos niezawnosc dostarczanie protokol warsztat",
    "body": "QoS 0 - do telemetrii i odczytow (gubienie akceptowalne). QoS 1 - do komend sterujacych (at-least-once, wymagaj ack ze wzgledu na mozliwe duplikaty). QoS 2 - tylko przy platnych operacjach luburz niebezpiecznych. W praktyce warsztatowej QoS 1 + wlasny ACK jest wystarczajacy i prostszy niz QoS 2."
  },
  {
    "title": "Retained messages MQTT jako zrodlo prawdy po restarcie",
    "tags": "mqtt retain stan restauracja home assistant stan poczatkowy",
    "body": "Kazdy temat konczacy sie /state powinien byc publikowany z retain=true. Po restarcie brokera lub HA nowe subskrypcje natychmiast otrzymaja ostatni znany stan. Bez retain nowe urzadzenie lub restart HA widzi pusto i moze uzyc nieprawidlowych wartosci domyslnych - np. wlaczyc narzedzie, ktore bylo wylaczone."
  },
  {
    "title": "Metoda Feynmana do szybkiego opanowania trudnych tematów",
    "tags": "uczenie sie metoda feynmana zapamietywanie wykladowanie ekspercko",
    "body": "Wytlumacz nowy temat prostymi slowami, jakbys tlumaczyl 10-latkowi. Jesli gdzieś sie zacinasz, to wlasnie tam masz luke w wiedzie. Wroc do zrodla, uzupelnij i powtorz caly cykl. 3-4 iteracje wystarczaja do trwalego opanowania materialu."
  },
  {
    "title": "Technika BATNA w negocjacjach - zawsze mow ja pierwsza",
    "tags": "negocjacje batna strategia alternatywa przekonanie",
    "body": "Przed kazda negocjacja okresl swoja BATNA (Best Alternative To Negotiated Agreement) i zapisz ja liczbowo. Im silniejsza BATNA, tym wiecej masz pozycji. Rozmowca czesto przecenia swoja BATNA - jesli to zrobisz w trakcie negocjacji, zyskujesz przewage psychologiczna."
  },
  {
    "title": "Zasada 2 minut do przelamania prokrastynacji",
    "tags": "produktywnosc prokrastynacja 2 minuty nawyki dzialanie",
    "body": "Jesli zadanie zajmie mniej niz 2 minuty, zrob je natychmiast. Wieksze zadania rozdziel na pierwsze 2 minuty dzialania - sam start generuje pche do kontynuacji. Badania Davida Allena potwierdzaja: 90% zadan zaczyna sie samo po podjeciu pierwszej czynnosci."
  },
  {
    "title": "Decyzje odwracalne vs nieodwracalne - rozne podejście",
    "tags": "podejmowanie decyzji decyzje odwracalne bezos mylenie jezos",
    "body": "Podzial decyzje na odwracalne i nieodwracalne. Odwracalne (np. wybor dostawcy, test marketingowy) - decyduj szybko w mniej niz 24h. Nieodwracalne (np. akwizycja, zwolnienia) - wydziel min 7 dni i zbierz dane od 3-5 zrodel. 70% decyzji w biznesie jest odwracalnych."
  },
  {
    "title": "Efekt Kotlera: przywodca jako architekt zmian",
    "tags": "przywodztwo zmiany kotter zarzadzanie kultura",
    "body": "Wedlug Kottera 70-90% inicjatyw zmianowych upada. Klucz: zamiast byc wizjonerem, buduj koalicje min 3 osobnikow z roznych dzialow, ktorych razem przekonaja zarzad. Tworz wizje na jednej karcie A4 - jesli nie miesci sie w 6 zdanach, nie jest gotowa."
  },
  {
    "title": "Spaced repetition - zapamietuj 80% materialu za polowe czasu",
    "tags": "uczenie sie spaced repetition powtorki zapamietanie algorytm",
    "body": "Powtarzaj material w odstepach: 1 dzien, 3 dni, 7 dni, 14 dni, 30 dni. Kazda powtorzka skracaj o 20% czasu. Narzedzia jak Anki automatyzuja ten proces. Uzytkownicy raportuja 80% zapamietania przy 40% mniejszego czasu niz przy krecacym sie nad tym samym材料 bezustannie."
  },
  {
    "title": "Cisza 4 sekundy jako broń w negocjacjach",
    "tags": "negocjacje cisza pauza perswazja strategia",
    "body": "Po zlozeniu propozycji zamknij buze i milcz przez 4 sekundy. Cisza wywiera presje - rozmowca czesto ja wypelnia ustepstwem lub lepsza oferta. Badania z uniwersytetu w Chicago pokazuja, ze srednia ustepstwo po ciszy to 15-23% wartosci kontrpropozycji."
  },
  {
    "title": "Zasada Eisenhowera: priorytety w 4 kwadrantach",
    "tags": "priorytety eisenhower produktywnosc zarzadzanie czasem delegacja",
    "body": "Kazde zadanie oznacz: pilne/wazne (zrob teraz), wazne/niepilne (zaplanuj), pilne/nieazne (deleguj), ani pilne ani wazne (usun). 80% zamieszania pochodzi z kwadrantu pilne-nieazne. Deleguj min 30% zadan tygodniowo by odzyskac czas na strategiczna prace."
  },
  {
    "title": "Anchoring - zakotwiczenie ceny w negocjacjach",
    "tags": "negocjacje anchoring kotwica cena perswazja",
    "body": "Zglos pierwszy jako pierwszy - zakotwicz negocjacje wlasna liczba. Kotwica przesunie wynik o 10-30% wzgledem scenariusza bez kotwicy. Zawsze mow kwote konkretna (np. 47500 zamiast okolo 50000) - presyzja wzmacnia efekt zakotwiczenia i sugeruje dobrze przemyślana pozycje."
  },
  {
    "title": "Dziennik decyzyjny - popraw trafnosc o 30% w rok",
    "tags": "podejmowanie decyzji dziennik post hoc swiadomosc uczenie sie",
    "body": "Zapisuj przed kazda wazna decyzja: co decydujesz, czego oczekujesz, jakie masz watpliwosci. Po 30 dniach przegladaj wpisy. Badania pokazuja, ze regularny dziennik decyzyjny redukuje bledy poznawcze o ~30% w ciagu roku. Wymaga max 5 minut dziennie."
  },
  {
    "title": "Diagnostyka przerywan audio PipeWire pw-cli",
    "tags": "pipewire audio diagnostyka pw cli bufor",
    "body": "Sprawdzaj parametry bufora: pw-cli info all | grep -A5 'node.name.*alsa' | grep -E 'block.size|rate|quantum'. Celuj w quantum 1024/48000 dla stabilności, 256/48000 dla niskich opóźnień. Zwiększ default.clock.min-quantum w pipewire.conf przy xrunach."
  },
  {
    "title": "Analiza zuzycia CPU per watek pidstat",
    "tags": "cpu pidstat watki zuzycie htop",
    "body": "Uruchom pidstat -t -p ALL 1 10 | awk '$8 > 5' by wyłapać wątki >5% CPU. Koreluj z top -H -p <PID> by znaleźć konkretny TID. Sprawdzaj /proc/<PID>/task/<TID>/stat pole 39 (delayacct_blkio_ticks) by odróżnić I/O wait od obliczeń."
  },
  {
    "title": "Wykrywanie wyciekow pamieci smem pss",
    "tags": "pamiec smem pss wyciek rss",
    "body": "Użyj smem -tk -c 'pss' | sort -k3 -nr by znaleźć procesy z najwyższym Proportional Set Size. PSS > RSS/2 sugeruje duże shared memory. Monitoruj /proc/<PID>/smaps_rollup pole Pss: wzrost >50MB/h to wyciek. Valgrind --tool=massif potwierdza alokacje."
  },
  {
    "title": "Profilowanie USB I/O usbmon wireshark",
    "tags": "usb usbmon wireshark analiza przepustowosc",
    "body": "Załaduj moduł: modprobe usbmon. Przechwyć: tcpdump -i usbmon1 -w capture.pcap (bus 1). W Wireshark filtruj usb.endpoint_address == 0x81 (IN) by zobaczyć throughput. Sprawdzaj bInterval w deskryptorze endpointu: 1 = 1ms (Full), 0 = 125us (High), oblicz max throughput: packet_size * (1000/bInterval)."
  },
  {
    "title": "Optymalizacja X11 vsync compositor picom",
    "tags": "x11 vsync picom compositor tearing",
    "body": "W picom.conf ustaw backend = \"glx\"; vsync = true; glx-no-stencil = true; glx-no-rebind-pixmap = true. Dla nVidia dodaj: force-full-redraw = true; use-damage = false. Test: glxgears -info | grep 'frames in 5.0 seconds' - celuj w 60.0 FPS stabilne. xrandr --props sprawdza TearFree."
  },
  {
    "title": "Diagnostyka_IRQ_balancing_irqtop_htop",
    "tags": "irq przerwania balansowanie cpu affinitet",
    "body": "Uruchom irqtop by znaleźć najbardziej obciążone wektory. Sprawdzaj /proc/interrupts - kolumny CPU0..CPU<N>. Ręcznie ustaw affinitet: echo 2 > /proc/irq/<NUM>/smp_affinity (bitmaska CPU1). Dla kart sieciowych rozdziel RX/TX na różne rdzenie: ethtool -L <iface> combined 4."
  },
  {
    "title": "Analiza swap thrashing vmstat pidstat",
    "tags": "swap thrashing vmstat pidstat iowait",
    "body": "vmstat 1: kolumny si/so > 0 przy wa > 20% = thrashing. pidstat -r 1 | awk '$5 > 100000' (Minflt/s) + $6 > 1000 (Majflt/s) wskazuje procesy powodujące page faulty. Dodaj swapiness=10 (sysctl vm.swappiness=10) i zram: modprobe zram num_devices=4; echo lz4 > /sys/block/zram0/comp_algorithm."
  },
  {
    "title": "Debugowanie DRI3 Prime offload glxinfo",
    "tags": "dri3 prime offload glxinfo gpu",
    "body": "Sprawdzaj: glxinfo | grep -E 'OpenGL renderer|server glx vendor'. DRI3 Prime wymaga: xrandr --setprovideroffloadsink 1 0 (NVIDIA->iGPU). Uruchamiaj: __NV_PRIME_RENDER_OFFLOAD=1 __GLX_VENDOR_LIBRARY_NAME=nvidia <app>. Sprawdzaj /sys/kernel/debug/dri/0/name by potwierdzić aktywny GPU."
  },
  {
    "title": "Monitoring temperatury czujnikow sensors",
    "tags": "temperatura sensors lm sensors cpu throttling",
    "body": "sensors -j | jq '.[] | select(.temp1_input > 80)'. Throttling zaczyna się zazwyczaj >95°C (Intel) / >90°C (AMD). Sprawdzaj: cat /sys/class/thermal/thermal_zone*/temp (miliC). Powiadomienie: watch -n 5 'sensors | grep -E \"Core|Tdie|Package\"'. Czyszczenie pasty co 2 lata obniża o 5-10°C."
  },
  {
    "title": "Audyt uprawnien plikow capabilities getcap",
    "tags": "capabilities getcap setcap bezpieczenstwo uprawnienia",
    "body": "Znajdź pliki z capabilities: getcap -r / 2>/dev/null | grep -v '=ep'. Usuń niepotrzebne: setcap -r /path/to/binary. Sprawdzaj: capsh --decode=<hex> by zrozumieć bitmaskę (CAP_SYS_ADMIN=21, CAP_NET_RAW=13). Auditd: auditctl -a always,exit -F arch=b64 -S capset -k cap_changes."
  }
];
