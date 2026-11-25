import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, Bookmark, ImagePlus, Link2, MessageSquareText, Wand2, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { IMPECCABLE_COMMANDS, type ImpeccableCommand } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { ConcaveCorner } from "./ConcaveCorner";
import { SkillSelect } from "./SkillSelect";
import { DesignSystemSelect } from "./DesignSystemSelect";
import { Tooltip } from "./Tooltip";

const COLLAPSED_HEIGHT = 36;
const EXPANDED_WIDTH = 640;
const MAX_IMAGES = 4;

interface PromptAttachment {
  id: string;
  name: string;
  dataUrl: string;
}

function readImageAsDataUrl(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    if (!file.type.startsWith("image/")) {
      resolve(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export function BottomPromptBar() {
  const containerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const collapsedMeasureRef = useRef<HTMLDivElement>(null);
  const expandedMeasureRef = useRef<HTMLFormElement>(null);

  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<PromptAttachment[]>([]);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [sending, setSending] = useState(false);
  const [collapsedWidth, setCollapsedWidth] = useState(218);
  const [expandedHeight, setExpandedHeight] = useState(118);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const {
    launcherOpen,
    prototypes,
    selectedPrototypeIds,
    activeConversationId,
    agentapiAvailable,
    activeSkillId,
    useCuratedReferences,
    references,
    pinnedReferenceIds,
    activeDesignSystemId,
    setActiveConversationId,
    setActiveSkillId,
    setActiveDesignSystemId,
    togglePinnedReference,
    clearPinnedReferences,
    setLauncherOpen,
    setSettingsOpen,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      launcherOpen: s.launcherOpen,
      prototypes: s.prototypes,
      selectedPrototypeIds: s.selectedPrototypeIds,
      activeConversationId: s.activeConversationId,
      agentapiAvailable: s.agentapiAvailable,
      activeSkillId: s.activeSkillId,
      useCuratedReferences: s.useCuratedReferences,
      references: s.references,
      pinnedReferenceIds: s.pinnedReferenceIds,
      activeDesignSystemId: s.activeDesignSystemId,
      setActiveConversationId: s.setActiveConversationId,
      setActiveSkillId: s.setActiveSkillId,
      setActiveDesignSystemId: s.setActiveDesignSystemId,
      togglePinnedReference: s.togglePinnedReference,
      clearPinnedReferences: s.clearPinnedReferences,
      setLauncherOpen: s.setLauncherOpen,
      setSettingsOpen: s.setSettingsOpen,
      showToast: s.showToast
    }))
  );

  const linkedPrototypes = activeConversationId
    ? prototypes.filter((p) => p.linkedConversationId === activeConversationId)
    : [];
  const activeProto =
    (selectedPrototypeIds.length === 1
      ? linkedPrototypes.find((p) => p.id === selectedPrototypeIds[0])
      : null) ??
    linkedPrototypes[0] ??
    null;
  const isPromptReady = Boolean(activeConversationId || agentapiAvailable);
  const isImpeccableReady = linkedPrototypes.length > 0;

  // Detect `/command` Impeccable autocomplete mode
  const trimmedStart = text.trimStart();
  const isSlashMode = trimmedStart.startsWith("/");
  const slashToken = isSlashMode ? trimmedStart.slice(1).split(/\s+/)[0].toLowerCase() : "";
  const slashRest = isSlashMode ? trimmedStart.slice(1 + slashToken.length).trim() : "";

  const matchingCommands = useMemo(() => {
    if (!isSlashMode) return [];
    return IMPECCABLE_COMMANDS.filter(
      (c) =>
        !slashToken ||
        c.id.includes(slashToken) ||
        c.label.toLowerCase().includes(slashToken) ||
        c.shortDesc.toLowerCase().includes(slashToken)
    ).slice(0, 5);
  }, [isSlashMode, slashToken]);

  useEffect(() => {
    if (!launcherOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-skill-select-portal="true"]')) return;
      if (containerRef.current && !containerRef.current.contains(target as Node)) {
        setLauncherOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [launcherOpen, setLauncherOpen]);

  useEffect(() => {
    if (!launcherOpen) return;
    const timer = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 60);
    return () => clearTimeout(timer);
  }, [launcherOpen]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(260, Math.max(64, el.scrollHeight))}px`;
  }, [text, launcherOpen]);

  useLayoutEffect(() => {
    const el = collapsedMeasureRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.ceil(el.getBoundingClientRect().width);
      if (w > 120) setCollapsedWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);

  useEffect(() => {
    if (!launcherOpen) return;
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
  }, [launcherOpen, text, attachments.length, linkedPrototypes.length, matchingCommands.length, pinnedReferenceIds.length]);

  const addImageFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (list.length === 0) return;
    const slots = Math.max(0, MAX_IMAGES - attachments.length);
    if (slots === 0) {
      showToast(`Máximo ${MAX_IMAGES} imágenes por prompt.`, "info");
      return;
    }
    const next: PromptAttachment[] = [];
    for (const file of list.slice(0, slots)) {
      if (file.size > 10 * 1024 * 1024) {
        showToast(`"${file.name}" supera 10 MB y fue omitida.`, "warn");
        continue;
      }
      const dataUrl = await readImageAsDataUrl(file);
      if (dataUrl) {
        next.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || "imagen.png",
          dataUrl
        });
      }
    }
    if (next.length > 0) {
      setAttachments((prev) => [...prev, ...next].slice(0, MAX_IMAGES));
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  const executeImpeccableCommand = async (command: ImpeccableCommand, extraPrompt?: string) => {
    if (!isImpeccableReady) {
      showToast("Vincula un frame al chat para ejecutar comandos de Impeccable.", "warn");
      return;
    }
    if (sending) return;
    setSending(true);
    try {
      const res = await apiFetch("api/impeccable/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          command,
          prototypeId: activeProto?.id ?? null,
          conversationId: activeConversationId,
          customPrompt: extraPrompt || undefined
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.dispatched) {
        if (data.prototype && typeof data.prototype.id === "string") {
          useCanvasStore.getState().upsertPrototype(data.prototype);
          useCanvasStore.getState().requestFocusPrototype(data.prototype.id);
        }
        setText("");
        setLauncherOpen(false);
        showToast(`Impeccable /${command} enviado a Antigravity`, "success");
      } else {
        showToast(data.reason || "No se pudo ejecutar Impeccable.", "warn");
      }
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || sending) return;

    if (isSlashMode && matchingCommands.length > 0) {
      await executeImpeccableCommand(matchingCommands[0].id, slashRest);
      return;
    }

    if (!isPromptReady) {
      showToast("Vincula una conversación al canvas para escribirle a Antigravity.", "warn");
      return;
    }

    setSending(true);
    try {
      const res = await apiFetch("api/prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: activeConversationId,
          prompt: trimmed,
          useCuratedReferences,
          pinnedReferenceIds,
          skillId: activeSkillId,
          designSystemId: activeDesignSystemId,
          selectedPrototypeId: activeProto?.id ?? null,
          images: attachments.map((a) => ({ name: a.name, dataUrl: a.dataUrl }))
        })
      });
      const data = await res.json();
      if (res.ok && data.dispatched) {
        if (typeof data.conversationId === "string" && data.conversationId.trim()) {
          const nextConvId = data.conversationId.trim();
          if (nextConvId !== activeConversationId) {
            setActiveConversationId(nextConvId);
            const sidecarUi = (
              window as unknown as {
                sidecar?: { ui?: { toggleConversation?: (id: string) => void } };
              }
            ).sidecar?.ui;
            sidecarUi?.toggleConversation?.(nextConvId);
          }
        }
        if (data.prototype && typeof data.prototype.id === "string") {
          useCanvasStore.getState().upsertPrototype(data.prototype);
          useCanvasStore.getState().requestFocusPrototype(data.prototype.id);
        }
        setText("");
        setAttachments([]);
        clearPinnedReferences();
        setLauncherOpen(false);
        showToast(
          data.startedNewConversation
            ? "Nueva conversación iniciada en Antigravity"
            : attachments.length > 0
              ? `Instrucción con ${attachments.length} ${attachments.length === 1 ? "imagen" : "imágenes"} enviada`
              : "Instrucción enviada a Antigravity",
          "success"
        );
      } else {
        showToast(data.reason || "No se pudo enviar el mensaje.", "warn");
      }
    } finally {
      setSending(false);
    }
  };

  const shellTransition = launcherOpen
    ? {
        height: { type: "spring" as const, stiffness: 330, damping: 27, mass: 0.9 },
        width: { type: "spring" as const, stiffness: 360, damping: 29, mass: 0.88 },
        borderTopLeftRadius: { type: "spring" as const, stiffness: 360, damping: 30 },
        borderTopRightRadius: { type: "spring" as const, stiffness: 360, damping: 30 }
      }
    : {
        height: { type: "spring" as const, stiffness: 420, damping: 33, mass: 0.82 },
        width: { type: "spring" as const, stiffness: 330, damping: 30, mass: 0.9, delay: 0.045 },
        borderTopLeftRadius: { type: "spring" as const, stiffness: 380, damping: 32 },
        borderTopRightRadius: { type: "spring" as const, stiffness: 380, damping: 32 }
      };

  const targetWidth = Math.min(EXPANDED_WIDTH, Math.max(320, viewportWidth - 108));
  const collapsedPreview = text.trim() ? text.trim() : "Escribir a Antigravity…";

  return (
    <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-30 flex justify-center">
      <div
        ref={collapsedMeasureRef}
        aria-hidden="true"
        className="pointer-events-none invisible fixed -bottom-40 left-0 flex h-[36px] items-center gap-2 whitespace-nowrap px-4 text-[11.5px] font-medium"
      >
        <MessageSquareText className="h-3.5 w-3.5 shrink-0" />
        <span className="max-w-[200px] truncate">{collapsedPreview}</span>
        <kbd className="rounded-[5px] px-1.5 py-0.5 font-mono text-[9.5px]">/</kbd>
      </div>

      <div ref={containerRef} className="pointer-events-none relative">
        <motion.div
          initial={false}
          animate={{
            width: launcherOpen ? targetWidth : collapsedWidth,
            height: launcherOpen ? expandedHeight : COLLAPSED_HEIGHT,
            borderTopLeftRadius: launcherOpen ? 26 : 18,
            borderTopRightRadius: launcherOpen ? 26 : 18
          }}
          transition={shellTransition}
          style={{
            maxWidth: "calc(100vw - 108px)"
          }}
          className="os-squircle pointer-events-auto relative bg-[var(--cs-shell)]"
        >
          <ConcaveCorner
            position="bottom-left"
            size={16}
            className="absolute -bottom-[1px] -left-[16px]"
          />
          <ConcaveCorner
            position="bottom-right"
            size={16}
            className="absolute -bottom-[1px] -right-[16px]"
          />

          <div className="os-squircle relative h-full w-full overflow-hidden rounded-[inherit]">
            <AnimatePresence initial={false}>
              {!launcherOpen && (
                <motion.button
                  key="bottom-pill-content"
                  type="button"
                  onClick={() => setLauncherOpen(true)}
                  initial={{ opacity: 0, y: 3 }}
                  animate={{
                    opacity: 1,
                    y: 0,
                    transition: { duration: 0.16, delay: 0.13, ease: [0.2, 0, 0, 1] }
                  }}
                  exit={{
                    opacity: 0,
                    y: 3,
                    transition: { duration: 0.08, ease: "easeOut" }
                  }}
                  style={{ width: collapsedWidth, x: "-50%" }}
                  className="absolute bottom-0 left-1/2 flex h-[36px] items-center justify-center gap-2 whitespace-nowrap px-4 text-[11.5px] font-medium text-[var(--cs-ink-2)] transition-colors hover:text-[var(--cs-ink)]"
                >
                  <MessageSquareText className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                  <span className="max-w-[200px] truncate">{collapsedPreview}</span>
                  <kbd className="rounded-[5px] bg-[var(--cs-surface)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--cs-ink-3)]">
                    /
                  </kbd>
                </motion.button>
              )}
            </AnimatePresence>

            <AnimatePresence initial={false}>
              {launcherOpen && (
                <motion.div
                  key="bottom-composer-content"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{
                    opacity: 1,
                    y: 0,
                    transition: { duration: 0.2, delay: 0.06, ease: [0.2, 0, 0, 1] }
                  }}
                  exit={{
                    opacity: 0,
                    y: 10,
                    transition: { duration: 0.09, ease: "easeOut" }
                  }}
                  style={{ width: targetWidth, x: "-50%" }}
                  className="absolute left-1/2 top-0"
                >
                  <form
                    ref={expandedMeasureRef}
                    onSubmit={handleSubmit}
                    onDragOver={(e) => {
                      if (e.dataTransfer?.types.includes("Files")) {
                        e.preventDefault();
                        setIsDraggingFile(true);
                      }
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setIsDraggingFile(false);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(false);
                      if (e.dataTransfer?.files?.length) {
                        void addImageFiles(e.dataTransfer.files);
                      }
                    }}
                    className="p-3"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          void addImageFiles(e.target.files);
                        }
                        e.target.value = "";
                      }}
                    />

                    {isSlashMode && matchingCommands.length > 0 && (
                      <div className="mb-2 flex flex-col gap-1">
                        {matchingCommands.map((cmd, idx) => (
                          <button
                            key={cmd.id}
                            type="button"
                            onClick={() => void executeImpeccableCommand(cmd.id, slashRest)}
                            className={`os-squircle flex items-center justify-between gap-3 rounded-[14px] px-3 py-2 text-left ${
                              idx === 0
                                ? "bg-[var(--cs-surface-high)] text-[var(--cs-ink)]"
                                : "bg-[var(--cs-surface)] text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <Wand2 className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                              <span className="font-mono text-[11.5px] font-semibold text-[var(--cs-primary)]">
                                /{cmd.id}
                              </span>
                              <span className="truncate text-[11px] text-[var(--cs-ink-2)]">
                                {cmd.shortDesc}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    <div
                      className={`os-squircle rounded-[18px] px-4 py-3 transition-colors ${
                        isDraggingFile
                          ? "bg-[var(--cs-surface-high)] ring-1 ring-[var(--cs-primary)]"
                          : "bg-[var(--cs-surface)] focus-within:bg-[var(--cs-surface-high)]/75"
                      }`}
                    >
                      {attachments.length > 0 && (
                        <div className="mb-2.5 flex flex-wrap items-center gap-2">
                          {attachments.map((att) => (
                            <div
                              key={att.id}
                              className="os-squircle group relative h-14 w-14 overflow-hidden rounded-[12px] bg-[var(--cs-shell)]"
                            >
                              <img
                                src={att.dataUrl}
                                alt={att.name}
                                className="h-full w-full object-cover"
                              />
                              <button
                                type="button"
                                onClick={() => removeAttachment(att.id)}
                                title={`Quitar ${att.name}`}
                                className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/75 text-white opacity-90 transition hover:bg-[var(--cs-coral)]"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <textarea
                        ref={textareaRef}
                        rows={3}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        onPaste={(e) => {
                          const items = e.clipboardData?.items;
                          if (!items) return;
                          const imageFiles: File[] = [];
                          for (const item of Array.from(items)) {
                            if (item.type.startsWith("image/")) {
                              const file = item.getAsFile();
                              if (file) imageFiles.push(file);
                            }
                          }
                          if (imageFiles.length > 0) {
                            e.preventDefault();
                            void addImageFiles(imageFiles);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            setLauncherOpen(false);
                          } else if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            void handleSubmit();
                          }
                        }}
                        placeholder={
                          isPromptReady
                            ? 'Describe qué diseñar o editar (Ctrl+V para imagen, "/" para Impeccable)…'
                            : "Vincula un frame al chat para escribirle a Antigravity…"
                        }
                        className="w-full resize-none overflow-y-auto bg-transparent text-[13.5px] leading-[1.6] text-[var(--cs-ink)] placeholder:text-[var(--cs-ink-2)]/70 outline-none"
                      />
                      {pinnedReferenceIds.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {pinnedReferenceIds.map((refId) => {
                            const refObj = references.find((r) => r.id === refId);
                            return (
                              <span
                                key={refId}
                                className="inline-flex max-w-[220px] items-center gap-1 rounded-full bg-[var(--cs-secondary-container)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--cs-on-secondary)]"
                              >
                                <Bookmark className="h-3 w-3 shrink-0" />
                                <span className="truncate">{refObj?.title || refId}</span>
                                <button
                                  type="button"
                                  onClick={() => togglePinnedReference(refId)}
                                  className="ml-0.5 rounded-full opacity-75 hover:opacity-100"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Clean non-colliding toolbar */}
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 px-1">
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                        <SkillSelect
                          compact
                          value={activeSkillId}
                          onChange={setActiveSkillId}
                          placement="top-start"
                          onOpenManage={() => {
                            setLauncherOpen(false);
                            setSettingsOpen(true, "skills");
                          }}
                          className="max-w-[148px] shrink-0"
                        />

                        <DesignSystemSelect
                          compact
                          value={activeDesignSystemId}
                          onChange={(nextId) => {
                            setActiveDesignSystemId(nextId);
                            void apiFetch("api/design-systems/config", {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ activeSystemId: nextId })
                            });
                          }}
                          placement="top-start"
                          onBeforeCreate={() => setLauncherOpen(false)}
                          className="max-w-[144px] shrink-0"
                        />

                        <button
                          type="button"
                          onClick={() => {
                            setLauncherOpen(false);
                            setSettingsOpen(true, "frames");
                          }}
                          className="inline-flex min-w-0 max-w-[168px] items-center gap-1.5 rounded-full bg-[var(--cs-surface)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                        >
                          <Link2 className="h-3 w-3 shrink-0 text-[var(--cs-primary)]" />
                          <span className="truncate">
                            {linkedPrototypes.length > 0
                              ? activeProto
                                ? activeProto.title
                                : `${linkedPrototypes.length} frames`
                              : activeConversationId
                                ? "Nuevo frame"
                                : agentapiAvailable
                                  ? "Nuevo chat"
                                  : "Sin chat"}
                          </span>
                        </button>

                        {!isSlashMode && isImpeccableReady && (
                          <button
                            type="button"
                            onClick={() => {
                              setText("/");
                              textareaRef.current?.focus();
                            }}
                            className="shrink-0 rounded-full bg-[var(--cs-surface)] px-2 py-1 font-mono text-[10px] font-medium text-[var(--cs-primary)] hover:bg-[var(--cs-surface-high)]"
                          >
                            /
                          </button>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <Tooltip
                          label="Adjuntar imagen de referencia (o pega con Ctrl+V)"
                          placement="top"
                        >
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className={`flex h-7 items-center gap-1 rounded-full px-2 text-[10.5px] font-medium transition ${
                              attachments.length > 0
                                ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                                : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                            }`}
                          >
                            <ImagePlus className="h-3.5 w-3.5" />
                            {attachments.length > 0 && <span>{attachments.length}</span>}
                          </button>
                        </Tooltip>

                        <Tooltip label="Cerrar" shortcut="ESC" placement="top">
                          <button
                            type="button"
                            onClick={() => setLauncherOpen(false)}
                            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>

                        <motion.button
                          whileTap={{ scale: 0.92 }}
                          type="submit"
                          disabled={(!text.trim() && attachments.length === 0) || sending || !isPromptReady}
                          className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-3.5 text-[11.5px] font-medium text-[var(--cs-on-primary)] transition hover:brightness-105 disabled:opacity-35"
                        >
                          <span>{sending ? "Enviando…" : "Enviar"}</span>
                          <ArrowUp className="h-3.5 w-3.5 stroke-[2.4]" />
                        </motion.button>
                      </div>
                    </div>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
