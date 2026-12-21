/**
 * MatrixRainHeader — lekki (12 FPS) nagłówek Matrix Sovereign Cyber-Foundry dla Jarvis Forge 8.0.
 * Bezpieczny dla Intel HD Graphics 2500 i jsdom (nie wywołuje canvas.getContext w jsdom,
 * respektuje prefers-reduced-motion, document.hidden i przycisk pauzy). 100% ES2019.
 */
import { useEffect, useRef } from "react";
import { ExternalLink, KeyRound, Pause, Play, ShieldCheck, Sparkles } from "lucide-react";

const GLYPHS = "01JARVISFORGEAGYCODEXGEMINICLAUDE{}<>/\\|=+*#";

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
    let height = Math.max(100, canvas.clientHeight || 128);
    const fontSize = 13;
    let cols = Math.max(12, Math.floor(width / fontSize));
    let drops: number[] = [];

    const resetCanvas = () => {
      width = Math.max(320, canvas.clientWidth || 960);
      height = Math.max(100, canvas.clientHeight || 128);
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
        timerId = setTimeout(drawTick, 400);
        return;
      }
      if (!ctx) return;
      ctx.fillStyle = "rgba(3, 8, 6, 0.22)";
      ctx.fillRect(0, 0, width, height);
      ctx.font = fontSize + "px ui-monospace, SFMono-Regular, Menlo, monospace";

      for (let i = 0; i < drops.length; i += 1) {
        const ch = GLYPHS.charAt(Math.floor(Math.random() * GLYPHS.length));
        const x = i * fontSize;
        const y = drops[i] * fontSize;
        ctx.fillStyle = i % 5 === 0 ? "rgba(167, 243, 208, 0.85)" : "rgba(16, 245, 156, 0.42)";
        ctx.fillText(ch, x, y);
        if (y > height && Math.random() > 0.94) {
          drops[i] = 0;
        }
        drops[i] += 1;
      }
      timerId = setTimeout(drawTick, 85);
    };

    const onResize = () => resetCanvas();
    window.addEventListener("resize", onResize);
    timerId = setTimeout(drawTick, 85);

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
          style={{ opacity: rainPaused ? 0.14 : 0.46 }}
        />
      )}
      <div className="fmf-hero-content">
        <div className="fmf-hero-text">
          <div className="fmf-kicker">
            <span className="fmf-live-dot" aria-hidden="true" />
            <span>
              {matrixTheme
                ? "MATRIX SOVEREIGN CYBER-FOUNDRY · MULTI-AGENT & 0.00 PLN IDE"
                : "JARVIS FORGE 8.0 · OBSIDIAN STUDIO & MULTI-AGENT IDE"}
            </span>
          </div>
          <h3 className="fmf-hero-title">
            Wszystkie silniki kodowania w jednym miejscu
          </h3>
          <p className="fmf-hero-sub">
            Uruchamiaj darmowy Autopilot <strong>0.00 PLN</strong>,{" "}
            <strong>Antigravity (agy)</strong>, <strong>Claude Opus 5.5 Ultra</strong>,{" "}
            <strong>OpenAI Codex</strong>, <strong>Gemini Ultra Bridge</strong>,{" "}
            <strong>OpenCode</strong>, <strong>Qwen Code Free</strong>,{" "}
            <strong>Claude Code</strong> lub równoległą <strong>Arenę 3 modeli</strong>.
          </p>
          <div className="fmf-hero-stats" aria-label="Status kont i silników Forge">
            <span className="fmf-stat-pill is-ok">
              <ShieldCheck size={13} aria-hidden="true" />
              <span>Konta połączone: {accountsConnected}/{accountsTotal || 10}</span>
            </span>
            <span className="fmf-stat-pill is-emerald">
              <Sparkles size={13} aria-hidden="true" />
              <span>Silniki CLI gotowe: {harnessesReady}/{harnessesTotal || 7}</span>
            </span>
            <span className="fmf-stat-pill is-cyan">
              <span>Darmowe API (0 PLN): {freeProvidersReady}</span>
            </span>
          </div>
        </div>

        <div className="fmf-hero-actions">
          {!standalone && onOpenStandaloneWindow && (
            <button
              type="button"
              className="fmf-btn"
              onClick={onOpenStandaloneWindow}
              data-testid="forge-open-window-btn"
              title="Otwórz Jarvis Forge 9.0 w osobnym, pełnowymiarowym oknie IDE"
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>Osobne okno IDE</span>
            </button>
          )}
          <button
            type="button"
            className="fmf-btn fmf-btn-primary"
            onClick={onVerifyAccounts}
            disabled={checkingAccounts}
            data-testid="forge-verify-accounts-btn"
          >
            <KeyRound size={14} aria-hidden="true" />
            <span>{checkingAccounts ? "Sprawdzam konta…" : "Sprawdź / Połącz konta"}</span>
          </button>
          <button
            type="button"
            className="fmf-btn"
            onClick={onToggleMatrixTheme}
            data-testid="forge-matrix-theme-toggle"
          >
            <span>{matrixTheme ? "🟢 Matrix Foundry" : "🌑 Obsidian Studio"}</span>
          </button>
          {matrixTheme && (
            <button
              type="button"
              className="fmf-btn fmf-btn-icon"
              onClick={onToggleRainPaused}
              aria-label={rainPaused ? "Wznów animację deszczu Matrix" : "Wstrzymaj animację deszczu Matrix"}
              title={rainPaused ? "Wznów efekt Matrix" : "Pauza efektu Matrix"}
              data-testid="forge-matrix-rain-toggle"
            >
              {rainPaused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
              <span>{rainPaused ? "Wznów deszcz" : "Pauza deszczu"}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
