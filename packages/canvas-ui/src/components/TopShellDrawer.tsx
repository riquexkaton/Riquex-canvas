import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowUp,
  ChevronDown,
  Compass,
  Crosshair,
  Loader2,
  MessageSquare,
  MousePointerClick,
  Pin,
  Play,
  ScanSearch,
  ShieldCheck,
  Trash2,
  Wand2,
  X
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { CanvasComment, ImpeccableCommand } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch, apiUrl } from "../lib/api";
import { M3_SPRING_FAST } from "../lib/motion";
import { ConcaveCorner } from "./ConcaveCorner";
import { Tooltip } from "./Tooltip";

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

export function TopShellDrawer() {
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const collapsedMeasureRef = useRef<HTMLDivElement>(null);
  const expandedMeasureRef = useRef<HTMLDivElement>(null);
  const [collapsedWidth, setCollapsedWidth] = useState(176);
  const [expandedHeight, setExpandedHeight] = useState(220);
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
    prototypes,
    comments,
    agents,
    selectedCommentId,
    activeConversationId,
    scopeToActiveConversation,
    impeccableScans,
    scanningPrototypeId,
    toast,
    setTopDrawerTab,
    setMode,
    setSelectedCommentId,
    clearImpeccableScan,
    upsertComment,
    removeComment,
    requestFocusPrototype,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      topDrawerTab: s.topDrawerTab,
      mode: s.mode,
      autoRun: s.autoRun,
      prototypes: s.prototypes,
      comments: s.comments,
      agents: s.agents,
      selectedCommentId: s.selectedCommentId,
      activeConversationId: s.activeConversationId,
      scopeToActiveConversation: s.scopeToActiveConversation,
      impeccableScans: s.impeccableScans,
      scanningPrototypeId: s.scanningPrototypeId,
      toast: s.toast,
      setTopDrawerTab: s.setTopDrawerTab,
      setMode: s.setMode,
      setSelectedCommentId: s.setSelectedCommentId,
      clearImpeccableScan: s.clearImpeccableScan,
      upsertComment: s.upsertComment,
      removeComment: s.removeComment,
      requestFocusPrototype: s.requestFocusPrototype,
      showToast: s.showToast
    }))
  );

  const isOpen = topDrawerTab !== null;
  const scopedProtoIds =
    scopeToActiveConversation && activeConversationId
      ? new Set(
          prototypes
            .filter((p) => p.linkedConversationId === activeConversationId)
            .map((p) => p.id)
        )
      : null;
  const visibleComments = scopedProtoIds
    ? comments.filter(
        (c) =>
          c.linkedConversationId === activeConversationId ||
          (c.prototypeId !== null && scopedProtoIds.has(c.prototypeId))
      )
    : comments;
  const workingCount = visibleComments.filter(
    (c) => c.status === "in_progress" || c.status === "queued"
  ).length;
  const openCommentsCount = visibleComments.filter((c) => c.status !== "resolved").length;
  const pendingLinked = visibleComments.filter(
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
  }, [isOpen, comments.length, scanList.length]);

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

  const sortedComments = [...visibleComments].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );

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
      {!toast &&
        mode === "move" &&
        activeAgents.length === 0 &&
        workingCount === 0 &&
        openCommentsCount > 0 && (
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

      {/* Single Unified Liquid-Morphing Caelestia Top Shell (Comments Only) */}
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

            {/* Expanded Comments Drawer Layer */}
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
                    {/* Clean Comments-Only Header */}
                    <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-primary)]">
                          <MessageSquare className="h-3.5 w-3.5" />
                        </span>
                        <span className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--cs-ink)]">
                          Comentarios
                        </span>
                        {openCommentsCount > 0 && (
                          <span className="rounded-full bg-[var(--cs-secondary-container)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--cs-on-secondary)]">
                            {openCommentsCount}
                          </span>
                        )}
                      </div>

                      <Tooltip label="Cerrar comentarios" shortcut="ESC" placement="bottom">
                        <button
                          type="button"
                          onClick={() => setTopDrawerTab(null)}
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </Tooltip>
                    </div>

                    {/* Comments Body */}
                    <div className="max-h-[410px] overflow-y-auto px-4 pb-4 pt-1">
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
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
                                  <div className="mt-2 space-y-1 pt-2">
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
