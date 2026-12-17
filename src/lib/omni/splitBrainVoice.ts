/**
 * JARVIS Omni-Owner Edition — Split-Brain Voice Coordinator (Etap P4).
 *
 * Dzieli obsługę głosu na:
 * 1. Szybką ścieżkę (< 250 ms) — natychmiastowe potwierdzenie i status bez blokowania mikrofonu.
 * 2. Głębokiego workera wykonawczego w tle — z możliwością przerwania (barge-in).
 * 100% ES2019.
 */

export type VoiceWorkerStatus = "QUEUED" | "RUNNING" | "DONE" | "FAILED" | "CANCELLED";

export interface VoiceBackgroundTask {
  id: string;
  transcript: string;
  status: VoiceWorkerStatus;
  ackText: string;
  startedAt: number;
  finishedAt?: number;
  resultText?: string;
  error?: string;
}

export interface FastVoiceAck {
  taskId: string;
  ackText: string;
  ackLatencyMs: number;
  deepRequired: boolean;
}

const QUICK_STATUS_RE = /^(?:jaki\s+status|kt[óo]ra\s+godzina|jakie\s+zużycie|cześć|hej\s+jarvis|stop|stój)\b/i;

export class SplitBrainVoiceCoordinator {
  private seq = 0;
  private tasks = new Map<string, VoiceBackgroundTask>();
  private controllers = new Map<string, AbortController>();

  /**
   * Przyjmuje wypowiedź głosową i natychmiast (< 250 ms) zwraca potwierdzenie dla kanału audio,
   * delegując ciężkie wykonanie do workera w tle (nieblokująco).
   */
  submitVoiceCommand(
    transcript: string,
    worker?: (signal: AbortSignal) => Promise<string>,
  ): FastVoiceAck {
    const t0 = Date.now();
    const clean = String(transcript || "").trim();
    const taskId = "vtask-" + (++this.seq) + "-" + t0;
    const isQuickOnly = !worker || QUICK_STATUS_RE.test(clean);

    const ackText = !clean
      ? "Słucham."
      : isQuickOnly
        ? "Już sprawdzam."
        : "Przyjąłem, wykonuję w tle.";

    const rec: VoiceBackgroundTask = {
      id: taskId,
      transcript: clean,
      status: worker && !isQuickOnly ? "QUEUED" : "DONE",
      ackText,
      startedAt: t0,
    };
    this.tasks.set(taskId, rec);

    if (worker) {
      const ac = new AbortController();
      this.controllers.set(taskId, ac);
      rec.status = "RUNNING";
      Promise.resolve()
        .then(() => worker(ac.signal))
        .then((res) => {
          if (ac.signal.aborted) return;
          rec.status = "DONE";
          rec.resultText = res;
          rec.finishedAt = Date.now();
        })
        .catch((err) => {
          if (ac.signal.aborted) return;
          rec.status = "FAILED";
          rec.error = err instanceof Error ? err.message : String(err);
          rec.finishedAt = Date.now();
        })
        .finally(() => {
          this.controllers.delete(taskId);
        });
    } else {
      rec.finishedAt = Date.now();
    }

    const ackLatencyMs = Math.max(0, Date.now() - t0);
    return {
      taskId,
      ackText,
      ackLatencyMs,
      deepRequired: Boolean(worker && !isQuickOnly),
    };
  }

  /** Barge-in: natychmiast przerywa aktywne zadania w tle bez zawieszania mikrofonu. */
  bargeIn(reason = "Właściciel przerwał wypowiedź"): number {
    let cancelled = 0;
    this.controllers.forEach((ac, id) => {
      ac.abort(reason);
      const task = this.tasks.get(id);
      if (task && (task.status === "RUNNING" || task.status === "QUEUED")) {
        task.status = "CANCELLED";
        task.error = reason;
        task.finishedAt = Date.now();
        cancelled += 1;
      }
      this.controllers.delete(id);
    });
    return cancelled;
  }

  getTask(taskId: string): VoiceBackgroundTask | undefined {
    return this.tasks.get(taskId);
  }

  listActive(): VoiceBackgroundTask[] {
    const out: VoiceBackgroundTask[] = [];
    this.tasks.forEach((t) => {
      if (t.status === "QUEUED" || t.status === "RUNNING") out.push(t);
    });
    return out;
  }
}
