// Lekka szyna dialogu tekstowego (zastępuje blokujące i nieobsługiwane w Electronie `window.prompt()`).
// Gdy w drzewie Reacta zamontowany jest `<PromptModal />`, wywołanie otwiera dostępny modal w aplikacji;
// w środowisku bez UI (np. testy jednostkowe) bezpiecznie spada do `window.prompt`, jeśli istnieje.

export interface PromptDialogOptions {
  title?: string;
  placeholder?: string;
  defaultValue?: string;
  inputType?: "text" | "password";
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface PromptDialogRequest extends PromptDialogOptions {
  id: number;
  message: string;
}

type PromptSubscriber = (req: PromptDialogRequest | null) => void;

let seq = 0;
let activeRequest: PromptDialogRequest | null = null;
let activeResolver: ((value: string | null) => void) | null = null;
const subscribers = new Set<PromptSubscriber>();

function notify(): void {
  subscribers.forEach((fn) => {
    try {
      fn(activeRequest);
    } catch {
      /* izoluj błąd subskrybenta */
    }
  });
}

export function subscribePromptDialog(fn: PromptSubscriber): () => void {
  subscribers.add(fn);
  fn(activeRequest);
  return () => {
    subscribers.delete(fn);
  };
}

export function resolvePromptDialog(value: string | null): void {
  const resolve = activeResolver;
  activeRequest = null;
  activeResolver = null;
  notify();
  if (resolve) resolve(value);
}

export function requestPrompt(
  messageOrOpts: string | (PromptDialogOptions & { message: string }),
  opts: PromptDialogOptions = {},
): Promise<string | null> {
  const normalized =
    typeof messageOrOpts === "string"
      ? { message: messageOrOpts, ...opts }
      : messageOrOpts;
  const { message, ...rest } = normalized;
  if (subscribers.size === 0) {
    try {
      if (typeof window !== "undefined" && typeof window.prompt === "function") {
        return Promise.resolve(window.prompt(message, rest.defaultValue ?? ""));
      }
    } catch {
      /* Electron / WebView blokuje window.prompt */
    }
    return Promise.resolve(null);
  }

  // Jeśli poprzedni dialog wciąż wisiał, zamknij go jako anulowany przed otwarciem nowego.
  if (activeResolver) {
    const prev = activeResolver;
    activeResolver = null;
    activeRequest = null;
    prev(null);
  }

  return new Promise<string | null>((resolve) => {
    activeResolver = resolve;
    activeRequest = {
      id: ++seq,
      message,
      ...rest,
    };
    notify();
  });
}
