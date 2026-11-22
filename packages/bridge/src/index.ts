import { finder } from "@medv/finder";
import { snapdom } from "@zumer/snapdom";

type BridgeMode = "interact" | "pick" | "free-pin";

interface TrackedSelector {
  commentId: string;
  selector: string;
}

const BRIDGE_ATTR = "data-rq-bridge";
let currentMode: BridgeMode = "interact";
let prototypeId =
  (window as unknown as { __RQ_PROTOTYPE_ID__?: string }).__RQ_PROTOTYPE_ID__ ||
  window.location.pathname.split("/")[2] ||
  "unknown";
let trackedSelectors: TrackedSelector[] = [];
let hoveredEl: Element | null = null;
let hasPositionedOverlay = false;
const consoleErrors: string[] = [];

function pushConsoleError(msg: string) {
  const clean = msg.replace(/\s+/g, " ").trim().slice(0, 200);
  if (clean && consoleErrors.length < 12 && !consoleErrors.includes(clean)) {
    consoleErrors.push(clean);
  }
}

window.addEventListener("error", (ev) => {
  const msg = ev.message || (ev.error ? String(ev.error) : "Script error");
  pushConsoleError(msg);
});
window.addEventListener("unhandledrejection", (ev) => {
  const msg = ev.reason ? String(ev.reason) : "Unhandled promise rejection";
  pushConsoleError(msg);
});

const origConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  try {
    const text = args
      .map((a) => (a instanceof Error ? a.message : typeof a === "string" ? a : String(a)))
      .join(" ");
    pushConsoleError(text);
  } catch {
    // ignore formatting errors
  }
  origConsoleError(...args);
};

// Dynamic OKLCH accent state synced from Riquex Canvas host
let themeHue = 290;
let themeIntensity = 72;

function getThemeColors() {
  const chroma = (Math.max(0, Math.min(100, themeIntensity)) / 100) * 0.115;
  const primaryChroma = (chroma * 1.15).toFixed(4);
  const h = ((Math.round(themeHue) % 360) + 360) % 360;
  return {
    primary: `oklch(0.875 ${primaryChroma} ${h})`,
    border: `oklch(0.875 ${primaryChroma} ${h} / 0.85)`,
    fill: `oklch(0.875 ${primaryChroma} ${h} / 0.10)`,
    rippleBorder: `oklch(0.875 ${primaryChroma} ${h} / 0.92)`,
    rippleFill: `oklch(0.875 ${primaryChroma} ${h} / 0.18)`
  };
}

// Inject keyframes & squircle styles for the selection reticle & click-lock ripple
const styleTag = document.createElement("style");
styleTag.setAttribute(BRIDGE_ATTR, "true");
styleTag.textContent = `
  @keyframes rq-pick-ripple {
    0% {
      opacity: 0.95;
      transform: translate3d(var(--rq-x), var(--rq-y), 0) scale(0.975);
    }
    45% {
      opacity: 0.65;
      transform: translate3d(var(--rq-x), var(--rq-y), 0) scale(1.018);
    }
    100% {
      opacity: 0;
      transform: translate3d(var(--rq-x), var(--rq-y), 0) scale(1.045);
    }
  }
  [${BRIDGE_ATTR}="true"].rq-reticle {
    corner-shape: squircle;
    will-change: transform, width, height, border-radius, opacity;
  }
  [${BRIDGE_ATTR}="true"].rq-corner {
    position: absolute;
    width: 10px;
    height: 10px;
    pointer-events: none;
    border-color: var(--rq-primary);
    border-style: solid;
    border-width: 0;
    transition: border-color 140ms ease;
  }
`;

// Liquid-morphing Caelestia selection reticle (zero shadow, dynamic OKLCH color)
const overlayBox = document.createElement("div");
overlayBox.setAttribute(BRIDGE_ATTR, "true");
overlayBox.className = "rq-reticle";
Object.assign(overlayBox.style, {
  position: "fixed",
  left: "0px",
  top: "0px",
  pointerEvents: "none",
  zIndex: "2147483646",
  border: "1.5px solid transparent",
  backgroundColor: "transparent",
  borderRadius: "14px",
  opacity: "0",
  boxSizing: "border-box",
  transition:
    "transform 175ms cubic-bezier(0.22, 1.18, 0.36, 1), width 175ms cubic-bezier(0.22, 1.18, 0.36, 1), height 175ms cubic-bezier(0.22, 1.18, 0.36, 1), border-radius 160ms ease, opacity 130ms ease, border-color 140ms ease, background-color 140ms ease"
});

// 4 precision corner accents inside the morphing reticle
const corners: Array<{ styles: Partial<CSSStyleDeclaration> }> = [
  { styles: { top: "-1.5px", left: "-1.5px", borderTopWidth: "2.5px", borderLeftWidth: "2.5px", borderTopLeftRadius: "6px" } },
  { styles: { top: "-1.5px", right: "-1.5px", borderTopWidth: "2.5px", borderRightWidth: "2.5px", borderTopRightRadius: "6px" } },
  { styles: { bottom: "-1.5px", left: "-1.5px", borderBottomWidth: "2.5px", borderLeftWidth: "2.5px", borderBottomLeftRadius: "6px" } },
  { styles: { bottom: "-1.5px", right: "-1.5px", borderBottomWidth: "2.5px", borderRightWidth: "2.5px", borderBottomRightRadius: "6px" } }
];

for (const c of corners) {
  const el = document.createElement("span");
  el.setAttribute(BRIDGE_ATTR, "true");
  el.className = "rq-corner";
  Object.assign(el.style, c.styles);
  overlayBox.appendChild(el);
}

function applyThemeToOverlays() {
  const colors = getThemeColors();
  overlayBox.style.setProperty("--rq-primary", colors.primary);
  overlayBox.style.borderColor = colors.border;
  overlayBox.style.backgroundColor = colors.fill;
}

applyThemeToOverlays();

function ensureOverlaysMounted() {
  if (!styleTag.isConnected && document.head) {
    document.head.appendChild(styleTag);
  }
  if (!overlayBox.isConnected && document.body) {
    document.body.appendChild(overlayBox);
  }
}

function hideOverlay() {
  overlayBox.style.opacity = "0";
  hoveredEl = null;
  hasPositionedOverlay = false;
}

function playSelectionRipple(rect: DOMRect, radius: string) {
  ensureOverlaysMounted();
  const colors = getThemeColors();
  const ripple = document.createElement("div");
  ripple.setAttribute(BRIDGE_ATTR, "true");
  ripple.className = "rq-reticle";
  ripple.style.setProperty("--rq-x", `${rect.left}px`);
  ripple.style.setProperty("--rq-y", `${rect.top}px`);
  Object.assign(ripple.style, {
    position: "fixed",
    left: "0px",
    top: "0px",
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    borderRadius: radius,
    border: `2px solid ${colors.rippleBorder}`,
    backgroundColor: colors.rippleFill,
    pointerEvents: "none",
    zIndex: "2147483647",
    boxSizing: "border-box",
    animation: "rq-pick-ripple 380ms cubic-bezier(0.16, 1, 0.3, 1) forwards"
  });
  document.body.appendChild(ripple);
  window.setTimeout(() => ripple.remove(), 420);
}

function isBridgeNode(el: Element | null): boolean {
  return Boolean(el && el.closest(`[${BRIDGE_ATTR}="true"]`));
}

function describeTag(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const idPart = el.id ? `#${el.id}` : "";
  const classes = Array.from(el.classList)
    .filter((c) => !c.includes(":") && !c.includes("[") && c.length < 24)
    .slice(0, 2);
  const classPart = classes.length ? `.${classes.join(".")}` : "";
  return `${tag}${idPart}${classPart}`;
}

function resolveElementRadius(el: Element, rect: DOMRect): string {
  const raw = window.getComputedStyle(el).borderRadius;
  const parsed = parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed <= 2) {
    return `${Math.min(14, Math.max(8, Math.round(Math.min(rect.width, rect.height) * 0.14)))}px`;
  }
  const maxR = Math.min(28, Math.round(Math.min(rect.width, rect.height) / 2));
  return `${Math.min(maxR, Math.round(parsed + 2))}px`;
}

function highlightElement(el: Element | null) {
  if (!el || isBridgeNode(el) || el === document.documentElement || el === document.body) {
    hideOverlay();
    return;
  }
  ensureOverlaysMounted();
  hoveredEl = el;
  const rect = el.getBoundingClientRect();
  const pad = 3;
  const x = rect.left - pad;
  const y = rect.top - pad;
  const w = rect.width + pad * 2;
  const h = rect.height + pad * 2;
  const radius = resolveElementRadius(el, rect);

  if (!hasPositionedOverlay) {
    // Snap initial position silently without flying in from (0,0)
    const prevTransition = overlayBox.style.transition;
    overlayBox.style.transition = "none";
    overlayBox.style.transform = `translate3d(${x}px, ${y}px, 0) scale(0.96)`;
    overlayBox.style.width = `${w}px`;
    overlayBox.style.height = `${h}px`;
    overlayBox.style.borderRadius = radius;
    void overlayBox.offsetWidth;
    overlayBox.style.transition = prevTransition;
    hasPositionedOverlay = true;
  }

  overlayBox.style.transform = `translate3d(${x}px, ${y}px, 0) scale(1)`;
  overlayBox.style.width = `${w}px`;
  overlayBox.style.height = `${h}px`;
  overlayBox.style.borderRadius = radius;
  overlayBox.style.opacity = "1";
}

function collectAncestors(el: Element): string[] {
  const ancestors: string[] = [];
  let cur: Element | null = el.parentElement;
  while (cur && cur !== document.documentElement && ancestors.length < 6) {
    ancestors.unshift(describeTag(cur));
    cur = cur.parentElement;
  }
  return ancestors;
}

function collectComputedStyles(el: Element): Record<string, string> {
  const cs = window.getComputedStyle(el);
  const keys = [
    "display",
    "position",
    "color",
    "backgroundColor",
    "fontSize",
    "fontWeight",
    "fontFamily",
    "padding",
    "margin",
    "borderRadius",
    "border",
    "gap",
    "width",
    "height"
  ] as const;
  const out: Record<string, string> = {};
  for (const k of keys) {
    const val = cs[k];
    if (val && val !== "none" && val !== "normal" && val !== "0px") {
      out[k] = val;
    }
  }
  return out;
}

function buildSelector(el: Element): string {
  try {
    return finder(el, {
      root: document.body,
      timeoutMs: 400,
      className: (name) =>
        !/[:[\]/!]/.test(name) && !/^[0-9]/.test(name) && name.length > 0 && name.length < 32,
      attr: (name, value) =>
        (name.startsWith("data-") || name === "role" || name === "name" || name === "aria-label") &&
        value.length > 0 &&
        value.length < 64
    });
  } catch {
    return describeTag(el);
  }
}

async function captureElementPng(el: Element): Promise<string | undefined> {
  try {
    hideOverlay();
    const blob = await snapdom.toBlob(el as HTMLElement, {
      format: "png",
      dpr: Math.min(window.devicePixelRatio || 1, 2),
      embedFonts: "auto"
    });
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

function emitPinPositions() {
  if (!trackedSelectors.length) return;
  const positions: Record<string, { x: number; y: number; visible: boolean }> = {};
  for (const item of trackedSelectors) {
    try {
      const target = document.querySelector(item.selector);
      if (target) {
        const rect = target.getBoundingClientRect();
        const visible =
          rect.bottom >= 0 &&
          rect.right >= 0 &&
          rect.top <= window.innerHeight &&
          rect.left <= window.innerWidth;
        positions[item.commentId] = {
          x: Math.max(12, Math.min(window.innerWidth - 12, rect.left + rect.width * 0.85)),
          y: Math.max(
            12,
            Math.min(window.innerHeight - 12, rect.top + Math.min(18, rect.height * 0.25))
          ),
          visible
        };
      }
    } catch {
      // Invalid selector after drastic DOM edit; keep last fallback coords
    }
  }
  window.parent.postMessage({ type: "rq:pin-positions", prototypeId, positions }, "*");
}

document.addEventListener(
  "mousemove",
  (event) => {
    if (currentMode !== "pick") return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    highlightElement(target);
  },
  true
);

document.addEventListener(
  "mouseleave",
  () => {
    if (currentMode === "pick") hideOverlay();
  },
  true
);

document.addEventListener(
  "click",
  async (event) => {
    if (currentMode === "interact") return;

    event.preventDefault();
    event.stopPropagation();

    if (currentMode === "free-pin") {
      window.parent.postMessage(
        {
          type: "rq:artboard-clicked",
          prototypeId,
          relX: Math.round(event.clientX),
          relY: Math.round(event.clientY)
        },
        "*"
      );
      return;
    }

    if (currentMode === "pick") {
      const target =
        hoveredEl ||
        document.elementFromPoint(event.clientX, event.clientY) ||
        (event.target as Element | null);
      if (!target || isBridgeNode(target)) return;

      const rect = target.getBoundingClientRect();
      const radius = resolveElementRadius(target, rect);
      const selector = buildSelector(target);
      const rawHtml = target.outerHTML || "";
      const textSnippet = (target.textContent || "").replace(/\s+/g, " ").trim().slice(0, 240);
      const dom = {
        selector,
        tagName: target.tagName.toLowerCase(),
        id: target.id || undefined,
        classes: Array.from(target.classList),
        textSnippet,
        outerHTML: rawHtml.length > 1400 ? `${rawHtml.slice(0, 1400)}…` : rawHtml,
        ancestors: collectAncestors(target),
        computedStyles: collectComputedStyles(target),
        boundingBox: {
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        },
        scrollOffset: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) }
      };

      const captureDataUrl = await captureElementPng(target);
      playSelectionRipple(rect, radius);

      window.parent.postMessage(
        {
          type: "rq:element-picked",
          prototypeId,
          relX: Math.round(rect.left + rect.width * 0.5),
          relY: Math.round(rect.top),
          dom,
          captureDataUrl
        },
        "*"
      );
    }
  },
  true
);

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseCssRgba(raw: string): RgbaColor | null {
  if (!raw || raw === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const m = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i);
  if (!m) return null;
  let a = 1;
  if (m[4] !== undefined) {
    a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  }
  return {
    r: Math.max(0, Math.min(255, Number(m[1]))),
    g: Math.max(0, Math.min(255, Number(m[2]))),
    b: Math.max(0, Math.min(255, Number(m[3]))),
    a: Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1
  };
}

function compositeRgba(fg: RgbaColor, bg: RgbaColor): RgbaColor {
  const a = fg.a + bg.a * (1 - fg.a);
  if (a <= 0.001) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
    g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
    b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
    a
  };
}

function relativeLuminance(c: RgbaColor): number {
  const toLin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(c.r) + 0.7152 * toLin(c.g) + 0.0722 * toLin(c.b);
}

function wcagRatio(a: RgbaColor, b: RgbaColor): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function rgbaToHex(c: RgbaColor): string {
  const hex = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
  return `#${hex(c.r)}${hex(c.g)}${hex(c.b)}`;
}

function resolveEffectiveBackground(el: Element): { color: RgbaColor; hasBackgroundImage: boolean } {
  const layers: RgbaColor[] = [];
  let hasBackgroundImage = false;
  let cur: Element | null = el;
  while (cur && cur.nodeType === 1) {
    const cs = window.getComputedStyle(cur);
    if (cs.backgroundImage && cs.backgroundImage !== "none") {
      hasBackgroundImage = true;
    }
    const bg = parseCssRgba(cs.backgroundColor);
    if (bg && bg.a > 0.01) {
      layers.push(bg);
      if (bg.a >= 0.99) break;
    }
    cur = cur.parentElement;
  }
  let acc: RgbaColor = { r: 255, g: 255, b: 255, a: 1 };
  for (let i = layers.length - 1; i >= 0; i--) {
    acc = compositeRgba(layers[i], acc);
  }
  return { color: acc, hasBackgroundImage };
}

function hasDirectText(el: Element): string {
  let out = "";
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent) {
      out += node.textContent;
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

function isVisiblyRendered(el: Element, cs?: CSSStyleDeclaration): boolean {
  const style = cs || window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity) === 0) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0.5 && rect.height > 0.5;
}

function hasScrollableHorizontalAncestor(el: Element): boolean {
  let cur = el.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const ox = window.getComputedStyle(cur).overflowX;
    if (ox === "auto" || ox === "scroll") return true;
    cur = cur.parentElement;
  }
  return false;
}

function shortSelector(el: Element): string {
  try {
    return buildSelector(el);
  } catch {
    return describeTag(el);
  }
}

async function waitForRenderStability(timeoutMs = 1500): Promise<void> {
  try {
    const fontsReady = (document as unknown as { fonts?: { ready?: Promise<unknown> } }).fonts?.ready;
    if (fontsReady) {
      await Promise.race([
        fontsReady,
        new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs))
      ]);
    }
  } catch {
    // ignore font wait failures
  }
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  );
}

function collectDomHealth() {
  const docEl = document.documentElement;
  const body = document.body;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const isMobileViewport = viewportWidth <= 480;
  const scrollWidth = Math.max(docEl?.scrollWidth || 0, body?.scrollWidth || 0);
  const scrollHeight = Math.max(docEl?.scrollHeight || 0, body?.scrollHeight || 0);
  let overflowAmountPx = Math.max(0, Math.round(scrollWidth - viewportWidth));

  const overflowIssues: Array<{
    kind: "viewport-overflow" | "horizontal-clip" | "vertical-clip" | "child-escape";
    selector: string;
    overflowPx: number;
    textSnippet?: string;
    detail?: string;
  }> = [];
  const overlapIssues: Array<{
    kind: "blocked-cta" | "header-cover" | "text-collision" | "text-occluded";
    selector: string;
    occluderSelector?: string;
    detail: string;
  }> = [];
  const contrastIssues: Array<{
    selector: string;
    ratio: number;
    required: number;
    fg: string;
    bg: string;
    textSnippet?: string;
  }> = [];
  const typographyIssues: Array<{
    kind: "font-not-loaded" | "tiny-text" | "broken-hierarchy";
    selector?: string;
    detail: string;
  }> = [];
  const mediaIssues: Array<{
    kind: "broken-image" | "distorted-aspect" | "collapsed-svg";
    selector: string;
    detail: string;
  }> = [];
  const invisibleSections: Array<{ selector: string; detail: string }> = [];
  const scaleIssues: Array<{
    kind:
      | "underscaled-hero"
      | "tiny-wide-text"
      | "dead-void"
      | "unconstrained-prose"
      | "short-viewport-clip";
    selector?: string;
    detail: string;
  }> = [];

  const seenOverflowKeys = new Set<string>();
  const addOverflow = (item: typeof overflowIssues[number]) => {
    const key = `${item.kind}:${item.selector}`;
    if (seenOverflowKeys.has(key) || overflowIssues.length >= 10) return;
    seenOverflowKeys.add(key);
    overflowIssues.push(item);
  };

  // 1. Overflow, Clipping & Child Escape (works even when body has overflow-x: hidden)
  const allEls = Array.from(document.querySelectorAll("body *")).slice(0, 600);
  for (const el of allEls) {
    if (isBridgeNode(el)) continue;
    const tag = el.tagName.toLowerCase();
    if (tag === "script" || tag === "style" || tag === "noscript" || tag === "path" || tag === "circle" || tag === "rect" || tag === "line" || tag === "g" || tag === "defs") {
      continue;
    }
    const cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;

    const opacityNum = parseFloat(cs.opacity);
    const snippet = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 70);

    // 1a. Viewport horizontal overflow even under overflow-x: hidden
    if (opacityNum > 0 && !hasScrollableHorizontalAncestor(el)) {
      const rightOver = Math.round(rect.right - viewportWidth);
      const leftOver = Math.round(-rect.left);
      const maxOver = Math.max(rightOver, leftOver);
      // Skip giant decorative background blur/glow layers with pointer-events:none and no text
      const isDecorativeBg =
        cs.pointerEvents === "none" &&
        !snippet &&
        (cs.position === "absolute" || cs.position === "fixed");
      if (maxOver > 3 && !isDecorativeBg && (snippet || tag === "img" || tag === "table" || tag === "button" || tag === "input" || tag === "nav" || tag === "section")) {
        if (maxOver > overflowAmountPx) overflowAmountPx = maxOver;
        addOverflow({
          kind: "viewport-overflow",
          selector: shortSelector(el),
          overflowPx: maxOver,
          textSnippet: snippet || undefined,
          detail:
            rightOver >= leftOver
              ? `Sobresale ${rightOver}px por el borde derecho del viewport (${viewportWidth}px)`
              : `Sobresale ${leftOver}px por el borde izquierdo del viewport`
        });
      }
    }

    // 1b. Internal horizontal clipping
    if (
      opacityNum > 0 &&
      el.clientWidth > 20 &&
      el.scrollWidth > el.clientWidth + 4 &&
      cs.overflowX !== "auto" &&
      cs.overflowX !== "scroll"
    ) {
      const intentionalEllipsis =
        cs.textOverflow === "ellipsis" && (cs.whiteSpace === "nowrap" || cs.overflowX === "hidden");
      if (!intentionalEllipsis && (snippet || el.children.length > 0)) {
        const px = Math.round(el.scrollWidth - el.clientWidth);
        addOverflow({
          kind: "horizontal-clip",
          selector: shortSelector(el),
          overflowPx: px,
          textSnippet: snippet || undefined,
          detail: `Contenido interno se desborda +${px}px horizontalmente (scrollWidth ${el.scrollWidth}px > clientWidth ${el.clientWidth}px)`
        });
      }
    }

    // 1c. Internal vertical clipping on fixed-height boxes
    if (
      opacityNum > 0 &&
      (cs.overflowY === "hidden" || cs.overflowY === "clip") &&
      el.clientHeight > 14 &&
      el.scrollHeight > el.clientHeight + 5 &&
      snippet.length > 0
    ) {
      const webkitClamp = cs.getPropertyValue("-webkit-line-clamp");
      const hasLineClamp = Boolean(webkitClamp && webkitClamp !== "none" && webkitClamp !== "0");
      if (!hasLineClamp) {
        const px = Math.round(el.scrollHeight - el.clientHeight);
        addOverflow({
          kind: "vertical-clip",
          selector: shortSelector(el),
          overflowPx: px,
          textSnippet: snippet,
          detail: `Texto/contenido recortado +${px}px verticalmente por altura fija u overflow:hidden`
        });
      }
    }

    // 1d. Normal-flow child escaping parent container right edge
    if (
      opacityNum > 0 &&
      (cs.position === "static" || cs.position === "relative") &&
      el.parentElement &&
      el.parentElement !== document.body &&
      el.parentElement !== document.documentElement
    ) {
      const pCs = window.getComputedStyle(el.parentElement);
      if (pCs.overflowX !== "auto" && pCs.overflowX !== "scroll" && pCs.display !== "inline") {
        const pRect = el.parentElement.getBoundingClientRect();
        const escapePx = Math.round(rect.right - pRect.right);
        if (pRect.width > 40 && escapePx > 5 && snippet) {
          addOverflow({
            kind: "child-escape",
            selector: shortSelector(el),
            overflowPx: escapePx,
            textSnippet: snippet,
            detail: `Elemento sobresale +${escapePx}px fuera de su contenedor padre (${describeTag(el.parentElement)})`
          });
        }
      }
    }
  }

  // 2. Broken / Distorted Images & Collapsed SVGs
  const brokenImages: string[] = [];
  document.querySelectorAll("img").forEach((img) => {
    if (isBridgeNode(img)) return;
    const srcLabel = (img.getAttribute("src") || img.alt || "<img>").slice(0, 120);
    if (img.complete && img.naturalWidth === 0) {
      brokenImages.push(srcLabel);
      if (mediaIssues.length < 8) {
        mediaIssues.push({
          kind: "broken-image",
          selector: shortSelector(img),
          detail: `Imagen rota (naturalWidth=0): ${srcLabel}`
        });
      }
      return;
    }
    if (img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const cs = window.getComputedStyle(img);
      const rect = img.getBoundingClientRect();
      if (rect.width > 24 && rect.height > 24 && cs.objectFit !== "cover" && cs.objectFit !== "contain" && cs.objectFit !== "scale-down") {
        const natRatio = img.naturalWidth / img.naturalHeight;
        const renRatio = rect.width / rect.height;
        const distortion = Math.max(natRatio / renRatio, renRatio / natRatio);
        if (distortion > 1.28 && mediaIssues.length < 8) {
          mediaIssues.push({
            kind: "distorted-aspect",
            selector: shortSelector(img),
            detail: `Imagen deformada (ratio real ${natRatio.toFixed(2)} vs renderizado ${renRatio.toFixed(2)}); usa object-fit: cover/contain`
          });
        }
      }
    }
  });

  document.querySelectorAll("svg").forEach((svg) => {
    if (isBridgeNode(svg) || mediaIssues.length >= 8) return;
    if (svg.getAttribute("aria-hidden") === "true" && svg.querySelector("defs, symbol")) return;
    const cs = window.getComputedStyle(svg);
    if (cs.display === "none" || cs.visibility === "hidden") return;
    const rect = svg.getBoundingClientRect();
    const pRect = svg.parentElement?.getBoundingClientRect();
    if ((rect.width === 0 || rect.height === 0) && pRect && pRect.width > 0 && pRect.height > 0) {
      mediaIssues.push({
        kind: "collapsed-svg",
        selector: shortSelector(svg),
        detail: "SVG colapsado en 0×0px dentro de un contenedor visible"
      });
    }
  });

  // 3. Touch targets, empty links & Blocked CTA hit-testing
  let smallTouchTargets = 0;
  const smallTouchTargetSelectors: string[] = [];
  let emptyLinks = 0;
  const minTouchPx = isMobileViewport ? 44 : 32;

  document.querySelectorAll("button, a, [role='button']").forEach((el) => {
    if (isBridgeNode(el)) return;
    const cs = window.getComputedStyle(el);
    if (!isVisiblyRendered(el, cs)) return;
    const rect = el.getBoundingClientRect();
    const isInlineTextLink = el.tagName === "A" && cs.display === "inline";

    if (!isInlineTextLink && (rect.width < minTouchPx || rect.height < minTouchPx)) {
      smallTouchTargets++;
      if (smallTouchTargetSelectors.length < 6) {
        smallTouchTargetSelectors.push(
          `${shortSelector(el)} (${Math.round(rect.width)}×${Math.round(rect.height)}px < ${minTouchPx}px)`
        );
      }
    }

    if (el.tagName === "A") {
      const text = (el.textContent || "").trim();
      const aria = el.getAttribute("aria-label") || el.getAttribute("title") || "";
      if (!text && !aria && !el.querySelector("img, svg")) {
        emptyLinks++;
      }
    }

    // Hit-test visible CTAs inside initial viewport
    if (
      overlapIssues.length < 8 &&
      rect.width >= 20 &&
      rect.height >= 20 &&
      rect.top >= 4 &&
      rect.bottom <= viewportHeight - 4 &&
      rect.left >= 4 &&
      rect.right <= viewportWidth - 4 &&
      cs.pointerEvents !== "none"
    ) {
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      if (
        hit &&
        !isBridgeNode(hit) &&
        hit !== el &&
        !el.contains(hit) &&
        !hit.contains(el)
      ) {
        overlapIssues.push({
          kind: "blocked-cta",
          selector: shortSelector(el),
          occluderSelector: shortSelector(hit),
          detail: `Control interactivo tapado por ${describeTag(hit)} (no clicable en su centro)`
        });
      }
    }
  });

  // 4. Sticky/Fixed Header covering H1 + Text Collision between visible headings/paragraphs
  const fixedHeader = Array.from(document.querySelectorAll("header, nav")).find((el) => {
    if (isBridgeNode(el)) return false;
    const cs = window.getComputedStyle(el);
    if (cs.position !== "fixed" && cs.position !== "sticky") return false;
    const r = el.getBoundingClientRect();
    return r.top <= 4 && r.height >= 24 && r.height <= 140 && r.width >= viewportWidth * 0.5;
  });
  const firstH1 = document.querySelector("h1");
  if (fixedHeader && firstH1 && !fixedHeader.contains(firstH1) && overlapIssues.length < 8) {
    const hRect = fixedHeader.getBoundingClientRect();
    const tRect = firstH1.getBoundingClientRect();
    if (tRect.width > 0 && tRect.height > 0 && tRect.top < hRect.bottom - 4 && tRect.bottom > hRect.top) {
      overlapIssues.push({
        kind: "header-cover",
        selector: shortSelector(firstH1),
        occluderSelector: shortSelector(fixedHeader),
        detail: `El header fijo (${Math.round(hRect.height)}px) tapa el H1 superior`
      });
    }
  }

  const textBlocks = Array.from(document.querySelectorAll("h1, h2, h3, p"))
    .filter((el) => !isBridgeNode(el) && isVisiblyRendered(el) && (el.textContent || "").trim().length > 2)
    .slice(0, 60)
    .map((el) => ({ el, rect: el.getBoundingClientRect() }));

  for (let i = 0; i < textBlocks.length && overlapIssues.length < 8; i++) {
    for (let j = i + 1; j < textBlocks.length && overlapIssues.length < 8; j++) {
      const a = textBlocks[i];
      const b = textBlocks[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const xOver = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
      const yOver = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
      if (xOver > 6 && yOver > 6) {
        const minArea = Math.min(a.rect.width * a.rect.height, b.rect.width * b.rect.height);
        if (minArea > 0 && (xOver * yOver) / minArea > 0.22) {
          overlapIssues.push({
            kind: "text-collision",
            selector: shortSelector(a.el),
            occluderSelector: shortSelector(b.el),
            detail: `Solapamiento de texto entre ${describeTag(a.el)} y ${describeTag(b.el)}`
          });
        }
      }
    }
  }

  // 4b. Hit-test visible text blocks to detect images, cards, or floating elements covering text
  const seenOccluded = new Set<string>();
  const textHitCandidates = Array.from(
    document.querySelectorAll("h1, h2, h3, h4, p, a, div, span, li, label")
  ).slice(0, 140);
  for (const el of textHitCandidates) {
    if (overlapIssues.length >= 10) break;
    if (isBridgeNode(el)) continue;
    const direct = hasDirectText(el);
    if (!direct || direct.length < 3) continue;
    const cs = window.getComputedStyle(el);
    if (!isVisiblyRendered(el, cs) || parseFloat(cs.opacity) < 0.45) continue;
    if (cs.pointerEvents === "none") continue;
    const rect = el.getBoundingClientRect();
    if (
      rect.width < 16 ||
      rect.height < 10 ||
      rect.top < 2 ||
      rect.bottom > viewportHeight - 2 ||
      rect.left < 2 ||
      rect.right > viewportWidth - 2
    ) {
      continue;
    }
    const probePoints: Array<[number, number]> = [
      [rect.left + rect.width * 0.5, rect.top + rect.height * 0.5],
      [rect.left + Math.min(rect.width * 0.22, 36), rect.top + rect.height * 0.5]
    ];
    for (const [px, py] of probePoints) {
      const hit = document.elementFromPoint(px, py);
      if (
        hit &&
        !isBridgeNode(hit) &&
        hit !== el &&
        !el.contains(hit) &&
        !hit.contains(el)
      ) {
        // Ignore tight line-height / <sup> glyph bleed when border boxes don't actually overlap
        const hitRect = hit.getBoundingClientRect();
        const xOver = Math.min(rect.right, hitRect.right) - Math.max(rect.left, hitRect.left);
        const yOver = Math.min(rect.bottom, hitRect.bottom) - Math.max(rect.top, hitRect.top);
        if (xOver <= 6 || yOver <= 6) {
          continue;
        }
        const sel = shortSelector(el);
        const occSel = shortSelector(hit);
        const key = `${sel}=>${occSel}`;
        if (!seenOccluded.has(key)) {
          seenOccluded.add(key);
          overlapIssues.push({
            kind: "text-collision",
            selector: sel,
            occluderSelector: occSel,
            detail: `Texto "${direct.slice(0, 36)}" tapado por ${describeTag(hit)}`
          });
        }
        break;
      }
    }
  }

  // 5. Real Computed WCAG Contrast + Tiny Text + Broken Hierarchy
  const textCandidates = Array.from(
    document.querySelectorAll("h1, h2, h3, h4, p, a, button, span, li, label, td, th")
  ).slice(0, 180);
  let tinyTextCount = 0;
  for (const el of textCandidates) {
    if (isBridgeNode(el)) continue;
    const direct = hasDirectText(el);
    if (!direct) continue;
    const cs = window.getComputedStyle(el);
    if (!isVisiblyRendered(el, cs)) continue;
    const opacity = parseFloat(cs.opacity);
    if (opacity < 0.45) continue;

    const fontSize = parseFloat(cs.fontSize);
    const minFont = isMobileViewport ? 12 : 10.5;
    if (Number.isFinite(fontSize) && fontSize > 0 && fontSize < minFont && tinyTextCount < 3 && typographyIssues.length < 6) {
      tinyTextCount++;
      typographyIssues.push({
        kind: "tiny-text",
        selector: shortSelector(el),
        detail: `Texto demasiado pequeño (${fontSize.toFixed(1)}px < ${minFont}px): "${direct.slice(0, 40)}"`
      });
    }

    if (contrastIssues.length < 8) {
      const fgRaw = parseCssRgba(cs.color);
      const { color: bgColor, hasBackgroundImage } = resolveEffectiveBackground(el);
      if (fgRaw && !hasBackgroundImage) {
        const effectiveFg = compositeRgba({ ...fgRaw, a: fgRaw.a * opacity }, bgColor);
        const ratio = wcagRatio(effectiveFg, bgColor);
        const weight = parseInt(cs.fontWeight, 10) || 400;
        const isLarge = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
        const required = isLarge ? 3.0 : 4.5;
        if (ratio < required - 0.15) {
          contrastIssues.push({
            selector: shortSelector(el),
            ratio: Number(ratio.toFixed(2)),
            required,
            fg: rgbaToHex(effectiveFg),
            bg: rgbaToHex(bgColor),
            textSnippet: direct.slice(0, 50)
          });
        }
      }
    }
  }

  // Check broken H1 hierarchy vs body font size
  if (firstH1 && isVisiblyRendered(firstH1) && typographyIssues.length < 6) {
    const h1Size = parseFloat(window.getComputedStyle(firstH1).fontSize);
    const bodySize = parseFloat(window.getComputedStyle(document.body).fontSize) || 16;
    if (Number.isFinite(h1Size) && h1Size <= bodySize) {
      typographyIssues.push({
        kind: "broken-hierarchy",
        selector: shortSelector(firstH1),
        detail: `H1 (${h1Size.toFixed(0)}px) no es más grande que el texto base (${bodySize.toFixed(0)}px)`
      });
    }
  }

  // Check failed declared web fonts
  try {
    const fontSet = (document as unknown as { fonts?: Iterable<{ family: string; status: string }> }).fonts;
    if (fontSet) {
      const failed = new Set<string>();
      for (const f of fontSet) {
        if (f.status === "error") failed.add(f.family.replace(/['"]/g, ""));
      }
      for (const fam of failed) {
        if (typographyIssues.length < 6) {
          typographyIssues.push({
            kind: "font-not-loaded",
            detail: `La fuente "${fam}" falló al cargar y cayó al fallback del sistema`
          });
        }
      }
    }
  } catch {
    // ignore FontFaceSet errors
  }

  // 6. Invisible sections stuck at opacity: 0 inside the visible viewport
  document.querySelectorAll("section, main, article, header, footer, [data-animate], .reveal").forEach((el) => {
    if (isBridgeNode(el) || invisibleSections.length >= 6) return;
    const cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return;
    const rect = el.getBoundingClientRect();
    const inInitialViewport = rect.top < viewportHeight - 20 && rect.bottom > 40 && rect.height > 60 && rect.width > 80;
    if (inInitialViewport && parseFloat(cs.opacity) <= 0.02 && (el.textContent || "").trim().length > 10) {
      invisibleSections.push({
        selector: shortSelector(el),
        detail: "Sección visible en el viewport atrapada en opacity: 0 (posible animación ScrollTrigger/IO sin disparar)"
      });
    }
  });

  // 7. Multi-Resolution Scale, Proportion & Short-Viewport Audit (720p / 2K / 4K)
  const isSingleScreenHero = scrollHeight <= viewportHeight * 1.25;

  if (viewportWidth >= 1920) {
    // 7a. Under-scaled display hero H1 on large monitors (1080p+/2K/4K)
    if (firstH1 && isVisiblyRendered(firstH1)) {
      const h1Cs = window.getComputedStyle(firstH1);
      const h1Rect = firstH1.getBoundingClientRect();
      const h1Size = parseFloat(h1Cs.fontSize) || 0;
      const h1Text = (firstH1.textContent || "").trim();
      const isDisplayHeroHeading =
        h1Rect.top < viewportHeight * 0.65 &&
        h1Text.length <= 56 &&
        (h1Size >= 48 || (h1Cs.textTransform === "uppercase" && h1Size >= 36));
      if (isSingleScreenHero && isDisplayHeroHeading && viewportWidth >= 2200) {
        const ratio = h1Size / viewportWidth;
        if (ratio < 0.064) {
          scaleIssues.push({
            kind: "underscaled-hero",
            selector: shortSelector(firstH1),
            detail: `Titular hero (${Math.round(h1Size)}px) queda pequeño en pantalla grande (${viewportWidth}px, ${(ratio * 100).toFixed(1)}% del ancho); usa escala fluida con techo apto para 2K/4K`
          });
        }
      }
    }

    // 7b. Tiny nav / body copy on QHD/4K screens (>= 2200px)
    if (viewportWidth >= 2200) {
      let tinyWideCount = 0;
      let firstTinySel: string | undefined;
      let firstTinyPx = 0;
      document.querySelectorAll("nav a, header a, p, button").forEach((el) => {
        if (isBridgeNode(el)) return;
        const direct = hasDirectText(el);
        if (!direct || direct.length < 3) return;
        const cs = window.getComputedStyle(el);
        if (!isVisiblyRendered(el, cs) || parseFloat(cs.opacity) < 0.5) return;
        const fs = parseFloat(cs.fontSize);
        if (Number.isFinite(fs) && fs > 0 && fs < 14) {
          tinyWideCount++;
          if (!firstTinySel) {
            firstTinySel = shortSelector(el);
            firstTinyPx = fs;
          }
        }
      });
      if (tinyWideCount >= 2 && scaleIssues.length < 6) {
        scaleIssues.push({
          kind: "tiny-wide-text",
          selector: firstTinySel,
          detail: `${tinyWideCount} textos de UI/nav quedan demasiado pequeños (${firstTinyPx.toFixed(1)}px < 14px) en resolución ${viewportWidth}×${viewportHeight}; escala tipografía con clamp()/rem fluido`
        });
      }
    }

    // 7c. Excessive vertical dead void in full-bleed single-screen hero on tall monitors (>= 1000px)
    if (isSingleScreenHero && viewportHeight >= 1000 && firstH1 && isVisiblyRendered(firstH1)) {
      const h1Rect = firstH1.getBoundingClientRect();
      if (h1Rect.bottom > 0 && h1Rect.bottom < viewportHeight * 0.58) {
        let nearestLowerTop = viewportHeight;
        document
          .querySelectorAll("section, article, aside, footer, div[class], p, button, a")
          .forEach((el) => {
            if (isBridgeNode(el) || el === firstH1 || el.contains(firstH1) || firstH1.contains(el)) return;
            const cs = window.getComputedStyle(el);
            if (!isVisiblyRendered(el, cs) || cs.pointerEvents === "none") return;
            const r = el.getBoundingClientRect();
            // Skip full-viewport containers
            if (r.height > viewportHeight * 0.72 || r.width < 40 || r.height < 18) return;
            if (r.top > h1Rect.bottom + 8 && r.top < nearestLowerTop) {
              const hasContent = (el.textContent || "").trim().length > 2 || Boolean(el.querySelector("svg, img"));
              if (hasContent) nearestLowerTop = r.top;
            }
          });
        const gapRatio = (nearestLowerTop - h1Rect.bottom) / viewportHeight;
        if (gapRatio > 0.37 && scaleIssues.length < 6) {
          scaleIssues.push({
            kind: "dead-void",
            selector: shortSelector(firstH1),
            detail: `Gran vacío vertical (${Math.round(gapRatio * 100)}% de la altura) entre el titular y los bloques inferiores en ${viewportWidth}×${viewportHeight}; usa proporciones fluidas basadas en vw/vh`
          });
        }
      }
    }

    // 7d. Unconstrained prose stretched wall-to-wall on wide monitors
    document.querySelectorAll("p").forEach((p) => {
      if (isBridgeNode(p) || scaleIssues.length >= 6) return;
      const text = (p.textContent || "").trim();
      if (text.length < 100) return;
      const cs = window.getComputedStyle(p);
      if (!isVisiblyRendered(p, cs)) return;
      const r = p.getBoundingClientRect();
      if (r.width > 980) {
        scaleIssues.push({
          kind: "unconstrained-prose",
          selector: shortSelector(p),
          detail: `Párrafo estirado a ${Math.round(r.width)}px sin max-width (máx. recomendado ~65ch / <=960px en pantallas grandes)`
        });
      }
    });
  }

  // 7e. Compact / 720p short-viewport clipping check (height <= 740px on laptop/desktop)
  if (viewportWidth >= 1024 && viewportHeight <= 740) {
    const heroEl = document.querySelector(".hero, main > section:first-of-type, header + section");
    if (heroEl && !isBridgeNode(heroEl)) {
      const hCs = window.getComputedStyle(heroEl);
      const hRect = heroEl.getBoundingClientRect();
      if ((hCs.overflowY === "hidden" || hCs.overflow === "hidden") && hRect.height > viewportHeight + 12) {
        scaleIssues.push({
          kind: "short-viewport-clip",
          selector: shortSelector(heroEl),
          detail: `Hero con altura rígida (${Math.round(hRect.height)}px > ${viewportHeight}px) y overflow:hidden puede recortar contenido en laptops 720p; usa min-height: 100svh`
        });
      }
    }
  }

  const hasViewportOverflow = overflowIssues.some((i) => i.kind === "viewport-overflow");

  return {
    viewportWidth,
    viewportHeight,
    scrollWidth,
    scrollHeight,
    hasHorizontalOverflow: overflowAmountPx > 2 || hasViewportOverflow,
    overflowAmountPx,
    brokenImages: brokenImages.slice(0, 10),
    consoleErrors: consoleErrors.slice(0, 10),
    smallTouchTargets,
    smallTouchTargetSelectors,
    emptyLinks,
    overflowIssues,
    overlapIssues,
    contrastIssues,
    typographyIssues,
    mediaIssues,
    invisibleSections,
    scaleIssues
  };
}

async function captureFullPageJpegSlices(
  maxWidth = 920,
  quality = 0.74,
  maxBandsLimit = 5
): Promise<{
  slices: string[];
  width: number;
  height: number;
  totalHeight: number;
} | null> {
  try {
    hideOverlay();
    const target = document.body || document.documentElement;
    const rawCanvas = await snapdom.toCanvas(target, {
      dpr: 1,
      embedFonts: "auto"
    });
    const srcW = rawCanvas.width || window.innerWidth;
    const srcH = rawCanvas.height || window.innerHeight;
    const scale = srcW > maxWidth ? maxWidth / srcW : 1;
    const outW = Math.max(1, Math.round(srcW * scale));
    const totalOutH = Math.max(1, Math.round(srcH * scale));
    const clampedQuality = Math.max(0.4, Math.min(0.95, quality));

    const bg =
      window.getComputedStyle(document.body).backgroundColor ||
      window.getComputedStyle(document.documentElement).backgroundColor ||
      "#0d0d10";
    const fillBg = bg === "rgba(0, 0, 0, 0)" ? "#0d0d10" : bg;

    // Slice full page into legible vertical bands (bounded by maxBandsLimit so token cost stays low)
    const maxBands = Math.max(1, Math.min(5, Math.round(maxBandsLimit || 5)));
    const bandSrcH =
      srcH <= 2100 ? srcH : Math.max(1700, Math.ceil(srcH / maxBands));

    const slices: string[] = [];
    let firstBandOutH = totalOutH;

    for (let y = 0; y < srcH && slices.length < maxBands; y += bandSrcH) {
      const remaining = srcH - y;
      // Avoid tiny trailing sliver: merge last slice if remainder is small
      const sliceSrcH =
        slices.length === maxBands - 1 || remaining <= bandSrcH * 1.25
          ? remaining
          : bandSrcH;
      const outH = Math.max(1, Math.round(sliceSrcH * scale));
      if (slices.length === 0) firstBandOutH = outH;

      const outCanvas = document.createElement("canvas");
      outCanvas.width = outW;
      outCanvas.height = outH;
      const ctx = outCanvas.getContext("2d");
      if (!ctx) break;

      ctx.fillStyle = fillBg;
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(rawCanvas, 0, y, srcW, sliceSrcH, 0, 0, outW, outH);
      slices.push(outCanvas.toDataURL("image/jpeg", clampedQuality));

      if (y + sliceSrcH >= srcH) break;
    }

    if (!slices.length) return null;
    return {
      slices,
      width: outW,
      height: firstBandOutH,
      totalHeight: totalOutH
    };
  } catch {
    return null;
  }
}

window.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "rq:set-mode") {
    currentMode = data.mode as BridgeMode;
    if (data.prototypeId) prototypeId = String(data.prototypeId);
    if (currentMode === "interact") {
      hideOverlay();
      document.documentElement.style.cursor = "";
    } else if (currentMode === "pick") {
      document.documentElement.style.cursor = "crosshair";
    } else if (currentMode === "free-pin") {
      hideOverlay();
      document.documentElement.style.cursor = "cell";
    }
  } else if (data.type === "rq:set-theme") {
    if (typeof data.hue === "number") themeHue = data.hue;
    if (typeof data.intensity === "number") themeIntensity = data.intensity;
    applyThemeToOverlays();
  } else if (data.type === "rq:track-selectors") {
    trackedSelectors = Array.isArray(data.selectors) ? data.selectors : [];
    emitPinPositions();
  } else if (data.type === "rq:capture-snapshot") {
    const requestId = String(data.requestId || "");
    const maxWidth = typeof data.maxWidth === "number" ? data.maxWidth : 920;
    const quality = typeof data.quality === "number" ? data.quality : 0.74;
    const maxBands = typeof data.maxBands === "number" ? data.maxBands : 5;
    const captureMode: "always" | "on-issue" | "never" =
      data.captureMode === "on-issue" || data.captureMode === "never" ? data.captureMode : "always";
    void (async () => {
      await waitForRenderStability(1500);
      const domHealth = collectDomHealth();
      const isMobileVp = domHealth.viewportWidth <= 500;
      const hasAnyIssue =
        domHealth.hasHorizontalOverflow ||
        domHealth.overflowIssues.length > 0 ||
        domHealth.overlapIssues.length > 0 ||
        domHealth.contrastIssues.length > 0 ||
        domHealth.mediaIssues.length > 0 ||
        domHealth.invisibleSections.length > 0 ||
        domHealth.scaleIssues.length > 0 ||
        domHealth.consoleErrors.length > 0 ||
        (isMobileVp && domHealth.smallTouchTargets > 0);
      const shouldCaptureImage =
        captureMode === "always" || (captureMode === "on-issue" && hasAnyIssue);
      const shot = shouldCaptureImage
        ? await captureFullPageJpegSlices(maxWidth, quality, maxBands)
        : null;
      window.parent.postMessage(
        {
          type: "rq:snapshot-result",
          requestId,
          prototypeId,
          domHealth,
          dataUrl: shot?.slices[0] ?? null,
          slices: shot?.slices ?? [],
          width: shot?.width ?? domHealth.viewportWidth,
          height: shot?.height ?? domHealth.viewportHeight,
          totalHeight: shot?.totalHeight ?? domHealth.scrollHeight
        },
        "*"
      );
    })();
  }
});

let rafPending = false;
function scheduleEmitPositions() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    emitPinPositions();
  });
}

window.addEventListener("scroll", scheduleEmitPositions, { passive: true });
window.addEventListener("resize", scheduleEmitPositions, { passive: true });
window.addEventListener("load", () => {
  window.parent.postMessage({ type: "rq:bridge-ready", prototypeId }, "*");
  emitPinPositions();
});
if (document.readyState === "complete") {
  window.parent.postMessage({ type: "rq:bridge-ready", prototypeId }, "*");
}
