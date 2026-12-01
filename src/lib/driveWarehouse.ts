/**
 * Centralny Magazyn Modeli AI na Google Drive (/MyDrive/JARVIS_AI_MODELS/) —
 * katalog 4 kategorii (Chat AI, Coding AI, Image Studio, Video Studio),
 * profilowanie L4 (22.49 GB) vs A100 (40 GB) oraz odczyt live statusu manifest.json z GET /api/warehouse.
 * ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 */
import { getColabBaseUrl, getColabStatus, isColabConfigured } from "./colabConnect";
import { primaryKey } from "./keys";

export type WarehouseCategoryId = "general_chat" | "coding" | "image_generation" | "video";
export type GpuProfileId = "ALL" | "L4" | "A100";

export interface WarehouseCategoryMeta {
  id: WarehouseCategoryId;
  label: string;
  badge: string;
  driveFolder: string;
}

export const WAREHOUSE_CATEGORIES: WarehouseCategoryMeta[] = [
  { id: "general_chat", label: "Chat AI", badge: "💬", driveFolder: "/MyDrive/JARVIS_AI_MODELS/general_chat/" },
  { id: "coding", label: "Coding AI", badge: "💻", driveFolder: "/MyDrive/JARVIS_AI_MODELS/coding/" },
  { id: "image_generation", label: "Image Studio", badge: "🎨", driveFolder: "/MyDrive/JARVIS_AI_MODELS/image_generation/" },
  { id: "video", label: "Video Studio", badge: "🎬", driveFolder: "/MyDrive/JARVIS_AI_MODELS/video/" },
];

export const DRIVE_WAREHOUSE_NOTEBOOK_URL =
  "https://colab.research.google.com/github/Talent620/Jarvis/blob/feat/jarvis-live-voice/JARVIS_DRIVE_MODEL_WAREHOUSE.ipynb";

export interface WarehouseModelSpec {
  id: string;
  category: WarehouseCategoryId;
  displayName: string;
  modelId: string;
  repoId: string;
  format: "safetensors" | "gguf" | "diffusers";
  quantFormat: string;
  license: string;
  estDiskGb: number;
  estVramGb: number;
  recommendedGpu: "L4" | "A100";
  supportedGpus: Array<"L4" | "A100">;
  drivePath: string;
  capabilities: string[];
  notes: string;
}

export interface WarehouseModelItem extends WarehouseModelSpec {
  downloaded: boolean;
  status: "verified" | "not_downloaded" | "corrupted" | "empty";
  actualSizeGb?: number;
  revision?: string;
  sha256?: string;
  active: boolean;
  fitsCurrentGpu: boolean;
}

export interface DriveWarehouseSnapshot {
  connected: boolean;
  mounted: boolean;
  warehouseRoot: string;
  gpuName: string;
  vramGb: number;
  detectedProfile: "L4" | "A100";
  freeGb: number;
  totalGb: number;
  models: WarehouseModelItem[];
  checkedAt: number;
  error?: string;
}

export const DRIVE_WAREHOUSE_CATALOG: WarehouseModelSpec[] = [
  {
    id: "general_chat_dolphin_24b",
    category: "general_chat",
    displayName: "Dolphin Mistral 24B Venice Edition (v1.2)",
    modelId: "dphn/Dolphin-Mistral-24B-Venice-Edition",
    repoId: "dphn/Dolphin-Mistral-24B-Venice-Edition",
    format: "safetensors",
    quantFormat: "int4_bnb (4-bit NF4 runtime) / BF16",
    license: "Apache-2.0",
    estDiskGb: 48.0,
    estVramGb: 15.6,
    recommendedGpu: "L4",
    supportedGpus: ["L4", "A100"],
    drivePath: "/MyDrive/JARVIS_AI_MODELS/general_chat/dphn__Dolphin-Mistral-24B-Venice-Edition",
    capabilities: ["chat", "vision_v1_2", "tool_calling_mistral", "131k_context"],
    notes: "v1.2 (337ce04): Vision (do 10 obrazów), kontekst 131k i ulepszony tool calling Mistral. Na L4 22.49 GB działa w 4-bit (~15.6 GB VRAM).",
  },
  {
    id: "coding_qwen3_coder_next_a100",
    category: "coding",
    displayName: "Qwen3-Coder-Next 80B-A3B (UD-IQ3_XXS GGUF)",
    modelId: "Qwen/Qwen3-Coder-Next",
    repoId: "unsloth/Qwen3-Coder-Next-GGUF",
    format: "gguf",
    quantFormat: "UD-IQ3_XXS (3-bit Dynamic GGUF)",
    license: "Apache-2.0",
    estDiskGb: 28.5,
    estVramGb: 31.0,
    recommendedGpu: "A100",
    supportedGpus: ["A100"],
    drivePath: "/MyDrive/JARVIS_AI_MODELS/coding/unsloth__Qwen3-Coder-Next-GGUF",
    capabilities: ["coding", "agentic_coding", "tool_calling", "256k_context"],
    notes: "Zamiast 159 GB BF16: wariant 3-bit UD-IQ3_XXS (28.5 GB) zachowuje jakość bliską BF16 i zostawia ~9 GB na KV-cache na A100 40 GB.",
  },
  {
    id: "coding_qwen3_coder_30b_l4",
    category: "coding",
    displayName: "Qwen3-Coder 30B-A3B Instruct (IQ4_XS GGUF)",
    modelId: "Qwen/Qwen3-Coder-30B-A3B-Instruct",
    repoId: "unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF",
    format: "gguf",
    quantFormat: "IQ4_XS (4-bit GGUF)",
    license: "Apache-2.0",
    estDiskGb: 16.4,
    estVramGb: 18.2,
    recommendedGpu: "L4",
    supportedGpus: ["L4", "A100"],
    drivePath: "/MyDrive/JARVIS_AI_MODELS/coding/unsloth__Qwen3-Coder-30B-A3B-Instruct-GGUF",
    capabilities: ["coding", "agentic_coding", "tool_calling", "256k_context"],
    notes: "Najlepszy model kodujący mieszczący się w całości na L4 22.49 GB VRAM (30.5B MoE, 3.3B aktywnych na token).",
  },
  {
    id: "image_flux2_klein_4b",
    category: "image_generation",
    displayName: "FLUX.2 [klein] 4B (T2I + I2I + Multi-Ref)",
    modelId: "black-forest-labs/FLUX.2-klein-4B",
    repoId: "black-forest-labs/FLUX.2-klein-4B",
    format: "diffusers",
    quantFormat: "BF16 SafeTensors (4-step distilled)",
    license: "Apache-2.0",
    estDiskGb: 15.0,
    estVramGb: 13.0,
    recommendedGpu: "L4",
    supportedGpus: ["L4", "A100"],
    drivePath: "/MyDrive/JARVIS_AI_MODELS/image_generation/black-forest-labs__FLUX.2-klein-4B",
    capabilities: ["t2i", "i2i", "multi_reference", "4_step_fast"],
    notes: "Oficjalny Apache 2.0 Black Forest Labs: jeden model Flux2KleinPipeline do text-to-image, image-to-image i wielu obrazów referencyjnych (~13 GB VRAM).",
  },
  {
    id: "video_wan22_ti2v_5b",
    category: "video",
    displayName: "Wan2.2 TI2V-5B Diffusers (720P @ 24fps)",
    modelId: "Wan-AI/Wan2.2-TI2V-5B-Diffusers",
    repoId: "Wan-AI/Wan2.2-TI2V-5B-Diffusers",
    format: "diffusers",
    quantFormat: "BF16 SafeTensors (16x16x4 VAE)",
    license: "Apache-2.0",
    estDiskGb: 21.0,
    estVramGb: 24.0,
    recommendedGpu: "A100",
    supportedGpus: ["A100"],
    drivePath: "/MyDrive/JARVIS_AI_MODELS/video/Wan-AI__Wan2.2-TI2V-5B-Diffusers",
    capabilities: ["t2v", "i2v", "720p_24fps"],
    notes: "Oficjalny Apache 2.0 Wan-AI: text-to-video i image-to-video 720p @ 24fps. Optymalny na A100 40 GB (~30–90 s / klip 5 s).",
  },
];

/** Pure: filtruje listę modeli wg wybranego profilu GPU (L4 22.49 GB / A100 40 GB / ALL). */
export function filterWarehouseByGpu(items: WarehouseModelItem[], profile: GpuProfileId): WarehouseModelItem[] {
  if (profile === "ALL") return items;
  return items.filter((it) => it.supportedGpus.includes(profile));
}

/** Pure: sumuje szacowany rozmiar dyskowy (GB) zestawu modeli. */
export function summarizeWarehouseDiskGb(items: Pick<WarehouseModelSpec, "estDiskGb">[]): number {
  return Math.round(items.reduce((sum, it) => sum + (Number(it.estDiskGb) || 0), 0) * 10) / 10;
}

interface RawManifestEntry {
  status?: string;
  size_gb?: number;
  revision?: string;
  sha256?: string;
  drive_relpath?: string;
}

function buildSnapshotFromManifest(
  manifestModels: Record<string, RawManifestEntry> | undefined,
  opts: {
    connected: boolean;
    mounted: boolean;
    warehouseRoot: string;
    gpuName: string;
    vramGb: number;
    freeGb: number;
    totalGb: number;
    activeModel: string;
    error?: string;
  },
): DriveWarehouseSnapshot {
  const map = manifestModels || {};
  const vram = opts.vramGb || 22.49;
  const detectedProfile: "L4" | "A100" = vram >= 36 ? "A100" : "L4";

  const models: WarehouseModelItem[] = DRIVE_WAREHOUSE_CATALOG.map((spec) => {
    const rec = map[spec.id];
    const rawStatus = rec?.status;
    const status: WarehouseModelItem["status"] =
      rawStatus === "verified" || rawStatus === "corrupted" || rawStatus === "empty"
        ? rawStatus
        : "not_downloaded";
    return {
      ...spec,
      downloaded: status === "verified",
      status,
      actualSizeGb: typeof rec?.size_gb === "number" ? rec.size_gb : undefined,
      revision: rec?.revision,
      sha256: rec?.sha256,
      drivePath: rec?.drive_relpath ? `/MyDrive/JARVIS_AI_MODELS/${rec.drive_relpath}` : spec.drivePath,
      active: Boolean(opts.activeModel && (opts.activeModel === spec.modelId || opts.activeModel === spec.repoId)),
      fitsCurrentGpu: spec.estVramGb <= vram * 0.94,
    };
  });

  return {
    connected: opts.connected,
    mounted: opts.mounted,
    warehouseRoot: opts.warehouseRoot,
    gpuName: opts.gpuName,
    vramGb: vram,
    detectedProfile,
    freeGb: opts.freeGb,
    totalGb: opts.totalGb,
    models,
    checkedAt: Date.now(),
    ...(opts.error ? { error: opts.error } : {}),
  };
}

/** Pobiera bieżący stan Centralnego Magazynu Google Drive z podpiętego serwera Colab (GET /api/warehouse). */
export async function fetchDriveWarehouseStatus(timeoutMs = 4500): Promise<DriveWarehouseSnapshot> {
  const st = getColabStatus();
  const fallback = buildSnapshotFromManifest(undefined, {
    connected: false,
    mounted: false,
    warehouseRoot: "/content/drive/MyDrive/JARVIS_AI_MODELS",
    gpuName: st.gpu || "NVIDIA L4",
    vramGb: st.vramGb || 22.49,
    freeGb: 0,
    totalGb: 0,
    activeModel: st.model || "",
  });

  if (!isColabConfigured()) return fallback;
  const baseUrl = getColabBaseUrl();
  const token = primaryKey("modal");
  if (!baseUrl || !token) return fallback;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/api/warehouse`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "X-Colab-Token": token,
      },
      signal: ctrl.signal,
    });
    if (!res.ok) {
      return { ...fallback, connected: true, error: `Colab nie zwrócił /api/warehouse (HTTP ${res.status}).` };
    }
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      mounted?: boolean;
      warehouse_root?: string;
      gpu?: string;
      vram_gb?: number;
      free_gb?: number;
      total_gb?: number;
      active_model?: string;
      manifest_models?: Record<string, RawManifestEntry>;
    } | null;
    if (!data?.ok) return { ...fallback, connected: true, error: "Nieprawidłowa odpowiedź /api/warehouse." };

    return buildSnapshotFromManifest(data.manifest_models, {
      connected: true,
      mounted: Boolean(data.mounted),
      warehouseRoot: data.warehouse_root || "/content/drive/MyDrive/JARVIS_AI_MODELS",
      gpuName: data.gpu || st.gpu || "Google Colab GPU",
      vramGb: typeof data.vram_gb === "number" ? data.vram_gb : (st.vramGb || 22.49),
      freeGb: typeof data.free_gb === "number" ? data.free_gb : 0,
      totalGb: typeof data.total_gb === "number" ? data.total_gb : 0,
      activeModel: data.active_model || st.model || "",
    });
  } catch (err) {
    return {
      ...fallback,
      error: err instanceof Error ? err.message : "Brak połączenia z /api/warehouse.",
    };
  } finally {
    clearTimeout(timer);
  }
}
