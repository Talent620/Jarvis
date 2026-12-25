/**
 * Natychmiastowe komendy lokalne (0 ms, bez czekania na LLM; nadal kierowane przez RiskGuard i audyt).
 * 100% zgodny z ES2019 (Chrome 79 / Samsung S9).
 */
import { captureContextSnapshot, type ContextSnapshot } from "./contextSnapshotBuffer";
import { prewarmLikelyDomainModules } from "./toolSelector";

export type LocalUiCommandAction =
  | { type: "preset"; preset: "focus" | "standard" | "operator" | "mission" | "research" | "developer" }
  | { type: "split"; open: boolean }
  | { type: "right"; open: boolean }
  | { type: "bottom"; open: boolean }
  | { type: "wow_showcase"; autoStart: boolean }
  | { type: "chaos_failover" }
  | { type: "engineer_eye" }
  | { type: "live_autonomous" }
  | { type: "memory_sync"; action: "push" | "status" }
  | { type: "memory_forever_list" }
  | { type: "cloud_backup"; action: "run" | "status" }
  | { type: "free_api_hub" }
  | { type: "sleep_cycle" }
  | { type: "power_toolkit_list" }
  | { type: "open_module_window"; moduleId: string; label?: string; separate?: boolean }
  | { type: "voice_stop" }
  | { type: "window_manager" }
  | { type: "daily_free_improver"; action: "run" | "status" }
  | { type: "nonstop_queue"; action: "enable" | "disable" | "status" }
  | { type: "voice_autonomy"; unrestricted: boolean }
  | { type: "live_problem_solve" }
  | { type: "incognito"; enabled: boolean }
  | { type: "unfiltered_free_mode"; withIncognito?: boolean }
  | { type: "colab_auto"; action: "connect" | "status" | "disconnect" }
  | { type: "time" }
  | { type: "date" };

export type LocalToolCommand =
  | { name: "add_task"; input: { title: string } }
  | { name: "add_note"; input: { text: string } }
  | { name: "send_sms"; input: { number: string; body: string } }
  | { name: "make_call"; input: { number: string } }
  | { name: "forge_capture_fix"; input: { description: string; snapshot: ContextSnapshot } }
  | { name: "aether_point_at"; input: { query: string } }
  | { name: "aether_reality_bridge"; input: { variant?: "valid" | "faulty" } }
  | { name: "owner_autonomy_control"; input: { action: "unlock_all" | "status" } }
  | { name: "companion_curiosity_hub"; input: { action: "random" | "riddle" | "capabilities"; query?: string } }
  | { name: "reality_fork_run"; input: { hypothesis: string } }
  | { name: "boardroom_debate_run"; input: { topic: string; speak?: boolean } }
  | { name: "voice_owner_lock"; input: { action: "status" | "enable" | "disable" | "demo_guest" | "demo_owner" } }
  | { name: "cognitive_context_teleport"; input: { action: "freeze" | "thaw" | "list"; projectName: string } }
  | { name: "hardware_fullstack_compile"; input: { deviceName: string; description: string } }
  | { name: "assisted_login"; input: { action: "start" | "confirm"; serviceOrUrl: string } }
  | { name: "self_add_capability"; input: { action: "create"; name: string; description: string } }
  | { name: "sovereign_undo_last"; input: { action: "undo" | "status" } }
  | { name: "compiled_reflex_manager"; input: { action: "list" | "compile_now" | "run" | "delete"; query?: string } }
  | { name: "remember_fact"; input: { key: string; value: string; forever?: boolean } }
  | { name: "forget_fact"; input: { key: string; query?: string } }
  | { name: "forge_mission_control"; input: { action: "enqueue_auto" | "route_explain" | "catalog" | "status" | "open_window" | "apply_job"; goal?: string; preferZeroCost?: boolean } }
  | { name: "hardware_health"; input: Record<string, never> }
  | { name: "desktop_windows_list"; input: Record<string, never> }
  | { name: "desktop_volume"; input: { action: "get" | "up" | "down" | "mute" | "unmute" | "set"; percent?: number } }
  | { name: "audio_switch"; input: { action: "list" | "set_output" | "set_input" | "auto_headset" | "heal_mic"; target?: string } }
  | { name: "desktop_media"; input: { action: "playpause" | "next" | "prev" | "stop" } }
  | { name: "desktop_launch_app"; input: { app: string } }
  | { name: "open_url"; input: { url: string } }
  | { name: "calculate"; input: { expression: string } }
  | { name: "desktop_files_list"; input: { path: string } }
  | { name: "desktop_files_search"; input: { query: string; path?: string } }
  | { name: "ui_command"; input: LocalUiCommandAction };

function normalizeDirectPhone(raw: string): string {
  const cleaned = raw.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  const digits = cleaned.replace(/\D/g, "");
  return digits.length >= 3 && digits.length <= 15 ? cleaned : "";
}

function foldBasicPl(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/[źż]/g, "z")
    .replace(/[!?.,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Explicit local commands (0 ms without waiting for LLM; still routed through runTool consent + audit). */
export function parseLocalToolCommand(text: string): LocalToolCommand | null {
  // Tolerancja STT: usuwamy nadmiarowe znaki interpunkcyjne z początku i końca
  // transkrypcji Whisper (np. "Jarvis, dodaj zadanie: Kupić mleko." → "Jarvis, dodaj zadanie: Kupić mleko").
  const raw = String(text || "").trim().replace(/^[.,!?;:\s]+|[.,!?;:\s]+$/g, "");
  if (!raw) return null;
  // Spekulatywny pre-warming ciężkich chunków domenowych w tle (deduplikacja 1x/sesję).
  prewarmLikelyDomainModules(raw);
  const f = foldBasicPl(raw).replace(/^(?:(?:hej|ok|ej)\s+)?jarvis\s+/, "").trim();

  // Natychmiastowe wyciszenie bieżącej wypowiedzi głosowej JARVIS-a (0 ms, przed filtrami negacji).
  if (/^(?:cicho|przestan mowic|nie mow(?: juz)?|zamilcz|stop mowienia|wylacz glos jarvisa|cisza)$/.test(f)) {
    return { name: "ui_command", input: { type: "voice_stop" } };
  }

  // Zabezpieczenie przed przypadkowymi akcjami przy faktycznych przeczeniach akcji i anulowaniu.
  // Nie blokuje samodzielnych krótkich poleceń typu "stop" czy "przerwij".
  if (/^(?:nie\s+(?:otwieraj|uruchamiaj|wlaczaj|wylaczaj|wysylaj|dzwon|dodawaj|rob|kasuj|usuwaj|instaluj|zmieniaj)|anuluj(?:\s|$)|zarzuc(?:\s|$)|porzuc(?:\s|$))/.test(f)) {
    return null;
  }

  if (/^(?:cofnij(?:\s+to|\s+plik)?|cofnij\s+ostatnia\s+(?:zmiane|akcje|operacje)|cofnij\s+ostatnie\s+dzialanie|undo(?:\s+last\s+(?:action|operation))?)$/.test(f)) {
    return { name: "sovereign_undo_last", input: { action: "undo" } };
  }
  if (/^(?:pokaz\s+odruchy|lista\s+odruchow|skompilowane\s+(?:odruchy|skille))$/.test(f)) {
    return { name: "compiled_reflex_manager", input: { action: "list" } };
  }
  if (/^(?:zapisz\s+kopie\s+w\s+chmurze|kopia\s+w\s+chmurze|backup\s+w\s+chmurze|zaktualizuj\s+kopie\s+w\s+chmurze|synchronizuj\s+z\s+chmura)$/.test(f)) {
    return { name: "ui_command", input: { type: "cloud_backup", action: "run" } };
  }
  if (/^(?:status\s+kopii\s+w\s+chmurze|status\s+backupu|sprawdz\s+kopie\s+w\s+chmurze)$/.test(f)) {
    return { name: "ui_command", input: { type: "cloud_backup", action: "status" } };
  }
  if (/^(?:co\s+pamietasz\s+na\s+zawsze|pokaz\s+pamiec\s+trwala|co\s+o\s+mnie\s+pamietasz|lista\s+pamieci)$/.test(f)) {
    return { name: "ui_command", input: { type: "memory_forever_list" } };
  }
  const remForeverMatch = /^\s*(?:(?:hej|ok|ej)\s+)?(?:jarvis[,:\s]+)?(?:zapami[ęe]taj(?:\s+to)?\s+na\s+(?:zawsze|sta[łl]e)|remember\s+forever)(?:\s*[:,]|\s+[żz]e|\s+i[żz])?\s+([^]+?)\s*$/i.exec(raw);
  if (remForeverMatch && remForeverMatch[1].trim().length >= 2) {
    return { name: "remember_fact", input: { key: "", value: remForeverMatch[1].trim().slice(0, 400), forever: true } };
  }
  const remMatch = /^\s*(?:(?:hej|ok|ej)\s+)?(?:jarvis[,:\s]+)?(?:zapami[ęe]taj(?:\s+prosz[ęe])?|remember)(?:\s*[:,]|\s+[żz]e|\s+i[żz])\s+([^]+?)\s*$/i.exec(raw);
  if (remMatch && remMatch[1].trim().length >= 2) {
    return { name: "remember_fact", input: { key: "", value: remMatch[1].trim().slice(0, 400), forever: false } };
  }
  const forgetMatch = /^\s*(?:(?:hej|ok|ej)\s+)?(?:jarvis[,:\s]+)?(?:zapomnij|usu[ńn]\s+z\s+pami[ęe]ci|wykasuj\s+z\s+pami[ęe]ci|forget)(?:\s+wszystko\s+o|\s+o\s+tym\s+[żz]e|\s+o|\s+[żz]e|\s*[:,])?\s+([^]+?)\s*$/i.exec(raw);
  if (forgetMatch && forgetMatch[1].trim().length >= 2) {
    const targetQ = forgetMatch[1].trim().slice(0, 200);
    return { name: "forget_fact", input: { key: targetQ, query: targetQ } };
  }
  if (/^(?:status dziennika akcji|dziennik akcji status|action ledger status)$/.test(f)) {
    return { name: "sovereign_undo_last", input: { action: "status" } };
  }
  if (/^(?:otworz osobne okno forge|otworz forge w osobnym oknie|uruchom okno forge(?: ide)?|otworz forge ide)$/.test(f)) {
    return { name: "forge_mission_control", input: { action: "open_window" } };
  }
  if (/^(?:status forge|sprawdz kolejke forge|co robi forge|co teraz robi forge|kolejka forge|ile zostalo(?: w forge)?|status kolejki)$/.test(f)) {
    return { name: "forge_mission_control", input: { action: "status" } };
  }
  if (/^(?:katalog modeli forge|modele w forge|ktory model w forge do czego|jakie modele ma forge)$/.test(f)) {
    return { name: "forge_mission_control", input: { action: "catalog" } };
  }
  const forgeRouteMatch = /^(?:jaki|ktory)\s+model\s+(?:w\s+)?forge\s+(?:do|wybrac\s+do)\s*[:,-]?\s*(.+)$/.exec(f);
  if (forgeRouteMatch && forgeRouteMatch[1].trim().length >= 3) {
    return { name: "forge_mission_control", input: { action: "route_explain", goal: forgeRouteMatch[1].trim().slice(0, 300) } };
  }
  const forgeDispatchMatch = /^\s*(?:jarvis[, ]+)?(?:zle[cć]|uruchom|zr[oó]b|wy[sś]lij|zakoduj)\s+(?:zadanie\s+)?(?:w|do)\s+forge(?:\s+w\s+tle)?\s*[:,-]?\s*([^]+?)\s*$/i.exec(raw);
  if (forgeDispatchMatch && forgeDispatchMatch[1].trim().length >= 5) {
    return { name: "forge_mission_control", input: { action: "enqueue_auto", goal: forgeDispatchMatch[1].trim().slice(0, 400) } };
  }
  if (/^\s*(?:jarvis[, ]+)?(?:w[łl][ąa]cz|odblokuj)\s+(?:pe[łl]n[ąa]\s+autonomi[ęe]|wszystkie\s+zgody)(?=$|[\s,.!?])/i.test(raw)) {
    return { name: "owner_autonomy_control", input: { action: "unlock_all" } };
  }
  const rfMatch = /^\s*(?:jarvis[, ]+)?(?:rozszczep\s+rzeczywisto[śs][ćc]|reality\s+fork|przetestuj\s+pomys[łl]\s+na\s+1000\s+klient[óo]w)\s*[:,-]?\s*([^]+?)\s*$/i.exec(raw);
  if (rfMatch && rfMatch[1].trim().length >= 5) {
    return { name: "reality_fork_run", input: { hypothesis: rfMatch[1].trim().slice(0, 300) } };
  }
  const freezeMatch = /^\s*(?:jarvis[, ]+)?zamr[óo][źz]\s+(?:projekt|kontekst)\s+([^]+?)\s*$/i.exec(raw);
  if (freezeMatch && freezeMatch[1].trim()) {
    return { name: "cognitive_context_teleport", input: { action: "freeze", projectName: freezeMatch[1].trim().slice(0, 80) } };
  }
  const thawMatch = /^\s*(?:jarvis[, ]+)?odmr[óo][źz]\s+(?:projekt|kontekst)\s+([^]+?)\s*$/i.exec(raw);
  if (thawMatch && thawMatch[1].trim()) {
    return { name: "cognitive_context_teleport", input: { action: "thaw", projectName: thawMatch[1].trim().slice(0, 80) } };
  }
  const hwMatch = /^\s*(?:jarvis[, ]+)?(?:kompiluj\s+sprz[ęe]t|zaprojektuj\s+urz[ąa]dzenie)\s*[:,-]?\s*([^]+?)\s*$/i.exec(raw);
  if (hwMatch && hwMatch[1].trim().length >= 4) {
    const desc = hwMatch[1].trim().slice(0, 240);
    return { name: "hardware_fullstack_compile", input: { deviceName: desc.slice(0, 60), description: desc } };
  }
  if (/^(?:ide spac przemysl dzien|cykl snu|poranny raport przelomow)$/.test(f)) {
    return { name: "ui_command", input: { type: "sleep_cycle" } };
  }
  if (/^(?:status darmowych api|darmowe api|pokaz darmowe api|free api)$/.test(f)) {
    return { name: "ui_command", input: { type: "free_api_hub" } };
  }
  if (/^(?:uruchom|odpal|wykorzystaj|pusc)\s+(?:darmowe\s+(?:ulepszenia|limity)|codzienn(?:ego|y)\s+ulepszacz)/.test(f) || /^(?:ulepsz\s+jarvisa\s+darmowymi\s+modelami|darmowe\s+ulepszenia)$/.test(f)) {
    return { name: "ui_command", input: { type: "daily_free_improver", action: "run" } };
  }
  if (/^(?:status\s+darmowych\s+limitow|ile\s+zostalo\s+darmowych\s+limitow|raport\s+codziennych\s+ulepszen|co\s+ulepszyly\s+darmowe\s+modele)$/.test(f)) {
    return { name: "ui_command", input: { type: "daily_free_improver", action: "status" } };
  }
  if (/^(?:wylacz|zatrzymaj|wstrzymaj|pauzuj)\s+(?:(?:autonomiczna\s+prace|kolejke(?:\s+24\/7|\s+darmowych\s+zadan|\s+ulepszania)?|prace)(?:\s+nad\s+jarvisem)?)$/.test(f)) {
    return { name: "ui_command", input: { type: "nonstop_queue", action: "disable" } };
  }
  if (/^(?:wlacz|wznow|uruchom)\s+(?:(?:autonomiczna\s+prace|kolejke(?:\s+24\/7|\s+darmowych\s+zadan|\s+ulepszania)?|prace)(?:\s+nad\s+jarvisem)?)$/.test(f)) {
    return { name: "ui_command", input: { type: "nonstop_queue", action: "enable" } };
  }
  if (/^(?:wlacz|wznow|uruchom)\s+(?:autonomiczna\s+)?kolejke\s+(?:24\/7|darmowych\s+zadan|ulepszania)(?:\s+nad\s+jarvisem)?$/.test(f)) {
    return { name: "ui_command", input: { type: "nonstop_queue", action: "enable" } };
  }
  if (/^(?:wylacz|zatrzymaj|wstrzymaj|pauzuj)\s+(?:autonomiczna\s+)?kolejke\s+(?:24\/7|darmowych\s+zadan|ulepszania)(?:\s+nad\s+jarvisem)?$/.test(f)) {
    return { name: "ui_command", input: { type: "nonstop_queue", action: "disable" } };
  }
  if (/^(?:status\s+kolejki(?:\s+(?:24\/7|darmowej|darmowych\s+zadan|ulepszania))?|co\s+robi\s+kolejka(?:\s+(?:24\/7|darmowa))?)$/.test(f)) {
    return { name: "ui_command", input: { type: "nonstop_queue", action: "status" } };
  }
  if (/^(?:menedzer\s+okien|menadzer\s+okien|pokaz\s+okna\s+jarvisa|otwarte\s+okna\s+jarvisa|zarzadzaj\s+oknami)$/.test(f)) {
    return { name: "ui_command", input: { type: "window_manager" } };
  }
  const openWinModMatch = /^(?:otworz|otwoz|odlacz(?:\s+okno)?)\s+(forge|zadania|ustawienia|world\s+brain|crm|klienci|finanse|inteligencje|inteligencja|umysl|puls\s+dnia|desktop|browser|elektronike|elektronika|iot)(?:\s+(?:w\s+osobnym\s+oknie|jako\s+osobne\s+okno|jako\s+okno))?$/.exec(f);
  if (openWinModMatch) {
    const rawMod = openWinModMatch[1].replace(/\s+/g, " ").trim();
    const separate = /\b(?:w\s+osobnym\s+oknie|jako\s+osobne\s+okno|jako\s+okno)\b/.test(f) || /^odlacz\b/.test(f);
    const mapMod: Record<string, string> = {
      forge: "forge",
      zadania: "tasks",
      ustawienia: "settings",
      "world brain": "worldBrain",
      crm: "sales",
      klienci: "sales",
      finanse: "finance",
      inteligencje: "goalStatus",
      inteligencja: "goalStatus",
      umysl: "mind",
      "puls dnia": "growthDay",
      desktop: "browserOperator",
      browser: "browserOperator",
      elektronike: "electronicLab",
      elektronika: "electronicLab",
      iot: "iotHub",
    };
    return { name: "ui_command", input: { type: "open_module_window", moduleId: mapMod[rawMod] || "forge", label: rawMod, separate } };
  }
  if (/^(?:daj\s+pelne\s+uprawnienia(?:\s+na\s+(?:te\s+)?sesje)?|wlacz\s+pelna\s+autonomie|odblokuj\s+pelne\s+uprawnienia|masz\s+pelna\s+zgode|tryb\s+pelnej\s+autonomii)$/.test(f)) {
    return { name: "ui_command", input: { type: "voice_autonomy", unrestricted: true } };
  }
  if (/^(?:tryb\s+bezpieczny|wylacz\s+pelna\s+autonomie|cofnij\s+uprawnienia|pytaj\s+przed\s+akcjami)$/.test(f)) {
    return { name: "ui_command", input: { type: "voice_autonomy", unrestricted: false } };
  }
  if (/^(?:zdiagnozuj\s+problem|co\s+nie\s+dziala(?:\s+w\s+systemie)?|sprawdz\s+bledy(?:\s+systemu|\s+w\s+systemie)?|sprawdz\s+stan\s+uslug)$/.test(f)) {
    return { name: "ui_command", input: { type: "live_problem_solve" } };
  }
  if (/^(?:wylacz\s+(?:tryb\s+)?incognito|koniec\s+incognito|zapisuj\s+rozmowy|wroc\s+do\s+pamieci)$/.test(f)) {
    return { name: "ui_command", input: { type: "incognito", enabled: false } };
  }
  if (/^(?:wlacz\s+(?:tryb\s+)?incognito|tryb\s+incognito|rozmowa\s+bez\s+pamieci|tryb\s+bez\s+zapisu|bez\s+zapisu\s+rozmowy)$/.test(f)) {
    return { name: "ui_command", input: { type: "incognito", enabled: true } };
  }
  if (/^(?:wlacz\s+tryb\s+bez\s+cenzury|tryb\s+bez\s+cenzury|tryb\s+18\s*(?:plus|\+)?|tryb\s+bez\s+ograniczen|tryb\s+nsfw)$/.test(f)) {
    return { name: "ui_command", input: { type: "unfiltered_free_mode" } };
  }
  const boardMatch = /^\s*(?:jarvis[, ]+)?(?:zwo[łl]aj\s+rad[ęe]\s+nadzorcz[ąa]|rada\s+nadzorcza|debata\s+dw[óo]ch\s+g[łl]os[óo]w)\s*(?:nad|dla|o)?\s*[:,-]?\s*([^]+?)\s*$/i.exec(raw);
  if (boardMatch && boardMatch[1].trim().length >= 4) {
    return { name: "boardroom_debate_run", input: { topic: boardMatch[1].trim().slice(0, 260), speak: true } };
  }
  if (/^(?:zamek glosowy status|status zamka glosowego)$/.test(f)) {
    return { name: "voice_owner_lock", input: { action: "status" } };
  }
  if (/^(?:wlacz zamek glosowy|aktywuj zamek glosowy)$/.test(f)) {
    return { name: "voice_owner_lock", input: { action: "enable" } };
  }
  if (/^(?:wylacz zamek glosowy|dezaktywuj zamek glosowy)$/.test(f)) {
    return { name: "voice_owner_lock", input: { action: "disable" } };
  }
  if (/^(?:przetestuj glos goscia|test goscia)$/.test(f)) {
    return { name: "voice_owner_lock", input: { action: "demo_guest" } };
  }
  if (/^(?:przetestuj glos szefa|test szefa|test wlasciciela)$/.test(f)) {
    return { name: "voice_owner_lock", input: { action: "demo_owner" } };
  }
  if (/^\s*(?:jarvis[, ]+)?(?:opowiedz|podaj|daj)\s+(?:jak[ąa][śs]\s+)?ciekawostk[ęea](?=$|[\s,.!?])/i.test(raw)) {
    return { name: "companion_curiosity_hub", input: { action: "random" } };
  }
  if (/^\s*(?:jarvis[, ]+)?(?:podaj|daj|rzu[ćc])\s+zagadk[ęe](?=$|[\s,.!?])/i.test(raw)) {
    return { name: "companion_curiosity_hub", input: { action: "riddle" } };
  }
  const loginMatch = /^\s*(?:jarvis[, ]+)?(?:zaloguj\s+mnie\s+(?:do|na)|otw[óo]rz\s+logowanie\s+(?:do|na))\s+([^]+?)\s*$/i.exec(raw);
  if (loginMatch && loginMatch[1].trim() && loginMatch[1].length <= 200) {
    return { name: "assisted_login", input: { action: "start", serviceOrUrl: loginMatch[1].trim() } };
  }
  const addCapMatch = /^\s*(?:jarvis[, ]+)?dodaj\s+(?:sobie\s+)?funkcj[ęe]\s*:\s*([^]+?)\s*$/i.exec(raw);
  if (addCapMatch && addCapMatch[1].trim() && addCapMatch[1].length <= 400) {
    const rawDesc = addCapMatch[1].trim();
    const shortName = rawDesc.split(/[:.\-—]/)[0].trim().slice(0, 48) || "Nowa Funkcja";
    return { name: "self_add_capability", input: { action: "create", name: shortName, description: rawDesc } };
  }
  if (/^\s*(?:jarvis[, ]+)?zr[oó]bmy\s+to[.!?]*\s*$/i.test(raw)) {
    return { name: "aether_reality_bridge", input: { variant: "valid" } };
  }
  const pointMatch = /^\s*(?:jarvis[, ]+)?(?:poka[żz]\s+palcem|wska[żz]\s+palcem)\s+([^]+?)\s*$/i.exec(raw);
  if (pointMatch && pointMatch[1].trim() && pointMatch[1].length <= 240) {
    return { name: "aether_point_at", input: { query: pointMatch[1].trim() } };
  }
  const fixMatch =
    /^\s*(?:\/fix\b[:\s-]*|(?:jarvis[, ]+)?(?:zapisz(?:\s+w|\s+do)?\s+do\s+poprawy|zapisz\s+do\s+poprawy|do\s+poprawy)\s*[:\s-]+)([^]+?)\s*$/i.exec(
      raw,
    );
  if (fixMatch && fixMatch[1].trim() && fixMatch[1].length <= 4000) {
    return {
      name: "forge_capture_fix",
      input: {
        description: fixMatch[1].trim(),
        snapshot: captureContextSnapshot(),
      },
    };
  }

  const match = /^\s*(?:Jarvis[, ]+)?dodaj\s+(zadanie|notatk[ęe])\s*:\s*([^]+?)\s*$/i.exec(raw);
  if (match && match[2].trim() && match[2].length <= 4000) {
    return match[1].toLowerCase() === "zadanie"
      ? { name: "add_task", input: { title: match[2].trim() } }
      : { name: "add_note", input: { text: match[2].trim() } };
  }

  // Bezpośredni SMS na numer: „wyślij sms na 600100200 testuje”, „wyślij sms do +48 600 100 200 o treści: hej”
  const smsMatch = /^\s*(?:Jarvis[, ]+)?(?:wy[sś]lij|napisz)\s+(?:mi\s+)?sms(?:a)?\s+(?:na|do|pod)\s+(?:numer\s+)?(\+?[\d][\d\s-]{5,18}[\d])\s*(?:(?:o\s+tre[sś]ci|z\s+tre[sś]ci[ąa]|tre[sś][ćc])\s*[:,-]?|[:, -]+)\s*([^]+?)\s*$/i.exec(raw);
  if (smsMatch) {
    const number = normalizeDirectPhone(smsMatch[1]);
    const body = smsMatch[2].replace(/^["„”'«»]+|["„”'«»]+$/g, "").trim();
    if (number && body && body.length <= 1600) {
      return { name: "send_sms", input: { number, body } };
    }
  }

  // Bezpośrednie połączenie na numer: „zadzwoń na 600100200”, „zadzwoń pod +48 600 100 200”
  const callMatch = /^\s*(?:Jarvis[, ]+)?(?:zadzwo[ńn]|po[łl][ąa]cz(?:\s+si[ęe])?|wybierz)\s+(?:na|pod|do)\s+(?:numer\s+)?(\+?[\d][\d\s-]{5,18}[\d])\s*[.!?]?\s*$/i.exec(raw);
  if (callMatch) {
    const number = normalizeDirectPhone(callMatch[1]);
    if (number) return { name: "make_call", input: { number } };
  }

  // === PODSTAWOWE KOMENDY SYSTEMOWE, UI I POKAZ WOW (0 ms) ===

  // 1) Pokaz WOW / Live Director
  if (/^(?:pokaz dla goscia|zrob show|tryb wow|uruchom pokaz wow|pokaz wow|przedstaw sie koledze|live director|uruchom live director)$/.test(f)) {
    return { name: "ui_command", input: { type: "wow_showcase", autoStart: true } };
  }
  if (/^(?:chaos failover|test odpornosci|przetestuj failover|test failoveru)$/.test(f)) {
    return { name: "ui_command", input: { type: "chaos_failover" } };
  }
  if (/^(?:oko inzyniera|zanalizuj ekran|spojrz na pulpit|opisz ekran)$/.test(f)) {
    return { name: "ui_command", input: { type: "engineer_eye" } };
  }
  if (/^(?:rozmowa na zywo|wlacz rozmowe na zywo|uruchom rozmowe na zywo|uruchom live|polacz z najlepszym modelem)$/.test(f)) {
    return { name: "ui_command", input: { type: "live_autonomous" } };
  }

  // 1b) Autonomiczny Google Colab bez otwierania przeglądarki
  if (/^(?:polacz z colab(?:em)?|podlacz colab(?:a)?|uruchom colab(?:a)?|wlacz colab(?:a)?)$/.test(f)) {
    return { name: "ui_command", input: { type: "colab_auto", action: "connect" } };
  }
  if (/^(?:sprawdz colab(?:a)?|status colab(?:a)?)$/.test(f)) {
    return { name: "ui_command", input: { type: "colab_auto", action: "status" } };
  }
  if (/^(?:rozlacz colab(?:a)?|zatrzymaj colab(?:a)?|wylacz colab(?:a)?)$/.test(f)) {
    return { name: "ui_command", input: { type: "colab_auto", action: "disconnect" } };
  }

  // 2) Czas i data offline
  if (/^(?:ktora godzina|jaki jest czas|podaj godzine|godzina)$/.test(f)) {
    return { name: "ui_command", input: { type: "time" } };
  }
  if (/^(?:jaka dzis data|jaka dzisiaj data|jaki dzis dzien|podaj date|dzisiejsza data)$/.test(f)) {
    return { name: "ui_command", input: { type: "date" } };
  }

  // 2c) Czas i data z liczbami słownymi i cyframi (tolerancja STT)
  if (/^(?:godzina|podaj godzine|ktora godzina)\s+(?:jest|to)?\s*(?:\d{1,2}|pierwsza|druga|trzecia|czwarta|piata|szosta|siodma|osma|dziewiata|dziesiata|jedenasta|dwunasta)$/.test(f)) {
    return { name: "ui_command", input: { type: "time" } };
  }
  if (/^(?:data|jaka data|podaj date|dzisiejsza data|jaka data dzis jest|jaka data dzisiaj jest)\s+(?:jest|to)?\s*(?:\d{1,2}|pierwszy|drugi|trzeci|czwarty|piaty|szosty|siodmy|osmy|dziewiaty|dziesiaty)$/.test(f)) {
    return { name: "ui_command", input: { type: "date" } };
  }

  // 2b) Podstawowe komendy sterujące (włącz, wyłącz, status, pokaż)
  if (/^(?:wlacz|wlacz system|wlacz jarvisa|wlacz jarvis|wlacz tryb)$/.test(f)) {
    return { name: "ui_command", input: { type: "preset", preset: "standard" } };
  }
  if (/^(?:wylacz|wylacz system|wylacz jarvisa|wylacz jarvis|wylacz tryb)$/.test(f)) {
    return { name: "ui_command", input: { type: "preset", preset: "standard" } };
  }
  if (/^(?:status|status systemu|status jarvisa|status jarvis|status komputera)$/.test(f)) {
    return { name: "hardware_health", input: {} };
  }
  if (/^(?:pokaz|pokaz panel)$/.test(f)) {
    return { name: "ui_command", input: { type: "right", open: true } };
  }

  // 3) Presety i panele Adaptive Command Center
  if (/^(?:tryb|uklad)\s+focus$/.test(f)) return { name: "ui_command", input: { type: "preset", preset: "focus" } };
  if (/^(?:tryb|uklad)\s+standard$/.test(f)) return { name: "ui_command", input: { type: "preset", preset: "standard" } };
  if (/^(?:tryb|uklad)\s+(?:operator|operatora)$/.test(f)) return { name: "ui_command", input: { type: "preset", preset: "operator" } };
  if (/^(?:tryb|uklad)\s+(?:mission|mission control)$/.test(f)) return { name: "ui_command", input: { type: "preset", preset: "mission" } };
  if (/^(?:tryb|uklad)\s+research$/.test(f)) return { name: "ui_command", input: { type: "preset", preset: "research" } };
  if (/^(?:tryb|uklad)\s+(?:developer|deweloper|programista)$/.test(f)) return { name: "ui_command", input: { type: "preset", preset: "developer" } };
  if (/^(?:otworz|wlacz|pokaz)\s+split\s*-?\s*view$/.test(f)) return { name: "ui_command", input: { type: "split", open: true } };
  if (/^(?:zamknij|wylacz|ukryj)\s+split\s*-?\s*view$/.test(f)) return { name: "ui_command", input: { type: "split", open: false } };
  if (/^(?:pokaz|otworz)\s+prawy panel$/.test(f)) return { name: "ui_command", input: { type: "right", open: true } };
  if (/^(?:ukryj|zamknij|schowaj)\s+prawy panel$/.test(f)) return { name: "ui_command", input: { type: "right", open: false } };
  if (/^(?:pokaz|otworz)\s+dolny panel$/.test(f)) return { name: "ui_command", input: { type: "bottom", open: true } };
  if (/^(?:ukryj|zamknij|schowaj)\s+dolny panel$/.test(f)) return { name: "ui_command", input: { type: "bottom", open: false } };

  // 4) Diagnostyka sprzętu, otwarte okna, pamięć Google Drive i narzędzia inżynierskie
  if (/^(?:zapisz|synchronizuj|wykonaj kopie)\s+pamie[c]?[i]?(?:\s+na\s+(?:dysku\s+)?google|\s+w\s+chmurze)?$/.test(f)) {
    return { name: "ui_command", input: { type: "memory_sync", action: "push" } };
  }
  if (/^(?:status\s+pamieci|sprawdz\s+pamiec|czy\s+pamiec\s+(?:sie\s+)?zapisuje)$/.test(f)) {
    return { name: "ui_command", input: { type: "memory_sync", action: "status" } };
  }
  if (/^(?:narzedzia\s+warsztatowe|kalkulatory\s+inzynierskie|power\s+toolkit|lista\s+kalkulatorow)$/.test(f)) {
    return { name: "ui_command", input: { type: "power_toolkit_list" } };
  }
  if (/^(?:sprawdz komputer|parametry komputera|podaj parametry komputera|ile mam wolnego ramu|ile mam ramu|stan sprzetu|sprawdz sprzet|ile wolnego miejsca na dysku|stan dysku|sprawdz dysk|poziom pamieci ramu|uzycie ramu|ile jest pamieci ram)$/.test(f)) {
    return { name: "hardware_health", input: {} };
  }
  if (/^(?:jakie mam otwarte okna|pokaz otwarte okna|lista okien|otwarte okna)$/.test(f)) {
    return { name: "desktop_windows_list", input: {} };
  }

  // 5) Głośność i multimedia
  const volSet = f.match(/^(?:ustaw glosnosc|glosnosc)(?:\s+na)?\s+(\d{1,3})(?:\s*%| procent)?$/);
  if (volSet) {
    return { name: "desktop_volume", input: { action: "set", percent: Math.max(0, Math.min(100, Number(volSet[1]))) } };
  }
  if (/^(?:glosniej|podglosnij|zwieksz glosnosc)$/.test(f)) return { name: "desktop_volume", input: { action: "up", percent: 10 } };
  if (/^(?:ciszej|scisz|zmniejsz glosnosc)$/.test(f)) return { name: "desktop_volume", input: { action: "down", percent: 10 } };
  if (/^(?:wycisz|wycisz dzwiek)$/.test(f)) return { name: "desktop_volume", input: { action: "mute" } };
  if (/^(?:odcisz|wlacz dzwiek)$/.test(f)) return { name: "desktop_volume", input: { action: "unmute" } };
  if (/^(?:przelacz\s+(?:dzwiek|audio|glos)\s+na\s+jabr[ea]|ustaw\s+jabr[ea]|wlacz\s+jabr[ea]|polacz\s+jabr[ea])$/.test(f)) {
    return { name: "audio_switch", input: { action: "auto_headset", target: "jabra" } };
  }
  if (/^(?:przelacz\s+(?:dzwiek|audio)\s+na\s+sluchawki|wyrownaj\s+audio|napraw\s+mikrofon|napraw\s+dzwiek|ustaw\s+sluchawki|odmutuj\s+mikrofon)$/.test(f)) {
    return { name: "audio_switch", input: { action: "auto_headset" } };
  }
  if (/^(?:pauza muzyki|zatrzymaj muzyke|wznow muzyke|pauza|odtwarzaj)$/.test(f)) return { name: "desktop_media", input: { action: "playpause" } };
  if (/^(?:nastepny utwor|nastepna piosenka)$/.test(f)) return { name: "desktop_media", input: { action: "next" } };
  if (/^(?:poprzedni utwor|poprzednia piosenka)$/.test(f)) return { name: "desktop_media", input: { action: "prev" } };
  if (/^(?:stop muzyki|zatrzymaj odtwarzanie)$/.test(f)) return { name: "desktop_media", input: { action: "stop" } };

  // 6) Kalkulator 0 ms
  const calcMatch = raw.match(/^\s*(?:(?:hej|ok|ej)\s+)?(?:jarvis[,:\s]+)?(?:policz|oblicz)\s+([\d+\-*/().,%\s^zZ]+)\s*[.?]?\s*$/i);
  if (calcMatch && /\d/.test(calcMatch[1])) {
    return { name: "calculate", input: { expression: calcMatch[1].trim() } };
  }

  // 7) Pliki lokalne na komputerze
  if (/^(?:pokaz|wylistuj)\s+pliki\s+na\s+pulpicie$/.test(f)) {
    return { name: "desktop_files_list", input: { path: "pulpit" } };
  }
  if (/^(?:pokaz|wylistuj)\s+(?:pobrane\s+pliki|pliki\s+w\s+pobranych)$/.test(f)) {
    return { name: "desktop_files_list", input: { path: "pobrane" } };
  }
  const searchFileMatch = raw.match(/^\s*(?:(?:hej|ok|ej)\s+)?(?:jarvis[,:\s]+)?znajd[źz]\s+plik\s+([^]+?)\s*$/i);
  if (searchFileMatch && searchFileMatch[1].trim() && searchFileMatch[1].trim().length <= 120) {
    return { name: "desktop_files_search", input: { query: searchFileMatch[1].trim(), path: "~" } };
  }

  // 8) Przeglądarka, YouTube i lokalne programy
  const googleMatch = raw.match(/^\s*(?:(?:hej|ok|ej)\s+)?(?:jarvis[,:\s]+)?(?:wyszukaj|szukaj)\s+w\s+(?:google|necie|internecie)\s+([^]+?)\s*$/i);
  if (googleMatch && googleMatch[1].trim() && googleMatch[1].trim().length <= 200) {
    return { name: "open_url", input: { url: `https://www.google.com/search?q=${encodeURIComponent(googleMatch[1].trim())}` } };
  }
  if (/^otworz youtube$/.test(f)) {
    return { name: "open_url", input: { url: "https://www.youtube.com" } };
  }
  const urlMatch = raw.match(/^\s*(?:(?:hej|ok|ej)\s+)?(?:jarvis[,:\s]+)?otw[óo]rz\s+(https?:\/\/\S+)\s*$/i);
  if (urlMatch && urlMatch[1]) {
    return { name: "open_url", input: { url: urlMatch[1].trim() } };
  }
  const launchMatch = raw.match(/^\s*(?:(?:hej|ok|ej)\s+)?(?:jarvis[,:\s]+)?(?:uruchom|odpal|otw[óo]rz\s+program|w[łl][ąa]cz\s+program)\s+([a-zA-Z0-9ąćęłńóśźżĄĆĘŁŃÓŚŹŻ ._+-]{2,40})\s*$/i);
  if (launchMatch && launchMatch[1].trim()) {
    const app = launchMatch[1].trim();
    if (!/^(?:to|go|ja|je|ten|ta|sie|pokaz|glos|rozmowe)$/i.test(foldBasicPl(app))) {
      return { name: "desktop_launch_app", input: { app } };
    }
  }

  // Automatyczne uruchomienie skompilowanego odruchu (0 ms, bez cyklicznego importu skillCompiler).
  const reflexId = findCompiledReflexIdLocal(f);
  if (reflexId) {
    return { name: "compiled_reflex_manager", input: { action: "run", query: reflexId } };
  }

  return null;
}

function findCompiledReflexIdLocal(normalizedInput: string): string | null {
  try {
    if (typeof localStorage === "undefined" || !normalizedInput) return null;
    const raw = localStorage.getItem("jarvis.compiledReflexes.v1");
    if (!raw || raw === "[]") return null;
    const list = JSON.parse(raw);
    if (!Array.isArray(list) || !list.length) return null;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (r && r.normalizedTrigger === normalizedInput && typeof r.id === "string") {
        return r.id;
      }
    }
    const inTokens = normalizedInput.split(" ").filter((w) => w.length >= 3);
    if (!inTokens.length) return null;
    const inSet = new Set(inTokens);
    let bestId: string | null = null;
    let bestScore = 0;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (!r || typeof r.normalizedTrigger !== "string" || typeof r.id !== "string") continue;
      const rTokens = r.normalizedTrigger.split(" ").filter((w: string) => w.length >= 3);
      if (!rTokens.length) continue;
      let hits = 0;
      const seen = new Set<string>();
      for (let j = 0; j < rTokens.length; j++) {
        const tok = rTokens[j];
        if (!seen.has(tok) && inSet.has(tok)) {
          seen.add(tok);
          hits += 1;
        }
      }
      const unionCount = new Set([...inTokens, ...rTokens]).size;
      const score = unionCount > 0 ? hits / unionCount : 0;
      if (score >= 0.75 && score > bestScore) {
        bestId = r.id;
        bestScore = score;
      }
    }
    return bestId;
  } catch {
    return null;
  }
}
