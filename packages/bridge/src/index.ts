import { finder } from "@medv/finder";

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
let fullHeightEnabled = false;
let baseViewportHeight = 780;
let lastEmittedHeight = 0;
let bodyResizeObserver: ResizeObserver | null = null;
let fullHeightStyleTag: HTMLStyleElement | null = null;

function applyFullHeightCss() {
  if (fullHeightEnabled) {
    if (!fullHeightStyleTag) {
      fullHeightStyleTag = document.createElement("style");
      fullHeightStyleTag.setAttribute(BRIDGE_ATTR, "true");
    }
    fullHeightStyleTag.textContent = `
      html, body {
        height: auto !important;
        min-height: 0 !important;
        overflow-y: hidden !important;
      }
      .h-screen, .h-dvh, .h-svh, .h-lvh {
        height: ${baseViewportHeight}px !important;
      }
      .min-h-screen, .min-h-dvh, .min-h-svh, .min-h-lvh {
        min-height: ${baseViewportHeight}px !important;
      }
    `;
    if (!fullHeightStyleTag.isConnected && document.head) {
      document.head.appendChild(fullHeightStyleTag);
    }
    window.scrollTo(0, 0);
  } else if (fullHeightStyleTag && fullHeightStyleTag.isConnected) {
    fullHeightStyleTag.remove();
  }
}

function measureAndEmitHeight(force = false) {
  if (!fullHeightEnabled) return;
  if (!document.body || document.querySelector('[data-rq-loader="true"]')) return;

  const bodyRectHeight = document.body.getBoundingClientRect().height;
  let maxBottom = bodyRectHeight;
  for (const child of Array.from(document.body.children)) {
    if (child.getAttribute(BRIDGE_ATTR) === "true") continue;
    const rect = child.getBoundingClientRect();
    const bottom = rect.bottom + window.scrollY;
    if (Number.isFinite(bottom) && bottom > maxBottom) {
      maxBottom = bottom;
    }
  }

  const rawHeight = Math.max(bodyRectHeight, maxBottom, document.body.scrollHeight || 0);
  const height = Math.max(320, Math.min(16000, Math.ceil(rawHeight)));

  if (force || Math.abs(height - lastEmittedHeight) >= 2) {
    lastEmittedHeight = height;
    window.parent.postMessage({ type: "rq:content-height", prototypeId, height }, "*");
  }
}

function setFullHeightMode(enabled: boolean, viewportHeight?: number) {
  fullHeightEnabled = enabled;
  if (typeof viewportHeight === "number" && viewportHeight >= 200) {
    baseViewportHeight = Math.round(viewportHeight);
  }
  applyFullHeightCss();

  if (bodyResizeObserver) {
    bodyResizeObserver.disconnect();
    bodyResizeObserver = null;
  }

  if (fullHeightEnabled && document.body) {
    bodyResizeObserver = new ResizeObserver(() => measureAndEmitHeight(false));
    bodyResizeObserver.observe(document.body);
    measureAndEmitHeight(true);
    window.setTimeout(() => measureAndEmitHeight(false), 100);
    window.setTimeout(() => measureAndEmitHeight(false), 350);
    window.setTimeout(() => measureAndEmitHeight(false), 900);
  }
}

// Preserve scroll position smoothly across fast reloads
const scrollKey = `rq_scroll_${prototypeId}`;
try {
  const savedScroll = sessionStorage.getItem(scrollKey);
  if (savedScroll) {
    const parsed = JSON.parse(savedScroll) as { x?: number; y?: number };
    if (typeof parsed.y === "number" && parsed.y > 0) {
      window.addEventListener(
        "load",
        () => window.scrollTo(parsed.x || 0, parsed.y || 0),
        { once: true }
      );
    }
  }
} catch {
  // ignore sessionStorage restrictions
}

let scrollSaveTimer: number | null = null;
window.addEventListener(
  "scroll",
  () => {
    if (scrollSaveTimer) window.clearTimeout(scrollSaveTimer);
    scrollSaveTimer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(
          scrollKey,
          JSON.stringify({ x: Math.round(window.scrollX), y: Math.round(window.scrollY) })
        );
      } catch {
        // ignore
      }
    }, 120);
    emitPinPositions();
  },
  { passive: true }
);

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

const styleTag = document.createElement("style");
styleTag.setAttribute(BRIDGE_ATTR, "true");
styleTag.textContent = `
  @keyframes rq-pick-ripple {
    0% { opacity: 0.95; transform: translate3d(var(--rq-x), var(--rq-y), 0) scale(0.975); }
    45% { opacity: 0.65; transform: translate3d(var(--rq-x), var(--rq-y), 0) scale(1.018); }
    100% { opacity: 0; transform: translate3d(var(--rq-x), var(--rq-y), 0) scale(1.045); }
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
  if (!styleTag.isConnected && document.head) document.head.appendChild(styleTag);
  if (!overlayBox.isConnected && document.body) document.body.appendChild(overlayBox);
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

function buildSelector(el: Element): string {
  try {
    return finder(el, {
      root: document.body,
      timeoutMs: 300,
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
      // Invalid selector after DOM edit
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
  (event) => {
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
      const rawHtml = (target.outerHTML || "").replace(/\s+/g, " ").trim();
      const textSnippet = (target.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120);

      const dom = {
        selector,
        tagName: target.tagName.toLowerCase(),
        id: target.id || undefined,
        classes: Array.from(target.classList).slice(0, 10),
        textSnippet,
        outerHTML: rawHtml.length > 420 ? `${rawHtml.slice(0, 420)}…` : rawHtml,
        boundingBox: {
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        },
        scrollOffset: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) }
      };

      hideOverlay();
      playSelectionRipple(rect, radius);

      window.parent.postMessage(
        {
          type: "rq:element-picked",
          prototypeId,
          relX: Math.round(rect.left + rect.width * 0.5),
          relY: Math.round(rect.top),
          dom
        },
        "*"
      );
    }
  },
  true
);

window.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "rq:set-mode") {
    currentMode = data.mode || "interact";
    if (typeof data.prototypeId === "string" && data.prototypeId) {
      prototypeId = data.prototypeId;
    }
    if (currentMode !== "pick") hideOverlay();
    document.documentElement.style.cursor =
      currentMode === "pick" ? "crosshair" : currentMode === "free-pin" ? "cell" : "";
  } else if (data.type === "rq:track-selectors") {
    trackedSelectors = Array.isArray(data.selectors) ? data.selectors : [];
    emitPinPositions();
  } else if (data.type === "rq:set-theme") {
    if (typeof data.hue === "number") themeHue = data.hue;
    if (typeof data.intensity === "number") themeIntensity = data.intensity;
    applyThemeToOverlays();
  } else if (data.type === "rq:set-full-height") {
    setFullHeightMode(Boolean(data.enabled), data.baseViewportHeight);
  }
});

window.addEventListener(
  "load",
  () => {
    if (fullHeightEnabled) measureAndEmitHeight(false);
  },
  { once: true }
);

window.addEventListener("resize", () => emitPinPositions(), { passive: true });

// Auto-hydrate Lucide icons if present on the page
function hydrateLucide() {
  const lucide = (window as unknown as { lucide?: { createIcons?: () => void } }).lucide;
  if (lucide && typeof lucide.createIcons === "function") {
    try {
      lucide.createIcons();
    } catch {
      // ignore icon hydration errors
    }
  }
}

function notifyReady() {
  hydrateLucide();
  window.parent.postMessage({ type: "rq:bridge-ready", prototypeId }, "*");
  emitPinPositions();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", notifyReady, { once: true });
} else {
  notifyReady();
}
