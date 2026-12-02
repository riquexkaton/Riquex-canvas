import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AppWindow,
  Check,
  ChevronUp,
  Code2,
  Crosshair,
  Download,
  Laptop,
  Maximize2,
  Monitor,
  RefreshCw,
  Smartphone,
  Tablet,
  X
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch, apiUrl } from "../lib/api";
import { M3_EASE_EFFECTS, M3_SPRING_FAST, M3_SPRING_SPATIAL } from "../lib/motion";
import { ConcaveCorner } from "./ConcaveCorner";
import { Tooltip } from "./Tooltip";

type PlayerViewport = "full" | "desktop" | "laptop720" | "tablet" | "mobile";

const PLAYER_VIEWPORTS: Array<{
  id: PlayerViewport;
  label: string;
  width: string;
  height?: string;
  icon: typeof Maximize2;
}> = [
  { id: "full", label: "Pantalla completa", width: "100%", icon: Maximize2 },
  { id: "desktop", label: "Desktop (1200px)", width: "1200px", icon: Monitor },
  { id: "laptop720", label: "Laptop 720p (1280×720)", width: "1280px", height: "720px", icon: Laptop },
  { id: "tablet", label: "Tablet (768px)", width: "768px", icon: Tablet },
  { id: "mobile", label: "Mobile (390×844)", width: "390px", height: "844px", icon: Smartphone }
];

export function InteractivePlayerModal() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [viewport, setViewport] = useState<PlayerViewport>("full");
  const [notchHidden, setNotchHidden] = useState(false);
  const [notchPeeking, setNotchPeeking] = useState(false);
  const [copiedHtml, setCopiedHtml] = useState(false);

  const {
    playingPrototypeId,
    prototypes,
    allComments,
    mode,
    reloadTokens,
    setPlayingPrototypeId,
    setMode,
    bumpReload,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      playingPrototypeId: s.playingPrototypeId,
      prototypes: s.prototypes,
      allComments: s.comments,
      mode: s.mode,
      reloadTokens: s.reloadTokens,
      setPlayingPrototypeId: s.setPlayingPrototypeId,
      setMode: s.setMode,
      bumpReload: s.bumpReload,
      showToast: s.showToast
    }))
  );

  const prototype = useMemo(
    () =>
      playingPrototypeId
        ? prototypes.find((p) => p.id === playingPrototypeId) ?? null
        : null,
    [playingPrototypeId, prototypes]
  );

  const reloadToken = prototype ? reloadTokens[prototype.id] ?? 0 : 0;

  const comments = useMemo(
    () => (prototype ? allComments.filter((c) => c.prototypeId === prototype.id) : []),
    [allComments, prototype]
  );

  // Reset default viewport & notch visibility when switching which prototype is playing
  useEffect(() => {
    if (!prototype) return;
    setNotchHidden(false);
    setNotchPeeking(false);
    if (prototype.viewport === "mobile") setViewport("mobile");
    else if (prototype.viewport === "tablet") setViewport("tablet");
    else setViewport("full");
  }, [prototype?.id]);

  // Unhide notch automatically whenever leaving fullscreen mode
  useEffect(() => {
    if (viewport !== "full") {
      setNotchHidden(false);
      setNotchPeeking(false);
    }
  }, [viewport]);

  // Sync bridge mode (interact vs DOM pick) with the live interactive iframe
  useEffect(() => {
    if (!prototype) return;
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const bridgeMode = mode === "pick" ? "pick" : "interact";
    win.postMessage({ type: "rq:set-mode", mode: bridgeMode, prototypeId: prototype.id }, "*");
    const selectors = comments
      .filter((c) => c.anchorType === "dom" && c.dom?.selector)
      .map((c) => ({ commentId: c.id, selector: c.dom!.selector }));
    win.postMessage({ type: "rq:track-selectors", selectors }, "*");
  }, [mode, comments, prototype, reloadToken]);

  const handleCopyHtml = async () => {
    if (!prototype) return;
    try {
      const res = await apiFetch(`api/prototypes/${encodeURIComponent(prototype.id)}/html`);
      if (!res.ok) throw new Error("read error");
      const html = await res.text();
      await navigator.clipboard.writeText(html);
      setCopiedHtml(true);
      showToast(`HTML de "${prototype.title}" copiado`, "success");
      window.setTimeout(() => setCopiedHtml(false), 1800);
    } catch {
      showToast("No se pudo copiar el código HTML.", "warn");
    }
  };

  const handleDownloadHtml = async () => {
    if (!prototype) return;
    try {
      const res = await apiFetch(`api/prototypes/${encodeURIComponent(prototype.id)}/html`);
      if (!res.ok) throw new Error("read error");
      const html = await res.text();
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${prototype.id}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`Descargado ${prototype.id}.html`, "success");
    } catch {
      showToast("No se pudo descargar el HTML.", "warn");
    }
  };

  const isPicking = mode === "pick";
  const activeVp = PLAYER_VIEWPORTS.find((v) => v.id === viewport) || PLAYER_VIEWPORTS[0];
  const isNotchVisible = !notchHidden || notchPeeking;

  return (
    <AnimatePresence>
      {prototype && (
        <motion.div
          key={`player-${prototype.id}`}
          initial={{ opacity: 0, scale: 0.985 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.985 }}
          transition={M3_EASE_EFFECTS}
          className="absolute inset-0 z-40 flex flex-col overflow-hidden bg-[var(--cs-canvas)]"
        >
          {/* Hover sensor strip to peek the notch back when folded in fullscreen */}
          {viewport === "full" && notchHidden && !notchPeeking && (
            <div
              onMouseEnter={() => setNotchPeeking(true)}
              className="absolute left-1/2 top-0 z-50 flex h-3.5 w-44 -translate-x-1/2 cursor-pointer items-start justify-center"
            >
              <span className="mt-1 h-1 w-12 rounded-full bg-[var(--cs-ink)]/35 transition-colors hover:bg-[var(--cs-primary)]" />
            </div>
          )}

          {/* Welded Top Caelestia Control Notch for Interactive Play Mode */}
          <div className="pointer-events-none absolute left-0 right-0 top-0 z-50 flex justify-center">
            <motion.div
              initial={{ y: -40, opacity: 0 }}
              animate={{
                y: isNotchVisible ? 0 : -46,
                opacity: isNotchVisible ? 1 : 0
              }}
              exit={{ y: -40, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
              onMouseLeave={() => {
                if (notchHidden) setNotchPeeking(false);
              }}
              className={`${isNotchVisible ? "pointer-events-auto" : "pointer-events-none"} relative -mt-[1px]`}
            >
              <ConcaveCorner
                position="top-left"
                size={16}
                className="absolute -left-[16px] top-0"
              />
              <ConcaveCorner
                position="top-right"
                size={16}
                className="absolute -right-[16px] top-0"
              />

              <div className="os-squircle flex h-[41px] items-center gap-2 rounded-b-[20px] bg-[var(--cs-shell)] px-3 pt-[1px]">
                {/* Frame Title */}
                <div className="flex max-w-[180px] items-center gap-2 pr-1">
                  <AppWindow className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                  <span className="truncate text-[11.5px] font-medium text-[var(--cs-ink)]">
                    {prototype.title}
                  </span>
                </div>

                <span className="h-4 w-px bg-[var(--cs-outline)]" />

                {/* Responsive Viewport Switcher */}
                <div className="flex items-center gap-0.5 rounded-full bg-[var(--cs-surface)] p-0.5">
                  {PLAYER_VIEWPORTS.map(({ id, label, icon: Icon }) => {
                    const active = viewport === id;
                    return (
                      <Tooltip key={id} label={label} placement="bottom">
                        <button
                          type="button"
                          onClick={() => setViewport(id)}
                          className={`relative flex h-6 w-7 items-center justify-center rounded-full transition-colors ${
                            active
                              ? "text-[var(--cs-on-primary)]"
                              : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="player-vp-pill"
                              transition={M3_SPRING_FAST}
                              className="absolute inset-0 rounded-full bg-[var(--cs-primary)]"
                            />
                          )}
                          <Icon className="relative z-10 h-3 w-3" />
                        </button>
                      </Tooltip>
                    );
                  })}
                </div>

                <span className="h-4 w-px bg-[var(--cs-outline)]" />

                {/* Comment DOM Element Toggle Right Inside Play Mode */}
                <Tooltip
                  label={isPicking ? "Volver a interactuar" : "Comentar un elemento"}
                  description="Señala cualquier parte de la página viva para pedir cambios"
                  shortcut="C"
                  placement="bottom"
                >
                  <button
                    type="button"
                    onClick={() => setMode(isPicking ? "interact" : "pick")}
                    className={`flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium transition-colors ${
                      isPicking
                        ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                        : "bg-[var(--cs-surface)] text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                    }`}
                  >
                    <Crosshair className="h-3 w-3" />
                    <span>{isPicking ? "Señalando" : "Comentar"}</span>
                  </button>
                </Tooltip>

                {/* Copy / Download Artifact HTML */}
                <Tooltip label={copiedHtml ? "Copiado" : "Copiar código HTML"} placement="bottom">
                  <button
                    type="button"
                    onClick={() => void handleCopyHtml()}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition-colors hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                  >
                    {copiedHtml ? (
                      <Check className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
                    ) : (
                      <Code2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                </Tooltip>

                <Tooltip label="Descargar .html" placement="bottom">
                  <button
                    type="button"
                    onClick={() => void handleDownloadHtml()}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition-colors hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                </Tooltip>

                {/* Reload Interactive State */}
                <Tooltip label="Reiniciar vista" placement="bottom">
                  <button
                    type="button"
                    onClick={() => bumpReload(prototype.id)}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition-colors hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </Tooltip>

                {/* Fold notch in fullscreen so top-center navigation is never obstructed */}
                {viewport === "full" && (
                  <Tooltip
                    label={notchHidden ? "Fijar barra superior" : "Ocultar barra superior"}
                    description="Deja libre el borde superior (pasa el cursor arriba para mostrarla)"
                    placement="bottom"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (notchHidden) {
                          setNotchHidden(false);
                          setNotchPeeking(false);
                        } else {
                          setNotchHidden(true);
                          setNotchPeeking(false);
                        }
                      }}
                      className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                        notchHidden
                          ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                          : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                      }`}
                    >
                      <ChevronUp
                        className={`h-3.5 w-3.5 transition-transform ${notchHidden ? "rotate-180" : ""}`}
                      />
                    </button>
                  </Tooltip>
                )}

                {/* Exit Back to Canvas */}
                <Tooltip label="Volver al canvas" shortcut="ESC" placement="bottom">
                  <button
                    type="button"
                    onClick={() => setPlayingPrototypeId(null)}
                    className="flex h-7 items-center gap-1 rounded-full bg-[var(--cs-surface-high)] px-2.5 text-[11px] font-medium text-[var(--cs-ink)] transition hover:bg-[var(--cs-surface-highest)]"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Salir</span>
                  </button>
                </Tooltip>
              </div>
            </motion.div>
          </div>

          {/* Interactive Live Webpage Stage */}
          <div
            className={`flex flex-1 items-center justify-center overflow-hidden ${
              viewport === "full" ? "p-0" : "px-6 pb-6 pt-14"
            }`}
          >
            <motion.div
              layout
              transition={M3_SPRING_SPATIAL}
              style={{
                width: activeVp.width,
                maxWidth: "100%",
                height: activeVp.height ?? "100%",
                maxHeight: "100%"
              }}
              className={`relative overflow-hidden bg-[var(--cs-shell)] ${
                viewport === "full"
                  ? "rounded-none"
                  : "os-squircle rounded-[28px]"
              }`}
            >
              <iframe
                ref={iframeRef}
                data-player-prototype-id={prototype.id}
                key={`player-${prototype.id}-${reloadToken}`}
                src={apiUrl(`preview/${prototype.id}/?v=${reloadToken}`)}
                title={`${prototype.title} — Interactivo`}
                className="h-full w-full border-0 bg-[var(--cs-canvas)]"
                sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"
              />
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
