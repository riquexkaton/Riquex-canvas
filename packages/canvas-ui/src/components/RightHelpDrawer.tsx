import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  BookOpen,
  Compass,
  Layers,
  Play,
  Search,
  Sparkles,
  Wand2,
  Wrench,
  X
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import {
  IMPECCABLE_COMMANDS,
  type ImpeccableCommand,
  type ImpeccableCommandInfo
} from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { ConcaveCorner } from "./ConcaveCorner";

type CategoryFilter = "all" | ImpeccableCommandInfo["category"];

const CATEGORIES: Array<{
  id: CategoryFilter;
  title: string;
  subtitle: string;
  icon: typeof Compass;
}> = [
  {
    id: "all",
    title: "Todos los comandos",
    subtitle: "Catálogo completo de Impeccable",
    icon: BookOpen
  },
  {
    id: "evaluate",
    title: "Evaluar y Auditar",
    subtitle: "Auditoría técnica y crítica UX",
    icon: Compass
  },
  {
    id: "refine",
    title: "Refinar Diseño",
    subtitle: "Pulido, síntesis y carácter",
    icon: Wand2
  },
  {
    id: "enhance",
    title: "Expresión y Motion",
    subtitle: "Tipografía, color, layout y animación",
    icon: Sparkles
  },
  {
    id: "fix",
    title: "Corregir UX y Copy",
    subtitle: "Textos, responsive y rendimiento",
    icon: Wrench
  },
  {
    id: "build",
    title: "Construir y Sistema",
    subtitle: "Variantes, tokens y documentación",
    icon: Layers
  }
];

const COMMAND_USAGE_TIPS: Partial<Record<ImpeccableCommand, string>> = {
  audit:
    "Úsalo cuando quieras medir contraste WCAG AA, rendimiento, uso de tokens y detectar rastros de AI slop con puntaje 0–20.",
  critique:
    "Úsalo para recibir una crítica completa de dirección de diseño con las 10 heurísticas de Nielsen (/40), análisis de carga cognitiva y guardado de tendencia.",
  polish:
    "Ideal como último paso antes de dar por terminado un prototipo: alinea píxeles, corrige micro-espaciados y completa estados hover/focus.",
  distill:
    "Perfecto cuando una pantalla o tarjeta se siente recargada. Elimina cajas anidadas, bordes redundantes y ruido visual.",
  bolder:
    "Aplícalo cuando un diseño se vea demasiado tímido o genérico y quieras darle mayor contraste, jerarquía y personalidad.",
  quieter:
    "Aplícalo cuando haya demasiados colores, brillos o elementos gritando por atención y busques una estética más serena.",
  typeset:
    " Úsalo sobre titulares o bloques de texto para ajustar la escala tipográfica, el interlineado, el ancho de lectura (65–75ch) y los pesos.",
  colorize:
    "Transforma paletas planas o grises usando armonías tonales en OKLCH con contraste verificado.",
  layout:
    "Corrige rejillas monótonas, agrupa elementos relacionados por proximidad y mejora el ritmo vertical y horizontal.",
  animate:
    "Añade transiciones con intención, curvas exponenciales naturales y micro-interacciones sin rebotes artificiales.",
  clarify:
    "Reescribe botones ambiguos, titulares vagos o mensajes de error técnicos en lenguaje claro y directo.",
  adapt:
    "Ajusta el prototipo para que funcione igual de bien en móvil (390px), tablet (768px) y escritorio sin desbordes.",
  harden:
    "Prepara la interfaz para textos largos, estados vacíos, errores y casos extremos del mundo real.",
  variants:
    "Crea 3 variantes lado a lado en tu canvas infinito explorando distintos ejes (Jerarquía, Layout, Densidad/Color) sin perder la identidad del frame."
};

export function RightHelpDrawer() {
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [query, setQuery] = useState("");

  const {
    helpOpen,
    prototypes,
    selectedPrototypeIds,
    activeConversationId,
    setHelpOpen,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      helpOpen: s.helpOpen,
      prototypes: s.prototypes,
      selectedPrototypeIds: s.selectedPrototypeIds,
      activeConversationId: s.activeConversationId,
      setHelpOpen: s.setHelpOpen,
      showToast: s.showToast
    }))
  );

  const activeProto = useMemo(() => {
    if (selectedPrototypeIds.length === 1) {
      const found = prototypes.find((p) => p.id === selectedPrototypeIds[0]);
      if (found) return found;
    }
    return (
      prototypes.find((p) => p.linkedConversationId === activeConversationId) ??
      prototypes[0] ??
      null
    );
  }, [prototypes, selectedPrototypeIds, activeConversationId]);

  const filteredCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    return IMPECCABLE_COMMANDS.filter((cmd) => {
      if (category !== "all" && cmd.category !== category) return false;
      if (!q) return true;
      return (
        cmd.id.toLowerCase().includes(q) ||
        cmd.label.toLowerCase().includes(q) ||
        cmd.shortDesc.toLowerCase().includes(q) ||
        (COMMAND_USAGE_TIPS[cmd.id] || "").toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  const runCommand = async (command: ImpeccableCommand) => {
    if (!activeProto?.linkedConversationId) {
      showToast("Vincula primero un frame al chat para ejecutar comandos.", "warn");
      return;
    }
    setHelpOpen(false);
    showToast(`Impeccable /${command} enviado a Antigravity`, "success");
    await apiFetch("api/impeccable/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        command,
        prototypeId: activeProto.id,
        conversationId: activeProto.linkedConversationId
      })
    });
  };

  const activeCategoryMeta =
    CATEGORIES.find((c) => c.id === category) || CATEGORIES[0];

  return (
    <AnimatePresence>
      {helpOpen && (
        <motion.aside
          key="right-help-drawer"
          initial={{ x: "104%" }}
          animate={{ x: "0%" }}
          exit={{ x: "104%" }}
          transition={{ type: "spring", stiffness: 360, damping: 34, mass: 0.88 }}
          className="os-squircle pointer-events-auto absolute bottom-[48px] right-0 top-[48px] z-40 flex w-[min(860px,calc(100%-16px))] rounded-l-[38px] bg-[var(--cs-shell)] p-5"
        >
          {/* Welded Concave Corners Fusing the Drawer into the Right Bezel (solid on right + drawer edge) */}
          <ConcaveCorner
            position="bottom-left"
            size={20}
            className="absolute -top-[20px] -right-[1px]"
          />
          <ConcaveCorner
            position="top-left"
            size={20}
            className="absolute -bottom-[20px] -right-[1px]"
          />

          <div className="flex h-full w-full flex-col gap-4 overflow-hidden md:flex-row">
            {/* Left Category Sidebar (Exact Caelestia Settings Screenshot 4 Layout) */}
            <div className="flex w-full shrink-0 flex-col gap-2.5 md:w-[248px]">
              {/* Search Pill */}
              <div className="flex h-11 items-center gap-2.5 rounded-full bg-[var(--cs-surface)] px-4">
                <Search className="h-4 w-4 shrink-0 text-[var(--cs-ink-2)]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar comando…"
                  className="w-full bg-transparent text-[14px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="text-[var(--cs-ink-3)] hover:text-[var(--cs-ink)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* M3 Expressive Segmented Category Stack */}
              <div className="flex flex-row gap-1 overflow-x-auto md:flex-1 md:flex-col md:overflow-y-auto">
                {CATEGORIES.map((cat, idx) => {
                  const Icon = cat.icon;
                  const active = category === cat.id;
                  const isFirst = idx === 0;
                  const isLast = idx === CATEGORIES.length - 1;
                  const cornerClass = isFirst
                    ? "rounded-t-[22px] rounded-b-[8px]"
                    : isLast
                      ? "rounded-t-[8px] rounded-b-[22px]"
                      : "rounded-[8px]";

                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory(cat.id)}
                      className={`os-squircle flex shrink-0 items-center gap-3 px-4 py-3 text-left transition-colors ${cornerClass} ${
                        active
                          ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                          : "bg-[var(--cs-surface)] text-[var(--cs-ink)] hover:bg-[var(--cs-surface-high)]"
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                          active
                            ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                            : "bg-[var(--cs-surface-high)] text-[var(--cs-primary)]"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[14px] font-semibold leading-tight">
                          {cat.title}
                        </div>
                        <div
                          className={`mt-0.5 hidden truncate text-[12px] md:block ${
                            active ? "text-[var(--cs-on-secondary)]/80" : "text-[var(--cs-ink-2)]"
                          }`}
                        >
                          {cat.subtitle}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right Main Reading Pane with Large Typography */}
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
              {/* Top Header Bar */}
              <div className="mb-4 flex items-center justify-between gap-3 px-2">
                <div className="min-w-0">
                  <h2 className="truncate text-[22px] font-semibold tracking-tight text-[var(--cs-ink)]">
                    {activeCategoryMeta.title}
                  </h2>
                  <p className="mt-0.5 text-[14px] text-[var(--cs-ink-2)]">
                    {activeCategoryMeta.subtitle} ·{" "}
                    <span className="text-[var(--cs-primary)]">
                      {filteredCommands.length} comandos
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setHelpOpen(false)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Scrollable Command Cards with Large Typography */}
              <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
                {filteredCommands.map((cmd) => {
                  const tip = COMMAND_USAGE_TIPS[cmd.id];
                  return (
                    <div
                      key={cmd.id}
                      className="os-squircle rounded-[26px] bg-[var(--cs-surface)] p-5 transition-colors hover:bg-[var(--cs-surface-high)]/75"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <code className="rounded-full bg-[var(--cs-shell)] px-3.5 py-1 font-mono text-[14px] font-semibold text-[var(--cs-primary)]">
                            /{cmd.id}
                          </code>
                          <h3 className="text-[17px] font-semibold tracking-tight text-[var(--cs-ink)]">
                            {cmd.label}
                          </h3>
                        </div>

                        {activeProto && (
                          <button
                            type="button"
                            onClick={() => void runCommand(cmd.id)}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-4 py-1.5 text-[13px] font-medium text-[var(--cs-on-primary)] transition hover:brightness-105"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                            <span>Ejecutar en {activeProto.title}</span>
                          </button>
                        )}
                      </div>

                      <p className="mt-2.5 text-[15px] leading-relaxed text-[var(--cs-ink)]">
                        {cmd.shortDesc}
                      </p>

                      {tip && (
                        <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--cs-ink-2)]">
                          {tip}
                        </p>
                      )}
                    </div>
                  );
                })}

                {filteredCommands.length === 0 && (
                  <div className="os-squircle rounded-[26px] bg-[var(--cs-surface)] p-10 text-center text-[15px] text-[var(--cs-ink-2)]">
                    No se encontraron comandos para "{query}".
                  </div>
                )}
              </div>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
