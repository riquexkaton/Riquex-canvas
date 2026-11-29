import fs from "node:fs/promises";
import path from "node:path";
import type { Context, Hono } from "hono";
import { CanvasStore } from "./store.js";

const MIME_MAP: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf"
};

function getMime(filePath: string): string {
  return MIME_MAP[path.extname(filePath).toLowerCase()] || "application/octet-stream";
}

function safeJoin(root: string, rel: string): string | null {
  const normalized = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, "");
  const full = path.resolve(root, normalized);
  if (!full.startsWith(path.resolve(root))) return null;
  return full;
}

function buildCanvasStaticSnippet(): string {
  return `<style data-rq-static-preview="true">
      html, body { overflow: hidden !important; scrollbar-width: none !important; }
      * { scrollbar-width: none !important; }
      *::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
      html.rq-canvas-frozen *:not([data-rq-bridge="true"]),
      html.rq-canvas-frozen *::before,
      html.rq-canvas-frozen *::after {
        animation-play-state: paused !important;
        transition-duration: 0s !important;
      }
    </style>
    <script data-rq-static-preview="true">
      (function () {
        var frozen = false;
        var nativeRaf = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : null;
        var nativeSetInterval = window.setInterval.bind(window);
        if (nativeRaf) {
          window.requestAnimationFrame = function (cb) {
            if (frozen) return 0;
            return nativeRaf(cb);
          };
        }
        window.setInterval = function (fn, delay) {
          var args = Array.prototype.slice.call(arguments, 2);
          return nativeSetInterval(function () {
            if (frozen) return;
            if (typeof fn === "function") fn.apply(window, args);
          }, delay);
        };
        function freezeNow() {
          if (frozen) return;
          frozen = true;
          document.documentElement.classList.add("rq-canvas-frozen");
          window.scrollTo(0, 0);
          try {
            var media = document.querySelectorAll("video, audio");
            for (var i = 0; i < media.length; i++) media[i].pause();
          } catch (e) {}
        }
        function scheduleFreeze() {
          window.setTimeout(freezeNow, 420);
        }
        if (document.readyState === "complete") scheduleFreeze();
        else window.addEventListener("load", scheduleFreeze, { once: true });
        window.setTimeout(freezeNow, 2200);
      })();
    </script>`;
}

function enhancePrototypeHtml(html: string, id: string, isCanvasStatic = false): string {
  const isLoader = html.includes('data-rq-loader="true"');
  let out = html;

  if (!isLoader && isCanvasStatic) {
    const staticSnippet = `\n    ${buildCanvasStaticSnippet()}\n`;
    if (/<head[^>]*>/i.test(out)) {
      out = out.replace(/<head[^>]*>/i, (m) => `${m}${staticSnippet}`);
    } else {
      out = `${staticSnippet}${out}`;
    }
  }

  if (!isLoader) {
    const headScripts: string[] = [];
    if (!/tailwind-browser\.js|cdn\.tailwindcss\.com/i.test(out)) {
      headScripts.push('<script src="../../kit/tailwind-browser.js"></script>');
    }
    if (
      (/data-lucide=|lucide\.createIcons/i.test(out) || !/lucide/i.test(out)) &&
      !/lucide(\.min)?\.js/i.test(out)
    ) {
      headScripts.push('<script src="../../kit/lucide.min.js"></script>');
    }
    if (/\bnew\s+Chart\s*\(|\bChart\./.test(out) && !/chart(\.umd)?(\.min)?\.js/i.test(out)) {
      headScripts.push('<script src="../../kit/chart.umd.min.js"></script>');
    }

    if (headScripts.length > 0) {
      const headBlock = `\n    ${headScripts.join("\n    ")}\n`;
      if (/<\/head>/i.test(out)) {
        out = out.replace(/<\/head>/i, `${headBlock}  </head>`);
      } else {
        out = `${headBlock}${out}`;
      }
    }
  }

  const bridgeBlock = `\n<script>window.__RQ_PROTOTYPE_ID__ = ${JSON.stringify(id)};</script>\n<script src="../../__bridge/inspector-bridge.js"></script>\n`;
  if (/<\/body>/i.test(out)) {
    out = out.replace(/<\/body>/i, `${bridgeBlock}</body>`);
  } else {
    out += bridgeBlock;
  }

  return out;
}

export function registerPreviewRoutes(
  app: Hono,
  store: CanvasStore,
  bridgeDistPath: string,
  kitDistDirOverride?: string
): void {
  const kitDistDir =
    kitDistDirOverride ||
    process.env.RIQUEX_KIT_DIST ||
    path.resolve(path.dirname(bridgeDistPath), "..", "..", "prototype-kit", "dist");

  // Serve lightweight local browser assets (Tailwind v4, Lucide, Chart.js)
  app.get("/kit/*", async (c) => {
    const rel = c.req.path.replace(/^\/kit\/?/, "");
    const target = safeJoin(kitDistDir, rel);
    if (!target) return c.text("Forbidden", 403);
    try {
      const data = await fs.readFile(target);
      return c.body(data, 200, {
        "Content-Type": getMime(target),
        "Cache-Control": "public, max-age=31536000, immutable"
      });
    } catch {
      return c.text("Kit asset not found. Run pnpm --filter @riquex/prototype-kit build.", 404);
    }
  });

  // Serve compiled DOM Inspector Bridge (@medv/finder)
  app.get("/__bridge/inspector-bridge.js", async (c) => {
    try {
      const code = await fs.readFile(bridgeDistPath, "utf-8");
      return c.body(code, 200, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "no-store"
      });
    } catch {
      return c.text("// Bridge not built yet. Run pnpm build.", 404);
    }
  });

  // Reference image uploads
  app.get("/captures/:file", async (c) => {
    const target = safeJoin(store.capturesDir, c.req.param("file"));
    if (!target) return c.text("Forbidden", 403);
    try {
      const data = await fs.readFile(target);
      return c.body(data, 200, {
        "Content-Type": getMime(target),
        "Cache-Control": "public, max-age=3600"
      });
    } catch {
      return c.text("Not found", 404);
    }
  });

  app.get("/preview/:id/*", async (c) => {
    return servePrototypeAsset(c, store, c.req.param("id"), c.req.path);
  });

  app.get("/preview/:id", async (c) => {
    return c.redirect(`/preview/${c.req.param("id")}/`);
  });
}

async function servePrototypeAsset(
  c: Context,
  store: CanvasStore,
  id: string,
  reqPath: string
) {
  const protoDir = store.prototypeDir(id);
  const prefix = `/preview/${id}`;
  let rel = reqPath.slice(prefix.length).replace(/^\/+/, "");
  if (!rel) rel = "index.html";

  const target = safeJoin(protoDir, rel);
  if (!target) return c.text("Forbidden", 403);

  try {
    const stat = await fs.stat(target);
    const filePath = stat.isDirectory() ? path.join(target, "index.html") : target;
    const ext = path.extname(filePath).toLowerCase();

    if (ext === ".html" || ext === ".htm") {
      const rawHtml = await fs.readFile(filePath, "utf-8");
      const isCanvasStatic = c.req.query("rq_static") === "1";
      const enhanced = enhancePrototypeHtml(rawHtml, id, isCanvasStatic);
      return c.body(enhanced, 200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store"
      });
    }

    const buf = await fs.readFile(filePath);
    return c.body(buf, 200, {
      "Content-Type": getMime(filePath),
      "Cache-Control": "no-store"
    });
  } catch {
    return c.text(`Prototype asset not found: ${rel}`, 404);
  }
}
