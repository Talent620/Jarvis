import { useCallback, useEffect, useState } from "react";
import { AlertOctagon, GitBranch, Play, RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import { desktopApi } from "../lib/desktop";
import { setDirty, usePersistentState } from "../lib/workspaceState";

interface MissionSummary {
  id: string;
  title: string;
  status: string;
  ring: string;
  targetPaths: string[];
  tokenState?: { tokensUsed: number; usdSpent: number };
}

interface BreakerStatus {
  state: string;
  consecutiveFailures: number;
  lastReason: string;
}

interface ReleaseState {
  current: { version: string; commitSha: string; healthy?: boolean; recordedAt?: string } | null;
  previous: { version: string; commitSha: string; recordedAt?: string } | null;
}

async function callOmni<T>(method: string, params: Record<string, unknown> = {}): Promise<{ ok: boolean; result?: T; error?: string }> {
  const api = desktopApi();
  if (!api || typeof api.omniCall !== "function") {
    return { ok: false, error: "Brak mostu Electron (omniCall)." };
  }
  try {
    return (await api.omniCall(method, params)) as { ok: boolean; result?: T; error?: string };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export default function MissionControlWorkspace({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = usePersistentState("missionControl", "title", "");
  const [pathsText, setPathsText] = usePersistentState("missionControl", "pathsText", "src/components/");
  const [missions, setMissions] = useState<MissionSummary[]>([]);
  const [breaker, setBreaker] = useState<BreakerStatus>({ state: "CLOSED", consecutiveFailures: 0, lastReason: "" });
  const [releases, setReleases] = useState<ReleaseState>({ current: null, previous: null });
  const [protectedCount, setProtectedCount] = useState<number>(0);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const dirty = Boolean(title.trim());
  useEffect(() => {
    setDirty("missionControl", dirty);
  }, [dirty]);

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const [mRes, bRes, rRes, pRes] = await Promise.all([
        callOmni<MissionSummary[]>("mission.list", {}),
        callOmni<BreakerStatus>("selfdev.breakerStatus", {}),
        callOmni<ReleaseState>("release.status", {}),
        callOmni<{ paths: string[] }>("selfdev.protectedPaths", {}),
      ]);
      if (mRes.ok && Array.isArray(mRes.result)) setMissions(mRes.result);
      if (bRes.ok && bRes.result) setBreaker(bRes.result);
      if (rRes.ok && rRes.result) setReleases(rRes.result);
      if (pRes.ok && pRes.result && Array.isArray(pRes.result.paths)) setProtectedCount(pRes.result.paths.length);
      if (!mRes.ok && mRes.error) setStatusMsg(mRes.error);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleCreateMission = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    const targetPaths = pathsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await callOmni<MissionSummary>("mission.create", {
      title: cleanTitle,
      targetPaths,
      ring: "R2_AUTONOMOUS_SAFE",
      ownerApproved: false,
    });
    if (res.ok) {
      setTitle("");
      setStatusMsg("Utworzono misję Self-Dev w bezpiecznym pierścieniu R2.");
      await refresh();
    } else {
      setStatusMsg(res.error || "Odmowa uruchomienia misji.");
    }
  };

  const handleRollback = async () => {
    if (!window.confirm("Czy przywrócić poprzednie zdrowe wydanie z rejestru rollbacku?")) return;
    const res = await callOmni<{ ok: boolean; code?: string }>("release.rollback", { reason: "owner_ui_rollback" });
    if (res.ok && res.result?.ok) {
      setStatusMsg("Przywrócono poprzednie zdrowe wydanie (rollback).");
      await refresh();
    } else {
      setStatusMsg("Brak poprzedniego wydania lub błąd rollbacku.");
    }
  };

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
          <ShieldCheck size={14} /> Ochrona Jądra R0
        </div>
        <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>
          Chronione wzorce: <b>{protectedCount || 17}</b>
          <br />
          Bez R0 + zgody właściciela zapis w jądrze jest zablokowany.
        </div>
      </div>

      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
          <AlertOctagon size={14} /> Circuit Breaker
        </div>
        <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>{breaker.state}</div>
        <div className="muted" style={{ fontSize: 11.5 }}>
          Kolejne błędy: {breaker.consecutiveFailures}
          {breaker.lastReason ? " · " + breaker.lastReason : ""}
        </div>
        {breaker.state !== "CLOSED" && (
          <button
            type="button"
            className="btn ghost"
            style={{ minHeight: 44, marginTop: 8, width: "100%" }}
            onClick={async () => {
              await callOmni("selfdev.resetBreaker", { ownerConfirmed: true });
              await refresh();
            }}
          >
            Resetuj wyłącznik (Właściciel)
          </button>
        )}
      </div>
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 700 }}>Rejestr Wydań &amp; Boot Watchdog</div>
      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700 }}>Bieżące wydanie</div>
        <div className="muted" style={{ fontSize: 11.5 }}>
          {releases.current
            ? releases.current.version + " (" + releases.current.commitSha.slice(0, 7) + ") · " + (releases.current.healthy ? "HEALTHY" : "UNVERIFIED")
            : "Brak zapisanego wydania"}
        </div>
      </div>
      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700 }}>Poprzednie zdrowe (Rollback)</div>
        <div className="muted" style={{ fontSize: 11.5 }}>
          {releases.previous ? releases.previous.version + " (" + releases.previous.commitSha.slice(0, 7) + ")" : "Brak punktu powrotu"}
        </div>
        <button
          type="button"
          className="btn ghost"
          style={{ minHeight: 44, marginTop: 8, width: "100%" }}
          onClick={() => void handleRollback()}
        >
          <RotateCcw size={14} /> Cofnij do poprzedniego wydania
        </button>
      </div>
    </div>
  );

  return (
    <Modal ariaLabel="Mission Control — Samorozwój i Boot Watchdog" className="panel-xl ows-hosted" dirty={dirty} onClose={onClose}>
      <WorkspaceLayout
        moduleId="missionControl"
        title="Mission Control · Self-Dev & Boot Watchdog"
        subtitle="Izolowane worktree USB, budżet tokenów Token Miser, Circuit Breaker oraz automatyczny rollback startowy"
        breadcrumbs={["JARVIS", "Autonomia", "Mission Control"]}
        saveStatus={dirty ? "dirty" : "saved"}
        leftLabel="Bezpieczeństwo i Breaker"
        rightLabel="Wydania i Watchdog"
        defaultPanes={{ left: 260, right: 300, bottom: 140 }}
        left={leftPane}
        right={rightPane}
        toolbar={
          <button type="button" className="ows-tool-btn" style={{ minHeight: 44 }} disabled={busy} onClick={() => void refresh()}>
            <RefreshCw size={14} /> Odśwież
          </button>
        }
        onClose={onClose}
      >
        <div className="journal-card" style={{ padding: 12, marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}>
            <GitBranch size={15} /> Nowa misja Self-Dev (pierścień R2 + limit Token Miser)
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Cel misji (np. Poprawa walidacji eksportu CSV)…"
              style={{ flex: "1 1 240px" }}
            />
            <input
              value={pathsText}
              onChange={(e) => setPathsText(e.target.value)}
              placeholder="Docelowe ścieżki (oddzielone przecinkiem)"
              style={{ flex: "1 1 200px" }}
            />
            <button type="button" className="btn primary" style={{ minHeight: 44, marginTop: 0, width: "auto" }} onClick={() => void handleCreateMission()}>
              <Play size={14} /> Rozpocznij misję
            </button>
          </div>
          {statusMsg && <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>{statusMsg}</div>}
        </div>

        <div style={{ display: "grid", gap: 8 }}>
          {missions.length === 0 ? (
            <div className="muted" style={{ fontSize: 12.5 }}>Brak uruchomionych misji Self-Dev w bieżącej sesji.</div>
          ) : (
            missions.map((m) => (
              <div key={m.id} className="journal-card" style={{ padding: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ fontSize: 13 }}>{m.title}</strong>
                  <span className="tag">{m.status} · {m.ring}</span>
                </div>
                <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>
                  Ścieżki: {m.targetPaths.join(", ") || "—"} · Tokeny: {m.tokenState?.tokensUsed || 0}
                </div>
              </div>
            ))
          )}
        </div>
      </WorkspaceLayout>
    </Modal>
  );
}
