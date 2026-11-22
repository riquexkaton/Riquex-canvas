import type { SampledColorCluster, SampledImagePalette } from "@riquex/shared";

interface RgbBucket {
  rSum: number;
  gSum: number;
  bSum: number;
  count: number;
  edgeCount: number;
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

function rgbLuminance(r: number, g: number, b: number): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function rgbSaturation(r: number, g: number, b: number): number {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  if (max === 0) return 0;
  return (max - min) / max;
}

function colorDistSq(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number }
): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return dr * dr + dg * dg + db * db;
}

function contrastRatio(lumA: number, lumB: number): number {
  return (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05);
}

function loadImage(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function shiftLightness(hex: string, delta: number): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return rgbToHex(r + delta, g + delta, b + delta);
}

/**
 * Pure browser Canvas 2D pixel quantifier (0 dependencies, 0 tokens).
 * Extracts exact dominant hex clusters from 1..6 reference images and infers
 * semantic candidates (bg, surface, surfaceHigh, ink, accent, accent2) + light/dark mode.
 */
export async function samplePaletteFromImages(
  dataUrls: string[]
): Promise<SampledImagePalette | null> {
  if (!dataUrls.length) return null;

  const buckets = new Map<string, RgbBucket>();
  let totalPixels = 0;

  for (const url of dataUrls.slice(0, 6)) {
    const img = await loadImage(url);
    if (!img || !img.naturalWidth || !img.naturalHeight) continue;

    const maxSide = 160;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(16, Math.round(img.naturalWidth * scale));
    const h = Math.max(16, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) continue;

    ctx.drawImage(img, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const a = data[idx + 3];
        if (a < 180) continue;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        // 16-level per-channel quantization (4096 bins) then exact centroid averaging
        const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
        const isEdge = x < w * 0.1 || x > w * 0.9 || y < h * 0.1 || y > h * 0.9;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = { rSum: 0, gSum: 0, bSum: 0, count: 0, edgeCount: 0 };
          buckets.set(key, bucket);
        }
        bucket.rSum += r;
        bucket.gSum += g;
        bucket.bSum += b;
        bucket.count += 1;
        if (isEdge) bucket.edgeCount += 1;
        totalPixels += 1;
      }
    }
  }

  if (totalPixels === 0) return null;

  // Convert buckets to centroids and merge very similar colors
  const rawClusters = Array.from(buckets.values())
    .map((b) => {
      const r = b.rSum / b.count;
      const g = b.gSum / b.count;
      const bVal = b.bSum / b.count;
      return {
        r,
        g,
        b: bVal,
        count: b.count,
        edgeCount: b.edgeCount
      };
    })
    .sort((a, b) => b.count - a.count);

  const merged: typeof rawClusters = [];
  for (const c of rawClusters) {
    const existing = merged.find((m) => colorDistSq(m, c) < 22 * 22);
    if (existing) {
      const total = existing.count + c.count;
      existing.r = (existing.r * existing.count + c.r * c.count) / total;
      existing.g = (existing.g * existing.count + c.g * c.count) / total;
      existing.b = (existing.b * existing.count + c.b * c.count) / total;
      existing.count = total;
      existing.edgeCount += c.edgeCount;
    } else {
      merged.push({ ...c });
    }
    if (merged.length >= 24) break;
  }

  const enriched = merged.map((c) => {
    const hex = rgbToHex(c.r, c.g, c.b);
    const luminance = rgbLuminance(c.r, c.g, c.b);
    const saturation = rgbSaturation(c.r, c.g, c.b);
    const areaPct = (c.count / totalPixels) * 100;
    const edgeScore = c.edgeCount / Math.max(1, c.count);
    return { ...c, hex, luminance, saturation, areaPct, edgeScore };
  });

  // 1. Background: highest combined area + edge presence among low-to-medium saturation colors
  const bgPool = enriched.filter((c) => c.saturation < 0.48);
  const bgCandidate =
    (bgPool.length ? bgPool : enriched)
      .slice()
      .sort((a, b) => b.areaPct * (0.7 + b.edgeScore) - a.areaPct * (0.7 + a.edgeScore))[0] ??
    enriched[0];

  const detectedMode: "dark" | "light" = bgCandidate.luminance < 0.34 ? "dark" : "light";

  // 2. Surface & SurfaceHigh: neutral clusters close in luminance to bg
  const surfaceCandidates = enriched
    .filter(
      (c) =>
        c.hex !== bgCandidate.hex &&
        c.saturation < 0.42 &&
        colorDistSq(c, bgCandidate) > 10 * 10 &&
        Math.abs(c.luminance - bgCandidate.luminance) < 0.22
    )
    .sort((a, b) => b.areaPct - a.areaPct);

  const surfaceHex =
    surfaceCandidates[0]?.hex ||
    shiftLightness(bgCandidate.hex, detectedMode === "dark" ? 14 : -10);
  const surfaceHighHex =
    surfaceCandidates[1]?.hex ||
    shiftLightness(surfaceHex, detectedMode === "dark" ? 14 : -12);

  // 3. Ink & Ink2: neutral clusters with highest contrast against bg
  const inkCandidates = enriched
    .filter(
      (c) =>
        c.saturation < 0.38 &&
        contrastRatio(c.luminance, bgCandidate.luminance) >= 4.5
    )
    .sort(
      (a, b) =>
        contrastRatio(b.luminance, bgCandidate.luminance) -
        contrastRatio(a.luminance, bgCandidate.luminance)
    );

  const inkHex =
    inkCandidates[0]?.hex || (detectedMode === "dark" ? "#f4f1ec" : "#151413");
  const ink2Candidate = enriched.find(
    (c) =>
      c.hex !== inkHex &&
      c.saturation < 0.38 &&
      contrastRatio(c.luminance, bgCandidate.luminance) >= 3.2 &&
      contrastRatio(c.luminance, bgCandidate.luminance) < 9
  );

  // 4. Accent & Accent2: most chromatic meaningful clusters (>= 0.2% area, decent saturation)
  const accentCandidates = enriched
    .filter(
      (c) =>
        c.hex !== bgCandidate.hex &&
        c.saturation >= 0.28 &&
        c.areaPct >= 0.15 &&
        contrastRatio(c.luminance, bgCandidate.luminance) >= 1.8
    )
    .sort((a, b) => b.saturation * Math.log1p(b.areaPct) - a.saturation * Math.log1p(a.areaPct));

  const accentHex =
    accentCandidates[0]?.hex || (detectedMode === "dark" ? "#e8502c" : "#1d4ed8");
  const accent2Candidate = accentCandidates.find(
    (c) =>
      accentCandidates[0] &&
      c.hex !== accentCandidates[0].hex &&
      colorDistSq(c, accentCandidates[0]) > 65 * 65
  );

  const clusters: SampledColorCluster[] = enriched.slice(0, 12).map((c) => {
    let roleHint: SampledColorCluster["roleHint"] = "other";
    if (c.hex === bgCandidate.hex) roleHint = "bg";
    else if (c.hex === surfaceHex || c.hex === surfaceHighHex) roleHint = "surface";
    else if (c.hex === inkHex || c.hex === ink2Candidate?.hex) roleHint = "ink";
    else if (c.hex === accentHex || c.hex === accent2Candidate?.hex) roleHint = "accent";
    return {
      hex: c.hex,
      areaPct: Number(c.areaPct.toFixed(2)),
      luminance: Number(c.luminance.toFixed(3)),
      saturation: Number(c.saturation.toFixed(3)),
      roleHint
    };
  });

  return {
    detectedMode,
    bg: bgCandidate.hex,
    surface: surfaceHex,
    surfaceHigh: surfaceHighHex,
    ink: inkHex,
    ink2: ink2Candidate?.hex,
    accent: accentHex,
    accent2: accent2Candidate?.hex,
    clusters
  };
}
