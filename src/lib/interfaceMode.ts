import { store } from "./store";

export type InterfaceMode = "classic" | "modern";

/** Only explicit, short requests to change the application's interface. */
export function parseInterfaceCommand(text: string): InterfaceMode | null {
  const t = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l").trim();
  if (t.length > 120 || !/\b(przelacz|wlacz|zmien|wroc|ustaw)\b/.test(t)) return null;
  if (!/\b(interfejs\w*|wyglad\w*)\b/.test(t)) return null;
  const modern = /\b(now\w*)\b/.test(t);
  const classic = /\b(klasyczn\w*|star\w*|poprzedni\w*)\b/.test(t);
  return modern === classic ? null : modern ? "modern" : "classic";
}

/** Rozpoznaje wyłącznie jawne krótkie polecenie otwarcia holograficznej odprawy „Protokół Stark” (0 ms, 0 USD). */
export function parseStarkBriefCommand(text: string): boolean {
  const t = String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/[.!?]+$/g, "")
    .trim();
  if (!t || t.length > 64) return false;
  return /^(?:pokaz |uruchom |wlacz |otworz )?(?:protokol stark|protokol jarvis|poranna odprawa|pokaz pelna moc|pelna odprawa|odprawa hud)$/.test(
    t,
  );
}

/** Apply only a recognized command and report the actual in-memory selection. */
export function applyInterfaceCommand(text: string): string | null {
  if (parseStarkBriefCommand(text)) {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("jarvis:open-stark-brief"));
    }
    return "Uruchomiłem holograficzną odprawę „Protokół Stark” (0 ms, 0 USD).";
  }
  const mode = parseInterfaceCommand(text);
  if (!mode) return null;
  store.setSettings({ interfaceMode: mode });
  if (store.settings.interfaceMode !== mode) return null;
  return mode === "modern" ? "Włączyłem nowy interfejs." : "Włączyłem klasyczny interfejs.";
}
