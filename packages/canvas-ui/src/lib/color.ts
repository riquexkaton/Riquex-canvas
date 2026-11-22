export interface AccentPreset {
  id: string;
  label: string;
  hue: number;
  /** 0 = pure neutral graphite, 100 = vivid Caelestia tint */
  intensity: number;
  swatch: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: "lavender", label: "Caelestia", hue: 290, intensity: 72, swatch: "#d9c6ff" },
  { id: "sky", label: "Sky", hue: 242, intensity: 70, swatch: "#b8dcff" },
  { id: "mint", label: "Mint", hue: 162, intensity: 68, swatch: "#b5f0cf" },
  { id: "dusk", label: "Rose", hue: 345, intensity: 72, swatch: "#ffc6dc" },
  { id: "sand", label: "Amber", hue: 72, intensity: 65, swatch: "#f7d9a8" },
  { id: "mono", label: "Mono", hue: 260, intensity: 0, swatch: "#d4d4d8" }
];

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Converts a #rrggbb hex string into perceptual OKLCH hue (0-360) and
 * normalized UI tint intensity (0-100).
 */
export function hexToAccent(hex: string): { hue: number; intensity: number } {
  const clean = hex.replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return { hue: 290, intensity: 72 };
  }
  const r = srgbToLinear(parseInt(clean.slice(0, 2), 16) / 255);
  const g = srgbToLinear(parseInt(clean.slice(2, 4), 16) / 255);
  const b = srgbToLinear(parseInt(clean.slice(4, 6), 16) / 255);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bOk = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  const C = Math.sqrt(a * a + bOk * bOk);
  let H = (Math.atan2(bOk, a) * 180) / Math.PI;
  if (H < 0) H += 360;

  const intensity = Math.round(Math.max(0, Math.min(100, (C / 0.16) * 100)));
  return { hue: Math.round(H), intensity };
}

/**
 * Generates a bright representative #rrggbb preview swatch for a given hue & intensity.
 */
export function accentToPreviewHex(hue: number, intensity: number): string {
  const s = Math.max(0, Math.min(100, intensity)) / 100;
  const h = ((hue % 360) + 360) % 360;
  const l = 0.84;
  const c = (1 - Math.abs(2 * l - 1)) * (s * 0.85);
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  let r = 0,
    g = 0,
    b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Applies the dynamic OKLCH tonal variables onto :root so every surface,
 * border, text token, and primary accent harmonizes automatically.
 */
export function applyAccentToRoot(hue: number, intensity: number) {
  const root = document.documentElement;
  const clampedHue = ((Math.round(hue) % 360) + 360) % 360;
  const clampedIntensity = Math.max(0, Math.min(100, Math.round(intensity)));
  // Maps intensity 0..100 to OKLCH base chroma 0..0.115 (Material 3 Expressive sweet spot)
  const chroma = ((clampedIntensity / 100) * 0.115).toFixed(4);
  root.style.setProperty("--cs-hue", String(clampedHue));
  root.style.setProperty("--cs-chroma", chroma);
}
