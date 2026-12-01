import { useEffect, useState } from "react";
import Modal from "./Modal";
import {
  DRIVE_WAREHOUSE_NOTEBOOK_URL,
  WAREHOUSE_CATEGORIES,
  fetchDriveWarehouseStatus,
  filterWarehouseByGpu,
  summarizeWarehouseDiskGb,
  type DriveWarehouseSnapshot,
  type GpuProfileId,
  type WarehouseModelItem,
} from "../lib/driveWarehouse";
import { switchColabModelLive } from "../lib/modelHub";
import { toast } from "../lib/toast";

interface Props {
  onClose: () => void;
  onOpenStudio?: () => void;
}

export default function ModelWarehouseModal({ onClose, onOpenStudio }: Props) {
  const [snap, setSnap] = useState<DriveWarehouseSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [gpuFilter, setGpuFilter] = useState<GpuProfileId>("ALL");
  const [busyId, setBusyId] = useState("");

  const refresh = async () => {
    setLoading(true);
    const next = await fetchDriveWarehouseStatus(4500);
    setSnap(next);
    setLoading(false);
  };

  useEffect(() => {
    void refresh();
  }, []);

  const visibleModels = snap ? filterWarehouseByGpu(snap.models, gpuFilter) : [];
  const totalEstGb = summarizeWarehouseDiskGb(visibleModels);
  const downloadedCount = visibleModels.filter((m) => m.downloaded).length;

  const activateModel = async (item: WarehouseModelItem) => {
    if (item.category === "image_generation") {
      onClose();
      onOpenStudio?.();
      toast(`🎨 Otwarto Studio Obrazów (${item.displayName}).`);
      return;
    }
    if (item.category === "video") {
      toast("🎬 Wan2.2-TI2V-5B uruchamiasz na A100 40 GB (włącz ENABLE_COLAB_VIDEO_GEN w notatniku Colab).");
      return;
    }
    if (!snap?.connected) {
      toast("⚠ Najpierw połącz Google Colab GPU w pasku górnym (⚡ Połącz Colab).");
      return;
    }
    if (!item.fitsCurrentGpu) {
      toast(`⚠ ${item.displayName} wymaga ~${item.estVramGb} GB VRAM — przełącz środowisko Colab na A100 40 GB.`);
      return;
    }
    setBusyId(item.id);
    toast(`⏳ Aktywuję ${item.displayName} z magazynu Google Drive…`);
    const res = await switchColabModelLive(item.modelId);
    setBusyId("");
    toast(res.message);
    if (res.ok) void refresh();
  };

  return (
    <Modal
      title="💾 Magazyn Modeli AI (Google Drive)"
      onClose={onClose}
      className="panel-xl"
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {/* Pasek stanu Google Drive + wybór GPU L4 / A100 */}
        <div className="journal-card" style={{ padding: "10px 12px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ fontSize: 12.5 }}>
              <b>Magazyn:</b> <code>/MyDrive/JARVIS_AI_MODELS/</code>
              <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                {loading
                  ? "⏳ Odczytuję manifest.json z Google Colab…"
                  : snap?.connected
                    ? snap.mounted
                      ? `🟢 Podłączono (${snap.gpuName}, ${snap.vramGb} GB VRAM) · Wolne na Drive: ${snap.freeGb} GB · Zweryfikowane: ${downloadedCount}/${visibleModels.length}`
                      : `🟡 Colab online (${snap.gpuName}), ale magazyn /MyDrive/JARVIS_AI_MODELS/ nie został jeszcze zainicjalizowany.`
                    : `ℹ Colab offline — pokazuję katalog referencyjny (~${totalEstGb} GB łącznie). Uruchom instalator na Drive, aby pobrać modele raz na stałe.`}
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn"
                style={{ width: "auto", marginTop: 0, padding: "6px 10px", fontSize: 11.5 }}
                onClick={() => void refresh()}
                disabled={loading}
              >
                🔄 Odśwież
              </button>
              <a
                className="btn primary"
                style={{ width: "auto", marginTop: 0, padding: "6px 12px", fontSize: 11.5, textDecoration: "none" }}
                href={DRIVE_WAREHOUSE_NOTEBOOK_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                💾 Otwórz instalator Drive (Colab)
              </a>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
            <span className="muted" style={{ fontSize: 11.5 }}>Profil GPU:</span>
            {(
              [
                { id: "ALL", label: "Wszystkie (L4 + A100)" },
                { id: "L4", label: "NVIDIA L4 (22.5 GB)" },
                { id: "A100", label: "NVIDIA A100 (40 GB)" },
              ] as const
            ).map((g) => (
              <button
                key={g.id}
                type="button"
                className={`brain-model-chip ${gpuFilter === g.id ? "active" : ""}`}
                onClick={() => setGpuFilter(g.id)}
              >
                {g.label}
              </button>
            ))}
            <span className="muted" style={{ fontSize: 11, marginLeft: "auto" }}>
              Wymagane miejsce: <b>~{totalEstGb} GB</b>
            </span>
          </div>
        </div>

        {/* 4 zweryfikowane kategorie modeli */}
        {WAREHOUSE_CATEGORIES.map((cat) => {
          const items = visibleModels.filter((m) => m.category === cat.id);
          if (!items.length) return null;
          return (
            <div key={cat.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <b style={{ fontSize: 13 }}>{cat.badge} {cat.label}</b>
                <code className="muted" style={{ fontSize: 10.5 }}>{cat.driveFolder}</code>
              </div>
              {items.map((item) => {
                const statusBadge =
                  item.status === "verified"
                    ? "✅ Na Drive (SHA256 OK)"
                    : item.status === "corrupted"
                      ? "⚠ Błąd SHA256 — pobierz ponownie"
                      : "⏳ Do pobrania w instalatorze Drive";
                return (
                  <div
                    key={item.id}
                    className="journal-card"
                    style={{
                      padding: "10px 12px",
                      borderColor: item.active ? "var(--ok, #22c55e)" : undefined,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                      <div style={{ minWidth: 0, flex: "1 1 260px" }}>
                        <div style={{ fontSize: 13, fontWeight: 700 }}>
                          {item.displayName} {item.active ? <span style={{ color: "var(--ok, #22c55e)", fontSize: 11.5 }}>· 🟢 Aktywny</span> : null}
                        </div>
                        <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                          Repo: <code>{item.repoId}</code> · Licencja: <b>{item.license}</b> · Format: <b>{item.quantFormat}</b>
                        </div>
                        <div className="muted" style={{ fontSize: 11, marginTop: 3 }}>
                          Status: <b>{statusBadge}</b> · Rozmiar: <b>{item.actualSizeGb != null ? `${item.actualSizeGb} GB` : `~${item.estDiskGb} GB`}</b> · GPU: <b>{item.recommendedGpu} (~{item.estVramGb} GB VRAM)</b>
                        </div>
                        <div className="muted" style={{ fontSize: 10.5, marginTop: 2, wordBreak: "break-all" }}>
                          Drive: <code>{item.drivePath}</code>
                          {item.revision ? ` · rev ${item.revision.slice(0, 8)}` : ""}
                        </div>
                        <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{item.notes}</div>
                      </div>
                      <button
                        type="button"
                        className={`btn ${item.active ? "" : "primary"}`}
                        style={{ width: "auto", marginTop: 0, padding: "7px 12px", fontSize: 12, flexShrink: 0 }}
                        disabled={Boolean(busyId) || item.active}
                        onClick={() => void activateModel(item)}
                      >
                        {busyId === item.id
                          ? "⏳ Ładuję…"
                          : item.active
                            ? "🟢 Aktywny"
                            : item.category === "image_generation"
                              ? "🎨 Studio Obrazów"
                              : item.category === "video"
                                ? "🎬 Info A100"
                                : "⚡ Aktywuj"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}

        <p className="muted" style={{ fontSize: 11, margin: 0 }}>
          🛡 Bezpieczeństwo: tokeny Hugging Face używane wyłącznie z Google Colab Secrets (nigdy w Git/notatniku),
          format SafeTensors/GGUF bez wykonywania obcego kodu (<code>trust_remote_code=False</code>), pełna weryfikacja SHA256.
        </p>
      </div>
    </Modal>
  );
}
