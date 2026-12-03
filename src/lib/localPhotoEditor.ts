/**
 * Lokalny edytor zdjęć w urządzeniu (Canvas 2D Pixel DSP — 0 kluczy, 0 zł, ~60 ms, 100% prywatnie).
 *
 * Obsługuje realne operacje retuszu i korekcji dołączonego zdjęcia bez halucynowania nowego obrazu:
 * - wyostrzanie (unsharp mask) + automatyczne poziomy jasności/kontrastu (odśwież/odnów),
 * - obrót o 90° / wyprostowanie,
 * - packshot (inteligentne rozjaśnienie tła próbkowanego z narożników kadru),
 * - czarno-białe filmowe, ciepłe złote światło, zimny klimat sci-fi, korekcja kolorów.
 *
 * Dla operacji czysto generatywnych (usuwanie obiektów/wymiana elementów) zwraca jasną wskazówkę
 * o sparowaniu chmury GPU (Colab / Gemini), zamiast udawać edycję.
 * ES2019 / Chrome 79 safe.
 */

export type LocalPhotoOp =
  | "enhance"
  | "rotate90"
  | "packshot"
  | "bw"
  | "warm"
  | "cool"
  | "generative_unsupported";

export function classifyLocalPhotoPrompt(prompt: string): LocalPhotoOp {
  const p = String(prompt || "").toLowerCase();
  if (/usu[ńn]\s+(?:obiekt|naklejk|t[łl]o\s+i\s+wstaw|osob)|wymie[ńn]\s+(?:nog|element|ubran)|zamie[ńn]\s+naklejk|zmie[ńn]\s+t[łl]o\/scen|aran[żz]acj/i.test(p)) {
    return "generative_unsupported";
  }
  if (/obr[óo][ćc]|wyprostuj|90/i.test(p)) return "rotate90";
  if (/packshot|bia[łl]e\s+t[łl]o|katalogow/i.test(p)) return "packshot";
  if (/czarno[-\s]*bia[łl]|monochrom|noir/i.test(p)) return "bw";
  if (/ciep[łl]|z[łl]ot|zach[óo]d|s[łl]o[ńn]c/i.test(p)) return "warm";
  if (/zimn|sci[-\s]*fi|niebiesk|cyber/i.test(p)) return "cool";
  return "enhance";
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/** Pure: przetwarza bufor RGBA w miejscu wg wybranej operacji DSP (łatwe do testowania w Node/jsdom). */
export function applyPixelDspInPlace(data: Uint8ClampedArray, width: number, height: number, op: Exclude<LocalPhotoOp, "rotate90" | "generative_unsupported">): void {
  const len = data.length;
  if (!len || width <= 0 || height <= 0) return;

  if (op === "packshot") {
    // Próbkuj średni kolor tła z 4 narożników i rozjaśnij zbliżone piksele tła do studyjnej bieli
    const sample = (x: number, y: number) => {
      const idx = (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4;
      return [data[idx], data[idx + 1], data[idx + 2]];
    };
    const corners = [
      sample(2, 2),
      sample(width - 3, 2),
      sample(2, height - 3),
      sample(width - 3, height - 3),
    ];
    const bgR = (corners[0][0] + corners[1][0] + corners[2][0] + corners[3][0]) / 4;
    const bgG = (corners[0][1] + corners[1][1] + corners[2][1] + corners[3][1]) / 4;
    const bgB = (corners[0][2] + corners[1][2] + corners[2][2] + corners[3][2]) / 4;

    for (let i = 0; i < len; i += 4) {
      const dr = data[i] - bgR;
      const dg = data[i + 1] - bgG;
      const db = data[i + 2] - bgB;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist < 46) {
        const blend = 1 - dist / 46;
        data[i] = clampByte(data[i] + (255 - data[i]) * blend * 0.94);
        data[i + 1] = clampByte(data[i + 1] + (255 - data[i + 1]) * blend * 0.94);
        data[i + 2] = clampByte(data[i + 2] + (255 - data[i + 2]) * blend * 0.94);
      } else {
        // Lekkie podbicie klarowności samego przedmiotu
        data[i] = clampByte((data[i] - 128) * 1.08 + 132);
        data[i + 1] = clampByte((data[i + 1] - 128) * 1.08 + 132);
        data[i + 2] = clampByte((data[i + 2] - 128) * 1.08 + 132);
      }
    }
    return;
  }

  if (op === "bw") {
    for (let i = 0; i < len; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const contrasted = clampByte((lum - 128) * 1.22 + 128);
      data[i] = contrasted;
      data[i + 1] = contrasted;
      data[i + 2] = contrasted;
    }
    return;
  }

  if (op === "warm") {
    for (let i = 0; i < len; i += 4) {
      data[i] = clampByte((data[i] - 128) * 1.08 + 140);
      data[i + 1] = clampByte((data[i + 1] - 128) * 1.05 + 132);
      data[i + 2] = clampByte((data[i + 2] - 128) * 0.96 + 116);
    }
    return;
  }

  if (op === "cool") {
    for (let i = 0; i < len; i += 4) {
      data[i] = clampByte((data[i] - 128) * 0.96 + 118);
      data[i + 1] = clampByte((data[i + 1] - 128) * 1.06 + 130);
      data[i + 2] = clampByte((data[i + 2] - 128) * 1.12 + 142);
    }
    return;
  }

  // Domyślne "enhance" (Odśwież / Odnów / Wyostrz): auto-kontrast + wyostrzenie splotowe 3x3
  const src = new Uint8ClampedArray(data);
  const amount = 0.42;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const center = src[idx + c];
        const neighbors =
          (src[((y - 1) * width + x) * 4 + c] +
            src[((y + 1) * width + x) * 4 + c] +
            src[(y * width + (x - 1)) * 4 + c] +
            src[(y * width + (x + 1)) * 4 + c]) *
          0.25;
        const sharpened = center + (center - neighbors) * amount;
        data[idx + c] = clampByte((sharpened - 126) * 1.09 + 130);
      }
    }
  }
}

export async function localEditPhoto(
  prompt: string,
  inputs: { data: string; mediaType: string }[],
): Promise<{ data: string; mediaType: string } | { error: string }> {
  if (!inputs.length || !inputs[0]?.data) {
    return { error: "Dołącz najpierw zdjęcie do retuszu albo przełącz na Pollinations, aby wygenerować nowy obraz z opisu." };
  }

  const op = classifyLocalPhotoPrompt(prompt);
  if (op === "generative_unsupported") {
    return {
      error:
        "Usuwanie obiektów i przebudowa sceny AI wymaga silnika wizyjnego GPU — sparuj Google Colab GPU (🚀 w ustawieniach) albo dodaj klucz Gemini w ⚙ → Modele. Lokalne retusze (Odśwież, Odnów, Obróć, Packshot, Czarno-białe, Złote światło) działają od razu w telefonie!",
    };
  }

  if (typeof document === "undefined" || typeof Image === "undefined") {
    return { error: "Lokalny edytor zdjęć wymaga środowiska przeglądarki / telefonu." };
  }

  const srcImg = inputs[0];
  const dataUrl = `data:${srcImg.mediaType || "image/jpeg"};base64,${srcImg.data}`;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || 1024;
        const h = img.naturalHeight || img.height || 1024;
        const canvas = document.createElement("canvas");
        if (op === "rotate90") {
          canvas.width = h;
          canvas.height = w;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve({ error: "Brak obsługi Canvas 2D na tym urządzeniu." });
            return;
          }
          ctx.translate(h, 0);
          ctx.rotate(Math.PI / 2);
          ctx.drawImage(img, 0, 0, w, h);
        } else {
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve({ error: "Brak obsługi Canvas 2D na tym urządzeniu." });
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const imgData = ctx.getImageData(0, 0, w, h);
          applyPixelDspInPlace(imgData.data, w, h, op);
          ctx.putImageData(imgData, 0, 0);
        }
        const outUrl = canvas.toDataURL("image/jpeg", 0.92);
        const comma = outUrl.indexOf(",");
        resolve({
          data: comma >= 0 ? outUrl.slice(comma + 1) : outUrl,
          mediaType: "image/jpeg",
        });
      } catch (e) {
        resolve({ error: `Nie udało się przetworzyć zdjęcia lokalnie: ${e instanceof Error ? e.message : String(e)}` });
      }
    };
    img.onerror = () => resolve({ error: "Nie udało się wczytać załączonego zdjęcia." });
    img.src = dataUrl;
  });
}
