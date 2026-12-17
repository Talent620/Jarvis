import { useCallback, useEffect, useState } from "react";
import { CloudUpload, Cpu, HardDrive, RefreshCw, ShieldCheck } from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import { desktop } from "../lib/desktop";
import { invokeAction } from "../lib/capabilityGateway";
import { usePersistentState } from "../lib/workspaceState";

interface OmniStatusData {
  ready: boolean;
  unplugged: boolean;
  root: string;
  fsType: string;
  uptimeSec: number;
  pid: number;
  lease?: { state?: string; reason?: string };
}

interface HostProfileData {
  hostId: string;
  hostname: string;
  platform: string;
  cpu: { model: string; cores: number; hasAvx2: boolean };
  ramMb: { total: number; free: number };
  portableFsType: string;
  fastStartMs: number;
}

interface KnownHostRecord {
  hostId: string;
  profile: HostProfileData | null;
  discovery: { printerHardwareState?: string; pipewireAvailable?: boolean; ollama?: { status: string } } | null;
}

async function callOmni<T>(method: string, params: Record<string, unknown> = {}): Promise<{ ok: boolean; result?: T; error?: string }> {
  const api = desktop();
  if (!api || typeof api.omniCall !== "function") {
    return { ok: false, error: "Brak mostu desktopowego Electron (omniCall)." };
  }
  try {
    return (await api.omniCall(method, params)) as { ok: boolean; result?: T; error?: string };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export default function PortableProfileCenter({ onClose }: { onClose: () => void }) {
  const [selectedHostId, setSelectedHostId] = usePersistentState("portableProfile", "hostId", "");
  const [status, setStatus] = useState<OmniStatusData | null>(null);
  const [hosts, setHosts] = useState<KnownHostRecord[]>([]);
  const [backupMessage, setBackupMessage] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const [sRes, hRes] = await Promise.all([
        callOmni<OmniStatusData>("status.get", {}),
        callOmni<KnownHostRecord[]>("host.listKnown", {}),
      ]);
      if (sRes.ok && sRes.result) setStatus(sRes.result);
      if (hRes.ok && Array.isArray(hRes.result)) {
        setHosts(hRes.result);
        if (!selectedHostId && hRes.result.length > 0) setSelectedHostId(hRes.result[0].hostId);
      }
    } finally {
      setBusy(false);
    }
  }, [selectedHostId, setSelectedHostId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleAssimilate = async () => {
    setBusy(true);
    try {
      await callOmni("host.fastStart", {});
      await callOmni("host.discover", {});
      setBackupMessage("Zasymilowano bieżący sprzęt do izolowanego profilu hosta.");
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleBackupGoogleDrive = async () => {
    const approved = window.confirm(
      "Czy zatwierdzasz przygotowanie 4-częściowego backupu (.bundle + .jvault + instrukcja + SHA256SUMS) oraz wysłanie na Google Drive właściciela?",
    );
    if (!approved) return;
    const capsulePassword = window.prompt("Podaj hasło szyfrowania kapsuły profile.jvault (min. 10 znaków, NIE jest zapisywane w chmurze):", "");
    if (!capsulePassword || capsulePassword.length < 10) {
      setBackupMessage("Anulowano: hasło kapsuły musi mieć minimum 10 znaków.");
      return;
    }
    setBusy(true);
    try {
      const res = await invokeAction(
        "cloud.backupGoogleDrive",
        { source: "portableProfileCenter", capsulePassword, label: "v3.0" },
        { origin: "ui", approved: true },
      );
      setBackupMessage(res.message || (res.ok ? "Gotowe." : "Błąd wywołania akcji."));
    } finally {
      setBusy(false);
    }
  };

  const activeHost = hosts.find((h) => h.hostId === selectedHostId) || hosts[0] || null;

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 12, fontWeight: 700 }}>Zasymilowane hosty ({hosts.length})</div>
      {hosts.length === 0 ? (
        <div className="muted" style={{ fontSize: 11.5 }}>Kliknij „Asymiluj ten komputer”, aby zapisać profil bieżącej maszyny.</div>
      ) : (
        hosts.map((h) => (
          <button
            key={h.hostId}
            type="button"
            className={`btn${activeHost?.hostId === h.hostId ? " primary" : " ghost"}`}
            style={{ minHeight: 44, marginTop: 0, width: "100%", textAlign: "left" }}
            onClick={() => setSelectedHostId(h.hostId)}
          >
            {h.profile?.hostname || h.hostId}
          </button>
        ))
      )}
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 700 }}>Dzierżawa USB &amp; Kapsuła (.jvault)</div>
      <div className="journal-card" style={{ padding: 10, fontSize: 12 }}>
        <div><b>Status nośnika:</b> {status ? (status.unplugged ? "ODŁĄCZONY (SAFE)" : "PODŁĄCZONY") : "Tryb podglądu"}</div>
        <div><b>FS:</b> {status?.fsType || "—"}</div>
        <div><b>Dzierżawa Lease:</b> {status?.lease?.state || "—"}</div>
        <div><b>Ścieżka USB:</b> <code>{status?.root || "—"}</code></div>
      </div>

      <button
        type="button"
        className="btn primary"
        style={{ minHeight: 44, marginTop: 0, width: "100%" }}
        disabled={busy}
        onClick={() => void handleBackupGoogleDrive()}
      >
        <CloudUpload size={14} /> Backup to Google Drive
      </button>
      {backupMessage && <div className="muted" style={{ fontSize: 11.5 }}>{backupMessage}</div>}
    </div>
  );

  return (
    <Modal ariaLabel="Portable Profile Center — Profil USB i Asymilacja Hosta" className="panel-xl ows-hosted" onClose={onClose}>
      <WorkspaceLayout
        moduleId="portableProfile"
        title="Portable Profile Center · Profil USB & Asymilacja Hosta"
        subtitle="Przenośny profil z USB 3.0, izolacja sesji per-host, UnplugGuard oraz szyfrowana kopia .jvault na Google Drive"
        breadcrumbs={["JARVIS", "System", "Portable Profile Center"]}
        leftLabel="Znane Hosty"
        rightLabel="Kopia Chmurowa & USB"
        defaultPanes={{ left: 240, right: 310, bottom: 130 }}
        left={leftPane}
        right={rightPane}
        toolbar={
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="ows-tool-btn" style={{ minHeight: 44 }} disabled={busy} onClick={() => void handleAssimilate()}>
              <Cpu size={14} /> Asymiluj ten komputer
            </button>
            <button type="button" className="ows-tool-btn" style={{ minHeight: 44 }} disabled={busy} onClick={() => void refresh()}>
              <RefreshCw size={14} /> Odśwież
            </button>
          </div>
        }
        onClose={onClose}
      >
        <div style={{ display: "grid", gap: 12 }}>
          <div className="journal-card" style={{ padding: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
              <HardDrive size={15} /> Stan Bieżącego Hosta
            </div>
            {activeHost?.profile ? (
              <div className="ows-kpi-strip" style={{ marginBottom: 0 }}>
                <div className="ows-kpi-box">
                  <div className="ows-kpi-box-label">Host / OS</div>
                  <div className="ows-kpi-box-val">{activeHost.profile.hostname} ({activeHost.profile.platform})</div>
                </div>
                <div className="ows-kpi-box">
                  <div className="ows-kpi-box-label">CPU &amp; AVX2</div>
                  <div className="ows-kpi-box-val">
                    {activeHost.profile.cpu.cores}T · {activeHost.profile.cpu.hasAvx2 ? "AVX2 TAK" : "BRAK AVX2"}
                  </div>
                </div>
                <div className="ows-kpi-box">
                  <div className="ows-kpi-box-label">RAM (wolne / razem)</div>
                  <div className="ows-kpi-box-val">
                    {activeHost.profile.ramMb.free} / {activeHost.profile.ramMb.total} MB
                  </div>
                </div>
                <div className="ows-kpi-box">
                  <div className="ows-kpi-box-label">FAST START</div>
                  <div className="ows-kpi-box-val">{activeHost.profile.fastStartMs} ms</div>
                </div>
              </div>
            ) : (
              <div className="muted" style={{ fontSize: 12.5 }}>
                Brak wczytanego rekordu asymilacji hosta. Kliknij „Asymiluj ten komputer”, aby wykryć CPU, AVX2, RAM, PipeWire i narzędzia CLI.
              </div>
            )}
          </div>

          <div className="journal-card" style={{ padding: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
              <ShieldCheck size={15} /> Izolacja Roamingu między komputerami
            </div>
            <p className="muted" style={{ fontSize: 12, marginTop: 6, marginBottom: 0 }}>
              Baza wiedzy World Brain, Pamięć Blizn i zaszyfrowany sejf `.jvs` podróżują wspólnie z profilem właściciela, natomiast pliki cache Chromium, sterowniki oraz indeksy narzędzi są izolowane osobno w `cache/hosts/&lt;hostId&gt;`.
            </p>
          </div>
        </div>
      </WorkspaceLayout>
    </Modal>
  );
}
