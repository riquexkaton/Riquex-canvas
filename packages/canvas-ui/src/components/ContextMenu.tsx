import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useReactFlow } from "@xyflow/react";
import {
  AppWindow,
  ChevronRight,
  Code2,
  Compass,
  Copy,
  Download,
  Crosshair,
  Focus,
  Link2,
  Link2Off,
  Maximize2,
  Monitor,
  Palette,
  Pencil,
  Pin,
  Play,
  Plus,
  RefreshCw,
  ScanSearch,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  Wand2
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import {
  VIEWPORT_DIMENSIONS,
  type DesignSkillDescriptor,
  type DesignSystemDescriptor,
  type ImpeccableCommand,
  type ImpeccableScanResult,
  type PrototypeMeta,
  type ViewportPreset
} from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { M3_SPRING_FAST } from "../lib/motion";
import { getVisibleDesignSkills } from "./SkillSelect";

interface ContextMenuProps {
  onNewPrototypeAt: (pos: { x: number; y: number }) => void;
}

const ITEM_CLASS =
  "os-squircle flex w-full items-center gap-2.5 rounded-[14px] px-2.5 py-1.5 text-left hover:bg-[var(--cs-surface-high)]";

const QUICK_TRANSFORM_ACTIONS: Array<{ id: ImpeccableCommand; label: string }> = [
  { id: "polish", label: "Polish" },
  { id: "distill", label: "Distill" },
  { id: "bolder", label: "Bolder" },
  { id: "quieter", label: "Quieter" },
  { id: "typeset", label: "Typeset" },
  { id: "colorize", label: "Colorize" },
  { id: "layout", label: "Layout" },
  { id: "animate", label: "Animate" },
  { id: "clarify", label: "Clarify" },
  { id: "adapt", label: "Adapt" },
  { id: "harden", label: "Harden" },
  { id: "variants", label: "×3 Variantes" }
];

export function ContextMenu({ onNewPrototypeAt }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const skillTriggerRef = useRef<HTMLButtonElement>(null);
  const dsTriggerRef = useRef<HTMLButtonElement>(null);
  const skillSubmenuRef = useRef<HTMLDivElement>(null);
  const { fitView } = useReactFlow();
  const [actionsExpanded, setActionsExpanded] = useState(false);
  const [openSubmenu, setOpenSubmenu] = useState<"skill" | "design-system" | null>(null);
  const [submenuPos, setSubmenuPos] = useState<{ left: number; top: number; flipped: boolean }>({
    left: 0,
    top: 0,
    flipped: false
  });

  const {
    contextMenu,
    prototypes,
    designSkills,
    designSystems,
    activeConversationId,
    setContextMenu,
    setMode,
    setDraftComment,
    setPlayingPrototypeId,
    setTopDrawerTab,
    setSkillModal,
    setDesignSystemModal,
    setImpeccableScan,
    setScanningPrototypeId,
    upsertPrototype,
    removePrototype,
    bumpReload,
    requestFocusPrototype,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      contextMenu: s.contextMenu,
      prototypes: s.prototypes,
      designSkills: s.designSkills,
      designSystems: s.designSystems,
      activeConversationId: s.activeConversationId,
      setContextMenu: s.setContextMenu,
      setMode: s.setMode,
      setDraftComment: s.setDraftComment,
      setPlayingPrototypeId: s.setPlayingPrototypeId,
      setTopDrawerTab: s.setTopDrawerTab,
      setSkillModal: s.setSkillModal,
      setDesignSystemModal: s.setDesignSystemModal,
      setImpeccableScan: s.setImpeccableScan,
      setScanningPrototypeId: s.setScanningPrototypeId,
      upsertPrototype: s.upsertPrototype,
      removePrototype: s.removePrototype,
      bumpReload: s.bumpReload,
      requestFocusPrototype: s.requestFocusPrototype,
      showToast: s.showToast
    }))
  );

  useEffect(() => {
    setActionsExpanded(false);
    setOpenSubmenu(null);
  }, [contextMenu]);

  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current?.contains(target) ||
        skillSubmenuRef.current?.contains(target)
      ) {
        return;
      }
      setOpenSubmenu(null);
      setActionsExpanded(false);
      setContextMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenSubmenu(null);
        setActionsExpanded(false);
        setContextMenu(null);
      }
    };
    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [contextMenu, setContextMenu]);

  const isAnyGenerating = prototypes.some((p) => p.generationStatus === "generating");
  if (!contextMenu || isAnyGenerating) return <AnimatePresence />;

  const menuWidth = 256;
  const menuHeight =
    contextMenu.kind === "node" ? (actionsExpanded ? 590 : 510) : 148;
  const left = Math.max(10, Math.min(contextMenu.screenX, window.innerWidth - menuWidth - 10));
  const top = Math.max(10, Math.min(contextMenu.screenY, window.innerHeight - menuHeight - 10));

  const close = () => {
    setOpenSubmenu(null);
    setActionsExpanded(false);
    setContextMenu(null);
  };

  if (contextMenu.kind === "pane") {
    return (
      <AnimatePresence>
        <motion.div
          key="pane-menu"
          ref={menuRef}
          initial={{ opacity: 0, scale: 0.92, y: -6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: -4 }}
          transition={M3_SPRING_FAST}
          style={{ left, top, width: menuWidth, transformOrigin: "top left" }}
          className="os-squircle fixed z-50 overflow-hidden rounded-[30px] bg-[var(--cs-shell)] p-2 text-[12px] text-[var(--cs-ink)]"
        >
          <div className="os-squircle flex flex-col gap-0.5 rounded-[22px] bg-[var(--cs-surface)] p-1.5">
            <button
              type="button"
              onClick={() => {
                close();
                setDraftComment({
                  anchorType: "canvas",
                  prototypeId: null,
                  x: Math.round(contextMenu.flowX),
                  y: Math.round(contextMenu.flowY),
                  screenX: contextMenu.screenX,
                  screenY: contextMenu.screenY
                });
              }}
              className={`${ITEM_CLASS} py-2 font-medium`}
            >
              <Pin className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
              <span>Dejar pin aquí</span>
            </button>

            <button
              type="button"
              onClick={() => {
                close();
                onNewPrototypeAt({
                  x: Math.round(contextMenu.flowX),
                  y: Math.round(contextMenu.flowY)
                });
              }}
              className={`${ITEM_CLASS} py-2`}
            >
              <Plus className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
              <span>Nuevo prototipo aquí</span>
            </button>

            <button
              type="button"
              onClick={() => {
                close();
                void fitView({ padding: 0.16, duration: 320 });
              }}
              className={`${ITEM_CLASS} py-2`}
            >
              <Maximize2 className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
              <span>Centrar canvas</span>
            </button>
          </div>
        </motion.div>
      </AnimatePresence>
    );
  }

  const prototype = prototypes.find((p) => p.id === contextMenu.prototypeId);
  if (!prototype) return null;

  const patchPrototype = async (patch: Partial<PrototypeMeta>) => {
    const res = await apiFetch(`api/prototypes/${prototype.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch)
    });
    if (res.ok) {
      upsertPrototype((await res.json()) as PrototypeMeta);
    }
  };

  const handleImpeccableScan = async () => {
    close();
    setScanningPrototypeId(prototype.id);
    showToast(`Escaneando "${prototype.title}" con Impeccable…`, "info");
    try {
      const res = await apiFetch(`api/prototypes/${prototype.id}/impeccable-scan`, {
        method: "POST"
      });
      if (res.ok) {
        const scan = (await res.json()) as ImpeccableScanResult;
        setImpeccableScan(prototype.id, scan);
        setTopDrawerTab("comments");
        if (scan.findings.length === 0) {
          showToast("0 anti-patrones detectados en el código", "success");
        } else {
          showToast(
            `${scan.findings.length} ${
              scan.findings.length === 1 ? "hallazgo detectado" : "hallazgos detectados"
            }`,
            "warn"
          );
        }
      }
    } finally {
      setScanningPrototypeId(null);
    }
  };

  const handleImpeccableRun = async (command: ImpeccableCommand) => {
    close();
    if (!prototype.linkedConversationId) {
      showToast("Vincula este frame al chat primero para usar Impeccable.", "warn");
      return;
    }
    showToast(`Impeccable /${command} enviado a Antigravity`, "success");
    const res = await apiFetch("api/impeccable/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        command,
        prototypeId: prototype.id,
        conversationId: prototype.linkedConversationId
      })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showToast(data.reason || "No se pudo ejecutar Impeccable.", "warn");
    }
  };

  const handleRename = () => {
    close();
    useCanvasStore.getState().setDialog({
      kind: "prompt",
      title: "Renombrar frame",
      defaultValue: prototype.title,
      placeholder: "Nombre del prototipo",
      confirmLabel: "Renombrar",
      onSubmit: (next) => {
        if (next.trim() && next.trim() !== prototype.title) {
          void patchPrototype({ title: next.trim() });
          showToast(`Renombrado a "${next.trim()}"`, "success");
        }
      }
    });
  };

  const handleDuplicate = async () => {
    close();
    const res = await apiFetch(`api/prototypes/${prototype.id}/duplicate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    if (res.ok) {
      const copy = (await res.json()) as PrototypeMeta;
      upsertPrototype(copy);
      requestFocusPrototype(copy.id);
      showToast(`Variante "${copy.title}" creada`, "success");
    }
  };

  const handleToggleLink = () => {
    close();
    if (prototype.linkedConversationId) {
      void patchPrototype({ linkedConversationId: null });
      showToast(`"${prototype.title}" desvinculado`, "info");
    } else if (activeConversationId) {
      void patchPrototype({ linkedConversationId: activeConversationId });
      showToast(`"${prototype.title}" vinculado al chat`, "success");
    } else {
      useCanvasStore.getState().setDialog({
        kind: "prompt",
        title: "Vincular conversación",
        message: "Pega el conversation_id de Antigravity para vincular este artefacto:",
        placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
        confirmLabel: "Vincular",
        onSubmit: (manual) => {
          if (manual.trim()) {
            useCanvasStore.getState().setActiveConversationId(manual.trim());
            void patchPrototype({ linkedConversationId: manual.trim() });
            showToast("Artefacto vinculado", "success");
          }
        }
      });
    }
  };

  const handleViewport = (preset: Exclude<ViewportPreset, "custom">) => {
    close();
    const dims = VIEWPORT_DIMENSIONS[preset];
    void patchPrototype({ viewport: preset, width: dims.width, height: dims.height });
  };

  const handleDelete = () => {
    close();
    useCanvasStore.getState().setDialog({
      kind: "confirm",
      title: "Eliminar frame",
      message: `¿Seguro que quieres eliminar "${prototype.title}"?`,
      confirmLabel: "Eliminar",
      danger: true,
      onConfirm: async () => {
        const res = await apiFetch(`api/prototypes/${prototype.id}`, { method: "DELETE" });
        if (res.ok) {
          removePrototype(prototype.id);
          showToast(`Frame "${prototype.title}" eliminado`, "info");
        } else {
          showToast("No se pudo eliminar el frame.", "error");
        }
      }
    });
  };

  const handleAssignSkill = async (skill: DesignSkillDescriptor | null) => {
    close();
    await patchPrototype({
      designSkill: skill
        ? {
            id: skill.id,
            name: skill.name,
            skillFile: skill.skillFile,
            skillDir: skill.skillDir,
            source: skill.source
          }
        : null
    });
    showToast(
      skill ? `Skill "${skill.name}" asignada a "${prototype.title}"` : "Modo Libre asignado al frame",
      "success"
    );
  };

  const handleRedesignWithSkill = async (skill: DesignSkillDescriptor | null) => {
    close();
    const convId = prototype.linkedConversationId ?? activeConversationId;
    if (!convId) {
      showToast("Vincula este frame al chat primero para rediseñarlo.", "warn");
      return;
    }
    const label = skill ? skill.name : "Libre";
    showToast(`Creando copia rediseñada con ${label}…`, "success");
    const res = await apiFetch(`api/prototypes/${prototype.id}/redesign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        skillId: skill ? skill.id : null,
        conversationId: convId,
        duplicate: true
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.prototype) {
      upsertPrototype(data.prototype as PrototypeMeta);
      requestFocusPrototype((data.prototype as PrototypeMeta).id);
    } else if (!res.ok) {
      showToast(data.reason || "No se pudo rediseñar el frame.", "warn");
    }
  };

  const handleAssignDesignSystem = async (ds: DesignSystemDescriptor | null) => {
    close();
    await patchPrototype({
      designSystem: ds
        ? {
            id: ds.id,
            name: ds.name,
            tokensFile: ds.tokensFile,
            docFile: ds.docFile,
            tokensUrl: ds.tokensUrl,
            accentPreview: ds.preview.accent
          }
        : null
    });
    showToast(
      ds
        ? `Design System "${ds.name}" asignado a "${prototype.title}"`
        : "Design System quitado del frame",
      "success"
    );
  };

  const handleApplyDesignSystem = async (ds: DesignSystemDescriptor) => {
    close();
    const convId = prototype.linkedConversationId ?? activeConversationId;
    if (!convId) {
      showToast("Vincula este frame al chat primero para aplicar un Design System.", "warn");
      return;
    }
    showToast(`Creando copia con Design System "${ds.name}"…`, "success");
    const res = await apiFetch(`api/prototypes/${prototype.id}/apply-design-system`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        designSystemId: ds.id,
        conversationId: convId,
        duplicate: true
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.prototype) {
      upsertPrototype(data.prototype as PrototypeMeta);
      requestFocusPrototype((data.prototype as PrototypeMeta).id);
    } else if (!res.ok) {
      showToast(data.reason || data.error || "No se pudo aplicar el Design System.", "warn");
    }
  };

  const handleCopyHtml = async () => {
    close();
    try {
      const res = await apiFetch(`api/prototypes/${encodeURIComponent(prototype.id)}/html`);
      if (!res.ok) throw new Error("No se pudo leer el HTML");
      const html = await res.text();
      await navigator.clipboard.writeText(html);
      showToast(`HTML de "${prototype.title}" copiado al portapapeles`, "success");
    } catch {
      showToast("No se pudo copiar el código HTML.", "warn");
    }
  };

  const handleDownloadHtml = async () => {
    close();
    try {
      const res = await apiFetch(`api/prototypes/${encodeURIComponent(prototype.id)}/html`);
      if (!res.ok) throw new Error("No se pudo leer el HTML");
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

  const visibleSkills = getVisibleDesignSkills(designSkills);

  const openRightSubmenu = (
    kind: "skill" | "design-system",
    btnEl: HTMLButtonElement | null,
    itemCount: number
  ) => {
    setActionsExpanded(false);
    if (openSubmenu === kind) {
      setOpenSubmenu(null);
      return;
    }
    const menuRect = menuRef.current?.getBoundingClientRect();
    const btnRect = btnEl?.getBoundingClientRect();
    const submenuWidth = 260;
    const estimatedHeight = Math.min(390, 128 + itemCount * 34);
    const gap = 10;
    const rightCandidate = (menuRect ? menuRect.right : left + menuWidth) + gap;
    const flipped = rightCandidate + submenuWidth > window.innerWidth - 10;
    const subLeft = flipped
      ? Math.max(10, (menuRect ? menuRect.left : left) - submenuWidth - gap)
      : rightCandidate;
    const rawTop = (btnRect ? btnRect.top : top + 120) - 10;
    const subTop = Math.max(10, Math.min(rawTop, window.innerHeight - estimatedHeight - 10));
    setSubmenuPos({ left: subLeft, top: subTop, flipped });
    setOpenSubmenu(kind);
  };

  const isLinked = Boolean(prototype.linkedConversationId);

  return (
    <AnimatePresence>
      <motion.div
        key={`node-menu-${prototype.id}`}
        ref={menuRef}
        initial={{ opacity: 0, scale: 0.92, y: -6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: -4 }}
        transition={M3_SPRING_FAST}
        style={{ left, top, width: menuWidth, transformOrigin: "top left" }}
        className="os-squircle fixed z-50 flex flex-col gap-1.5 overflow-hidden rounded-[30px] bg-[var(--cs-shell)] p-2 text-[12px] text-[var(--cs-ink)]"
      >
        <div className="flex items-center gap-2 px-3 py-1 text-[11px] font-medium text-[var(--cs-ink-2)]">
          <AppWindow className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
          <span className="truncate">{prototype.title}</span>
        </div>

        {/* Group 1: Core Navigate & Comment */}
        <div className="os-squircle flex flex-col gap-0.5 rounded-t-[22px] rounded-b-[10px] bg-[var(--cs-surface)] p-1.5">
          <button
            type="button"
            onClick={() => {
              close();
              setMode("pick");
            }}
            className={`${ITEM_CLASS} font-medium`}
          >
            <Crosshair className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
            <span>Comentar elemento</span>
          </button>

          <button
            type="button"
            onClick={() => {
              close();
              setPlayingPrototypeId(prototype.id);
            }}
            className={`${ITEM_CLASS} font-medium`}
          >
            <Play className="h-3.5 w-3.5 fill-current text-[var(--cs-primary)]" />
            <span>Probar prototipo (Play)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              close();
              requestFocusPrototype(prototype.id);
            }}
            className={ITEM_CLASS}
          >
            <Focus className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            <span>Enfocar frame</span>
          </button>
        </div>

        {/* Group 2: Design Skill & Design System (detached right-side submenus) */}
        <div className="os-squircle flex flex-col gap-0.5 rounded-[10px] bg-[var(--cs-surface)] p-1.5">
          <button
            ref={skillTriggerRef}
            type="button"
            onClick={() => openRightSubmenu("skill", skillTriggerRef.current, visibleSkills.length)}
            className={`${ITEM_CLASS} justify-between ${
              openSubmenu === "skill" ? "bg-[var(--cs-surface-high)]" : ""
            }`}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
              <span className="truncate">
                Skill: {prototype.designSkill ? prototype.designSkill.name : "Libre"}
              </span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--cs-ink-3)]" />
          </button>

          <button
            ref={dsTriggerRef}
            type="button"
            onClick={() =>
              openRightSubmenu("design-system", dsTriggerRef.current, Math.max(2, designSystems.length))
            }
            className={`${ITEM_CLASS} justify-between ${
              openSubmenu === "design-system" ? "bg-[var(--cs-surface-high)]" : ""
            }`}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              {prototype.designSystem?.accentPreview ? (
                <span
                  className="h-3 w-3 shrink-0 rounded-full border border-white/15"
                  style={{ backgroundColor: prototype.designSystem.accentPreview }}
                />
              ) : (
                <Palette className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
              )}
              <span className="truncate">
                DS: {prototype.designSystem ? prototype.designSystem.name : "Ninguno"}
              </span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--cs-ink-3)]" />
          </button>


        </div>

        {/* Group 3: Impeccable Design Audit, Critique & Transform */}
        <div className="os-squircle flex flex-col gap-0.5 rounded-[10px] bg-[var(--cs-surface)] p-1.5">
          <button
            type="button"
            onClick={() => void handleImpeccableScan()}
            className={ITEM_CLASS}
          >
            <ScanSearch className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
            <span>Escaneo Anti-Slop (1s)</span>
          </button>

          <button
            type="button"
            onClick={() => void handleImpeccableRun("audit")}
            className={ITEM_CLASS}
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
            <span>Auditar frame (/audit)</span>
          </button>

          <button
            type="button"
            onClick={() => void handleImpeccableRun("critique")}
            className={ITEM_CLASS}
          >
            <Compass className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
            <span>Criticar UX (/critique)</span>
          </button>

          <button
            type="button"
            onClick={() => setActionsExpanded(!actionsExpanded)}
            className={`${ITEM_CLASS} justify-between`}
          >
            <span className="flex items-center gap-2.5">
              <Wand2 className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
              <span>Refinar con Impeccable</span>
            </span>
            <ChevronRight
              className={`h-3.5 w-3.5 text-[var(--cs-ink-3)] transition-transform ${
                actionsExpanded ? "rotate-90" : ""
              }`}
            />
          </button>

          {actionsExpanded && (
            <div className="mt-1 grid grid-cols-3 gap-1 pt-0.5">
              {QUICK_TRANSFORM_ACTIONS.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => void handleImpeccableRun(action.id)}
                  className="os-squircle rounded-[10px] bg-[var(--cs-shell)] px-2 py-1.5 text-center text-[10.5px] font-medium text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                >
                  {action.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Group 3: Viewport Selector */}
        <div className="os-squircle flex items-center justify-between gap-2 rounded-[10px] bg-[var(--cs-surface)] px-3 py-1.5">
          <span className="text-[11px] text-[var(--cs-ink-2)]">Tamaño</span>
          <div className="flex items-center gap-0.5 rounded-full bg-[var(--cs-shell)] p-0.5">
            {(
              [
                { preset: "desktop" as const, icon: Monitor },
                { preset: "tablet" as const, icon: Tablet },
                { preset: "mobile" as const, icon: Smartphone }
              ] as const
            ).map(({ preset, icon: Icon }) => (
              <button
                key={preset}
                type="button"
                onClick={() => handleViewport(preset)}
                className={`flex h-6 w-7 items-center justify-center rounded-full ${
                  prototype.viewport === preset
                    ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                    : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                }`}
              >
                <Icon className="h-3 w-3" />
              </button>
            ))}
          </div>
        </div>

        {/* Group 4: Frame Management */}
        <div className="os-squircle flex flex-col gap-0.5 rounded-[10px] bg-[var(--cs-surface)] p-1.5">
          <button type="button" onClick={handleRename} className={ITEM_CLASS}>
            <Pencil className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            <span>Renombrar</span>
          </button>

          <button type="button" onClick={() => void handleDuplicate()} className={ITEM_CLASS}>
            <Copy className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            <span>Duplicar</span>
          </button>

          <button type="button" onClick={() => void handleCopyHtml()} className={ITEM_CLASS}>
            <Code2 className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            <span>Copiar código HTML</span>
          </button>

          <button type="button" onClick={() => void handleDownloadHtml()} className={ITEM_CLASS}>
            <Download className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            <span>Descargar .html</span>
          </button>

          <button type="button" onClick={handleToggleLink} className={ITEM_CLASS}>
            {isLinked ? (
              <Link2Off className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            ) : (
              <Link2 className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
            )}
            <span>{isLinked ? "Desvincular del chat" : "Vincular al chat"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              close();
              bumpReload(prototype.id);
            }}
            className={ITEM_CLASS}
          >
            <RefreshCw className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            <span>Recargar</span>
          </button>
        </div>

        {/* Group 5: Delete */}
        <div className="os-squircle rounded-t-[10px] rounded-b-[22px] bg-[var(--cs-surface)] p-1.5">
          <button
            type="button"
            onClick={handleDelete}
            className="os-squircle flex w-full items-center gap-2.5 rounded-[14px] px-2.5 py-1.5 text-left font-medium text-[var(--cs-coral)] hover:bg-[var(--cs-coral)]/16"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Eliminar frame</span>
          </button>
        </div>
      </motion.div>

      {openSubmenu === "skill" && (
        <motion.div
          key={`skill-submenu-${prototype.id}`}
          ref={skillSubmenuRef}
          style={{
            left: submenuPos.left,
            top: submenuPos.top,
            transformOrigin: submenuPos.flipped ? "top right" : "top left"
          }}
          initial={{ opacity: 0, scale: 0.94, x: submenuPos.flipped ? 6 : -6 }}
          animate={{ opacity: 1, scale: 1, x: 0 }}
          exit={{ opacity: 0, scale: 0.94, x: submenuPos.flipped ? 4 : -4 }}
          transition={M3_SPRING_FAST}
          className="os-squircle fixed z-[60] w-[260px] overflow-hidden rounded-[26px] bg-[var(--cs-shell)] p-2 text-[12px] text-[var(--cs-ink)]"
        >
          <div className="px-2.5 pb-1.5 pt-1">
            <div className="text-[11px] font-medium text-[var(--cs-ink-2)]">Skill de diseño</div>
          </div>

          <div className="os-squircle flex max-h-[320px] flex-col gap-0.5 overflow-y-auto rounded-[18px] bg-[var(--cs-surface)] p-1.5">
            {visibleSkills.map((skill) => {
              const isCurrent = prototype.designSkill?.id === skill.id;
              return (
                <div
                  key={skill.id}
                  className={`os-squircle group flex items-center justify-between gap-2 rounded-[12px] px-2.5 py-1.5 transition ${
                    isCurrent
                      ? "bg-[var(--cs-surface-high)] text-[var(--cs-primary)]"
                      : "text-[var(--cs-ink)] hover:bg-[var(--cs-surface-high)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleAssignSkill(skill)}
                    className="min-w-0 flex-1 truncate text-left text-[12px] font-medium"
                  >
                    {skill.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRedesignWithSkill(skill)}
                    className="shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--cs-ink-3)] transition hover:bg-[var(--cs-primary)] hover:text-[var(--cs-on-primary)] group-hover:text-[var(--cs-primary)]"
                  >
                    Rediseñar
                  </button>
                </div>
              );
            })}

            <div className="my-1 h-px bg-[var(--cs-outline)]/40" />

            <button
              type="button"
              onClick={() => void handleAssignSkill(null)}
              className={`os-squircle rounded-[12px] px-2.5 py-1.5 text-left text-[11.5px] font-medium transition ${
                !prototype.designSkill
                  ? "bg-[var(--cs-surface-high)] text-[var(--cs-primary)]"
                  : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
              }`}
            >
              Usar modo Libre (sin skill)
            </button>

            <button
              type="button"
              onClick={() => {
                const protoId = prototype.id;
                close();
                setSkillModal({
                  mode: "create",
                  origin: "frame",
                  sourcePrototypeId: protoId
                });
              }}
              className="os-squircle flex items-center gap-1.5 rounded-[12px] px-2.5 py-1.5 text-left text-[11.5px] font-medium text-[var(--cs-primary)] transition hover:bg-[var(--cs-surface-high)]"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>Crear Skill desde este frame</span>
            </button>
          </div>
        </motion.div>
      )}

      {openSubmenu === "design-system" && (
        <motion.div
          key={`ds-submenu-${prototype.id}`}
          ref={skillSubmenuRef}
          style={{
            left: submenuPos.left,
            top: submenuPos.top,
            transformOrigin: submenuPos.flipped ? "top right" : "top left"
          }}
          initial={{ opacity: 0, scale: 0.94, x: submenuPos.flipped ? 6 : -6 }}
          animate={{ opacity: 1, scale: 1, x: 0 }}
          exit={{ opacity: 0, scale: 0.94, x: submenuPos.flipped ? 4 : -4 }}
          transition={M3_SPRING_FAST}
          className="os-squircle fixed z-[60] w-[260px] overflow-hidden rounded-[26px] bg-[var(--cs-shell)] p-2 text-[12px] text-[var(--cs-ink)]"
        >
          <div className="px-2.5 pb-1.5 pt-1">
            <div className="text-[11px] font-medium text-[var(--cs-ink-2)]">Design System</div>
          </div>

          <div className="os-squircle flex max-h-[320px] flex-col gap-0.5 overflow-y-auto rounded-[18px] bg-[var(--cs-surface)] p-1.5">
            {designSystems.length === 0 ? (
              <div className="px-2.5 py-2 text-[11px] text-[var(--cs-ink-3)]">
                Aún no tienes Design Systems en este proyecto.
              </div>
            ) : (
              designSystems.map((ds) => {
                const isCurrent = prototype.designSystem?.id === ds.id;
                return (
                  <div
                    key={ds.id}
                    className={`os-squircle group flex items-center justify-between gap-2 rounded-[12px] px-2.5 py-1.5 transition ${
                      isCurrent
                        ? "bg-[var(--cs-surface-high)] text-[var(--cs-primary)]"
                        : "text-[var(--cs-ink)] hover:bg-[var(--cs-surface-high)]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleAssignDesignSystem(ds)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <span className="flex shrink-0 items-center gap-0.5">
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-white/15"
                          style={{ backgroundColor: ds.preview.bg }}
                        />
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-white/15"
                          style={{ backgroundColor: ds.preview.accent }}
                        />
                      </span>
                      <span className="truncate text-[12px] font-medium">{ds.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleApplyDesignSystem(ds)}
                      className="shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--cs-ink-3)] transition hover:bg-[var(--cs-primary)] hover:text-[var(--cs-on-primary)] group-hover:text-[var(--cs-primary)]"
                    >
                      Aplicar
                    </button>
                  </div>
                );
              })
            )}

            <div className="my-1 h-px bg-[var(--cs-outline)]/40" />

            {prototype.designSystem && (
              <button
                type="button"
                onClick={() => void handleAssignDesignSystem(null)}
                className="os-squircle rounded-[12px] px-2.5 py-1.5 text-left text-[11.5px] font-medium text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
              >
                Quitar Design System
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const protoId = prototype.id;
                close();
                setDesignSystemModal({
                  mode: "create",
                  origin: "frame",
                  sourcePrototypeId: protoId
                });
              }}
              className="os-squircle flex items-center gap-1.5 rounded-[12px] px-2.5 py-1.5 text-left text-[11.5px] font-medium text-[var(--cs-primary)] transition hover:bg-[var(--cs-surface-high)]"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>Extraer Design System de este frame</span>
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
