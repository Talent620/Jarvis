/**
 * JARVIS SOVEREIGN NEXUS v5.0 — Komponent Pionierskiej Postaci Rozmowy na Żywo (AetherLivingAvatar).
 *
 * Łączy `livingAvatarEngine.ts`, polski lip-sync (`polishLipSync.ts`) oraz realny poziom audio (`audioLevel.ts`).
 * Reaguje na kursor wzrokiem i głową, mruga, oddycha, wyraża emocje i synchronizuje usta z mową.
 * 100% ES2019 safe + ochrona iGPU/CPU (ResizeObserver + IntersectionObserver + document.hidden).
 */
import { useEffect, useMemo, useRef } from "react";
import type { OrbState } from "./Orb";
import { getLevel, subscribeLevel } from "../lib/audioLevel";
import { buildPolishLipSyncTimeline, sampleVisemeAt } from "../lib/aether/polishLipSync";
import {
  computeAvatarPose,
  detectAvatarEmotion,
  getStoredAvatarPalette,
  renderLivingAvatarFrame,
  type AvatarEmotion,
  type AvatarPaletteId,
} from "../lib/aether/livingAvatarEngine";

export interface AetherLivingAvatarProps {
  state: OrbState;
  speechText?: string;
  persona?: string;
  emotion?: AvatarEmotion;
  palette?: AvatarPaletteId;
  label?: string;
  compact?: boolean;
  onActivate?: () => void;
  actionLabel?: string;
}

const STATUS_PL: Record<OrbState, string> = {
  idle: "Gotowy do rozmowy",
  listening: "Słucham Cię uważnie…",
  thinking: "Analizuję i łączę fakty…",
  speaking: "Mówię…",
};

const EMOTION_BADGE_PL: Record<AvatarEmotion, string> = {
  neutral: "SPOKÓJ",
  warm: "PRZYJACIEL",
  curious: "CIEKAWOŚĆ",
  focused: "SKUPIENIE",
  amused: "UŚMIECH",
  empathetic: "WSPARCIE",
  proud: "SUKCES",
};

export default function AetherLivingAvatar({
  state,
  speechText = "",
  persona,
  emotion,
  palette,
  label,
  compact = false,
  onActivate,
  actionLabel = "Przełącz głos JARVIS-a",
}: AetherLivingAvatarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<OrbState>(state);
  const paletteRef = useRef<AvatarPaletteId>(palette || getStoredAvatarPalette());
  const speechStartRef = useRef<number>(typeof performance !== "undefined" ? performance.now() : Date.now());
  const redrawRef = useRef<() => void>(() => {});

  const resolvedEmotion = useMemo(
    () => emotion || detectAvatarEmotion(speechText, state, persona),
    [emotion, speechText, state, persona],
  );
  const emotionRef = useRef<AvatarEmotion>(resolvedEmotion);
  emotionRef.current = resolvedEmotion;

  const lipTimeline = useMemo(() => {
    if (!speechText.trim()) return null;
    return buildPolishLipSyncTimeline({ text: speechText });
  }, [speechText]);
  const timelineRef = useRef(lipTimeline);
  timelineRef.current = lipTimeline;

  useEffect(() => {
    paletteRef.current = palette || getStoredAvatarPalette();
    redrawRef.current();
  }, [palette]);

  useEffect(() => {
    const prev = stateRef.current;
    stateRef.current = state;
    if (state === "speaking" && prev !== "speaking") {
      speechStartRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
    }
    redrawRef.current();
  }, [state, speechText]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const isJsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "");
    const ctx = isJsdom ? null : canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const motionMq = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const reduced = Boolean(motionMq && motionMq.matches);
    let lowPower = typeof document !== "undefined" && document.documentElement.classList.contains("low-power");
    let width = 340;
    let height = 280;
    let ratio = 1;
    let rafId = 0;
    let lastDraw = 0;
    let inView = true;
    let disposed = false;
    let level = getLevel();
    let smoothLevel = level;
    let pointerX = 0;
    let pointerY = 0;

    const renderNow = (nowMs: number) => {
      if (disposed) return;
      const curState = stateRef.current;
      smoothLevel = reduced ? 0 : smoothLevel + ((curState === "speaking" ? level : level * 0.35) - smoothLevel) * 0.28;
      const tl = timelineRef.current;
      const visemeSample =
        curState === "speaking" && tl
          ? sampleVisemeAt(tl, Math.max(0, (nowMs - speechStartRef.current) % Math.max(400, tl.totalDurationMs + 220)))
          : null;

      const pose = computeAvatarPose({
        timeMs: nowMs,
        state: curState,
        emotion: emotionRef.current,
        audioLevel: smoothLevel,
        visemeSample,
        pointerX,
        pointerY,
        reducedMotion: reduced,
      });

      const isLightTheme =
        typeof document !== "undefined" &&
        (document.body.classList.contains("theme-light") || document.body.classList.contains("theme-editorial"));

      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      renderLivingAvatarFrame(ctx, width, height, pose, paletteRef.current, { isLightTheme, compact });
    };

    const tick = (nowMs: number) => {
      rafId = 0;
      if (disposed || document.hidden || !inView) return;
      const fpsInterval = lowPower ? 1000 / 18 : 1000 / 30;
      if (reduced || nowMs - lastDraw >= fpsInterval) {
        renderNow(nowMs);
        lastDraw = nowMs;
      }
      if (!reduced) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const invalidate = () => {
      lastDraw = 0;
      if (!disposed && !rafId && !document.hidden && inView) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const pause = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const resize = () => {
      const rect = stage.getBoundingClientRect();
      width = Math.max(120, rect.width || (compact ? 180 : 380));
      height = Math.max(110, rect.height || (compact ? 140 : 290));
      ratio = Math.min(window.devicePixelRatio || 1, lowPower ? 1.25 : 1.75);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      invalidate();
    };

    const unsubLevel = subscribeLevel((v) => {
      level = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
    });

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(stage);

    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            ([entry]) => {
              inView = Boolean(entry?.isIntersecting);
              if (inView) invalidate();
              else pause();
            },
            { threshold: 0.01 },
          )
        : null;
    io?.observe(stage);

    const mo = new MutationObserver(() => {
      const nextLow = document.documentElement.classList.contains("low-power");
      if (nextLow !== lowPower) {
        lowPower = nextLow;
        resize();
      } else {
        invalidate();
      }
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ["class"] });

    const onVis = () => {
      if (document.hidden) pause();
      else invalidate();
    };
    const onPointerMove = (ev: PointerEvent) => {
      if (reduced || ev.pointerType === "touch") return;
      const b = stage.getBoundingClientRect();
      if (!b.width || !b.height) return;
      pointerX = Math.max(-1, Math.min(1, ((ev.clientX - b.left) / b.width - 0.5) * 2));
      pointerY = Math.max(-1, Math.min(1, ((ev.clientY - b.top) / b.height - 0.5) * 2));
    };
    const onPointerLeave = () => {
      pointerX = 0;
      pointerY = 0;
    };

    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("resize", resize);
    stage.addEventListener("pointermove", onPointerMove);
    stage.addEventListener("pointerleave", onPointerLeave);
    redrawRef.current = invalidate;
    resize();

    return () => {
      disposed = true;
      pause();
      unsubLevel();
      ro?.disconnect();
      io?.disconnect();
      mo.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("resize", resize);
      stage.removeEventListener("pointermove", onPointerMove);
      stage.removeEventListener("pointerleave", onPointerLeave);
      redrawRef.current = () => {};
    };
  }, [compact]);

  const statusText = label || STATUS_PL[state];
  const content = (
    <>
      <div className="aether-living-stage" ref={stageRef} aria-hidden="true">
        <div className="aether-living-hud-top">
          <span className="aether-living-chip">AETHER · HD</span>
          <span className="aether-living-chip is-emotion">
            <i className="aether-living-dot" /> {EMOTION_BADGE_PL[resolvedEmotion]}
          </span>
        </div>
        <canvas className="aether-living-canvas" ref={canvasRef} data-testid="aether-living-canvas" />
        <span className="aether-living-corner is-tl" />
        <span className="aether-living-corner is-tr" />
        <span className="aether-living-corner is-bl" />
        <span className="aether-living-corner is-br" />
      </div>
      <span className="aether-living-status" role="status" aria-live="polite">
        <span className="aether-living-dot" />
        {statusText}
      </span>
    </>
  );

  if (onActivate) {
    return (
      <button
        type="button"
        className={`aether-living-avatar is-${state}${compact ? " is-compact" : ""} is-interactive`}
        onClick={onActivate}
        aria-label={`${actionLabel}. ${statusText}`}
        data-testid="aether-living-avatar"
      >
        {content}
      </button>
    );
  }

  return (
    <div
      className={`aether-living-avatar is-${state}${compact ? " is-compact" : ""}`}
      data-testid="aether-living-avatar"
    >
      {content}
    </div>
  );
}
