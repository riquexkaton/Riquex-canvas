import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, "dist");
const vendorDir = path.join(__dirname, "vendor");
const nmDir = path.join(__dirname, "node_modules");

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

function copyFirstExisting(candidates, outName) {
  for (const src of candidates) {
    if (fs.existsSync(src)) {
      const dst = path.join(distDir, outName);
      fs.copyFileSync(src, dst);
      const kb = (fs.statSync(dst).size / 1024).toFixed(1);
      console.log(`[prototype-kit] ${outName} (${kb} KB)`);
      return;
    }
  }
  throw new Error(`[prototype-kit] Could not find source for ${outName}: ${candidates.join(", ")}`);
}

copyFirstExisting(
  [path.join(vendorDir, "tailwind-browser.js")],
  "tailwind-browser.js"
);

copyFirstExisting(
  [
    path.join(nmDir, "lucide", "dist", "umd", "lucide.min.js"),
    path.join(nmDir, "lucide", "dist", "umd", "lucide.js")
  ],
  "lucide.min.js"
);

copyFirstExisting(
  [
    path.join(nmDir, "chart.js", "dist", "chart.umd.min.js"),
    path.join(nmDir, "chart.js", "dist", "chart.umd.js")
  ],
  "chart.umd.min.js"
);

console.log("[prototype-kit] Ready (Tailwind + Lucide + Chart.js).");
