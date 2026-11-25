import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  useReactFlow,
  type NodeTypes,
  type OnNodesChange
} from "@xyflow/react";
import { useShallow } from "zustand/react/shallow";
import { useCanvasSocket } from "./hooks/useCanvasSocket";
import { useCanvasStore } from "./store/canvasStore";
import { ArtboardNode, type ArtboardFlowNode } from "./components/ArtboardNode";
import { AgentCursorsLayer } from "./components/AgentCursorsLayer";
import { CommentPinsLayer } from "./components/CommentPinsLayer";
import { CommentPopover } from "./components/CommentPopover";
import { CommentThreadPopover } from "./components/CommentThreadPopover";
import { ContextMenu } from "./components/ContextMenu";
import { DialogModal } from "./components/DialogModal";
import { LeftShellRail } from "./components/LeftShellRail";
import { TopShellDrawer } from "./components/TopShellDrawer";
import { BottomPromptBar } from "./components/BottomPromptBar";
import { RightHelpDrawer } from "./components/RightHelpDrawer";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { ReferencesDrawer } from "./components/ReferencesDrawer";
import { InteractivePlayerModal } from "./components/InteractivePlayerModal";
import { NewPrototypeModal } from "./components/NewPrototypeModal";
import { CreateSkillModal } from "./components/CreateSkillModal";
import { CreateDesignSystemModal } from "./components/CreateDesignSystemModal";
import { ClarificationModal } from "./components/ClarificationModal";
import { apiFetch } from "./lib/api";
import { applyAccentToRoot } from "./lib/color";

const nodeTypes: NodeTypes = {
  artboard: ArtboardNode
};

export default function App() {
  useCanvasSocket();
  const { screenToFlowPosition, fitView } = useReactFlow();
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newModalPos, setNewModalPos] = useState<{ x: number; y: number } | null>(null);

  const {
    prototypes,
    mode,
    accentHue,
    accentIntensity,
    selectedPrototypeIds,
    activeConversationId,
    scopeToActiveConversation,
    focusRequestId,
    setMode,
    setDraftComment,
    setSelectedPrototypeIds,
    setDraggingNode,
    setContextMenu,
    setTopDrawerTab,
    setLauncherOpen,
    setHelpOpen,
    setZoom,
    upsertPrototype,
    removePrototype,
    requestFocusPrototype,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      prototypes: s.prototypes,
      mode: s.mode,
      accentHue: s.accentHue,
      accentIntensity: s.accentIntensity,
      selectedPrototypeIds: s.selectedPrototypeIds,
      activeConversationId: s.activeConversationId,
      scopeToActiveConversation: s.scopeToActiveConversation,
      focusRequestId: s.focusRequestId,
      setMode: s.setMode,
      setDraftComment: s.setDraftComment,
      setSelectedPrototypeIds: s.setSelectedPrototypeIds,
      setDraggingNode: s.setDraggingNode,
      setContextMenu: s.setContextMenu,
      setTopDrawerTab: s.setTopDrawerTab,
      setLauncherOpen: s.setLauncherOpen,
      setHelpOpen: s.setHelpOpen,
      setZoom: s.setZoom,
      upsertPrototype: s.upsertPrototype,
      removePrototype: s.removePrototype,
      requestFocusPrototype: s.requestFocusPrototype,
      showToast: s.showToast
    }))
  );

  // Sync dynamic OKLCH tonal palette onto :root and broadcast to all live prototype iframes
  useEffect(() => {
    applyAccentToRoot(accentHue, accentIntensity);
    const iframes = document.querySelectorAll<HTMLIFrameElement>(
      "iframe[data-prototype-id], iframe[data-player-prototype-id]"
    );
    iframes.forEach((iframe) => {
      iframe.contentWindow?.postMessage(
        { type: "rq:set-theme", hue: accentHue, intensity: accentIntensity },
        "*"
      );
    });
  }, [accentHue, accentIntensity]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === "v") setMode("move");
      else if (key === "i") setMode("interact");
      else if (key === "c") setMode("pick");
      else if (key === "n") setMode("free-pin");
      else if (e.key === "/") {
        e.preventDefault();
        setLauncherOpen(true);
      } else if (e.key === "Escape") {
        const state = useCanvasStore.getState();
        if (state.draftComment) {
          setDraftComment(null);
          return;
        }
        if (state.selectedCommentId) {
          state.setSelectedCommentId(null);
          return;
        }
        if (state.playingPrototypeId) {
          if (state.mode === "pick") {
            setMode("interact");
          } else {
            state.setPlayingPrototypeId(null);
          }
          return;
        }
        setContextMenu(null);
        setTopDrawerTab(null);
        setLauncherOpen(false);
        setHelpOpen(false);
        useCanvasStore.getState().setSettingsOpen(false);
        useCanvasStore.getState().setReferencesOpen(false);
        setMode("move");
      } else if (e.key === "Delete" || e.key === "Backspace") {
        const state = useCanvasStore.getState();
        if (state.dialog) return;
        if (state.selectedPrototypeIds.length === 1 && state.mode === "move") {
          const proto = state.prototypes.find((p) => p.id === state.selectedPrototypeIds[0]);
          if (proto) {
            state.setDialog({
              kind: "confirm",
              title: "Eliminar frame",
              message: `¿Seguro que quieres eliminar "${proto.title}" y sus archivos?`,
              confirmLabel: "Eliminar",
              danger: true,
              onConfirm: () => {
                void apiFetch(`api/prototypes/${proto.id}`, { method: "DELETE" }).then((res) => {
                  if (res.ok) {
                    removePrototype(proto.id);
                    showToast(`Frame "${proto.title}" eliminado`, "info");
                  }
                });
              }
            });
          }
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    setMode,
    setDraftComment,
    setContextMenu,
    setTopDrawerTab,
    setLauncherOpen,
    setHelpOpen,
    removePrototype,
    showToast
  ]);

  useEffect(() => {
    if (!focusRequestId) return;
    const timer = window.setTimeout(() => {
      void fitView({ nodes: [{ id: focusRequestId }], padding: 0.16, duration: 420 });
      requestFocusPrototype(null);
    }, 80);
    return () => clearTimeout(timer);
  }, [focusRequestId, fitView, requestFocusPrototype]);

  const visiblePrototypes = useMemo(() => {
    if (scopeToActiveConversation && activeConversationId) {
      return prototypes.filter((p) => p.linkedConversationId === activeConversationId);
    }
    return prototypes;
  }, [prototypes, scopeToActiveConversation, activeConversationId]);

  const nodes: ArtboardFlowNode[] = useMemo(
    () =>
      visiblePrototypes.map((proto) => ({
        id: proto.id,
        type: "artboard",
        position: { x: proto.x, y: proto.y },
        selected: selectedPrototypeIds.includes(proto.id),
        data: { prototype: proto },
        style: { width: proto.width + 16, height: proto.height + 46 }
      })),
    [visiblePrototypes, selectedPrototypeIds]
  );

  const handleNodesChange: OnNodesChange<ArtboardFlowNode> = useCallback(
    (changes) => {
      const selectChanges = changes.getByType("select");
      if (selectChanges.length > 0) {
        const nextSet = new Set(useCanvasStore.getState().selectedPrototypeIds);
        for (const sc of selectChanges) {
          if (sc.selected) nextSet.add(sc.id);
          else nextSet.delete(sc.id);
        }
        setSelectedPrototypeIds(Array.from(nextSet));
      }

      for (const change of changes.getByType("position")) {
        if (change.position) {
          const current = useCanvasStore
            .getState()
            .prototypes.find((p) => p.id === change.id);
          if (!current) continue;
          const next = {
            ...current,
            x: Math.round(change.position.x),
            y: Math.round(change.position.y)
          };
          upsertPrototype(next);

          if (!change.dragging) {
            void apiFetch(`api/prototypes/${change.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ x: next.x, y: next.y })
            });
          }
        }
      }
    },
    [upsertPrototype, setSelectedPrototypeIds]
  );

  const handlePaneClick = useCallback(
    (event: React.MouseEvent) => {
      setContextMenu(null);
      setTopDrawerTab(null);
      setLauncherOpen(false);
      setHelpOpen(false);
      useCanvasStore.getState().setSettingsOpen(false);
      useCanvasStore.getState().setReferencesOpen(false);
      if (mode !== "free-pin") return;
      const flowPos = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      setDraftComment({
        anchorType: "canvas",
        prototypeId: null,
        x: Math.round(flowPos.x),
        y: Math.round(flowPos.y),
        screenX: event.clientX,
        screenY: event.clientY
      });
    },
    [
      mode,
      screenToFlowPosition,
      setDraftComment,
      setContextMenu,
      setTopDrawerTab,
      setLauncherOpen,
      setHelpOpen
    ]
  );

  const handlePaneContextMenu = useCallback(
    (event: React.MouseEvent | MouseEvent) => {
      event.preventDefault();
      const isGeneratingAny = useCanvasStore
        .getState()
        .prototypes.some((p) => p.generationStatus === "generating");
      if (isGeneratingAny) return;
      const flowPos = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      setContextMenu({
        kind: "pane",
        screenX: event.clientX,
        screenY: event.clientY,
        flowX: flowPos.x,
        flowY: flowPos.y
      });
    },
    [screenToFlowPosition, setContextMenu]
  );

  const handleNodeContextMenu = useCallback(
    (event: React.MouseEvent, node: ArtboardFlowNode) => {
      event.preventDefault();
      const isGeneratingAny = useCanvasStore
        .getState()
        .prototypes.some((p) => p.generationStatus === "generating");
      if (isGeneratingAny) return;
      setSelectedPrototypeIds([node.id]);
      setContextMenu({
        kind: "node",
        prototypeId: node.id,
        screenX: event.clientX,
        screenY: event.clientY
      });
    },
    [setContextMenu, setSelectedPrototypeIds]
  );

  const openNewModal = (pos: { x: number; y: number } | null = null) => {
    setNewModalPos(pos);
    setNewModalOpen(true);
  };

  return (
    /* Caelestia Continuous Outer Shell Bezel Frame */
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--cs-shell)] py-[12px] pr-[12px]">
      {/* Signature Caelestia Left Vertical Shell Rail */}
      <LeftShellRail />

      {/* Carved Rounded Canvas Viewport Cutout inside the Shell Bezel */}
      <div
        className={`os-squircle relative flex-1 overflow-hidden rounded-[28px] bg-[var(--cs-canvas)] ${
          mode === "free-pin" ? "cursor-crosshair" : ""
        }`}
      >
        <TopShellDrawer />

        <ReactFlow<ArtboardFlowNode>
          nodes={nodes}
          edges={[]}
          nodeTypes={nodeTypes}
          onNodesChange={handleNodesChange}
          onNodeDragStart={() => {
            setContextMenu(null);
            setTopDrawerTab(null);
            setDraggingNode(true);
          }}
          onNodeDragStop={() => setDraggingNode(false)}
          onMoveEnd={(_evt, viewport) => setZoom(viewport.zoom)}
          onPaneClick={handlePaneClick}
          onPaneContextMenu={handlePaneContextMenu}
          onNodeContextMenu={handleNodeContextMenu}
          fitView
          fitViewOptions={{ padding: 0.16 }}
          minZoom={0.15}
          maxZoom={2.5}
          panOnScroll
          zoomOnPinch
          deleteKeyCode={null}
          proOptions={{ hideAttribution: true }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={22}
            size={1.1}
            color="var(--cs-outline)"
          />
          <CommentPinsLayer />
          <AgentCursorsLayer />
        </ReactFlow>

        {/* Empty state when scoped to a fresh/unlinked conversation */}
        <AnimatePresence>
          {scopeToActiveConversation && visiblePrototypes.length === 0 && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-6"
            >
              <div className="os-squircle pointer-events-auto max-w-sm rounded-[24px] bg-[var(--cs-shell)] p-6 text-center">
                <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--cs-ink)]">
                  Lienzo limpio para este chat
                </h3>
                <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--cs-ink-2)]">
                  Escribe en la barra inferior o pídele a Antigravity que diseñe tu primer frame.
                </p>
                {prototypes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => useCanvasStore.getState().setScopeToActiveConversation(false)}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--cs-surface)] px-3.5 py-1.5 text-[11px] font-medium text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                  >
                    Ver todos los frames ({prototypes.length})
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <BottomPromptBar />
        <RightHelpDrawer />
        <SettingsDrawer onNewPrototype={() => openNewModal(null)} />
        <ReferencesDrawer />
        <InteractivePlayerModal />

        <ContextMenu onNewPrototypeAt={(pos) => openNewModal(pos)} />
        <DialogModal />
        <CommentPopover />
        <CommentThreadPopover />
        <NewPrototypeModal
          open={newModalOpen}
          initialPos={newModalPos}
          onClose={() => {
            setNewModalOpen(false);
            setNewModalPos(null);
          }}
        />
        <CreateSkillModal />
        <CreateDesignSystemModal />
        <ClarificationModal />
      </div>
      {/* Full-width zero-height portal host inside #root so tooltips & dropdowns inherit Google Sans Flex without shrinking */}
      <div id="cs-portal-root" className="fixed left-0 top-0 z-[130] h-0 w-screen" />
    </div>
  );
}
