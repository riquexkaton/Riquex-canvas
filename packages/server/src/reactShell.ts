import path from "node:path";
import { build as esbuildBuild } from "esbuild";

export interface ReactShellOptions {
  title: string;
  headHtml?: string;
  bodyClass?: string;
  inlineBundleJs?: string;
}

export async function bundleReactAppToIife(
  protoDir: string,
  entryFile: string,
  repoRoot: string
): Promise<string> {
  const kitDir = path.join(repoRoot, "packages", "prototype-kit");
  const entryFull = path.join(protoDir, entryFile);

  const result = await esbuildBuild({
    stdin: {
      contents: `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import App from ${JSON.stringify(entryFull)};
        const mount = () => {
          const rootEl = document.getElementById("root");
          if (rootEl) {
            createRoot(rootEl).render(React.createElement(App));
          }
        };
        if (document.readyState === "loading") {
          document.addEventListener("DOMContentLoaded", mount, { once: true });
        } else {
          mount();
        }
      `,
      resolveDir: protoDir,
      loader: "tsx"
    },
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    minify: true,
    write: false,
    nodePaths: [path.join(kitDir, "node_modules"), path.join(repoRoot, "node_modules")],
    alias: {
      "@riquex/kit/ui": path.join(kitDir, "src", "ui.tsx"),
      "@riquex/kit/charts": path.join(kitDir, "src", "charts.tsx")
    },
    define: {
      "process.env.NODE_ENV": '"production"'
    }
  });

  return result.outputFiles[0]?.text || "";
}

export function buildReactPrototypeHtml(opts: ReactShellOptions): string {
  const safeTitle = opts.title.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const bodyAttr = opts.bodyClass ? ` class="${opts.bodyClass.replace(/"/g, "&quot;")}"` : "";
  const safeInline = opts.inlineBundleJs
    ? opts.inlineBundleJs.replace(/<\/script/gi, "<\\/script")
    : "";
  const scriptTag = safeInline
    ? `<script>\n${safeInline}\n</script>`
    : `<script defer src="./bundle.js"></script>`;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
    <script src="../../kit/tailwind-browser.js"></script>
    ${opts.headHtml || ""}
  </head>
  <body${bodyAttr}>
    <div id="root"></div>
    ${scriptTag}
  </body>
</html>
`;
}
