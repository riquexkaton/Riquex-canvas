import { motion } from "motion/react";
import { useReactFlow } from "@xyflow/react";
import {
  AppWindow,
  Bookmark,
  CircleHelp,
  Crosshair,
  Hand,
  Maximize2,
  MessageSquare,
  Pin,
  SlidersHorizontal
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { CanvasMode } from "@riquex/shared";
import { useCanvasStore, type TopDrawerTab } from "../store/canvasStore";
import { M3_SPRING_FAST, M3_SPRING_SPATIAL } from "../lib/motion";
import { Tooltip } from "./Tooltip";

const TOOLS: Array<{
  mode: CanvasMode;
  label: string;
  description: string;
  shortcut: string;
  icon: typeof Hand;
}> = [
  {
    mode: "move",
    label: "Navegar y mover",
    description: "Desplaza el canvas o arrastra frames",
    shortcut: "V",
    icon: Hand
  },
  {
    mode: "pick",
    label: "Comentar elemento",
    description: "Haz clic en cualquier elemento del prototipo",
    shortcut: "C",
    icon: Crosshair
  },
  {
    mode: "free-pin",
    label: "Pin libre",
    description: "Deja una nota en cualquier punto del canvas",
    shortcut: "N",
    icon: Pin
  }
];

export function LeftShellRail() {
  const { fitView } = useReactFlow();

  const {
    mode,
    topDrawerTab,
    helpOpen,
    settingsOpen,
    referencesOpen,
    pinnedReferencesCount,
    prototypes,
    selectedPrototypeIds,
    openCommentsCount,
    setMode,
    setTopDrawerTab,
    setHelpOpen,
    setSettingsOpen,
    setReferencesOpen,
    requestFocusPrototype
  } = useCanvasStore(
    useShallow((s) => ({
      mode: s.mode,
      topDrawerTab: s.topDrawerTab,
      helpOpen: s.helpOpen,
      settingsOpen: s.settingsOpen,
      referencesOpen: s.referencesOpen,
      pinnedReferencesCount: s.pinnedReferenceIds.length,
      prototypes: s.prototypes,
      selectedPrototypeIds: s.selectedPrototypeIds,
      openCommentsCount: s.comments.filter((c) => c.status !== "resolved").length,
      setMode: s.setMode,
      setTopDrawerTab: s.setTopDrawerTab,
      setHelpOpen: s.setHelpOpen,
      setSettingsOpen: s.setSettingsOpen,
      setReferencesOpen: s.setReferencesOpen,
      requestFocusPrototype: s.requestFocusPrototype
    }))
  );

  const activeProto =
    selectedPrototypeIds.length === 1
      ? prototypes.find((p) => p.id === selectedPrototypeIds[0])
      : prototypes[0];

  const toggleTab = (tab: TopDrawerTab) => {
    setTopDrawerTab(topDrawerTab === tab ? null : tab);
  };

  return (
    <aside className="z-40 flex h-full w-[48px] shrink-0 flex-col items-center justify-between bg-[var(--cs-shell)] py-2.5 select-none">
      {/* Top Group: Essential 3-Tool Caelestia Vertical Pill (Navigate + Comment) */}
      <div className="flex flex-col items-center">
        <div className="flex flex-col items-center gap-1 rounded-full border border-[var(--cs-outline)] bg-[var(--cs-surface)] p-1">
          {TOOLS.map(({ mode: toolMode, label, description, shortcut, icon: Icon }) => {
            const active = mode === toolMode;
            return (
              <Tooltip
                key={toolMode}
                label={label}
                description={description}
                shortcut={shortcut}
                placement="right"
              >
                <motion.button
                  whileTap={{ scale: 0.88 }}
                  type="button"
                  onClick={() => setMode(toolMode)}
                  className={`relative flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                    active
                      ? "text-[var(--cs-on-primary)]"
                      : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="cs-rail-active-tool"
                      transition={M3_SPRING_SPATIAL}
                      className="absolute inset-0 rounded-full bg-[var(--cs-primary)]"
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5" />
                </motion.button>
              </Tooltip>
            );
          })}
        </div>
      </div>

      {/* Middle Group: Caelestia Recessed Vertical Frame Pill (icon + vertical text, ZERO dot) */}
      <Tooltip
        label={activeProto ? activeProto.title : "Sin frames"}
        description={
          activeProto
            ? activeProto.linkedConversationId
              ? "Vinculado al chat · clic para centrar"
              : "Sin vínculo · clic para centrar"
            : "Crea un prototipo para empezar"
        }
        placement="right"
      >
        <button
          type="button"
          onClick={() => {
            if (activeProto) requestFocusPrototype(activeProto.id);
            else setSettingsOpen(true, "frames");
          }}
          className="group flex flex-col items-center gap-2 rounded-full bg-[var(--cs-surface)]/75 px-1.5 py-2.5 text-[var(--cs-ink-2)] transition-colors hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
        >
          <AppWindow className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
          <span className="cs-vertical-text max-h-[132px] truncate text-[10.5px] font-medium tracking-[0.02em]">
            {activeProto ? activeProto.title : "Canvas"}
          </span>
        </button>
      </Tooltip>

      {/* Bottom Group: Comments, Fit View & Settings (all with custom tooltips, zero status dots) */}
      <div className="flex flex-col items-center gap-1.5">
        <Tooltip
          label="Comentarios"
          description={
            openCommentsCount > 0
              ? `${openCommentsCount} abiertos en el canvas`
              : "Ver hilos de comentarios"
          }
          placement="right"
        >
          <motion.button
            whileTap={{ scale: 0.88 }}
            transition={M3_SPRING_FAST}
            type="button"
            onClick={() => toggleTab("comments")}
            className={`relative flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
              topDrawerTab === "comments"
                ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                : "bg-[var(--cs-surface)] text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            {openCommentsCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--cs-primary)] px-1 font-mono text-[9px] font-semibold text-[var(--cs-on-primary)]">
                {openCommentsCount}
              </span>
            )}
          </motion.button>
        </Tooltip>

        <Tooltip
          label="Centrar canvas"
          description="Encuadra todos los frames en pantalla"
          placement="right"
        >
          <motion.button
            whileTap={{ scale: 0.88 }}
            transition={M3_SPRING_FAST}
            type="button"
            onClick={() => void fitView({ padding: 0.16, duration: 320 })}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition-colors hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </motion.button>
        </Tooltip>

        <Tooltip
          label="Biblioteca de Referencias"
          description={
            pinnedReferencesCount > 0
              ? `${pinnedReferencesCount} fijada${pinnedReferencesCount > 1 ? "s" : ""} para el próximo diseño · Extraer URLs y explorar patrones`
              : "Explora tus patrones curados o extrae secciones desde una URL"
          }
          placement="right"
        >
          <motion.button
            whileTap={{ scale: 0.88 }}
            transition={M3_SPRING_FAST}
            type="button"
            onClick={() => setReferencesOpen(!referencesOpen)}
            className={`relative flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
              referencesOpen
                ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" />
            {pinnedReferencesCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--cs-primary)] px-1 font-mono text-[9px] font-semibold text-[var(--cs-on-primary)]">
                {pinnedReferencesCount}
              </span>
            )}
          </motion.button>
        </Tooltip>

        <Tooltip
          label="Ajustes y color"
          description="Frames, color de la interfaz y preferencias"
          placement="right"
        >
          <motion.button
            whileTap={{ scale: 0.88 }}
            transition={M3_SPRING_FAST}
            type="button"
            onClick={() => setSettingsOpen(!settingsOpen)}
            className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
              settingsOpen
                ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </motion.button>
        </Tooltip>

        <Tooltip
          label="Guía de Impeccable"
          description="Qué significa cada comando (/audit, /critique, /polish…) y cuándo usarlo"
          placement="right"
        >
          <motion.button
            whileTap={{ scale: 0.88 }}
            transition={M3_SPRING_FAST}
            type="button"
            onClick={() => setHelpOpen(!helpOpen)}
            className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
              helpOpen
                ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
            }`}
          >
            <CircleHelp className="h-3.5 w-3.5" />
          </motion.button>
        </Tooltip>
      </div>
    </aside>
  );
}
