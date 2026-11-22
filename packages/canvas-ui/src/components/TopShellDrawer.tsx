import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AppWindow,
  ArrowUp,
  ChevronDown,
  Compass,
  Crosshair,
  Download,
  Focus,
  Link2,
  Link2Off,
  Loader2,
  MessageSquare,
  MousePointerClick,
  Palette,
  Pencil,
  Pin,
  Play,
  Plus,
  RefreshCw,
  ScanSearch,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Wand2,
  X
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type {
  CanvasComment,
  DesignSystemsResponse,
  DesignWorkflowId,
  ImpeccableCommand,
  PrototypeMeta,
  SkillsResponse,
  WorkflowsResponse
} from "@riquex/shared";
import { useCanvasStore, type TopDrawerTab } from "../store/canvasStore";
import { apiFetch, apiUrl } from "../lib/api";
import { ACCENT_PRESETS, accentToPreviewHex, hexToAccent } from "../lib/color";
import { M3_SPRING_FAST } from "../lib/motion";
import {
  confirmDeleteCustomSkill,
  confirmDeleteDesignSystem
} from "../lib/resourceActions";
import { ConcaveCorner } from "./ConcaveCorner";
import { Tooltip } from "./Tooltip";

interface TopShellDrawerProps {
  onNewPrototype: () => void;
}

const TABS: Array<{ id: TopDrawerTab; label: string; icon: typeof MessageSquare }> = [
  { id: "comments", label: "Comentarios", icon: MessageSquare },
  { id: "canvas", label: "Ajustes", icon: SlidersHorizontal }
];

const COLLAPSED_HEIGHT = 36;
const EXPANDED_WIDTH = 480;

function StatusChip({ status }: { status: CanvasComment["status"] }) {
  const map: Record<CanvasComment["status"], { cls: string; label: string }> = {
    in_progress: {
      cls: "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]",
      label: "Editando"
    },
    queued: {
      cls: "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]",
      label: "En cola"
    },
    resolved: { cls: "bg-[var(--cs-surface-high)] text-[var(--cs-ink-2)]", label: "Resuelto" },
    unlinked: { cls: "bg-[var(--cs-shell)] text-[var(--cs-ink-3)]", label: "Sin vínculo" },
    error: { cls: "bg-[var(--cs-coral)]/18 text-[var(--cs-coral)]", label: "Error" },
    needs_clarification: {
      cls: "bg-[var(--cs-amber)]/18 text-[var(--cs-amber)]",
      label: "Aclarar"
    },
    pending: { cls: "bg-[var(--cs-surface-high)] text-[var(--cs-primary)]", label: "Pendiente" }
  };
  const item = map[status] || map.pending;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-medium ${item.cls}`}
    >
      {item.label}
    </span>
  );
}

export function TopShellDrawer({ onNewPrototype }: TopShellDrawerProps) {
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [installingCatalogId, setInstallingCatalogId] = useState<string | null>(null);
  const [refreshingSkills, setRefreshingSkills] = useState(false);
  const collapsedMeasureRef = useRef<HTMLDivElement>(null);
  const expandedMeasureRef = useRef<HTMLDivElement>(null);
  const [collapsedWidth, setCollapsedWidth] = useState(176);
  const [expandedHeight, setExpandedHeight] = useState(260);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const {
    topDrawerTab,
    mode,
    autoRun,
    accentHue,
    accentIntensity,
    showPins,
    prototypes,
    comments,
    agents,
    selectedCommentId,
    activeConversationId,
    impeccableScans,
    scanningPrototypeId,
    designSkills,
    skillCatalog,
    defaultSkillId,
    pinnedSkillIds,
    hiddenSkillIds,
    workflows,
    defaultWorkflowId,
    useMobbinPatterns,
    designSystems,
    activeDesignSystemId,
    toast,
    setTopDrawerTab,
    setMode,
    setAutoRun,
    setAccent,
    setShowPins,
    setActiveConversationId,
    setSelectedCommentId,
    clearImpeccableScan,
    setSkillsState,
    setActiveSkillId,
    setWorkflowsState,
    setActiveWorkflowId,
    setUseMobbinPatterns,
    setDesignSystemsState,
    setSkillModal,
    setDesignSystemModal,
    upsertPrototype,
    removePrototype,
    upsertComment,
    removeComment,
    requestFocusPrototype,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      topDrawerTab: s.topDrawerTab,
      mode: s.mode,
      autoRun: s.autoRun,
      accentHue: s.accentHue,
      accentIntensity: s.accentIntensity,
      showPins: s.showPins,
      prototypes: s.prototypes,
      comments: s.comments,
      agents: s.agents,
      selectedCommentId: s.selectedCommentId,
      activeConversationId: s.activeConversationId,
      impeccableScans: s.impeccableScans,
      scanningPrototypeId: s.scanningPrototypeId,
      designSkills: s.designSkills,
      skillCatalog: s.skillCatalog,
      defaultSkillId: s.defaultSkillId,
      pinnedSkillIds: s.pinnedSkillIds,
      hiddenSkillIds: s.hiddenSkillIds,
      workflows: s.workflows,
      defaultWorkflowId: s.defaultWorkflowId,
      useMobbinPatterns: s.useMobbinPatterns,
      designSystems: s.designSystems,
      activeDesignSystemId: s.activeDesignSystemId,
      toast: s.toast,
      setTopDrawerTab: s.setTopDrawerTab,
      setMode: s.setMode,
      setAutoRun: s.setAutoRun,
      setAccent: s.setAccent,
      setShowPins: s.setShowPins,
      setActiveConversationId: s.setActiveConversationId,
      setSelectedCommentId: s.setSelectedCommentId,
      clearImpeccableScan: s.clearImpeccableScan,
      setSkillsState: s.setSkillsState,
      setActiveSkillId: s.setActiveSkillId,
      setWorkflowsState: s.setWorkflowsState,
      setActiveWorkflowId: s.setActiveWorkflowId,
      setUseMobbinPatterns: s.setUseMobbinPatterns,
      setDesignSystemsState: s.setDesignSystemsState,
      setSkillModal: s.setSkillModal,
      setDesignSystemModal: s.setDesignSystemModal,
      upsertPrototype: s.upsertPrototype,
      removePrototype: s.removePrototype,
      upsertComment: s.upsertComment,
      removeComment: s.removeComment,
      requestFocusPrototype: s.requestFocusPrototype,
      showToast: s.showToast
    }))
  );

  const isOpen = topDrawerTab !== null;
  const workingCount = comments.filter(
    (c) => c.status === "in_progress" || c.status === "queued"
  ).length;
  const openCommentsCount = comments.filter((c) => c.status !== "resolved").length;
  const pendingLinked = comments.filter(
    (c) => c.status === "pending" && Boolean(c.linkedConversationId)
  );
  const scanList = Object.values(impeccableScans);

  const activeAgents = agents.filter((a) => a.status !== "done" && a.status !== "idle");

  const collapsedLabel = toast
    ? toast.message
    : activeAgents.length > 1
      ? `${activeAgents.length} agentes activos`
      : activeAgents.length === 1
        ? activeAgents[0].activity || `${activeAgents[0].name} activo`
        : workingCount > 0 || scanningPrototypeId
          ? "Analizando con Impeccable…"
          : mode === "pick"
            ? "Señala un elemento"
            : mode === "free-pin"
              ? "Haz clic para dejar pin"
              : mode === "interact"
                ? "Interactuando"
                : openCommentsCount > 0
                  ? "Comentarios"
                  : "Riquex Canvas";

  useLayoutEffect(() => {
    const el = collapsedMeasureRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.ceil(el.getBoundingClientRect().width);
      if (w > 80) setCollapsedWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [
    collapsedLabel,
    mode,
    openCommentsCount,
    workingCount,
    toast,
    scanningPrototypeId,
    activeAgents.length
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const el = expandedMeasureRef.current;
    if (!el) return;
    const measure = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > COLLAPSED_HEIGHT) setExpandedHeight(h);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [
    isOpen,
    topDrawerTab,
    comments.length,
    prototypes.length,
    scanList.length,
    designSkills.length
  ]);

  const reloadSkills = async () => {
    setRefreshingSkills(true);
    try {
      const res = await apiFetch("api/skills");
      if (res.ok) {
        const data = (await res.json()) as SkillsResponse;
        setSkillsState(data);
        showToast(`${data.skills.length} skills detectadas en disco`, "info");
      }
    } finally {
      setRefreshingSkills(false);
    }
  };

  const patchSkillsConfig = async (patch: {
    defaultSkillId?: string | null;
    pinnedSkillIds?: string[];
    hiddenSkillIds?: string[];
  }) => {
    const res = await apiFetch("api/skills/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch)
    });
    if (res.ok) {
      const data = (await res.json()) as SkillsResponse;
      setSkillsState(data);
      if (patch.defaultSkillId !== undefined) {
        setActiveSkillId(patch.defaultSkillId);
      }
    }
  };

  const installCatalogSkill = async (catalogId: string, name: string) => {
    if (installingCatalogId) return;
    setInstallingCatalogId(catalogId);
    showToast(`Instalando ${name}…`, "info");
    try {
      const res = await apiFetch("api/skills/install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ catalogId })
      });
      const data = await res.json().catch(() => ({}));
      if (data.state) {
        setSkillsState(data.state as SkillsResponse);
      }
      if (res.ok && data.ok) {
        showToast(`${name} instalada y lista en el selector`, "success");
      } else {
        showToast(data.message || `No se pudo instalar ${name}`, "warn");
      }
    } finally {
      setInstallingCatalogId(null);
    }
  };

  const setActiveDesignSystem = async (activeSystemId: string | null) => {
    const res = await apiFetch("api/design-systems/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activeSystemId })
    });
    if (res.ok) {
      setDesignSystemsState((await res.json()) as DesignSystemsResponse);
    }
  };

  const designOnlySkills = designSkills;

  const patchPrototype = async (id: string, patch: Partial<PrototypeMeta>) => {
    const res = await apiFetch(`api/prototypes/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch)
    });
    if (res.ok) upsertPrototype((await res.json()) as PrototypeMeta);
  };

  const deletePrototype = (proto: PrototypeMeta) => {
    useCanvasStore.getState().setDialog({
      kind: "confirm",
      title: "Eliminar frame",
      message: `¿Seguro que quieres eliminar "${proto.title}"?`,
      confirmLabel: "Eliminar",
      danger: true,
      onConfirm: async () => {
        const res = await apiFetch(`api/prototypes/${proto.id}`, { method: "DELETE" });
        if (res.ok) {
          removePrototype(proto.id);
          showToast(`Frame "${proto.title}" eliminado`, "info");
        }
      }
    });
  };

  const runImpeccableFromDrawer = async (
    prototypeId: string,
    command: ImpeccableCommand
  ) => {
    const proto = prototypes.find((p) => p.id === prototypeId);
    if (!proto?.linkedConversationId) {
      showToast("Vincula este frame al chat primero.", "warn");
      return;
    }
    const scan = impeccableScans[prototypeId];
    showToast(`Impeccable /${command} enviado a Antigravity`, "success");
    await apiFetch("api/impeccable/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        command,
        prototypeId,
        conversationId: proto.linkedConversationId,
        findings: scan?.findings
      })
    });
  };

  const dispatchSingle = async (id: string) => {
    const res = await apiFetch(`api/comments/${id}/dispatch`, { method: "POST" });
    const data = await res.json();
    if (res.ok && data.dispatched) showToast("Enviado a Antigravity", "success");
    else showToast(data.reason || "Vincula el frame primero.", "warn");
  };

  const dispatchBatch = async () => {
    const ids = pendingLinked.map((c) => c.id);
    if (!ids.length) return;
    await apiFetch("api/comments/dispatch-batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids })
    });
    showToast(`${ids.length} comentarios enviados`, "success");
  };

  const sendReply = async (comment: CanvasComment) => {
    const text = (replyDrafts[comment.id] || "").trim();
    if (!text) return;
    const res = await apiFetch(`api/comments/${comment.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reply: { author: "user", body: text },
        autoDispatch: autoRun
      })
    });
    if (res.ok) {
      upsertComment((await res.json()) as CanvasComment);
      setReplyDrafts((prev) => ({ ...prev, [comment.id]: "" }));
    }
  };

  const toggleResolve = async (comment: CanvasComment) => {
    const nextStatus = comment.status === "resolved" ? "pending" : "resolved";
    const res = await apiFetch(`api/comments/${comment.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus })
    });
    if (res.ok) upsertComment((await res.json()) as CanvasComment);
  };

  const deleteComment = async (id: string) => {
    const res = await apiFetch(`api/comments/${id}`, { method: "DELETE" });
    if (res.ok) removeComment(id);
  };

  const configureChatId = () => {
    useCanvasStore.getState().setDialog({
      kind: "prompt",
      title: "ID de conversación",
      message: "Déjalo vacío para desvincular.",
      defaultValue: activeConversationId ?? "",
      placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
      confirmLabel: "Guardar",
      onSubmit: (next) => {
        setActiveConversationId(next.trim() || null);
        showToast(next.trim() ? "Sesión actualizada" : "Sesión limpiada", "info");
      }
    });
  };

  const sortedComments = [...comments].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const currentHex = accentToPreviewHex(accentHue, accentIntensity);

  const renderNotchIcon = () => {
    if (activeAgents.length > 0 || workingCount > 0 || scanningPrototypeId) {
      return <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--cs-primary)]" />;
    }
    if (mode === "pick") {
      return <Crosshair className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />;
    }
    if (mode === "free-pin") {
      return <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />;
    }
    if (mode === "interact") {
      return <MousePointerClick className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />;
    }
    return <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />;
  };

  const renderNotchContents = () => (
    <>
      {renderNotchIcon()}
      <span className="max-w-[240px] truncate">{collapsedLabel}</span>
      {!toast && activeAgents.length > 0 && (
        <span className="flex items-center -space-x-1">
          {activeAgents.slice(0, 4).map((ag) => (
            <span
              key={ag.agentId}
              role="button"
              tabIndex={0}
              title={`${ag.name}${ag.role ? ` · ${ag.role}` : ""}${ag.activity ? ` — ${ag.activity}` : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                if (ag.prototypeId) requestFocusPrototype(ag.prototypeId);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  if (ag.prototypeId) requestFocusPrototype(ag.prototypeId);
                }
              }}
              style={{
                backgroundColor: `oklch(0.84 0.135 ${((Math.round(ag.colorHue) % 360) + 360) % 360})`
              }}
              className="inline-block h-2.5 w-2.5 cursor-pointer rounded-full ring-2 ring-[var(--cs-shell)] transition-transform hover:scale-125"
            />
          ))}
        </span>
      )}
      {!toast && mode === "move" && activeAgents.length === 0 && workingCount === 0 && openCommentsCount > 0 && (
        <span className="rounded-full bg-[var(--cs-secondary-container)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold leading-none text-[var(--cs-on-secondary)]">
          {openCommentsCount}
        </span>
      )}
      {mode !== "move" ? (
        <span
          onClick={(e) => {
            e.stopPropagation();
            setMode("move");
          }}
          className="rounded-full bg-[var(--cs-surface-high)] px-2 py-0.5 font-mono text-[9.5px] text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
        >
          ESC
        </span>
      ) : (
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--cs-ink-3)]" />
      )}
    </>
  );

  const shellTransition = isOpen
    ? {
        height: { type: "spring" as const, stiffness: 330, damping: 27, mass: 0.9 },
        width: { type: "spring" as const, stiffness: 360, damping: 29, mass: 0.88 },
        borderBottomLeftRadius: { type: "spring" as const, stiffness: 360, damping: 30 },
        borderBottomRightRadius: { type: "spring" as const, stiffness: 360, damping: 30 }
      }
    : {
        height: { type: "spring" as const, stiffness: 420, damping: 33, mass: 0.82 },
        width: { type: "spring" as const, stiffness: 330, damping: 30, mass: 0.9, delay: 0.045 },
        borderBottomLeftRadius: { type: "spring" as const, stiffness: 380, damping: 32 },
        borderBottomRightRadius: { type: "spring" as const, stiffness: 380, damping: 32 }
      };

  const targetWidth = Math.min(EXPANDED_WIDTH, Math.max(280, viewportWidth - 108));

  return (
    <div className="pointer-events-none absolute left-0 right-0 top-0 z-30 flex justify-center">
      {/* Hidden intrinsic width measurer for the collapsed pill */}
      <div
        ref={collapsedMeasureRef}
        aria-hidden="true"
        className="pointer-events-none invisible fixed -top-40 left-0 flex h-[36px] items-center gap-2 whitespace-nowrap px-4 text-[11.5px] font-medium"
      >
        {renderNotchContents()}
      </div>

      {/* Single Unified Liquid-Morphing Caelestia Top Shell */}
      <div className="pointer-events-none relative">
        <motion.div
          initial={false}
          animate={{
            width: isOpen ? targetWidth : collapsedWidth,
            height: isOpen ? expandedHeight : COLLAPSED_HEIGHT,
            borderBottomLeftRadius: isOpen ? 28 : 18,
            borderBottomRightRadius: isOpen ? 28 : 18
          }}
          transition={shellTransition}
          style={{
            maxWidth: "calc(100vw - 108px)"
          }}
          className="os-squircle pointer-events-auto relative bg-[var(--cs-shell)]"
        >
          <ConcaveCorner
            position="top-left"
            size={16}
            className="absolute -left-[16px] -top-[1px]"
          />
          <ConcaveCorner
            position="top-right"
            size={16}
            className="absolute -right-[16px] -top-[1px]"
          />

          <div className="os-squircle relative h-full w-full overflow-hidden rounded-[inherit]">
            {/* Collapsed Pill Layer */}
            <AnimatePresence initial={false}>
              {!isOpen && (
                <motion.button
                  key="top-pill-content"
                  type="button"
                  onClick={() => setTopDrawerTab("comments")}
                  initial={{ opacity: 0, y: -3 }}
                  animate={{
                    opacity: 1,
                    y: 0,
                    transition: { duration: 0.16, delay: 0.13, ease: [0.2, 0, 0, 1] }
                  }}
                  exit={{
                    opacity: 0,
                    y: -3,
                    transition: { duration: 0.08, ease: "easeOut" }
                  }}
                  style={{ width: collapsedWidth, x: "-50%" }}
                  className="absolute left-1/2 top-0 flex h-[36px] items-center justify-center gap-2 whitespace-nowrap px-4 text-[11.5px] font-medium text-[var(--cs-ink)] transition-colors hover:text-[var(--cs-primary-strong)]"
                >
                  {renderNotchContents()}
                </motion.button>
              )}
            </AnimatePresence>

            {/* Expanded Drawer Layer */}
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  key="top-drawer-content"
                  initial={{ opacity: 0, y: -10 }}
                  animate={{
                    opacity: 1,
                    y: 0,
                    transition: { duration: 0.2, delay: 0.06, ease: [0.2, 0, 0, 1] }
                  }}
                  exit={{
                    opacity: 0,
                    y: -10,
                    transition: { duration: 0.09, ease: "easeOut" }
                  }}
                  style={{ width: targetWidth, x: "-50%" }}
                  className="absolute bottom-0 left-1/2"
                >
                  <div ref={expandedMeasureRef}>
                    {/* Minimal 2-Tab Caelestia Strip */}
                    <div className="relative flex items-center justify-between border-b border-[var(--cs-outline)] px-3 pt-1.5">
                      <div className="grid flex-1 grid-cols-2 gap-1">
                        {TABS.map(({ id, label, icon: Icon }) => {
                          const active = topDrawerTab === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setTopDrawerTab(id)}
                              className={`relative flex flex-col items-center gap-1 rounded-t-[14px] py-2 text-[11px] font-medium transition-colors ${
                                active
                                  ? "bg-[var(--cs-surface)]/80 text-[var(--cs-ink)]"
                                  : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                              }`}
                            >
                              <Icon className="h-4 w-4" />
                              <span>
                                {label}
                                {id === "comments" && openCommentsCount > 0
                                  ? ` (${openCommentsCount})`
                                  : ""}
                              </span>
                              {active && (
                                <motion.span
                                  layoutId="cs-top-tab-underline"
                                  transition={M3_SPRING_FAST}
                                  className="absolute bottom-0 h-[2.5px] w-10 rounded-full bg-[var(--cs-primary)]"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <Tooltip label="Cerrar panel" shortcut="ESC" placement="bottom">
                        <button
                          type="button"
                          onClick={() => setTopDrawerTab(null)}
                          className="ml-2 flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </Tooltip>
                    </div>

                    {/* Drawer Content Body */}
                    <div className="max-h-[410px] overflow-y-auto p-4">
                      <AnimatePresence mode="wait">
                        {topDrawerTab === "comments" && (
                          <motion.div
                            key="tab-comments"
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            transition={M3_SPRING_FAST}
                            className="space-y-2.5"
                          >
                            {/* Deterministic Impeccable Scan Cards (`detect.mjs`) */}
                            {scanList.map((scan) => (
                              <div
                                key={`scan-${scan.prototypeId}`}
                                className="os-squircle rounded-[20px] bg-[var(--cs-surface)] p-3.5"
                              >
                                <div className="mb-2 flex items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <ScanSearch className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                                    <span className="truncate text-[11.5px] font-semibold text-[var(--cs-ink)]">
                                      Impeccable · {scan.prototypeTitle}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    {scan.trendScores.length > 0 && (
                                      <span className="rounded-full bg-[var(--cs-shell)] px-2 py-0.5 font-mono text-[9.5px] text-[var(--cs-primary)]">
                                        {scan.trendScores.join(" → ")}/40
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => clearImpeccableScan(scan.prototypeId)}
                                      className="rounded-full p-1 text-[var(--cs-ink-3)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </div>
                                </div>

                                {scan.findings.length === 0 ? (
                                  <p className="text-[11.5px] text-[var(--cs-ink-2)]">
                                    0 anti-patrones estáticos detectados por{" "}
                                    <code className="font-mono text-[10.5px]">detect.mjs</code>.
                                  </p>
                                ) : (
                                  <div className="space-y-1.5">
                                    {scan.findings.map((f, i) => (
                                      <div
                                        key={`${f.antipattern}-${i}`}
                                        className="os-squircle rounded-[12px] bg-[var(--cs-shell)]/70 px-3 py-2 text-[11px]"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="font-medium text-[var(--cs-ink)]">
                                            {f.name}
                                          </span>
                                          <span className="font-mono text-[9.5px] text-[var(--cs-primary)]">
                                            {f.line ? `Línea ${f.line}` : f.antipattern}
                                          </span>
                                        </div>
                                        <p className="mt-0.5 leading-snug text-[var(--cs-ink-2)]">
                                          {f.description}
                                        </p>
                                      </div>
                                    ))}
                                  </div>
                                )}

                                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                  {scan.findings.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void runImpeccableFromDrawer(scan.prototypeId, "fix-slop")
                                      }
                                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-3 py-1 text-[10.5px] font-medium text-[var(--cs-on-primary)]"
                                    >
                                      <Wand2 className="h-3 w-3" />
                                      Corregir hallazgos ({scan.findings.length})
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void runImpeccableFromDrawer(scan.prototypeId, "audit")
                                    }
                                    className="inline-flex items-center gap-1 rounded-full bg-[var(--cs-surface-high)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                                  >
                                    <ShieldCheck className="h-3 w-3" /> /audit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void runImpeccableFromDrawer(scan.prototypeId, "critique")
                                    }
                                    className="inline-flex items-center gap-1 rounded-full bg-[var(--cs-surface-high)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                                  >
                                    <Compass className="h-3 w-3" /> /critique
                                  </button>
                                </div>
                              </div>
                            ))}

                            {pendingLinked.length > 0 && (
                              <button
                                type="button"
                                onClick={dispatchBatch}
                                className="flex w-full items-center justify-center gap-1.5 rounded-full bg-[var(--cs-primary)] py-2 text-[12px] font-medium text-[var(--cs-on-primary)] transition hover:brightness-105"
                              >
                                <Play className="h-3.5 w-3.5 fill-current" />
                                Ejecutar {pendingLinked.length} pendientes
                              </button>
                            )}

                            {sortedComments.length === 0 && scanList.length === 0 && (
                              <div className="os-squircle rounded-[18px] bg-[var(--cs-surface)] p-6 text-center text-[12px] text-[var(--cs-ink-2)]">
                                Sin comentarios todavía. Pulsa <strong>C</strong> para señalar un
                                elemento o haz clic derecho en un frame para usar{" "}
                                <strong>Impeccable</strong>.
                              </div>
                            )}

                            <div className="flex flex-col gap-1.5">
                              {sortedComments.map((comment, idx) => {
                                const proto = prototypes.find((p) => p.id === comment.prototypeId);
                                const isSelected = selectedCommentId === comment.id;
                                const isFirst = idx === 0;
                                const isLast = idx === sortedComments.length - 1;
                                const cornerClass =
                                  isFirst && isLast
                                    ? "rounded-[20px]"
                                    : isFirst
                                      ? "rounded-t-[20px] rounded-b-[8px]"
                                      : isLast
                                        ? "rounded-t-[8px] rounded-b-[20px]"
                                        : "rounded-[8px]";

                                return (
                                  <div
                                    key={comment.id}
                                    onClick={() => {
                                      setSelectedCommentId(comment.id);
                                      if (comment.prototypeId) {
                                        requestFocusPrototype(comment.prototypeId);
                                      }
                                    }}
                                    className={`os-squircle cursor-pointer p-3 transition ${cornerClass} ${
                                      isSelected
                                        ? "bg-[var(--cs-surface-highest)]"
                                        : "bg-[var(--cs-surface)] hover:bg-[var(--cs-surface-high)]"
                                    }`}
                                  >
                                    <div className="mb-1.5 flex items-center justify-between gap-2">
                                      <span className="truncate text-[11.5px] font-medium text-[var(--cs-ink)]">
                                        {proto ? proto.title : "Canvas libre"}
                                      </span>
                                      <StatusChip status={comment.status} />
                                    </div>

                                    {comment.dom && (
                                      <div className="mb-2 inline-flex max-w-full items-center gap-1.5 rounded-full bg-[var(--cs-shell)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--cs-primary)]">
                                        <span className="truncate">{comment.dom.selector}</span>
                                      </div>
                                    )}

                                    {comment.captureUrl && (
                                      <img
                                        src={apiUrl(comment.captureUrl)}
                                        alt="Captura SnapDOM"
                                        className="os-squircle mb-2 max-h-16 rounded-[10px] bg-[var(--cs-shell)] object-contain p-1"
                                      />
                                    )}

                                    <p className="text-[12px] leading-relaxed text-[var(--cs-ink)]">
                                      {comment.body}
                                    </p>

                                    {comment.replies.length > 0 && (
                                      <div className="mt-2 space-y-1 border-t border-[var(--cs-outline)] pt-2">
                                        {comment.replies.map((r) => (
                                          <div
                                            key={r.id}
                                            className="rounded-[10px] bg-[var(--cs-shell)]/70 px-2.5 py-1.5 text-[11px] text-[var(--cs-ink-2)]"
                                          >
                                            <span className="mr-1.5 font-mono text-[9.5px] uppercase text-[var(--cs-primary)]">
                                              {r.author === "antigravity" ? "AGY" : "TÚ"}
                                            </span>
                                            {r.body}
                                          </div>
                                        ))}
                                      </div>
                                    )}

                                    <div
                                      className="mt-2.5 flex items-center justify-between gap-2"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <div className="flex items-center gap-1.5">
                                        {comment.status !== "in_progress" &&
                                          comment.status !== "queued" && (
                                            <button
                                              type="button"
                                              onClick={() => void dispatchSingle(comment.id)}
                                              className="inline-flex items-center gap-1 rounded-full bg-[var(--cs-primary)] px-2.5 py-1 text-[10px] font-medium text-[var(--cs-on-primary)]"
                                            >
                                              <Play className="h-2.5 w-2.5 fill-current" /> Ejecutar
                                            </button>
                                          )}
                                        <button
                                          type="button"
                                          onClick={() => void toggleResolve(comment)}
                                          className="rounded-full bg-[var(--cs-surface-high)] px-2.5 py-1 text-[10px] font-medium text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                                        >
                                          {comment.status === "resolved" ? "Reabrir" : "Resolver"}
                                        </button>
                                      </div>

                                      <Tooltip label="Eliminar comentario" placement="left">
                                        <button
                                          type="button"
                                          onClick={() => void deleteComment(comment.id)}
                                          className="rounded-full p-1 text-[var(--cs-ink-3)] hover:bg-[var(--cs-coral)]/15 hover:text-[var(--cs-coral)]"
                                        >
                                          <Trash2 className="h-3 w-3" />
                                        </button>
                                      </Tooltip>
                                    </div>

                                    <div
                                      className="mt-2 flex items-center gap-1.5"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <input
                                        type="text"
                                        value={replyDrafts[comment.id] || ""}
                                        onChange={(e) =>
                                          setReplyDrafts((prev) => ({
                                            ...prev,
                                            [comment.id]: e.target.value
                                          }))
                                        }
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") void sendReply(comment);
                                        }}
                                        placeholder="Responder en este hilo…"
                                        className="flex-1 rounded-full bg-[var(--cs-shell)] px-3 py-1 text-[11px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => void sendReply(comment)}
                                        className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)] hover:bg-[var(--cs-primary)] hover:text-[var(--cs-on-primary)]"
                                      >
                                        <ArrowUp className="h-3 w-3" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </motion.div>
                        )}

                        {topDrawerTab === "canvas" && (
                          <motion.div
                            key="tab-canvas"
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            transition={M3_SPRING_FAST}
                            className="space-y-3"
                          >
                            {/* Custom Dynamic Color Engine */}
                            <div className="os-squircle rounded-[20px] bg-[var(--cs-surface)] p-3.5">
                              <div className="mb-3 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <Palette className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
                                  <span className="text-[12px] font-medium text-[var(--cs-ink)]">
                                    Color de la interfaz
                                  </span>
                                </div>

                                <Tooltip label="Elegir color personalizado" placement="left">
                                  <label className="relative flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--cs-surface-high)] px-2.5 py-1 font-mono text-[10.5px] text-[var(--cs-ink)] transition hover:bg-[var(--cs-surface-highest)]">
                                    <span
                                      className="h-3.5 w-3.5 rounded-full border border-white/25"
                                      style={{ backgroundColor: "var(--cs-primary)" }}
                                    />
                                    <span>{currentHex.toUpperCase()}</span>
                                    <input
                                      type="color"
                                      value={currentHex}
                                      onChange={(e) => {
                                        const { hue, intensity } = hexToAccent(e.target.value);
                                        setAccent(hue, intensity);
                                      }}
                                      className="sr-only"
                                    />
                                  </label>
                                </Tooltip>
                              </div>

                              <div className="space-y-2.5">
                                <div>
                                  <div className="mb-1 flex items-center justify-between text-[10.5px] text-[var(--cs-ink-2)]">
                                    <span>Tono</span>
                                    <span className="font-mono tabular-nums">{accentHue}°</span>
                                  </div>
                                  <input
                                    type="range"
                                    min={0}
                                    max={360}
                                    value={accentHue}
                                    onChange={(e) => setAccent(Number(e.target.value))}
                                    className="cs-slider cs-hue-track w-full"
                                  />
                                </div>

                                <div>
                                  <div className="mb-1 flex items-center justify-between text-[10.5px] text-[var(--cs-ink-2)]">
                                    <span>Intensidad tonal</span>
                                    <span className="font-mono tabular-nums">
                                      {accentIntensity}%
                                    </span>
                                  </div>
                                  <input
                                    type="range"
                                    min={0}
                                    max={100}
                                    value={accentIntensity}
                                    onChange={(e) => setAccent(accentHue, Number(e.target.value))}
                                    style={{
                                      background: `linear-gradient(to right, oklch(0.32 0 ${accentHue}), oklch(0.84 0.13 ${accentHue}))`
                                    }}
                                    className="cs-slider w-full"
                                  />
                                </div>
                              </div>

                              <div className="mt-3 flex items-center justify-between gap-1.5">
                                {ACCENT_PRESETS.map((preset) => {
                                  const isActive =
                                    Math.abs(accentHue - preset.hue) <= 4 &&
                                    Math.abs(accentIntensity - preset.intensity) <= 6;
                                  return (
                                    <Tooltip key={preset.id} label={preset.label} placement="top">
                                      <button
                                        type="button"
                                        onClick={() => setAccent(preset.hue, preset.intensity)}
                                        className={`flex h-7 flex-1 items-center justify-center rounded-full px-2 transition ${
                                          isActive
                                            ? "bg-[var(--cs-secondary-container)] ring-1 ring-[var(--cs-primary)]"
                                            : "bg-[var(--cs-shell)] hover:bg-[var(--cs-surface-high)]"
                                        }`}
                                      >
                                        <span
                                          className="h-3 w-3 shrink-0 rounded-full border border-white/20"
                                          style={{ backgroundColor: preset.swatch }}
                                        />
                                      </button>
                                    </Tooltip>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Minimal Settings Stack */}
                            <div className="flex flex-col gap-1">
                              <div className="os-squircle flex items-center justify-between rounded-t-[18px] rounded-b-[6px] bg-[var(--cs-surface)] px-3.5 py-2.5">
                                <span className="text-[12px] font-medium text-[var(--cs-ink)]">
                                  Auto-Run al comentar
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setAutoRun(!autoRun)}
                                  className={`flex h-6 w-11 items-center rounded-full p-0.5 transition-colors ${
                                    autoRun
                                      ? "justify-end bg-[var(--cs-primary)]"
                                      : "justify-start bg-[var(--cs-surface-highest)]"
                                  }`}
                                >
                                  <motion.span
                                    layout
                                    transition={M3_SPRING_FAST}
                                    className={`h-5 w-5 rounded-full ${
                                      autoRun
                                        ? "bg-[var(--cs-on-primary)]"
                                        : "bg-[var(--cs-ink-2)]"
                                    }`}
                                  />
                                </button>
                              </div>

                              <div className="os-squircle flex items-center justify-between rounded-t-[6px] rounded-b-[18px] bg-[var(--cs-surface)] px-3.5 py-2.5">
                                <span className="text-[12px] font-medium text-[var(--cs-ink)]">
                                  Mostrar pines
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setShowPins(!showPins)}
                                  className={`flex h-6 w-11 items-center rounded-full p-0.5 transition-colors ${
                                    showPins
                                      ? "justify-end bg-[var(--cs-primary)]"
                                      : "justify-start bg-[var(--cs-surface-highest)]"
                                  }`}
                                >
                                  <motion.span
                                    layout
                                    transition={M3_SPRING_FAST}
                                    className={`h-5 w-5 rounded-full ${
                                      showPins
                                        ? "bg-[var(--cs-on-primary)]"
                                        : "bg-[var(--cs-ink-2)]"
                                    }`}
                                  />
                                </button>
                              </div>
                            </div>

                            {/* Design Workflows Overview & Default Selector */}
                            {workflows.length > 0 && (
                              <div className="os-squircle rounded-[20px] bg-[var(--cs-surface)] p-3">
                                <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
                                  <div className="flex items-center gap-2">
                                    <Wand2 className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
                                    <span className="text-[12px] font-medium text-[var(--cs-ink)]">
                                      Flujos de trabajo ({workflows.length})
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = !useMobbinPatterns;
                                      setUseMobbinPatterns(next);
                                      void apiFetch("api/workflows/config", {
                                        method: "PATCH",
                                        headers: { "Content-Type": "application/json" },
                                        body: JSON.stringify({ useMobbinPatterns: next })
                                      })
                                        .then((r) => (r.ok ? r.json() : null))
                                        .then((data: WorkflowsResponse | null) => {
                                          if (data) setWorkflowsState(data);
                                        });
                                    }}
                                    className={`rounded-full px-2.5 py-1 text-[10px] font-medium transition ${
                                      useMobbinPatterns
                                        ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                                        : "bg-[var(--cs-shell)] text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                                    }`}
                                  >
                                    Mobbin: {useMobbinPatterns ? "ON" : "OFF"}
                                  </button>
                                </div>

                                <div className="space-y-1">
                                  {workflows.map((wf) => {
                                    const isDefault = defaultWorkflowId === wf.id;
                                    return (
                                      <div
                                        key={wf.id}
                                        className="os-squircle flex items-center justify-between gap-2 rounded-[14px] bg-[var(--cs-shell)] px-3 py-2"
                                      >
                                        <div className="min-w-0">
                                          <div className="flex items-center gap-1.5">
                                            <span className="truncate text-[11.5px] font-medium text-[var(--cs-ink)]">
                                              {wf.name}
                                            </span>
                                            {wf.missingSkillIds.length > 0 && (
                                              <span className="rounded-full bg-[var(--cs-amber)]/20 px-1.5 py-0.5 text-[9px] font-medium text-[var(--cs-amber)]">
                                                Falta: {wf.missingSkillIds.join(", ")}
                                              </span>
                                            )}
                                          </div>
                                          <p className="mt-0.5 truncate text-[10px] text-[var(--cs-ink-3)]">
                                            {wf.recipeSummary}
                                          </p>
                                        </div>
                                        <Tooltip
                                          label={isDefault ? "Flujo por defecto" : "Usar por defecto"}
                                          placement="left"
                                        >
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const nextId: DesignWorkflowId = wf.id;
                                              setActiveWorkflowId(nextId);
                                              void apiFetch("api/workflows/config", {
                                                method: "PATCH",
                                                headers: { "Content-Type": "application/json" },
                                                body: JSON.stringify({ defaultWorkflowId: nextId })
                                              })
                                                .then((r) => (r.ok ? r.json() : null))
                                                .then((data: WorkflowsResponse | null) => {
                                                  if (data) setWorkflowsState(data);
                                                  showToast(
                                                    `Flujo "${wf.shortLabel}" por defecto`,
                                                    "success"
                                                  );
                                                });
                                            }}
                                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition ${
                                              isDefault
                                                ? "bg-[var(--cs-secondary-container)] text-[var(--cs-primary)]"
                                                : "text-[var(--cs-ink-3)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                            }`}
                                          >
                                            <Star
                                              className={`h-3.5 w-3.5 ${isDefault ? "fill-current" : ""}`}
                                            />
                                          </button>
                                        </Tooltip>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Design Skills Manager & 1-Click Catalog */}
                            <div className="os-squircle rounded-[20px] bg-[var(--cs-surface)] p-3">
                              <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
                                <div className="flex items-center gap-2">
                                  <Sparkles className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
                                  <span className="text-[12px] font-medium text-[var(--cs-ink)]">
                                    Skills de diseño ({designOnlySkills.length})
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTopDrawerTab(null);
                                      setSkillModal({ mode: "create", origin: "prompt" });
                                    }}
                                    className="inline-flex items-center gap-1 rounded-full bg-[var(--cs-primary)] px-2.5 py-1 text-[10px] font-medium text-[var(--cs-on-primary)] transition hover:brightness-105"
                                  >
                                    <Plus className="h-3 w-3" />
                                    <span>Nueva</span>
                                  </button>
                                  <Tooltip label="Recargar skills" placement="left">
                                    <button
                                      type="button"
                                      onClick={() => void reloadSkills()}
                                      className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--cs-shell)] text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                    >
                                      <RefreshCw
                                        className={`h-3 w-3 ${refreshingSkills ? "animate-spin" : ""}`}
                                      />
                                    </button>
                                  </Tooltip>
                                </div>
                              </div>

                              {/* Active Design Skills */}
                              <div className="flex flex-col gap-1">
                                {designOnlySkills.map((skill) => {
                                  const isDefault = defaultSkillId === skill.id;
                                  const isHidden = hiddenSkillIds.includes(skill.id);
                                  return (
                                    <div
                                      key={skill.id}
                                      className="os-squircle flex items-center justify-between gap-2 rounded-[12px] bg-[var(--cs-shell)]/65 px-2.5 py-2"
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                          <span className="truncate text-[11.5px] font-medium text-[var(--cs-ink)]">
                                            {skill.name}
                                          </span>
                                          {isDefault && (
                                            <span className="rounded-full bg-[var(--cs-secondary-container)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--cs-on-secondary)]">
                                              Default
                                            </span>
                                          )}
                                          {skill.isCustom && (
                                            <span className="rounded-full bg-[var(--cs-surface-high)] px-1.5 py-0.5 text-[9px] text-[var(--cs-primary)]">
                                              Propia
                                            </span>
                                          )}
                                          {skill.status === "generating" ? (
                                            <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--cs-primary)]" />
                                          ) : skill.isCustom && skill.validation ? (
                                            <span
                                              title={
                                                skill.validation.ok
                                                  ? `Skill validada (${skill.validation.score}/100)`
                                                  : skill.validation.blockingReasons.join(" · ")
                                              }
                                              className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                                                skill.validation.ok
                                                  ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                                                  : "bg-[var(--cs-coral)]/20 text-[var(--cs-coral)]"
                                              }`}
                                            >
                                              {skill.validation.ok
                                                ? `${skill.validation.score}`
                                                : `${skill.validation.blockingReasons.length} fix`}
                                            </span>
                                          ) : null}
                                        </div>
                                        {skill.description && (
                                          <p className="mt-0.5 line-clamp-1 text-[10px] text-[var(--cs-ink-2)]">
                                            {skill.description}
                                          </p>
                                        )}
                                      </div>

                                      <div className="flex shrink-0 items-center gap-1">
                                        {skill.isCustom && (
                                          <>
                                            <Tooltip label="Ver o editar SKILL.md" placement="top">
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setTopDrawerTab(null);
                                                  setSkillModal({ mode: "edit", skillId: skill.id });
                                                }}
                                                className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                              >
                                                <Pencil className="h-3 w-3" />
                                              </button>
                                            </Tooltip>
                                            <Tooltip label="Eliminar skill propia" placement="top">
                                              <button
                                                type="button"
                                                onClick={() => confirmDeleteCustomSkill(skill)}
                                                className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-danger)]/15 hover:text-[var(--cs-danger)]"
                                              >
                                                <Trash2 className="h-3 w-3" />
                                              </button>
                                            </Tooltip>
                                          </>
                                        )}
                                        <Tooltip
                                          label={
                                            isDefault
                                              ? "Skill por defecto activa"
                                              : "Usar como skill por defecto"
                                          }
                                          placement="top"
                                        >
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void patchSkillsConfig({
                                                defaultSkillId: skill.id
                                              })
                                            }
                                            className={`flex h-6 w-6 items-center justify-center rounded-full transition ${
                                              isDefault
                                                ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                                                : "text-[var(--cs-ink-3)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                            }`}
                                          >
                                            <Star
                                              className={`h-3 w-3 ${isDefault ? "fill-current" : ""}`}
                                            />
                                          </button>
                                        </Tooltip>

                                        {skill.pinned && skill.category === "other" ? (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void patchSkillsConfig({
                                                pinnedSkillIds: pinnedSkillIds.filter(
                                                  (id) => id !== skill.id
                                                )
                                              })
                                            }
                                            className="rounded-full bg-[var(--cs-surface-high)] px-2 py-0.5 text-[9.5px] text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                                          >
                                            Quitar
                                          </button>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void patchSkillsConfig({
                                                hiddenSkillIds: isHidden
                                                  ? hiddenSkillIds.filter((id) => id !== skill.id)
                                                  : [...hiddenSkillIds, skill.id]
                                              })
                                            }
                                            className="rounded-full bg-[var(--cs-surface-high)] px-2 py-0.5 text-[9.5px] text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                                          >
                                            {isHidden ? "Mostrar" : "Ocultar"}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>

                              {/* Popular 2026 Curated Catalog */}
                              {skillCatalog.some((c) => !c.installed) && (
                                <div className="mt-3 border-t border-[var(--cs-outline)]/60 pt-2.5">
                                  <span className="mb-1.5 block px-1 text-[10.5px] font-medium text-[var(--cs-ink-2)]">
                                    Populares (instalar en 1 clic)
                                  </span>
                                  <div className="flex flex-col gap-1">
                                    {skillCatalog
                                      .filter((c) => !c.installed)
                                      .map((item) => {
                                        const isInstalling = installingCatalogId === item.id;
                                        return (
                                          <div
                                            key={item.id}
                                            className="os-squircle flex items-center justify-between gap-2 rounded-[12px] bg-[var(--cs-shell)]/50 px-2.5 py-2"
                                          >
                                            <div className="min-w-0 flex-1">
                                              <div className="text-[11.5px] font-medium text-[var(--cs-ink)]">
                                                {item.name}
                                              </div>
                                              <p className="mt-0.5 line-clamp-1 text-[10px] text-[var(--cs-ink-2)]">
                                                {item.tagline}
                                              </p>
                                            </div>
                                            <button
                                              type="button"
                                              disabled={Boolean(installingCatalogId)}
                                              onClick={() =>
                                                void installCatalogSkill(item.id, item.name)
                                              }
                                              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--cs-secondary-container)] px-2.5 py-1 text-[10px] font-medium text-[var(--cs-on-secondary)] transition hover:bg-[var(--cs-primary)] hover:text-[var(--cs-on-primary)] disabled:opacity-45"
                                            >
                                              {isInstalling ? (
                                                <Loader2 className="h-3 w-3 animate-spin" />
                                              ) : (
                                                <Download className="h-3 w-3" />
                                              )}
                                              <span>{isInstalling ? "Instalando…" : "Instalar"}</span>
                                            </button>
                                          </div>
                                        );
                                      })}
                                  </div>
                                </div>
                              )}

                              {/* Optional Non-Design Local Skills removed — only curated design skills are shown */}
                            </div>

                            {/* Design Systems Manager */}
                            <div className="os-squircle rounded-[20px] bg-[var(--cs-surface)] p-3">
                              <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
                                <div className="flex items-center gap-2">
                                  <Palette className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
                                  <span className="text-[12px] font-medium text-[var(--cs-ink)]">
                                    Design Systems ({designSystems.length})
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTopDrawerTab(null);
                                    setDesignSystemModal({ mode: "create", origin: "prompt" });
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--cs-primary)] px-2.5 py-1 text-[10px] font-medium text-[var(--cs-on-primary)] transition hover:brightness-105"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>Nuevo</span>
                                </button>
                              </div>

                              {designSystems.length === 0 ? (
                                <p className="px-1 py-1.5 text-[11px] leading-relaxed text-[var(--cs-ink-3)]">
                                  Crea tu primer Design System desde un prompt o extráelo de cualquier
                                  frame con clic derecho.
                                </p>
                              ) : (
                                <div className="flex flex-col gap-1.5">
                                  {designSystems.map((ds) => {
                                    const isActive = activeDesignSystemId === ds.id;
                                    return (
                                      <div
                                        key={ds.id}
                                        className="os-squircle flex items-center justify-between gap-2 rounded-[12px] bg-[var(--cs-shell)]/65 px-2.5 py-2"
                                      >
                                        <div className="min-w-0 flex-1">
                                          <div className="flex items-center gap-2">
                                            <span className="flex shrink-0 items-center gap-0.5">
                                              {[
                                                ds.preview.bg,
                                                ds.preview.surface,
                                                ds.preview.ink,
                                                ds.preview.accent
                                              ].map((hex, i) => (
                                                <span
                                                  key={i}
                                                  className="h-2.5 w-2.5 rounded-full border border-white/15"
                                                  style={{ backgroundColor: hex }}
                                                />
                                              ))}
                                            </span>
                                            <span className="truncate text-[11.5px] font-medium text-[var(--cs-ink)]">
                                              {ds.name}
                                            </span>
                                            {ds.status === "generating" ? (
                                              <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--cs-primary)]" />
                                            ) : ds.validation ? (
                                              <span
                                                title={
                                                  ds.validation.ok
                                                    ? `Design System validado (${ds.validation.score}/100)`
                                                    : ds.validation.blockingReasons.join(" · ")
                                                }
                                                className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                                                  ds.validation.ok
                                                    ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                                                    : "bg-[var(--cs-coral)]/20 text-[var(--cs-coral)]"
                                                }`}
                                              >
                                                {ds.validation.ok
                                                  ? `${ds.validation.score}`
                                                  : `${ds.validation.blockingReasons.length} fix`}
                                              </span>
                                            ) : null}
                                          </div>
                                          <p className="mt-0.5 line-clamp-1 text-[10px] text-[var(--cs-ink-2)]">
                                            {ds.preview.fontDisplay} · {ds.preview.fontSans}
                                          </p>
                                        </div>

                                        <div className="flex shrink-0 items-center gap-1">
                                          <Tooltip
                                            label={
                                              isActive
                                                ? "Desactivar Design System activo"
                                                : "Activar como Design System del proyecto"
                                            }
                                            placement="top"
                                          >
                                            <button
                                              type="button"
                                              onClick={() =>
                                                void setActiveDesignSystem(isActive ? null : ds.id)
                                              }
                                              className={`flex h-6 w-6 items-center justify-center rounded-full transition ${
                                                isActive
                                                  ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                                                  : "text-[var(--cs-ink-3)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                              }`}
                                            >
                                              <Star
                                                className={`h-3 w-3 ${isActive ? "fill-current" : ""}`}
                                              />
                                            </button>
                                          </Tooltip>

                                          {ds.specimenPrototypeId && (
                                            <Tooltip label="Ver Style Guide en el canvas" placement="top">
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  requestFocusPrototype(ds.specimenPrototypeId!);
                                                  setTopDrawerTab(null);
                                                }}
                                                className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                              >
                                                <Focus className="h-3 w-3" />
                                              </button>
                                            </Tooltip>
                                          )}

                                          <Tooltip label="Ver o editar tokens.css / DESIGN.md" placement="top">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setTopDrawerTab(null);
                                                setDesignSystemModal({
                                                  mode: "edit",
                                                  systemId: ds.id
                                                });
                                              }}
                                              className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                            >
                                              <Pencil className="h-3 w-3" />
                                            </button>
                                          </Tooltip>

                                          <Tooltip label="Eliminar Design System" placement="top">
                                            <button
                                              type="button"
                                              onClick={() => confirmDeleteDesignSystem(ds)}
                                              className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-danger)]/15 hover:text-[var(--cs-danger)]"
                                            >
                                              <Trash2 className="h-3 w-3" />
                                            </button>
                                          </Tooltip>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            {/* Compact Frames List */}
                            <div className="os-squircle rounded-[20px] bg-[var(--cs-surface)] p-3">
                              <div className="mb-2 flex items-center justify-between px-1">
                                <span className="text-[11px] font-medium text-[var(--cs-ink-2)]">
                                  Frames ({prototypes.length})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTopDrawerTab(null);
                                    onNewPrototype();
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--cs-primary)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--cs-on-primary)] transition hover:brightness-105"
                                >
                                  <Plus className="h-3 w-3" /> Nuevo
                                </button>
                              </div>

                              <div className="flex flex-col gap-1">
                                {prototypes.map((proto) => {
                                  const linked = Boolean(proto.linkedConversationId);
                                  return (
                                    <div
                                      key={proto.id}
                                      onClick={() => {
                                        useCanvasStore
                                          .getState()
                                          .setSelectedPrototypeIds([proto.id]);
                                        requestFocusPrototype(proto.id);
                                        setTopDrawerTab(null);
                                      }}
                                      className="os-squircle flex cursor-pointer items-center justify-between gap-2 rounded-[12px] bg-[var(--cs-shell)]/60 px-3 py-2 transition hover:bg-[var(--cs-surface-high)]"
                                    >
                                      <div className="flex min-w-0 items-center gap-2">
                                        <AppWindow className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                                        <span className="truncate text-[12px] font-medium text-[var(--cs-ink)]">
                                          {proto.title}
                                        </span>
                                      </div>
                                      <div
                                        className="flex items-center gap-1"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <Tooltip
                                          label={
                                            linked ? "Desvincular del chat" : "Vincular al chat"
                                          }
                                          placement="top"
                                        >
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (linked) {
                                                void patchPrototype(proto.id, {
                                                  linkedConversationId: null
                                                });
                                              } else if (activeConversationId) {
                                                void patchPrototype(proto.id, {
                                                  linkedConversationId: activeConversationId
                                                });
                                              } else {
                                                configureChatId();
                                              }
                                            }}
                                            className={`rounded-full p-1.5 transition ${
                                              linked
                                                ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                                                : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface)] hover:text-[var(--cs-ink)]"
                                            }`}
                                          >
                                            {linked ? (
                                              <Link2 className="h-3 w-3" />
                                            ) : (
                                              <Link2Off className="h-3 w-3" />
                                            )}
                                          </button>
                                        </Tooltip>

                                        <Tooltip label="Eliminar frame" placement="top">
                                          <button
                                            type="button"
                                            onClick={() => deletePrototype(proto)}
                                            className="rounded-full p-1.5 text-[var(--cs-ink-3)] hover:bg-[var(--cs-coral)]/18 hover:text-[var(--cs-coral)]"
                                          >
                                            <Trash2 className="h-3 w-3" />
                                          </button>
                                        </Tooltip>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
