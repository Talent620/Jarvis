/**
 * MatrixRainHeader — dyskretny, ekskluzywny nagłówek Sovereign Matrix Workbench.
 * Subtelny deszcz glifów (#32D989) jako warstwa głębi w tle (<= 8 FPS, Zero-Blur, jsdom-safe,
 * respektuje prefers-reduced-motion, document.hidden i przycisk pauzy). 100% ES2019.
 */
import { useEffect, useRef } from "react";
import { ExternalLink, GitBranch, KeyRound, Pause, Play, ShieldCheck, Sparkles } from "lucide-react";

const GLYPHS = "01JARVISFORGE{}<>/\\|=+*#";

export interface MatrixRainHeaderProps {
  matrixTheme: boolean;
  rainPaused: boolean;
  harnessesReady: number;
  harnessesTotal: number;
  accountsConnected: number;
  accountsTotal: number;
  freeProvidersReady: number;
  checkingAccounts: boolean;
  standalone?: boolean;
  gitBranch?: string | null;
  gitHead?: string | null;
  onToggleMatrixTheme: () => void;
  onToggleRainPaused: () => void;
  onVerifyAccounts: () => void;
  onOpenStandaloneWindow?: () => void;
}

export default function MatrixRainHeader({
  matrixTheme,
  rainPaused,
  harnessesReady,
  harnessesTotal,
  accountsConnected,
  accountsTotal,
  freeProvidersReady,
  checkingAccounts,
  standalone = false,
  gitBranch,
  gitHead,
  onToggleMatrixTheme,
  onToggleRainPaused,
  onVerifyAccounts,
  onOpenStandaloneWindow,
}: MatrixRainHeaderProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!matrixTheme || rainPaused) return;
    if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "")) return;
    if (typeof window === "undefined") return;
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      return;
    }
    if (!ctx) return;

    let stopped = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let width = Math.max(320, canvas.clientWidth || 960);
    let height = Math.max(100, canvas.clientHeight || 136);
    const fontSize = 14;
    let cols = Math.max(12, Math.floor(width / fontSize));
    let drops: number[] = [];

    const resetCanvas = () => {
      width = Math.max(320, canvas.clientWidth || 960);
      height = Math.max(100, canvas.clientHeight || 136);
      canvas.width = width;
      canvas.height = height;
      cols = Math.max(12, Math.floor(width / fontSize));
      drops = [];
      for (let i = 0; i < cols; i += 1) {
        drops.push(Math.floor(Math.random() * 14));
      }
    };
    resetCanvas();

    const drawTick = () => {
      if (stopped) return;
      if (typeof document !== "undefined" && document.hidden) {
        timerId = setTimeout(drawTick, 500);
        return;
      }
      if (!ctx) return;
      ctx.fillStyle = "rgba(5, 10, 9, 0.24)";
      ctx.fillRect(0, 0, width, height);
      ctx.font = fontSize + "px ui-monospace, SFMono-Regular, Menlo, monospace";

      for (let i = 0; i < drops.length; i += 1) {
        const ch = GLYPHS.charAt(Math.floor(Math.random() * GLYPHS.length));
        const x = i * fontSize;
        const y = drops[i] * fontSize;
        ctx.fillStyle = i % 6 === 0 ? "rgba(237, 244, 239, 0.50)" : "rgba(50, 217, 137, 0.36)";
        ctx.fillText(ch, x, y);
        if (y > height && Math.random() > 0.96) {
          drops[i] = 0;
        }
        drops[i] += 1;
      }
      timerId = setTimeout(drawTick, 125);
    };

    const onResize = () => resetCanvas();
    window.addEventListener("resize", onResize);
    timerId = setTimeout(drawTick, 125);

    return () => {
      stopped = true;
      if (timerId) clearTimeout(timerId);
      window.removeEventListener("resize", onResize);
    };
  }, [matrixTheme, rainPaused]);

  return (
    <header className="fmf-hero" data-testid="forge-matrix-hero">
      {matrixTheme && (
        <canvas
          ref={canvasRef}
          className="fmf-rain-canvas"
          aria-hidden="true"
          style={{ opacity: rainPaused ? 0.06 : 0.20 }}
        />
      )}
      <div className="fmf-hero-content">
        <div className="fmf-hero-text">
          <div className="fmf-kicker">
            <span className="fmf-live-dot" aria-hidden="true" />
            <span>
              {matrixTheme
                ? "SOVEREIGN MATRIX WORKBENCH · AUTONOMICZNE ŚRODOWISKO INŻYNIERYJNE"
                : "JARVIS FORGE · OBSIDIAN WORKBENCH"}
            </span>
          </div>
          <h3 className="fmf-hero-title">
            Centrum misji, agentów i recenzji kodu — limit 0,00 PLN
          </h3>
          <p className="fmf-hero-sub">
            Jeden spójny warsztat dla wszystkich 9 silników: izolowane Git worktree, Auto-Router Złożoności,
            drabina dowodowa JSONL oraz twarda ochrona kosztowa.
          </p>
          <div className="fmf-hero-stats" aria-label="Status środowiska Forge">
            <span className="fmf-stat-pill is-ok">
              <ShieldCheck size={14} aria-hidden="true" />
              <span>Konta: {accountsConnected}/{accountsTotal || 10}</span>
            </span>
            <span className="fmf-stat-pill is-emerald">
              <Sparkles size={14} aria-hidden="true" />
              <span>Silniki CLI: {harnessesReady}/{harnessesTotal || 7}</span>
            </span>
            <span className="fmf-stat-pill is-cyan">
              <span>Darmowe API: {freeProvidersReady}</span>
            </span>
            {gitBranch && (
              <span className="fmf-stat-pill">
                <GitBranch size={13} aria-hidden="true" />
                <span>{gitBranch}{gitHead ? ` @ ${gitHead}` : ""}</span>
              </span>
            )}
          </div>
        </div>
        <div className="fmf-hero-actions">
          {!standalone && onOpenStandaloneWindow && (
            <button
              type="button"
              className="fmf-btn fmf-btn-primary"
              onClick={onOpenStandaloneWindow}
              data-testid="forge-open-window-btn"
              title="Otwórz Forge w dedykowanym, pełnowymiarowym oknie desktopowym Electron"
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>Osobne okno Workbench</span>
            </button>
          )}
          <button
            type="button"
            className="fmf-btn"
            onClick={onVerifyAccounts}
            disabled={checkingAccounts}
            data-testid="forge-verify-accounts-btn"
          >
            <KeyRound size={14} aria-hidden="true" />
            <span>{checkingAccounts ? "Sprawdzam…" : "Sprawdź konta"}</span>
          </button>
          {matrixTheme && (
            <button
              type="button"
              className="fmf-btn"
              onClick={onToggleRainPaused}
              aria-pressed={rainPaused}
              data-testid="forge-matrix-pause-btn"
              title={rainPaused ? "Wznów subtelne tło Matrix" : "Zatrzymaj animację tła Matrix"}
            >
              {rainPaused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
              <span>{rainPaused ? "Tło: Pauza" : "Tło: Ruch"}</span>
            </button>
          )}
          <button
            type="button"
            className="fmf-btn"
            onClick={onToggleMatrixTheme}
            aria-pressed={matrixTheme}
            data-testid="forge-matrix-theme-toggle"
          >
            <span>{matrixTheme ? "Motyw: Matrix" : "Motyw: Obsidian"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
