import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useReactFlow } from "@xyflow/react";
import {
  BookmarkPlus,
  Code2,
  Compass,
  Copy,
  Crosshair,
  Download,
  Focus,
  Maximize2,
  Monitor,
  Pencil,
  Pin,
  Play,
  Plus,
  RefreshCw,
  ScanEye,
  ScanSearch,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import {
  VIEWPORT_DIMENSIONS,
  type ImpeccableCommand,
  type PrototypeMeta,
  type ViewportPreset
} from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { downloadPrototypeHtml } from "../lib/exportHtml";
import { M3_SPRING_FAST } from "../lib/motion";

interface ContextMenuProps {
  onNewPrototypeAt: (pos: { x: number; y: number }) => void;
}

const ITEM_CLASS =
  "os-squircle flex w-full items-center gap-2.5 rounded-[14px] px-2.5 py-1.5 text-left hover:bg-[var(--cs-surface-high)]";

export function ContextMenu({ onNewPrototypeAt }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const { fitView } = useReactFlow();

  const {
    contextMenu,
    prototypes,
    activeConversationId,
    pinnedReferenceIds,
    prototypeReferenceMap,
    selectedPrototypeIds,
    setContextMenu,
    setSelectedPrototypeIds,
    setMode,
    setDraftComment,
    setPlayingPrototypeId,
    upsertPrototype,
    removePrototype,
    bumpReload,
    requestFocusPrototype,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      contextMenu: s.contextMenu,
      prototypes: s.prototypes,
      activeConversationId: s.activeConversationId,
      pinnedReferenceIds: s.pinnedReferenceIds,
      prototypeReferenceMap: s.prototypeReferenceMap,
      selectedPrototypeIds: s.selectedPrototypeIds,
      setContextMenu: s.setContextMenu,
      setSelectedPrototypeIds: s.setSelectedPrototypeIds,
      setMode: s.setMode,
      setDraftComment: s.setDraftComment,
      setPlayingPrototypeId: s.setPlayingPrototypeId,
      upsertPrototype: s.upsertPrototype,
      removePrototype: s.removePrototype,
      bumpReload: s.bumpReload,
      requestFocusPrototype: s.requestFocusPrototype,
      showToast: s.showToast
    }))
  );

  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setContextMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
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

  const visiblePrototypes = activeConversationId
    ? prototypes.filter((p) => p.linkedConversationId === activeConversationId)
    : [];

  const menuWidth = 256;
  const focusListHeight =
    visiblePrototypes.length > 0 ? 34 + Math.min(184, visiblePrototypes.length * 32) : 0;
  const menuHeight = contextMenu.kind === "node" ? 584 : 138 + focusListHeight;
  const left = Math.max(10, Math.min(contextMenu.screenX, window.innerWidth - menuWidth - 10));
  const top = Math.max(10, Math.min(contextMenu.screenY, window.innerHeight - menuHeight - 10));

  const close = () => setContextMenu(null);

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
          className="os-squircle fixed z-50 overflow-hidden rounded-[28px] bg-[var(--cs-shell)] p-2 text-[12px] text-[var(--cs-ink)]"
        >
          <div className="os-squircle flex flex-col gap-0.5 rounded-[20px] bg-[var(--cs-surface)] p-1.5">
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
              className={ITEM_CLASS}
            >
              <Pin className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
              <span>Dejar nota aquí</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const pos = { x: Math.round(contextMenu.flowX), y: Math.round(contextMenu.flowY) };
                close();
                onNewPrototypeAt(pos);
              }}
              className={ITEM_CLASS}
            >
              <Plus className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
              <span>Nuevo frame aquí</span>
            </button>

            <button
              type="button"
              onClick={() => {
                close();
                void fitView({ padding: 0.16, duration: 320 });
              }}
              className={ITEM_CLASS}
            >
              <Maximize2 className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
              <span>Centrar vista</span>
            </button>

            {visiblePrototypes.length > 0 && (
              <>
                <div className="my-1 h-px bg-[var(--cs-outline)]/60" />
                <div className="flex items-center justify-between px-2.5 py-0.5 text-[9.5px] font-medium text-[var(--cs-ink-3)]">
                  <span>Enfocar frame</span>
                  <span className="font-mono opacity-80">{visiblePrototypes.length}</span>
                </div>
                <div className="flex max-h-[184px] flex-col gap-0.5 overflow-y-auto">
                  {visiblePrototypes.map((frame) => {
                    const isSelected = selectedPrototypeIds.includes(frame.id);
                    const VpIcon =
                      frame.viewport === "mobile"
                        ? Smartphone
                        : frame.viewport === "tablet"
                          ? Tablet
                          : Monitor;
                    return (
                      <button
                        key={frame.id}
                        type="button"
                        onClick={() => {
                          close();
                          setSelectedPrototypeIds([frame.id]);
                          requestFocusPrototype(frame.id);
                        }}
                        className={`${ITEM_CLASS} ${
                          isSelected
                            ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)] hover:bg-[var(--cs-secondary-container)]"
                            : ""
                        }`}
                      >
                        <Focus
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isSelected ? "text-[var(--cs-on-secondary)]" : "text-[var(--cs-primary)]"
                          }`}
                        />
                        <span className="min-w-0 flex-1 truncate">{frame.title}</span>
                        <VpIcon
                          className={`h-3 w-3 shrink-0 ${
                            isSelected ? "opacity-80" : "text-[var(--cs-ink-3)]"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </motion.div>
      </AnimatePresence>
    );
  }

  const proto = prototypes.find((p) => p.id === contextMenu.prototypeId);
  if (!proto) return null;

  const patchProto = async (patch: Partial<PrototypeMeta>) => {
    const res = await apiFetch(`api/prototypes/${proto.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch)
    });
    if (res.ok) upsertPrototype((await res.json()) as PrototypeMeta);
  };

  const setViewport = (vp: Exclude<ViewportPreset, "custom">) => {
    close();
    const dims = VIEWPORT_DIMENSIONS[vp];
    void patchProto({ viewport: vp, width: dims.width, height: dims.height });
  };

  const copyHtml = async () => {
    close();
    const res = await apiFetch(`api/prototypes/${proto.id}/html`);
    if (res.ok) {
      await navigator.clipboard.writeText(await res.text());
      showToast(`HTML de "${proto.title}" copiado`, "success");
    }
  };

  const downloadHtml = async () => {
    close();
    await downloadPrototypeHtml(proto, showToast);
  };

  const duplicate = async () => {
    close();
    const res = await apiFetch(`api/prototypes/${proto.id}/duplicate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    if (res.ok) {
      const created = (await res.json()) as PrototypeMeta;
      upsertPrototype(created);
      requestFocusPrototype(created.id);
      showToast(`Duplicado como "${created.title}"`, "success");
    }
  };

  const rename = () => {
    close();
    useCanvasStore.getState().setDialog({
      kind: "prompt",
      title: "Renombrar frame",
      defaultValue: proto.title,
      confirmLabel: "Guardar",
      onSubmit: (next) => {
        if (next.trim()) void patchProto({ title: next.trim() });
      }
    });
  };

  const saveToLibrary = async () => {
    close();
    showToast(`Capturando "${proto.title}" para tu Biblioteca…`, "info");
    try {
      const res = await apiFetch(`api/references/from-prototype/${encodeURIComponent(proto.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: proto.title })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        showToast(`"${proto.title}" guardado en tu Biblioteca`, "success");
      } else {
        showToast(data?.error || "No se pudo guardar en la Biblioteca.", "error");
      }
    } catch {
      showToast("Error al guardar frame en la Biblioteca.", "error");
    }
  };

  const linkedReferenceId = prototypeReferenceMap[proto.id] ?? pinnedReferenceIds[0] ?? null;

  const runVisualReview = async (mode: "fix" | "report") => {
    const convId = proto.linkedConversationId ?? activeConversationId;
    if (!convId) {
      close();
      showToast("Vincula primero este frame al chat para revisar la página.", "warn");
      return;
    }
    close();
    showToast(
      mode === "fix"
        ? `Auditando "${proto.title}" para revisión y corrección visual…`
        : `Auditando "${proto.title}" (solo diagnóstico visual)…`,
      "info"
    );
    try {
      const res = await apiFetch(`api/prototypes/${encodeURIComponent(proto.id)}/visual-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: convId, mode })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.dispatched) {
        const domCount = Number(data.findingsCount ?? 0);
        const shots = Number(data.screenshotsCount ?? 1);
        showToast(
          `Revisión visual enviada (${domCount} alerta${domCount === 1 ? "" : "s"} DOM · ${shots} captura${shots === 1 ? "" : "s"})`,
          "success"
        );
      } else if (data?.cancelled) {
        showToast("Revisión cancelada", "info");
      } else {
        showToast(data?.reason || "No se pudo iniciar la revisión visual.", "warn");
      }
    } catch {
      showToast("Error de red al iniciar la revisión visual.", "error");
    }
  };

  const verifyFidelity = async () => {
    if (!linkedReferenceId) {
      close();
      showToast("Fija primero una referencia en la Biblioteca para comparar fidelidad.", "warn");
      return;
    }
    close();
    showToast("Capturando frame y comparando 1-a-1 contra la referencia…", "info");
    try {
      const res = await apiFetch(`api/prototypes/${encodeURIComponent(proto.id)}/verify-fidelity`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          referenceId: linkedReferenceId,
          conversationId: proto.linkedConversationId ?? activeConversationId
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.dispatched) {
        showToast("Comparativa visual enviada a Antigravity para ajuste fino", "success");
      } else {
        showToast(data?.reason || "No se pudo iniciar la verificación de fidelidad.", "warn");
      }
    } catch {
      showToast("Error de red al verificar fidelidad.", "error");
    }
  };

  const runImpeccable = async (command: ImpeccableCommand, label: string) => {
    const convId = proto.linkedConversationId ?? activeConversationId;
    if (!convId) {
      close();
      showToast("Vincula primero este frame al chat para ejecutar Impeccable.", "warn");
      return;
    }
    close();
    showToast(`Impeccable: ${label} enviado a Antigravity`, "success");
    try {
      const res = await apiFetch("api/impeccable/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          command,
          prototypeId: proto.id,
          conversationId: convId
        })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data?.reason || "No se pudo ejecutar Impeccable.", "warn");
      }
    } catch {
      showToast("Error de red al ejecutar Impeccable.", "error");
    }
  };

  const remove = () => {
    close();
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
          showToast(`"${proto.title}" eliminado`, "info");
        }
      }
    });
  };

  return (
    <AnimatePresence>
      <motion.div
        key={`node-menu-${proto.id}`}
        ref={menuRef}
        initial={{ opacity: 0, scale: 0.92, y: -6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: -4 }}
        transition={M3_SPRING_FAST}
        style={{ left, top, width: menuWidth, transformOrigin: "top left" }}
        className="os-squircle fixed z-50 overflow-hidden rounded-[28px] bg-[var(--cs-shell)] p-2 text-[12px] text-[var(--cs-ink)]"
      >
        <div className="os-squircle flex flex-col gap-0.5 rounded-[20px] bg-[var(--cs-surface)] p-1.5">
          {/* Resolution first */}
          <div className="mb-1 os-squircle rounded-[16px] bg-[var(--cs-shell)] p-1.5">
            <div className="mb-1 flex items-center justify-between px-1.5 text-[9.5px] font-medium text-[var(--cs-ink-3)]">
              <span>Resolución</span>
              <span className="font-mono tabular-nums">
                {proto.width}×{proto.height}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: "desktop", label: "Desktop", px: "1200px", icon: Monitor },
                  { id: "tablet", label: "Tablet", px: "768px", icon: Tablet },
                  { id: "mobile", label: "Mobile", px: "390px", icon: Smartphone }
                ] as const
              ).map(({ id, label, px, icon: Icon }) => {
                const active = proto.viewport === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setViewport(id)}
                    className={`os-squircle flex flex-col items-center justify-center gap-0.5 rounded-[12px] py-2 transition ${
                      active
                        ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                        : "bg-[var(--cs-surface)]/65 text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                    }`}
                  >
                    <Icon
                      className={`h-3.5 w-3.5 ${
                        active ? "text-[var(--cs-primary)]" : "text-[var(--cs-ink-3)]"
                      }`}
                    />
                    <span className="mt-0.5 text-[10.5px] font-medium leading-tight">{label}</span>
                    <span className="font-mono text-[9px] tabular-nums opacity-70">{px}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Impeccable Evaluation: Audit, Critique & AI Slop Detection */}
          <div className="mb-1 os-squircle rounded-[16px] bg-[var(--cs-shell)] p-1.5">
            <div className="mb-1 flex items-center justify-between px-1.5 text-[9.5px] font-medium text-[var(--cs-ink-3)]">
              <span>Impeccable</span>
              <span className="font-mono opacity-80">Evaluar</span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: "audit", label: "Auditar", icon: ShieldCheck },
                  { id: "critique", label: "Criticar", icon: Compass },
                  { id: "fix-slop", label: "AI Slop", icon: ScanSearch }
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => void runImpeccable(id, label)}
                  className="os-squircle flex flex-col items-center justify-center gap-1 rounded-[12px] bg-[var(--cs-surface)]/65 py-2 text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                >
                  <Icon className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
                  <span className="text-[10.5px] font-medium leading-tight">{label}</span>
                </button>
              ))}
            </div>
          </div>

          {proto.interactive !== false && (
            <button
              type="button"
              onClick={() => {
                close();
                setPlayingPrototypeId(proto.id);
              }}
              className={ITEM_CLASS}
            >
              <Play className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
              <span>Probar a pantalla completa</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              close();
              setMode("pick");
            }}
            className={ITEM_CLASS}
          >
            <Crosshair className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
            <span>Comentar elemento</span>
          </button>

          <button type="button" onClick={() => void saveToLibrary()} className={ITEM_CLASS}>
            <BookmarkPlus className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
            <span>Guardar en Biblioteca</span>
          </button>

          <button type="button" onClick={() => void runVisualReview("fix")} className={ITEM_CLASS}>
            <ScanEye className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
            <span>Revisar (Mobile → 4K) y corregir</span>
          </button>

          <button type="button" onClick={() => void runVisualReview("report")} className={ITEM_CLASS}>
            <ScanSearch className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            <span>Solo diagnosticar (Mobile → 4K)</span>
          </button>

          {linkedReferenceId && (
            <button type="button" onClick={() => void verifyFidelity()} className={ITEM_CLASS}>
              <ScanEye className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
              <span>Ajustar fidelidad (1-a-1)</span>
            </button>
          )}

          <button type="button" onClick={rename} className={ITEM_CLASS}>
            <Pencil className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            <span>Renombrar</span>
          </button>

          <button type="button" onClick={() => void duplicate()} className={ITEM_CLASS}>
            <Copy className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            <span>Duplicar</span>
          </button>

          <button type="button" onClick={() => void copyHtml()} className={ITEM_CLASS}>
            <Code2 className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            <span>Copiar HTML</span>
          </button>

          <button type="button" onClick={() => void downloadHtml()} className={ITEM_CLASS}>
            <Download className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            <span>Descargar .html</span>
          </button>

          <button
            type="button"
            onClick={() => {
              close();
              bumpReload(proto.id);
            }}
            className={ITEM_CLASS}
          >
            <RefreshCw className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            <span>Recargar vista</span>
          </button>

          <button
            type="button"
            onClick={() => {
              close();
              setSelectedPrototypeIds([proto.id]);
              requestFocusPrototype(proto.id);
            }}
            className={ITEM_CLASS}
          >
            <Focus className="h-3.5 w-3.5 text-[var(--cs-ink-2)]" />
            <span>Enfocar frame</span>
          </button>

          <div className="my-0.5 h-px bg-[var(--cs-outline)]/60" />

          <button
            type="button"
            onClick={remove}
            className={`${ITEM_CLASS} text-[var(--cs-coral)]`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Eliminar</span>
          </button>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
