// Wspólny, bezcykliczny stan aktywnego mówienia TTS (rozrywa cykl voice.ts <-> whisperListener.ts).
// Gwarantuje, że WhisperListener zawsze wie, czy JARVIS aktualnie mówi (ochrona przed echem),
// a zakończenie lub przerwanie dowolnego silnika TTS (w tym Gemini TTS) niezawodnie zeruje licznik.

let speakToken = 0;
let speakingDepth = 0;

export function isSpeaking(): boolean {
  return speakingDepth > 0;
}

export function getSpeakToken(): number {
  return speakToken;
}

export function bumpSpeakToken(): number {
  return ++speakToken;
}

export function claimSpeakTurn(): number {
  speakingDepth += 1;
  return speakToken;
}

export function releaseSpeakTurn(turnToken: number): void {
  if (turnToken === speakToken) {
    speakingDepth = Math.max(0, speakingDepth - 1);
  }
}

export function resetSpeakingState(): number {
  speakToken += 1;
  speakingDepth = 0;
  return speakToken;
}
