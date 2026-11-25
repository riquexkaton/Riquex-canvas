import { build } from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, "dist");
const entriesDir = path.join(__dirname, ".entries");

await fs.rm(distDir, { recursive: true, force: true });
await fs.rm(entriesDir, { recursive: true, force: true });
await fs.mkdir(distDir, { recursive: true });
await fs.mkdir(entriesDir, { recursive: true });

// Create thin ESM entry shims so esbuild code-splitting shares ONE React instance with zero CJS dynamic requires
const shims = {
  "react.js": `
    import * as ns from "react";
    const mod = ns.createElement ? ns : (ns.default || ns);
    export default mod;
    export const {
      Children, Component, Fragment, Profiler, PureComponent, StrictMode, Suspense,
      act, cache, cloneElement, createContext, createElement, createRef, forwardRef,
      isValidElement, lazy, memo, startTransition, use, useActionState, useCallback,
      useContext, useDebugValue, useDeferredValue, useEffect, useId, useImperativeHandle,
      useInsertionEffect, useLayoutEffect, useMemo, useOptimistic, useReducer, useRef,
      useState, useSyncExternalStore, useTransition, version
    } = mod;
  `,
  "react-jsx-runtime.js": `
    import * as ns from "react/jsx-runtime";
    const mod = ns.jsx ? ns : (ns.default || ns);
    export default mod;
    export const { Fragment, jsx, jsxs } = mod;
  `,
  "react-dom.js": `
    import * as ns from "react-dom";
    const mod = ns.createPortal ? ns : (ns.default || ns);
    export default mod;
    export const {
      createPortal, flushSync, preconnect, prefetchDNS, preinit, preinitModule,
      preload, preloadModule, requestFormReset, useFormState, useFormStatus, version
    } = mod;
  `,
  "react-dom-client.js": `
    import * as ns from "react-dom/client";
    const mod = ns.createRoot ? ns : (ns.default || ns);
    export default mod;
    export const { createRoot, hydrateRoot } = mod;
  `,
  "motion.js": `export * from "motion/react";`,
  "gsap.js": `export * from "gsap"; export { default } from "gsap";`,
  "gsap-scroll-trigger.js": `export * from "gsap/ScrollTrigger"; export { default } from "gsap/ScrollTrigger";`,
  "lenis.js": `export * from "lenis"; export { default } from "lenis";`,
  "auto-animate.js": `export * from "@formkit/auto-animate/react";`,
  "iconify.js": `export * from "@iconify/react";`,
  "sonner.js": `export * from "sonner";`,
  "vaul.js": `export * from "vaul";`,
  "cmdk.js": `export * from "cmdk";`,
  "recharts.js": `export * from "recharts";`,
  "echarts.js": `export * from "echarts";`
};

const entryPoints = {};
for (const [file, code] of Object.entries(shims)) {
  const full = path.join(entriesDir, file);
  await fs.writeFile(full, code, "utf-8");
  entryPoints[file.replace(/\.js$/, "")] = full;
}
entryPoints["ui"] = path.join(__dirname, "src/ui.tsx");
entryPoints["charts"] = path.join(__dirname, "src/charts.tsx");

await build({
  entryPoints,
  outdir: distDir,
  bundle: true,
  splitting: true,
  format: "esm",
  platform: "browser",
  minify: true,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' }
});

await fs.rm(entriesDir, { recursive: true, force: true });

// Copy vendored Tailwind v4 browser runtime into dist/ so prototypes boot locally (<50ms, zero CDN latency)
const vendorTw = path.join(__dirname, "vendor", "tailwind-browser.js");
try {
  await fs.copyFile(vendorTw, path.join(distDir, "tailwind-browser.js"));
  console.log("[@riquex/prototype-kit] Copied local vendor/tailwind-browser.js -> dist/tailwind-browser.js");
} catch {
  // Optional if vendor file has not been fetched yet
}

console.log(`[@riquex/prototype-kit] Built ${Object.keys(entryPoints).length} split ESM bundles into dist/`);
