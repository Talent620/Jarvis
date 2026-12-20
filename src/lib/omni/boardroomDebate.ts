/**
 * JARVIS 7.0 — Rada Nadzorcza Dwóch Głosów (Dual-Voice Adversarial Boardroom)
 *
 * Dwugłosowa debata na żywo:
 * - Marek (`pl-PL-MarekNeural`, #2dd4bf): Główny Strateg & Inżynier Wzrostu
 * - Zofia (`pl-PL-ZofiaNeural`, #f59e0b): Bezlitosny Audytor Ryzyka · Czarny Łabędź
 *
 * Najpierw odpala `runRealityFork` (1000 wirtualnych scenariuszy Monte Carlo + twarde liczby),
 * a następnie buduje 6 ostrych, naturalnie mówionych tur debaty + pytanie sokratejskie.
 *
 * 100% ES2019 safe (zero lookbehind, zero klas Unicode regex, zero replaceAll, zero at()).
 */
import { store } from "../store";
import { speak, stopSpeaking } from "../voice";
import { runRealityFork, type RealityForkDomain, type RealityForkReport } from "./realityForkEngine";

export type BoardroomSpeakerId = "strateg" | "auditor";

export interface BoardroomSpeakerMeta {
  id: BoardroomSpeakerId;
  name: string;
  role: string;
  voice: "pl-PL-MarekNeural" | "pl-PL-ZofiaNeural";
  ratePct: number;
  accentHex: string;
}

export const BOARDROOM_SPEAKERS: Record<BoardroomSpeakerId, BoardroomSpeakerMeta> = {
  strateg: {
    id: "strateg",
    name: "Marek",
    role: "Główny Strateg & Inżynier Wzrostu",
    voice: "pl-PL-MarekNeural",
    ratePct: 4,
    accentHex: "#2dd4bf",
  },
  auditor: {
    id: "auditor",
    name: "Zofia",
    role: "Bezlitosny Audytor Ryzyka · Czarny Łabędź",
    voice: "pl-PL-ZofiaNeural",
    ratePct: 2,
    accentHex: "#f59e0b",
  },
};

export interface BoardroomTurn {
  index: number;
  speaker: BoardroomSpeakerId;
  name: string;
  role: string;
  voice: "pl-PL-MarekNeural" | "pl-PL-ZofiaNeural";
  accentHex: string;
  headline: string;
  text: string;
}

export interface BoardroomDebateSession {
  id: string;
  createdAt: string;
  topic: string;
  domain: RealityForkDomain;
  turns: BoardroomTurn[];
  finalVerdict: string;
  socraticQuestion: string;
  forkReport: RealityForkReport;
  totalMs: number;
}

export interface BoardroomDebateInput {
  topic: string;
  targetPricePln?: number;
  domain?: RealityForkDomain;
  seed?: number;
  /** Opcjonalny generator LLM wzbogacający wypowiedź danej tury (z pewnym fallbackiem lokalnym). */
  aiGenerateTurn?: (speaker: BoardroomSpeakerId, prompt: string) => Promise<string>;
}

function makeTurn(
  index: number,
  speaker: BoardroomSpeakerId,
  headline: string,
  text: string,
): BoardroomTurn {
  const meta = BOARDROOM_SPEAKERS[speaker];
  return {
    index,
    speaker,
    name: meta.name,
    role: meta.role,
    voice: meta.voice,
    accentHex: meta.accentHex,
    headline,
    text,
  };
}

/**
 * Uruchamia Radę Nadzorczą nad dowolnym pomysłem: Reality Fork (1000 prób) -> 6 naprzemiennych tur Marek vs Zofia.
 */
export async function runBoardroomDebate(input: BoardroomDebateInput): Promise<BoardroomDebateSession> {
  const t0 = Date.now();
  const topic = String(input.topic || "Nowy kurs AI i automatyzacji dla firm po 299 zł").trim().slice(0, 260);
  const forkReport = await runRealityFork({
    hypothesis: topic,
    domain: input.domain,
    targetPricePln: input.targetPricePln,
    seed: input.seed,
  });

  const c = forkReport.crowd;
  const risks = forkReport.redTeamRisks;
  const topRisk1 = risks[0] || "Brak szybkiego dowodu wartości dla nowych klientów.";
  const topRisk2 = risks[1] || "Ukryte koszty pozyskania lub obsługi zwrotów.";
  const isEng = forkReport.domain === "engineering";

  const baseTurns: BoardroomTurn[] = isEng
    ? [
        makeTurn(
          0,
          "strateg",
          "Potencjał układu",
          `Spójrzmy na liczby dla projektu ${topic}. Przepuściłem tysiąc prób tolerancji i przeżywalność wynosi ${c.survivalPct} procent. Fundament jest solidny, można to szybko wdrożyć.`,
        ),
        makeTurn(
          1,
          "auditor",
          "Atak termiczny i przepięcia",
          `Chwileczkę, nie otwieraj jeszcze szampana. ${topRisk1} Jeden impuls przy rozruchu i tranzystor odparuje zanim zdążysz sięgnąć po multimetr.`,
        ),
        makeTurn(
          2,
          "strateg",
          "Tarcza zabezpieczeń",
          `Racja, dlatego dokładamy diodę flyback Schottky'ego, bezpiecznik topikowy oraz driver bramki lub MOSFET logic-level. Koszt to grosze, a margines bezpieczeństwa rośnie dramatycznie.`,
        ),
        makeTurn(
          3,
          "auditor",
          "Pułapka temperatury",
          `A co z pracą ciągłą w zamkniętej obudowie? ${topRisk2} Bez pomiaru temperatury i prostego radiatora latem w warsztacie wszystko popłynie.`,
        ),
        makeTurn(
          4,
          "strateg",
          "Wariant gotowy do druku",
          `Zatem zamykamy to w domkniętej obudowie 3D z wentylacją i czujnikiem temperatury pod ESP32. Kod i lista BOM są już policzone w naszych narzędziach.`,
        ),
        makeTurn(
          5,
          "auditor",
          "Werdykt audytu",
          `Warunkowo zatwierdzam prototyp, ale pierwszy test robimy na ograniczonym prądzie z zasilacza laboratoryjnego i zero zabaw z bezpośrednim 230 V AC.`,
        ),
      ]
    : [
        makeTurn(
          0,
          "strateg",
          "Teza wzrostowa",
          `Biorę na stół pomysł: ${topic}. Nasz symulator przepuścił to przez tysiąc wirtualnych polskich klientów. Konwersja wychodzi ${c.conversionPct} procent, a optymalna cena to ${c.optimalPricePln} złotych.`,
        ),
        makeTurn(
          1,
          "auditor",
          "Czarny Łabędź",
          `Zatrzymaj się na sekundę. To wygląda ładnie w arkuszu, ale oto zimny prysznic: ${topRisk1} Klienci nie kupują obietnic, kupują dowód.`,
        ),
        makeTurn(
          2,
          "strateg",
          "Dźwignia oferty",
          `Zgadzam się, dlatego zmieniamy opakowanie. Zamiast suchego opisu dajemy dziesięciosekundowe demo na żywo i celujemy w ${c.optimalPricePln} złotych. Projekcja z tej próbki to ${c.projectedRevenuePln} złotych netto.`,
        ),
        makeTurn(
          3,
          "auditor",
          "Gdzie wyciekają pieniądze",
          `Dobre, ale nadal masz drugie wąskie gardło: ${topRisk2} Największa grupa odrzuceń to sceptycy, którzy pytają, dlaczego mieliby zaufać właśnie Tobie.`,
        ),
        makeTurn(
          4,
          "strateg",
          "Szybki eksperyment 48h",
          `Wytniemy ryzyko bez przepalania budżetu. Gotowy prototyp oferty już leży w Gałęzi D — możemy go rzucić kodem QR na telefon i zebrać pierwszych pięciu chętnych zanim wydasz złotówkę na reklamę.`,
        ),
        makeTurn(
          5,
          "auditor",
          "Werdykt Rady",
          `To jedyny mądry ruch. Testuj na małej grupie z jasną gwarancją i twardą miarą zwrotu. Jeśli choć trzy na dziesięć rozmów zakończą się wpłatą — dopiero wtedy skalujemy.`,
        ),
      ];

  const turns = baseTurns.slice();
  if (input.aiGenerateTurn) {
    for (let i = 0; i < Math.min(2, turns.length); i++) {
      try {
        const enhanced = await input.aiGenerateTurn(
          turns[i].speaker,
          `Jesteś ${turns[i].name} (${turns[i].role}). W 2 krótkich, ostrych zdaniach po polsku bez markdownu skomentuj temat: ${topic}. Kontekst liczb: ${turns[i].text}`,
        );
        const clean = String(enhanced || "").trim();
        if (clean.length >= 20 && clean.length <= 420) {
          turns[i] = { ...turns[i], text: clean };
        }
      } catch {
        /* zachowujemy pewną bazę deterministyczną */
      }
    }
  }

  const socraticQuestion = isEng
    ? "Zanim podłączysz zasilanie: jaki jest najgorszy realny przypadek zwarcia lub przegrzania, który ten układ musi przeżyć bez uszkodzenia?"
    : `Jedna decyzja na teraz: wolisz wystartować bezpiecznie od ${c.optimalPricePln} zł z prototypem QR dla pierwszych 10 osób, czy najpierw chcesz udowodnić wynik na jednej małej grupie testowej?`;

  const finalVerdict = isEng
    ? `Rada warunkowo zatwierdza projekt (przeżywalność ${c.survivalPct}% w 1000 próbach) po dodaniu zabezpieczeń flyback, bezpiecznika i testu ograniczonego prądu.`
    : `Rada rekomenduje test 48h w cenie ${c.optimalPricePln} zł (projekcja ${c.projectedRevenuePln} zł / 1000 prób, konwersja ${c.conversionPct}%) — zanim wydasz budżet na płatne reklamy.`;

  return {
    id: `brd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    topic,
    domain: forkReport.domain,
    turns,
    finalVerdict,
    socraticQuestion,
    forkReport,
    totalMs: Math.max(1, Date.now() - t0),
  };
}

/**
 * Odtwarza debatę na żywo naprzemiennie prawdziwymi głosami neuronowymi
 * `pl-PL-MarekNeural` i `pl-PL-ZofiaNeural` z natychmiastowym wsparciem AbortSignal (barge-in).
 */
export async function playBoardroomDebateAudio(
  session: BoardroomDebateSession,
  opts: {
    onSpeakerChange?: (turn: BoardroomTurn | null) => void;
    signal?: AbortSignal;
    speakImpl?: (text: string, settings: typeof store.settings) => Promise<void>;
  } = {},
): Promise<{ playedTurns: number; aborted: boolean }> {
  const doSpeak = opts.speakImpl || (async (txt: string, s: typeof store.settings) => {
    await speak(txt, s);
  });
  let playedTurns = 0;

  for (let i = 0; i < session.turns.length; i++) {
    if (opts.signal?.aborted) {
      stopSpeaking();
      if (opts.onSpeakerChange) opts.onSpeakerChange(null);
      return { playedTurns, aborted: true };
    }
    const turn = session.turns[i];
    if (opts.onSpeakerChange) opts.onSpeakerChange(turn);
    try {
      await doSpeak(turn.text, {
        ...store.settings,
        speak: true,
        colabTtsVoice: turn.voice,
      });
    } catch {
      /* kontynuuj debatę nawet przy chwilowym hiccupie TTS */
    }
    playedTurns += 1;
  }

  if (opts.onSpeakerChange) opts.onSpeakerChange(null);
  return { playedTurns, aborted: Boolean(opts.signal?.aborted) };
}
