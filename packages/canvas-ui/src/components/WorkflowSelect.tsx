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
import {
  Check,
  ChevronDown,
  Columns3,
  Globe,
  LayoutDashboard,
  Layers,
  Loader2,
  Plus,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Wand2
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { DesignWorkflowDescriptor, DesignWorkflowId } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { M3_SPRING_FAST } from "../lib/motion";
import { confirmDeleteCustomSkill } from "../lib/resourceActions";
import { getVisibleDesignSkills } from "./SkillSelect";

function workflowIcon(id: DesignWorkflowId) {
  switch (id) {
    case "auto":
      return Wand2;
    case "web-app":
      return LayoutDashboard;
    case "mobile-app":
      return Smartphone;
    case "landing":
      return Globe;
    case "editorial":
      return Sparkles;
    case "explore-3x":
      return Columns3;
    default:
      return Layers;
  }
}

export const WORKFLOW_FALLBACK_LIST: DesignWorkflowDescriptor[] = [
  {
    id: "auto",
    name: "Auto (Detectar flujo)",
    shortLabel: "Auto",
    description: "Elige automáticamente el flujo ideal según tu prompt y viewport.",
    recipeSummary: "Clasificador inteligente · 1 Director de Arte · Gate Anti-Slop",
    recommendedViewport: null,
    primarySkillId: null,
    primarySkillName: null,
    primarySkillInstalled: true,
    primaryReferenceRelPath: null,
    secondarySkillId: null,
    secondarySkillName: null,
    secondarySkillInstalled: true,
    supportsMobbin: true,
    frameCount: 1,
    missingSkillIds: []
  },
  {
    id: "web-app",
    name: "Web App / SaaS",
    shortLabel: "Web App",
    description: "Dashboards, CRMs y paneles operativos.",
    recipeSummary: "Impeccable (Product) · UX Pro Max · Anti-Slop",
    recommendedViewport: "desktop",
    primarySkillId: "impeccable",
    primarySkillName: "Impeccable",
    primarySkillInstalled: true,
    primaryReferenceRelPath: "reference/product.md",
    secondarySkillId: "ui-ux-pro-max",
    secondarySkillName: "UI/UX Pro Max",
    secondarySkillInstalled: true,
    supportsMobbin: true,
    frameCount: 1,
    missingSkillIds: []
  },
  {
    id: "mobile-app",
    name: "App Mobile",
    shortLabel: "Mobile App",
    description: "Apps iOS/Android con ergonomía de pulgar.",
    recipeSummary: "UI/UX Pro Max · Frontend Design · Gate 44px",
    recommendedViewport: "mobile",
    primarySkillId: "ui-ux-pro-max",
    primarySkillName: "UI/UX Pro Max",
    primarySkillInstalled: true,
    primaryReferenceRelPath: null,
    secondarySkillId: "frontend-design",
    secondarySkillName: "Frontend Design",
    secondarySkillInstalled: true,
    supportsMobbin: true,
    frameCount: 1,
    missingSkillIds: []
  },
  {
    id: "landing",
    name: "Landing Comercial",
    shortLabel: "Landing",
    description: "Sitios de producto, empresa o negocio local.",
    recipeSummary: "Taste Skill 2.5 · OKLCH · Gate Anti-Slop",
    recommendedViewport: "desktop",
    primarySkillId: "taste-skill",
    primarySkillName: "Taste Skill",
    primarySkillInstalled: true,
    primaryReferenceRelPath: null,
    secondarySkillId: "impeccable",
    secondarySkillName: "Impeccable",
    secondarySkillInstalled: true,
    supportsMobbin: false,
    frameCount: 1,
    missingSkillIds: []
  },
  {
    id: "editorial",
    name: "Editorial / Awwwards",
    shortLabel: "Awwwards",
    description: "Landings cinemáticas, portfolios y dirección de arte.",
    recipeSummary: "Awwwards Quality · Frontend Design · Anti-Slop",
    recommendedViewport: "desktop",
    primarySkillId: "build-awwwards-quality-sites",
    primarySkillName: "Awwwards Quality",
    primarySkillInstalled: true,
    primaryReferenceRelPath: null,
    secondarySkillId: "frontend-design",
    secondarySkillName: "Frontend Design",
    secondarySkillInstalled: true,
    supportsMobbin: false,
    frameCount: 1,
    missingSkillIds: []
  },
  {
    id: "explore-3x",
    name: "Explorar ×3 Direcciones",
    shortLabel: "Explorar ×3",
    description: "3 propuestas distintas lado a lado en el canvas.",
    recipeSummary: "Oil UI · 3 Ejes Ortogonales · Comparativa",
    recommendedViewport: "desktop",
    primarySkillId: "oil-ui",
    primarySkillName: "Oil UI",
    primarySkillInstalled: true,
    primaryReferenceRelPath: null,
    secondarySkillId: null,
    secondarySkillName: null,
    secondarySkillInstalled: true,
    supportsMobbin: false,
    frameCount: 3,
    missingSkillIds: []
  }
];

interface WorkflowSelectProps {
  workflowId: DesignWorkflowId | null;
  skillId: string | null;
  useMobbinPatterns: boolean;
  onSelectWorkflow: (workflowId: DesignWorkflowId) => void;
  onSelectManualSkill: (skillId: string | null) => void;
  onToggleMobbin: (enabled: boolean) => void;
  autoPreviewLabel?: string | null;
  compact?: boolean;
  placement?: "top-start" | "bottom-start" | "top-end" | "bottom-end";
  onOpenManage?: () => void;
  className?: string;
}

export function WorkflowSelect({
  workflowId,
  skillId,
  useMobbinPatterns,
  onSelectWorkflow,
  onSelectManualSkill,
  onToggleMobbin,
  autoPreviewLabel,
  compact = false,
  placement = "top-start",
  onOpenManage,
  className = ""
}: WorkflowSelectProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"workflows" | "skills">(workflowId ? "workflows" : "skills");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const { workflows, designSkills, setTopDrawerTab, setSkillModal } = useCanvasStore(
    useShallow((s) => ({
      workflows: s.workflows,
      designSkills: s.designSkills,
      setTopDrawerTab: s.setTopDrawerTab,
      setSkillModal: s.setSkillModal
    }))
  );

  const list = workflows.length > 0 ? workflows : WORKFLOW_FALLBACK_LIST;
  const visibleSkills = useMemo(() => getVisibleDesignSkills(designSkills), [designSkills]);
  const selectedWorkflow = useMemo(
    () => (workflowId ? list.find((w) => w.id === workflowId) ?? null : null),
    [list, workflowId]
  );
  const selectedSkill = useMemo(
    () => (!workflowId && skillId ? designSkills.find((s) => s.id === skillId) ?? null : null),
    [workflowId, skillId, designSkills]
  );

  useEffect(() => {
    if (open) {
      setTab(workflowId ? "workflows" : "skills");
    }
  }, [open, workflowId]);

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

  const handleManage = () => {
    setOpen(false);
    if (onOpenManage) {
      onOpenManage();
    } else {
      setTopDrawerTab("canvas");
    }
  };

  const TriggerIcon = selectedWorkflow ? workflowIcon(selectedWorkflow.id) : Sparkles;
  const triggerLabel = selectedWorkflow
    ? selectedWorkflow.id === "auto" && autoPreviewLabel
      ? `Auto · ${autoPreviewLabel}`
      : compact
        ? selectedWorkflow.shortLabel
        : selectedWorkflow.name
    : selectedSkill
      ? selectedSkill.name
      : "Libre";

  const showMobbinToggle =
    selectedWorkflow &&
    (selectedWorkflow.id === "auto" ||
      selectedWorkflow.id === "web-app" ||
      selectedWorkflow.id === "mobile-app");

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
                selectedWorkflow || selectedSkill
                  ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                  : "bg-[var(--cs-surface)] text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
              }`
            : "os-squircle w-full rounded-[16px] bg-[var(--cs-surface)] px-3.5 py-2.5 text-left text-[12.5px] font-medium text-[var(--cs-ink)] hover:bg-[var(--cs-surface-high)]"
        } ${className}`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <TriggerIcon
            className={`shrink-0 ${
              compact ? "h-3 w-3" : "h-3.5 w-3.5"
            } ${selectedWorkflow || selectedSkill ? "text-[var(--cs-primary)]" : "text-[var(--cs-ink-3)]"}`}
          />
          <span className="truncate">{triggerLabel}</span>
        </span>
        <ChevronDown
          className={`shrink-0 opacity-70 transition-transform ${compact ? "h-3 w-3" : "h-3.5 w-3.5"} ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      <FloatingPortal id="cs-portal-root">
        <AnimatePresence>
          {open && (
            <div
              ref={(node) => {
                menuRef.current = node;
                refs.setFloating(node);
              }}
              data-skill-select-portal="true"
              style={floatingStyles}
              className="z-[120]"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: placement.startsWith("top") ? 6 : -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: placement.startsWith("top") ? 4 : -4 }}
                transition={M3_SPRING_FAST}
                className="os-squircle w-[304px] overflow-hidden rounded-[22px] bg-[var(--cs-shell)] p-2 shadow-[0_14px_36px_rgba(0,0,0,0.45)]"
              >
                {/* Segmented Mode Tabs (matching CreateDesignSystemModal squircle tabs) */}
                <div className="os-squircle mb-2 grid grid-cols-2 gap-1 rounded-[16px] bg-[var(--cs-surface)] p-1">
                  {(
                    [
                      { id: "workflows" as const, label: "Flujos", icon: Wand2 },
                      { id: "skills" as const, label: "Skill manual", icon: Sparkles }
                    ] as const
                  ).map(({ id, label, icon: TabIcon }) => {
                    const active = tab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setTab(id)}
                        className={`os-squircle flex items-center justify-center gap-1.5 rounded-[12px] py-2 text-[11px] font-medium transition ${
                          active
                            ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                            : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                        }`}
                      >
                        <TabIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>

                {tab === "workflows" ? (
                  <>
                    <div className="max-h-[320px] space-y-0.5 overflow-y-auto pr-0.5">
                      {list.map((wf) => {
                        const active = workflowId === wf.id;
                        const Icon = workflowIcon(wf.id);
                        return (
                          <button
                            key={wf.id}
                            type="button"
                            onClick={() => {
                              onSelectWorkflow(wf.id);
                              setOpen(false);
                            }}
                            className={`os-squircle flex w-full items-start justify-between gap-2 rounded-[14px] px-2.5 py-2 text-left transition ${
                              active
                                ? "bg-[var(--cs-surface)] text-[var(--cs-ink)]"
                                : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface)]/55 hover:text-[var(--cs-ink)]"
                            }`}
                          >
                            <div className="flex min-w-0 items-start gap-2">
                              <Icon
                                className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                  active ? "text-[var(--cs-primary)]" : "text-[var(--cs-ink-3)]"
                                }`}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-[11.5px] font-medium text-[var(--cs-ink)]">
                                    {wf.name}
                                  </span>
                                  {wf.frameCount > 1 && (
                                    <span className="text-[10px] font-medium text-[var(--cs-primary)]">
                                      ×{wf.frameCount}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 truncate text-[10px] text-[var(--cs-ink-3)]">
                                  {wf.recipeSummary}
                                </p>
                              </div>
                            </div>
                            {active && (
                              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {showMobbinToggle && (
                      <div className="mt-1.5 border-t border-[var(--cs-outline)] pt-1.5">
                        <button
                          type="button"
                          onClick={() => onToggleMobbin(!useMobbinPatterns)}
                          className="os-squircle flex w-full items-center justify-between gap-2 rounded-[12px] px-2.5 py-2 text-left transition hover:bg-[var(--cs-surface)]/55"
                        >
                          <div className="min-w-0">
                            <span className="block text-[11px] font-medium text-[var(--cs-ink)]">
                              Patrones reales (Mobbin)
                            </span>
                            <span className="block truncate text-[9.5px] text-[var(--cs-ink-3)]">
                              Consulta UX de apps reales en Web App y Mobile
                            </span>
                          </div>
                          <span
                            className={`flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                              useMobbinPatterns
                                ? "justify-end bg-[var(--cs-primary)]"
                                : "justify-start bg-[var(--cs-surface-high)]"
                            }`}
                          >
                            <span
                              className={`h-3 w-3 rounded-full ${
                                useMobbinPatterns
                                  ? "bg-[var(--cs-on-primary)]"
                                  : "bg-[var(--cs-ink-2)]"
                              }`}
                            />
                          </span>
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="max-h-[260px] space-y-0.5 overflow-y-auto pr-0.5">
                      {visibleSkills.map((skill) => {
                        const active = !workflowId && skillId === skill.id;
                        return (
                          <div
                            key={skill.id}
                            className={`group os-squircle flex w-full items-center gap-1 rounded-[14px] pr-1.5 transition ${
                              active
                                ? "bg-[var(--cs-surface)] text-[var(--cs-ink)]"
                                : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface)]/55 hover:text-[var(--cs-ink)]"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onSelectManualSkill(skill.id);
                                setOpen(false);
                              }}
                              className="flex min-w-0 flex-1 items-start justify-between gap-2 px-2.5 py-2 text-left"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-[11.5px] font-medium text-[var(--cs-ink)]">
                                    {skill.name}
                                  </span>
                                  {skill.isCustom && (
                                    <span className="text-[9.5px] font-medium text-[var(--cs-primary)]">
                                      Propia
                                    </span>
                                  )}
                                  {skill.status === "generating" && (
                                    <Loader2 className="h-3 w-3 animate-spin text-[var(--cs-primary)]" />
                                  )}
                                </div>
                                {skill.description && (
                                  <p className="mt-0.5 truncate text-[10px] text-[var(--cs-ink-3)]">
                                    {skill.description}
                                  </p>
                                )}
                              </div>
                              {active && (
                                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                              )}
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
                                      if (!workflowId && skillId === skill.id) {
                                        onSelectManualSkill(null);
                                      }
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

                      <button
                        type="button"
                        onClick={() => {
                          onSelectManualSkill(null);
                          setOpen(false);
                        }}
                        className={`os-squircle flex w-full items-start justify-between gap-2 rounded-[14px] px-2.5 py-2 text-left transition ${
                          !workflowId && skillId === null
                            ? "bg-[var(--cs-surface)] text-[var(--cs-ink)]"
                            : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface)]/55 hover:text-[var(--cs-ink)]"
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="block text-[11.5px] font-medium text-[var(--cs-ink)]">
                            Libre (sin skill)
                          </span>
                          <span className="block truncate text-[10px] text-[var(--cs-ink-3)]">
                            Diseño limpio y directo sin cargar skills extra
                          </span>
                        </div>
                        {!workflowId && skillId === null && (
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                        )}
                      </button>
                    </div>

                    <div className="mt-1.5 flex items-center gap-1 border-t border-[var(--cs-outline)] pt-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          setSkillModal({ mode: "create", origin: "prompt" });
                        }}
                        className="os-squircle flex flex-1 items-center justify-center gap-1.5 rounded-[12px] bg-[var(--cs-surface)] px-2.5 py-1.5 text-[10.5px] font-medium text-[var(--cs-primary)] transition hover:bg-[var(--cs-surface-high)]"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Crear skill</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleManage}
                        className="os-squircle flex items-center gap-1.5 rounded-[12px] px-2.5 py-1.5 text-[10.5px] font-medium text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                        <span>Gestionar</span>
                      </button>
                    </div>
                  </>
                )}
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </FloatingPortal>
    </>
  );
}
