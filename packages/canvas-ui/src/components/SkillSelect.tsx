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
import { Check, ChevronDown, Loader2, Plus, SlidersHorizontal, Sparkles, Trash2 } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { DesignSkillDescriptor } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { M3_SPRING_FAST } from "../lib/motion";
import { confirmDeleteCustomSkill } from "../lib/resourceActions";

export function getVisibleDesignSkills(
  skills: DesignSkillDescriptor[]
): DesignSkillDescriptor[] {
  return skills.filter((s) => !s.hidden && (s.category === "design" || s.pinned));
}

interface SkillSelectProps {
  value: string | null;
  onChange: (skillId: string | null) => void;
  compact?: boolean;
  placement?: "top-start" | "bottom-start" | "top-end" | "bottom-end";
  onOpenManage?: () => void;
  className?: string;
}

export function SkillSelect({
  value,
  onChange,
  compact = false,
  placement = "top-start",
  onOpenManage,
  className = ""
}: SkillSelectProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const { designSkills, setTopDrawerTab, setSkillModal } = useCanvasStore(
    useShallow((s) => ({
      designSkills: s.designSkills,
      setTopDrawerTab: s.setTopDrawerTab,
      setSkillModal: s.setSkillModal
    }))
  );

  const visibleSkills = useMemo(() => getVisibleDesignSkills(designSkills), [designSkills]);
  const selectedSkill = useMemo(
    () => designSkills.find((s) => s.id === value) ?? null,
    [designSkills, value]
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
      if (
        menuRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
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

  const handleManage = () => {
    setOpen(false);
    if (onOpenManage) {
      onOpenManage();
    } else {
      setTopDrawerTab("canvas");
    }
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
            ? `rounded-full px-2.5 py-1 text-[10.5px] font-medium ${
                selectedSkill
                  ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                  : "bg-[var(--cs-surface)] text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
              }`
            : "os-squircle w-full rounded-[16px] bg-[var(--cs-surface)] px-3.5 py-2.5 text-left text-[12.5px] font-medium text-[var(--cs-ink)] hover:bg-[var(--cs-surface-high)]"
        } ${className}`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <Sparkles
            className={`shrink-0 ${
              compact ? "h-3 w-3" : "h-3.5 w-3.5"
            } ${selectedSkill ? "text-[var(--cs-primary)]" : "text-[var(--cs-ink-3)]"}`}
          />
          <span className="truncate">
            {selectedSkill ? selectedSkill.name : "Libre (sin skill)"}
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
                className="os-squircle overflow-hidden rounded-[22px] bg-[var(--cs-shell)] p-1.5 shadow-[0_14px_36px_rgba(0,0,0,0.45)]"
              >
                <div className="os-squircle flex max-h-[260px] flex-col gap-0.5 overflow-y-auto rounded-[16px] bg-[var(--cs-surface)] p-1">
                  {visibleSkills.map((skill) => {
                    const active = value === skill.id;
                    return (
                      <div
                        key={skill.id}
                        className={`group os-squircle flex w-full items-center gap-1 rounded-[11px] pr-1.5 transition ${
                          active
                            ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                            : "text-[var(--cs-ink)] hover:bg-[var(--cs-surface-high)]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onChange(skill.id);
                            setOpen(false);
                          }}
                          className="flex min-w-0 flex-1 items-start justify-between gap-2 px-2.5 py-2 text-left"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[11.5px] font-medium">
                                {skill.name}
                              </span>
                              {skill.isCustom && (
                                <span className="rounded-full bg-[var(--cs-shell)] px-1.5 py-0.5 text-[9px] text-[var(--cs-primary)]">
                                  Propia
                                </span>
                              )}
                              {skill.status === "generating" && (
                                <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--cs-primary)]" />
                              )}
                            </div>
                            {skill.description && (
                              <p
                                className={`mt-0.5 line-clamp-1 text-[10px] ${
                                  active ? "opacity-80" : "text-[var(--cs-ink-2)]"
                                }`}
                              >
                                {skill.description}
                              </p>
                            )}
                          </div>
                          {active && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                        </button>
                        {skill.isCustom && (
                          <button
                            type="button"
                            title={`Eliminar skill "${skill.name}"`}
                            aria-label={`Eliminar skill propia ${skill.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpen(false);
                              confirmDeleteCustomSkill(skill, {
                                onDeleted: () => {
                                  if (value === skill.id) onChange(null);
                                }
                              });
                            }}
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--cs-ink-3)] opacity-0 transition hover:bg-[var(--cs-danger)]/15 hover:text-[var(--cs-danger)] focus:opacity-100 group-hover:opacity-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  <div className="my-0.5 h-px bg-[var(--cs-outline)]/60" />

                  <button
                    type="button"
                    onClick={() => {
                      onChange(null);
                      setOpen(false);
                    }}
                    className={`os-squircle flex w-full items-start justify-between gap-2 rounded-[11px] px-2.5 py-2 text-left transition ${
                      value === null
                        ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                        : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[11.5px] font-medium">Libre (sin skill)</div>
                      <p className="mt-0.5 line-clamp-1 text-[10px] opacity-75">
                        Diseño directo sin cargar ningún SKILL.md (mínimo tokens)
                      </p>
                    </div>
                    {value === null && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                  </button>
                </div>

                <div className="mt-1 grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      setSkillModal({ mode: "create", origin: "prompt" });
                    }}
                    className="flex items-center justify-center gap-1 rounded-[12px] px-2 py-1.5 text-[10.5px] font-medium text-[var(--cs-primary)] transition hover:bg-[var(--cs-surface)]"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Nueva skill</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleManage}
                    className="flex items-center justify-center gap-1 rounded-[12px] px-2 py-1.5 text-[10.5px] font-medium text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface)] hover:text-[var(--cs-ink)]"
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    <span>Gestionar</span>
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </FloatingPortal>
    </>
  );
}
