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
import { desktop } from "../desktop";
import { cleanForSpeech, speak, speechShape, stopSpeaking } from "../voice";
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
  aiEnhanced?: boolean;
  aiModelsUsed?: string[];
}

export interface BoardroomDebateInput {
  topic: string;
  targetPricePln?: number;
  domain?: RealityForkDomain;
  seed?: number;
  /** Gdy true, równolegle wywołuje żywe darmowe LLM (przez UnifiedLLMGateway) dla Marka i Zofii z timeoutem 6500 ms i pewnym fallbackiem. */
  useLiveAi?: boolean;
  /** Opcjonalny generator LLM wzbogacający wypowiedź danej tury (z pewnym fallbackiem lokalnym). */
  aiGenerateTurn?: (speaker: BoardroomSpeakerId, prompt: string) => Promise<string>;
}

function parseJsonObjectLoose(raw: string): Record<string, string> | null {
  const txt = String(raw || "").trim();
  if (!txt) return null;
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : txt).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const out: Record<string, string> = {};
    for (const k of Object.keys(parsed)) {
      const v = (parsed as Record<string, unknown>)[k];
      if (typeof v === "string" && v.trim()) out[k] = v.trim();
    }
    return out;
  } catch {
    return null;
  }
}

function sanitizeTurnText(val: string | undefined, fallback: string): string {
  const clean = String(val || "").replace(/[*_`#]+/g, "").replace(/\s+/g, " ").trim();
  if (clean.length < 18 || clean.length > 460) return fallback;
  return clean;
}

async function runLiveBoardroomAi(
  topic: string,
  forkReport: RealityForkReport,
  isEng: boolean,
): Promise<{ strateg: Record<string, string> | null; auditor: Record<string, string> | null; models: string[] }> {
  const c = forkReport.crowd;
  const risks = forkReport.redTeamRisks.slice(0, 2).join(" | ");
  const statsLine = isEng
    ? `przeżywalność ${c.survivalPct}% w 1000 próbach tolerancji`
    : `konwersja ${c.conversionPct}%, optymalna cena ${c.optimalPricePln} zł, projekcja ${c.projectedRevenuePln} zł netto / 1000 klientów`;

  const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const tmr = setTimeout(() => reject(new Error("timeout")), ms);
      p.then(
        (v) => { clearTimeout(tmr); resolve(v); },
        (e) => { clearTimeout(tmr); reject(e); },
      );
    });

  const { executeWithUnifiedGateway } = await import("../unifiedLlmGateway");
  const models: string[] = [];

  const strategPrompt = [
    `Temat Rady Nadzorczej: ${topic}.`,
    `Dane z symulacji: ${statsLine}. Ryzyka: ${risks || "standardowe"}.`,
    "Jesteś Marek — błyskotliwy, konkretny Główny Strateg. Napisz 3 bardzo krótkie, naturalne do przeczytania na głos wypowiedzi (po 1-2 zdania, zero markdownu, zero emoji), odwołujące się bezpośrednio do tego konkretnego tematu.",
    'Zwróć WYŁĄCZNIE JSON: {"t0":"teza otwarcia","t2":"dźwignia lub zabezpieczenie","t4":"konkretny eksperyment 48h"}',
  ].join("\n");

  const auditorPrompt = [
    `Temat Rady Nadzorczej: ${topic}.`,
    `Dane z symulacji: ${statsLine}. Ryzyka: ${risks || "standardowe"}.`,
    "Jesteś Zofia — bezlitosny Audytor Ryzyka (Czarny Łabędź). Napisz 3 bardzo krótkie, ostre, konkretne kontrargumenty do przeczytania na głos (po 1-2 zdania, zero markdownu, zero emoji) oraz 1 przenikliwe pytanie sokratejskie.",
    'Zwróć WYŁĄCZNIE JSON: {"t1":"największe ryzyko","t3":"ukryty koszt lub pułapka","t5":"warunkowy werdykt","q":"pytanie sokratejskie"}',
  ].join("\n");

  const callRole = async (systemRole: string, userPrompt: string): Promise<Record<string, string> | null> => {
    try {
      const res = await withTimeout(
        executeWithUnifiedGateway({
          system: systemRole,
          history: [{ role: "user", content: userPrompt }],
          task: "B_chat",
          fastAuxiliary: true,
        }),
        6500,
      );
      if (res.reply?.model) models.push(`${res.reply.via || "ai"}:${res.reply.model}`);
      return parseJsonObjectLoose(res.reply?.text || "");
    } catch {
      return null;
    }
  };

  const [strateg, auditor] = await Promise.all([
    callRole("Jesteś Marek, Strateg w polskiej Radzie Nadzorczej AI. Zwracaj wyłącznie czysty JSON.", strategPrompt),
    callRole("Jesteś Zofia, Audytor Ryzyka w polskiej Radzie Nadzorczej AI. Zwracaj wyłącznie czysty JSON.", auditorPrompt),
  ]);

  return { strateg, auditor, models };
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
  let aiEnhanced = false;
  const aiModelsUsed: string[] = [];
  let aiSocratic = "";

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
          aiEnhanced = true;
        }
      } catch {
        /* zachowujemy pewną bazę deterministyczną */
      }
    }
  } else if (input.useLiveAi) {
    try {
      const live = await runLiveBoardroomAi(topic, forkReport, isEng);
      if (live.strateg) {
        turns[0] = { ...turns[0], text: sanitizeTurnText(live.strateg.t0, turns[0].text) };
        turns[2] = { ...turns[2], text: sanitizeTurnText(live.strateg.t2, turns[2].text) };
        turns[4] = { ...turns[4], text: sanitizeTurnText(live.strateg.t4, turns[4].text) };
        aiEnhanced = true;
      }
      if (live.auditor) {
        turns[1] = { ...turns[1], text: sanitizeTurnText(live.auditor.t1, turns[1].text) };
        turns[3] = { ...turns[3], text: sanitizeTurnText(live.auditor.t3, turns[3].text) };
        turns[5] = { ...turns[5], text: sanitizeTurnText(live.auditor.t5, turns[5].text) };
        if (live.auditor.q) aiSocratic = sanitizeTurnText(live.auditor.q, "");
        aiEnhanced = true;
      }
      for (const m of live.models) {
        if (aiModelsUsed.indexOf(m) === -1) aiModelsUsed.push(m);
      }
    } catch {
      /* bezpieczny fallback do deterministycznej debaty */
    }
  }

  const defaultSocratic = isEng
    ? "Zanim podłączysz zasilanie: jaki jest najgorszy realny przypadek zwarcia lub przegrzania, który ten układ musi przeżyć bez uszkodzenia?"
    : `Jedna decyzja na teraz: wolisz wystartować bezpiecznie od ${c.optimalPricePln} zł z prototypem QR dla pierwszych 10 osób, czy najpierw chcesz udowodnić wynik na jednej małej grupie testowej?`;
  const socraticQuestion = aiSocratic || defaultSocratic;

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
    aiEnhanced,
    aiModelsUsed: aiModelsUsed.length > 0 ? aiModelsUsed : undefined,
  };
}

/**
 * Odtwarza debatę na żywo naprzemiennie prawdziwymi głosami neuronowymi
 * `pl-PL-MarekNeural` i `pl-PL-ZofiaNeural` z:
 * - Zero-Gap Prefetch Pipeline: podczas mówienia tury `i` w tle syntetyzuje turę `i+1` do RAM cache `/dev/shm`,
 * - natychmiastowym wsparciem AbortSignal (barge-in).
 */
export async function playBoardroomDebateAudio(
  session: BoardroomDebateSession,
  opts: {
    onSpeakerChange?: (turn: BoardroomTurn | null) => void;
    signal?: AbortSignal;
    speakImpl?: (text: string, settings: typeof store.settings) => Promise<void>;
    prefetchImpl?: (payload: { text: string; voice: string; ratePct: number }) => Promise<unknown>;
  } = {},
): Promise<{ playedTurns: number; aborted: boolean; prefetchedCount: number }> {
  const doSpeak = opts.speakImpl || (async (txt: string, s: typeof store.settings) => {
    await speak(txt, s);
  });
  const desk = desktop();
  const doPrefetch =
    opts.prefetchImpl ||
    (desk && typeof desk.neuralTtsSynth === "function"
      ? (p: { text: string; voice: string; ratePct: number }) => desk.neuralTtsSynth!(p)
      : null);

  let prefetchedCount = 0;
  const prefetchedIdx = new Set<number>();
  const ratePct = Math.max(-35, Math.min(45, Math.round(((store.settings.voiceRate || 1) - 1) * 100)));

  const triggerPrefetch = (idx: number): void => {
    if (!doPrefetch || idx < 0 || idx >= session.turns.length || prefetchedIdx.has(idx)) return;
    if (opts.signal?.aborted) return;
    prefetchedIdx.add(idx);
    const turn = session.turns[idx];
    const shaped = speechShape(cleanForSpeech(turn.text));
    if (!shaped) return;
    prefetchedCount += 1;
    void Promise.resolve(doPrefetch({ text: shaped, voice: turn.voice, ratePct })).catch(() => {});
  };

  let playedTurns = 0;

  // Wstępnie podgrzej turę 1 jeszcze zanim Marek skończy turę 0.
  triggerPrefetch(1);

  for (let i = 0; i < session.turns.length; i++) {
    if (opts.signal?.aborted) {
      stopSpeaking();
      if (opts.onSpeakerChange) opts.onSpeakerChange(null);
      return { playedTurns, aborted: true, prefetchedCount };
    }
    // Podgrzej kolejną turę w tle równolegle z odtwarzaniem bieżącej.
    triggerPrefetch(i + 1);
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
  return { playedTurns, aborted: Boolean(opts.signal?.aborted), prefetchedCount };
}
