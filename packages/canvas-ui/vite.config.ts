import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * Antigravity's sidecar Aux Pane loads the UI through an authenticated local gateway.
 * Vite's default `type="module" crossorigin` and `<link crossorigin>` strip gateway
 * credentials (CORS anonymous mode), causing assets to be blocked before reaching
 * the sidecar server. Emitting a classic IIFE `<script defer>` and non-crossorigin
 * `<link rel="stylesheet">` avoids CORS anonymous fetches completely.
 */
function sidecarClassicHtmlPlugin(): Plugin {
  const buildStamp = Date.now().toString(36);
  const withVersion = (assetUrl: string) =>
    assetUrl.includes("?") ? `${assetUrl}&v=${buildStamp}` : `${assetUrl}?v=${buildStamp}`;
  return {
    name: "sidecar-classic-html",
    enforce: "post",
    transformIndexHtml(html) {
      return html
        .replace(
          /<script\s+type="module"\s+crossorigin\s+src="([^"]+)"><\/script>/g,
          (_m, src: string) => `<script defer src="${withVersion(src)}"></script>`
        )
        .replace(
          /<script\s+type="module"\s+src="([^"]+)"><\/script>/g,
          (_m, src: string) => `<script defer src="${withVersion(src)}"></script>`
        )
        .replace(
          /<link\s+rel="stylesheet"\s+crossorigin\s+href="([^"]+)">/g,
          (_m, href: string) => `<link rel="stylesheet" href="${withVersion(href)}">`
        );
    }
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), sidecarClassicHtmlPlugin()],
  build: {
    modulePreload: false,
    cssCodeSplit: false,
    rolldownOptions: {
      output: {
        format: "iife",
        entryFileNames: "assets/app.js",
        assetFileNames: "assets/app.[ext]"
      }
    }
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:4173",
      "/preview": "http://127.0.0.1:4173",
      "/design-system": "http://127.0.0.1:4173",
      "/captures": "http://127.0.0.1:4173",
      "/mcp": "http://127.0.0.1:4173",
      "/ws": {
        target: "ws://127.0.0.1:4173",
        ws: true
      }
    }
  }
});
