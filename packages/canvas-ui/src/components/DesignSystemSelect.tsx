import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  autoUpdate,
  flip,
  FloatingPortal,
  offset,
  shift,
  useFloating
} from "@floating-ui/react";
import { Check, ChevronDown, Loader2, Palette, Pencil, Plus, Trash2 } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useCanvasStore } from "../store/canvasStore";
import { M3_SPRING_FAST } from "../lib/motion";
import { confirmDeleteDesignSystem } from "../lib/resourceActions";

interface DesignSystemSelectProps {
  value: string | null;
  onChange: (systemId: string | null) => void;
  compact?: boolean;
  placement?: "top-start" | "bottom-start" | "top-end" | "bottom-end";
  onBeforeCreate?: () => void;
  className?: string;
}

export function DesignSystemSelect({
  value,
  onChange,
  compact = false,
  placement = "top-start",
  onBeforeCreate,
  className = ""
}: DesignSystemSelectProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const { designSystems, setDesignSystemModal } = useCanvasStore(
    useShallow((s) => ({
      designSystems: s.designSystems,
      setDesignSystemModal: s.setDesignSystemModal
    }))
  );

  const selected = useMemo(
    () => designSystems.find((d) => d.id === value) ?? null,
    [designSystems, value]
  );

  const { refs, floatingStyles } = useFloating({
    open,
    placement,
    middleware: [offset(8), flip({ padding: 12 }), shift({ padding: 12 })],
    whileElementsMounted: autoUpdate
  });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const handleCreate = () => {
    setOpen(false);
    onBeforeCreate?.();
    setDesignSystemModal({ mode: "create", origin: "prompt" });
  };

  return (
    <>
      <button
        ref={(node) => {
          triggerRef.current = node;
          refs.setReference(node);
        }}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center justify-between gap-1.5 transition ${
          compact
            ? `shrink-0 rounded-full px-2.5 py-1 text-[10.5px] font-medium ${
                selected
                  ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                  : "bg-[var(--cs-surface)] text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
              }`
            : "os-squircle w-full rounded-[16px] bg-[var(--cs-surface)] px-3.5 py-2.5 text-left text-[12.5px] font-medium text-[var(--cs-ink)] hover:bg-[var(--cs-surface-high)]"
        } ${className}`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {selected ? (
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/20"
              style={{ backgroundColor: selected.preview.accent }}
            />
          ) : (
            <Palette
              className={`shrink-0 ${
                compact ? "h-3 w-3" : "h-3.5 w-3.5"
              } text-[var(--cs-ink-3)]`}
            />
          )}
          <span className="truncate">
            {selected ? selected.name : compact ? "Sin DS" : "Ninguno (tokens base)"}
          </span>
        </span>
        <ChevronDown
          className={`shrink-0 opacity-75 transition-transform ${
            compact ? "h-3 w-3" : "h-3.5 w-3.5"
          } ${open ? "rotate-180" : ""}`}
        />
      </button>

      <FloatingPortal id="cs-portal-root">
        <AnimatePresence>
          {open && (
            <div
              data-skill-select-portal="true"
              ref={(node) => {
                menuRef.current = node;
                refs.setFloating(node);
              }}
              style={floatingStyles}
              className="z-[90] w-[280px]"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.94, y: placement.startsWith("top") ? 6 : -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: placement.startsWith("top") ? 4 : -4 }}
                transition={M3_SPRING_FAST}
                className="os-squircle overflow-hidden rounded-[22px] bg-[var(--cs-surface-high)] p-1.5"
              >
                <div className="flex max-h-[260px] flex-col gap-0.5 overflow-y-auto p-0.5">
                  {designSystems.map((ds) => {
                    const active = value === ds.id;
                    return (
                      <div
                        key={ds.id}
                        className={`group os-squircle flex w-full items-center gap-1 rounded-[12px] pr-1.5 transition ${
                          active
                            ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                            : "text-[var(--cs-ink)] hover:bg-[var(--cs-surface-highest)]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onChange(ds.id);
                            setOpen(false);
                          }}
                          className="flex min-w-0 flex-1 items-start justify-between gap-2 px-2.5 py-2 text-left"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="flex shrink-0 items-center gap-0.5">
                                <span
                                  className="h-2.5 w-2.5 rounded-full border border-white/15"
                                  style={{ backgroundColor: ds.preview.bg }}
                                />
                                <span
                                  className="h-2.5 w-2.5 rounded-full border border-white/15"
                                  style={{ backgroundColor: ds.preview.surface }}
                                />
                                <span
                                  className="h-2.5 w-2.5 rounded-full border border-white/15"
                                  style={{ backgroundColor: ds.preview.accent }}
                                />
                              </span>
                              <span className="truncate text-[11.5px] font-medium">{ds.name}</span>
                              {ds.status === "generating" && (
                                <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--cs-primary)]" />
                              )}
                            </div>
                            {ds.description && (
                              <p className="mt-0.5 line-clamp-1 text-[10px] text-[var(--cs-ink-2)]">
                                {ds.description}
                              </p>
                            )}
                          </div>
                          {active && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                        </button>
                        <button
                          type="button"
                          title={`Editar "${ds.name}"`}
                          aria-label={`Editar Design System ${ds.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpen(false);
                            onBeforeCreate?.();
                            setDesignSystemModal({ mode: "edit", systemId: ds.id });
                          }}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--cs-ink-3)] opacity-0 transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)] focus:opacity-100 group-hover:opacity-100"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title={`Eliminar "${ds.name}"`}
                          aria-label={`Eliminar Design System ${ds.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpen(false);
                            confirmDeleteDesignSystem(ds, {
                              onDeleted: () => {
                                if (value === ds.id) onChange(null);
                              }
                            });
                          }}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--cs-ink-3)] opacity-0 transition hover:bg-[var(--cs-coral)]/15 hover:text-[var(--cs-coral)] focus:opacity-100 group-hover:opacity-100"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}

                  {designSystems.length > 0 && (
                    <div className="my-0.5 h-px bg-[var(--cs-outline)]/40" />
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onChange(null);
                      setOpen(false);
                    }}
                    className={`os-squircle flex w-full items-start justify-between gap-2 rounded-[12px] px-2.5 py-2 text-left transition ${
                      value === null
                        ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                        : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-highest)] hover:text-[var(--cs-ink)]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[11.5px] font-medium">Ninguno (tokens base)</div>
                      <p className="mt-0.5 line-clamp-1 text-[10px] opacity-75">
                        Usa los tokens por defecto o deja que la skill decida la paleta
                      </p>
                    </div>
                    {value === null && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleCreate}
                  className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-[12px] px-2.5 py-1.5 text-[10.5px] font-medium text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-highest)] hover:text-[var(--cs-ink)]"
                >
                  <Plus className="h-3 w-3 text-[var(--cs-primary)]" />
                  <span>Crear Design System…</span>
                </button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </FloatingPortal>
    </>
  );
}
