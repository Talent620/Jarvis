import { Capacitor, registerPlugin } from "@capacitor/core";

interface WakeWordPlugin {
  start(): Promise<void>;
  stop(): Promise<void>;
  pauseForLive(): Promise<void>;
  resumeAfterLive(): Promise<void>;
}

const WakeWord = registerPlugin<WakeWordPlugin>("WakeWord");

export const wakeSupported = () => Capacitor.isNativePlatform();

export async function startBackgroundWake(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await WakeWord.start();
  } catch {
    /* plugin niedostępny / brak uprawnień */
  }
}

export async function stopBackgroundWake(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await WakeWord.stop();
  } catch {
    /* ignore */
  }
}

/** Wstrzymaj mikrofon WakeWordService na czas Rozmowy na żywo (zwalnia mikrofon dla WebView/Gemini Live). */
export async function pauseBackgroundWakeForLive(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await WakeWord.pauseForLive();
  } catch {
    /* starszy APK bez tej metody */
  }
}

/** Wznów nasłuch słowa-klucza w tle po zakończeniu Rozmowy na żywo. */
export async function resumeBackgroundWakeAfterLive(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await WakeWord.resumeAfterLive();
  } catch {
    /* starszy APK bez tej metody */
  }
}
