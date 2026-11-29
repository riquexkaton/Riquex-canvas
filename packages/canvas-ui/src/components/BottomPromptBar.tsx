import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowUp,
  Bookmark,
  ImagePlus,
  Layers,
  MessageSquareText,
  Monitor,
  MousePointerClick,
  Smartphone,
  Wand2,
  X
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { IMPECCABLE_COMMANDS, type ImpeccableCommand } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { ConcaveCorner } from "./ConcaveCorner";
import { Tooltip } from "./Tooltip";

const COLLAPSED_HEIGHT = 36;
const EXPANDED_WIDTH = 620;
const MAX_IMAGES = 4;
const MAX_IMAGE_DIM = 1024;

interface PromptAttachment {
  id: string;
  name: string;
  dataUrl: string;
}

function compressReferenceImage(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    if (!file.type.startsWith("image/")) {
      resolve(null);
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => {
      const rawUrl = typeof reader.result === "string" ? reader.result : null;
      if (!rawUrl) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(rawUrl);
      img.onload = () => {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(rawUrl);
          return;
        }
        const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));
        try {
          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(rawUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const webp = canvas.toDataURL("image/webp", 0.82);
          resolve(webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.84));
        } catch {
          resolve(rawUrl);
        }
      };
      img.src = rawUrl;
    };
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
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [interactive, setInteractive] = useState(true);
  const [editSelected, setEditSelected] = useState(true);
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
    playingPrototypeId,
    prototypes,
    selectedPrototypeIds,
    activeConversationId,
    agentapiAvailable,
    useCuratedReferences,
    references,
    pinnedReferenceIds,
    referenceMode,
    setActiveConversationId,
    togglePinnedReference,
    clearPinnedReferences,
    setReferenceMode,
    linkPrototypeReference,
    setLauncherOpen,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      launcherOpen: s.launcherOpen,
      playingPrototypeId: s.playingPrototypeId,
      prototypes: s.prototypes,
      selectedPrototypeIds: s.selectedPrototypeIds,
      activeConversationId: s.activeConversationId,
      agentapiAvailable: s.agentapiAvailable,
      useCuratedReferences: s.useCuratedReferences,
      references: s.references,
      pinnedReferenceIds: s.pinnedReferenceIds,
      referenceMode: s.referenceMode,
      setActiveConversationId: s.setActiveConversationId,
      togglePinnedReference: s.togglePinnedReference,
      clearPinnedReferences: s.clearPinnedReferences,
      setReferenceMode: s.setReferenceMode,
      linkPrototypeReference: s.linkPrototypeReference,
      setLauncherOpen: s.setLauncherOpen,
      showToast: s.showToast
    }))
  );

  const selectedProto =
    selectedPrototypeIds.length === 1
      ? prototypes.find((p) => p.id === selectedPrototypeIds[0]) ?? null
      : null;
  const linkedPrototypes = activeConversationId
    ? prototypes.filter((p) => p.linkedConversationId === activeConversationId)
    : [];
  const activeForImpeccable = selectedProto ?? linkedPrototypes[0] ?? null;

  useEffect(() => {
    setEditSelected(Boolean(selectedProto));
  }, [selectedProto?.id]);

  const targetProto = editSelected ? selectedProto : null;
  const isPromptReady = Boolean(activeConversationId || agentapiAvailable);

  const pinnedRefObjects = useMemo(
    () =>
      pinnedReferenceIds
        .map((id) => references.find((r) => r.id === id))
        .filter((r): r is NonNullable<typeof r> => Boolean(r)),
    [pinnedReferenceIds, references]
  );

  // Optional `/command` Impeccable autocomplete (runs ONLY when user types `/`)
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
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setLauncherOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [launcherOpen, setLauncherOpen]);

  useEffect(() => {
    if (!launcherOpen) return;
    const timer = window.setTimeout(() => textareaRef.current?.focus(), 60);
    return () => clearTimeout(timer);
  }, [launcherOpen]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(240, Math.max(60, el.scrollHeight))}px`;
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
  }, [text, pinnedRefObjects.length, referenceMode]);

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
  }, [
    launcherOpen,
    text,
    attachments.length,
    targetProto?.id,
    pinnedRefObjects.length,
    matchingCommands.length
  ]);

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
      if (file.size > 15 * 1024 * 1024) {
        showToast(`"${file.name}" supera 15 MB y fue omitida.`, "warn");
        continue;
      }
      const dataUrl = await compressReferenceImage(file);
      if (dataUrl) {
        next.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || "referencia.webp",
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
    if (!activeForImpeccable?.linkedConversationId && !activeConversationId) {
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
          prototypeId: activeForImpeccable?.id ?? null,
          conversationId: activeForImpeccable?.linkedConversationId ?? activeConversationId,
          customPrompt: extraPrompt || undefined
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.dispatched) {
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
          viewport,
          interactive,
          useCuratedReferences,
          pinnedReferenceIds,
          referenceMode,
          selectedPrototypeId: targetProto?.id ?? null,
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
        const createdList = Array.isArray(data.prototypes)
          ? data.prototypes
          : data.prototype
            ? [data.prototype]
            : [];
        const primaryPinnedId = pinnedReferenceIds[0] ?? null;
        for (const created of createdList) {
          if (created && typeof created.id === "string") {
            useCanvasStore.getState().upsertPrototype(created);
            if (primaryPinnedId) {
              linkPrototypeReference(created.id, primaryPinnedId);
            }
          }
        }
        if (createdList[0] && typeof createdList[0].id === "string") {
          useCanvasStore.getState().requestFocusPrototype(createdList[0].id);
        }
        setText("");
        setAttachments([]);
        clearPinnedReferences();
        setLauncherOpen(false);
        showToast(
          createdList.length > 1
            ? `Generando ${createdList.length} frames en paralelo…`
            : createdList.length === 1
              ? "Generando nuevo frame…"
              : targetProto
                ? `Editando "${targetProto.title}"…`
                : "Generando nuevo frame…",
          "success"
        );
      } else if (data.cancelled) {
        // Already cancelled via the Detener button during the grace window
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

  if (playingPrototypeId) return null;

  return (
    <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-[60] flex justify-center">
      <div
        ref={collapsedMeasureRef}
        aria-hidden="true"
        className="pointer-events-none invisible fixed -bottom-40 left-0 flex h-[36px] items-center gap-2 whitespace-nowrap px-4 text-[11.5px] font-medium"
      >
        <MessageSquareText className="h-3.5 w-3.5 shrink-0" />
        <span className="max-w-[200px] truncate">{collapsedPreview}</span>
        {pinnedRefObjects.length > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[9.5px]">
            <Bookmark className="h-2.5 w-2.5" />
            <span>
              {pinnedRefObjects.length}·{referenceMode === "faithful" ? "Fiel" : "Insp"}
            </span>
          </span>
        )}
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
          style={{ maxWidth: "calc(100vw - 108px)" }}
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
                  exit={{ opacity: 0, y: 3, transition: { duration: 0.08, ease: "easeOut" } }}
                  style={{ width: collapsedWidth, x: "-50%" }}
                  className="absolute bottom-0 left-1/2 flex h-[36px] items-center justify-center gap-2 whitespace-nowrap px-4 text-[11.5px] font-medium text-[var(--cs-ink-2)] transition-colors hover:text-[var(--cs-ink)]"
                >
                  <MessageSquareText className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                  <span className="max-w-[200px] truncate">{collapsedPreview}</span>
                  {pinnedRefObjects.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--cs-secondary-container)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--cs-on-secondary)]">
                      <Bookmark className="h-2.5 w-2.5" />
                      <span>
                        {pinnedRefObjects.length}·{referenceMode === "faithful" ? "Fiel" : "Insp"}
                      </span>
                    </span>
                  )}
                  <kbd className="rounded-[5px] bg-[var(--cs-surface)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--cs-ink-3)]">
                    /
                  </kbd>
                </motion.button>
              )}

              {launcherOpen && (
                <motion.form
                  ref={expandedMeasureRef}
                  key="bottom-expanded-content"
                  onSubmit={handleSubmit}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingFile(true);
                  }}
                  onDragLeave={() => setIsDraggingFile(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingFile(false);
                    if (e.dataTransfer.files?.length) {
                      void addImageFiles(e.dataTransfer.files);
                    }
                  }}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{
                    opacity: 1,
                    y: 0,
                    transition: { duration: 0.16, delay: 0.09, ease: [0.2, 0, 0, 1] }
                  }}
                  exit={{ opacity: 0, y: 4, transition: { duration: 0.08, ease: "easeOut" } }}
                  style={{ width: targetWidth, x: "-50%" }}
                  className={`absolute bottom-0 left-1/2 flex flex-col gap-2 px-4 pb-3 pt-3.5 ${
                    isDraggingFile ? "ring-2 ring-inset ring-[var(--cs-primary)]" : ""
                  }`}
                >
                  {/* Optional Impeccable slash command suggestions */}
                  {isSlashMode && matchingCommands.length > 0 && (
                    <div className="os-squircle flex flex-col gap-0.5 rounded-[16px] bg-[var(--cs-surface)] p-1.5">
                      {matchingCommands.map((cmd) => (
                        <button
                          key={cmd.id}
                          type="button"
                          onClick={() => void executeImpeccableCommand(cmd.id, slashRest)}
                          className="os-squircle flex items-center justify-between gap-2 rounded-[10px] px-2.5 py-1.5 text-left transition hover:bg-[var(--cs-surface-high)]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <Wand2 className="h-3 w-3 shrink-0 text-[var(--cs-primary)]" />
                            <code className="font-mono text-[11px] font-semibold text-[var(--cs-primary)]">
                              /{cmd.id}
                            </code>
                            <span className="truncate text-[11px] text-[var(--cs-ink-2)]">
                              {cmd.shortDesc}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Pinned References from Biblioteca de Buen Gusto + Faithful/Inspire Mode Toggle */}
                  {pinnedRefObjects.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="inline-flex h-6 items-center rounded-full bg-[var(--cs-surface)] p-0.5 text-[10px] font-semibold">
                        <Tooltip
                          label="Modo Fiel"
                          description="Lee la captura Retina, Google Fonts, tokens reales y skeleton.html para replicar con máxima fidelidad."
                          placement="top"
                        >
                          <button
                            type="button"
                            onClick={() => setReferenceMode("faithful")}
                            className={`h-5 rounded-full px-2 transition ${
                              referenceMode === "faithful"
                                ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                                : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                            }`}
                          >
                            Fiel
                          </button>
                        </Tooltip>
                        <Tooltip
                          label="Modo Inspiración"
                          description="Toma ritmo, proporciones y jerarquía adaptando paleta y marca."
                          placement="top"
                        >
                          <button
                            type="button"
                            onClick={() => setReferenceMode("inspire")}
                            className={`h-5 rounded-full px-2 transition ${
                              referenceMode === "inspire"
                                ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                                : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                            }`}
                          >
                            Inspiración
                          </button>
                        </Tooltip>
                      </div>

                      {pinnedRefObjects.map((ref) => (
                        <span
                          key={ref.id}
                          className="inline-flex h-6 max-w-[200px] items-center gap-1 rounded-full bg-[var(--cs-surface)] pl-2 pr-1 text-[10.5px] font-medium text-[var(--cs-ink)]"
                        >
                          <Bookmark className="h-2.5 w-2.5 shrink-0 text-[var(--cs-primary)]" />
                          <span className="truncate">{ref.title}</span>
                          <button
                            type="button"
                            onClick={() => togglePinnedReference(ref.id)}
                            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[var(--cs-ink-3)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {attachments.map((att) => (
                        <div
                          key={att.id}
                          className="group relative h-12 w-12 overflow-hidden rounded-[12px] border border-[var(--cs-outline)] bg-[var(--cs-surface)]"
                        >
                          <img
                            src={att.dataUrl}
                            alt={att.name}
                            className="h-full w-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => removeAttachment(att.id)}
                            className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition group-hover:opacity-100"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <textarea
                    ref={textareaRef}
                    rows={2}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onPaste={(e) => {
                      const files = Array.from(e.clipboardData.items)
                        .filter((item) => item.type.startsWith("image/"))
                        .map((item) => item.getAsFile())
                        .filter((f): f is File => Boolean(f));
                      if (files.length > 0) {
                        e.preventDefault();
                        void addImageFiles(files);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void handleSubmit();
                      } else if (e.key === "Escape") {
                        setLauncherOpen(false);
                      }
                    }}
                    placeholder={
                      targetProto
                        ? `¿Qué quieres cambiar en "${targetProto.title}"? (o usa /polish, /audit)…`
                        : "Describe la página o dashboard (puedes pegar imágenes o usar /comandos)…"
                    }
                    className="w-full resize-none bg-transparent text-[12.5px] leading-relaxed text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                  />

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files) void addImageFiles(e.target.files);
                          e.target.value = "";
                        }}
                      />
                      <Tooltip label="Adjuntar imagen de referencia" placement="top">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="flex h-7 items-center gap-1.5 rounded-full bg-[var(--cs-surface)] px-2.5 text-[11px] font-medium text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                        >
                          <ImagePlus className="h-3.5 w-3.5" />
                          <span>Imagen</span>
                        </button>
                      </Tooltip>

                      {targetProto ? (
                        <div className="flex h-7 max-w-[230px] items-center gap-1 rounded-full bg-[var(--cs-secondary-container)] pl-2.5 pr-1 text-[11px] font-medium text-[var(--cs-on-secondary)]">
                          <span className="truncate">Editando: {targetProto.title}</span>
                          <button
                            type="button"
                            title="Crear frame nuevo en vez de editar"
                            onClick={() => setEditSelected(false)}
                            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full hover:bg-black/15"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-0.5 rounded-full bg-[var(--cs-surface)] p-0.5">
                          <button
                            type="button"
                            onClick={() => setViewport("desktop")}
                            className={`flex h-6 items-center gap-1 rounded-full px-2 text-[10.5px] font-medium transition ${
                              viewport === "desktop"
                                ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                                : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                            }`}
                          >
                            <Monitor className="h-3 w-3" />
                            <span>Desktop</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setViewport("mobile")}
                            className={`flex h-6 items-center gap-1 rounded-full px-2 text-[10.5px] font-medium transition ${
                              viewport === "mobile"
                                ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                                : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                            }`}
                          >
                            <Smartphone className="h-3 w-3" />
                            <span>Mobile</span>
                          </button>
                        </div>
                      )}

                      {!targetProto && (
                        <Tooltip
                          label={interactive ? "Modo interactivo" : "Modo estático (página completa)"}
                          description={
                            interactive
                              ? "Viewport fijo con scroll e interacciones. Clic para cambiar a página completa."
                              : "Muestra toda la página completa en el canvas sin scroll interno."
                          }
                          placement="top"
                        >
                          <button
                            type="button"
                            onClick={() => setInteractive((v) => !v)}
                            className={`flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[10.5px] font-medium transition ${
                              interactive
                                ? "bg-[var(--cs-surface)] text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                : "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                            }`}
                          >
                            {interactive ? (
                              <MousePointerClick className="h-3 w-3" />
                            ) : (
                              <Layers className="h-3 w-3" />
                            )}
                            <span>{interactive ? "Interactivo" : "Estático"}</span>
                          </button>
                        </Tooltip>
                      )}
                    </div>

                    <motion.button
                      whileTap={{ scale: 0.9 }}
                      type="submit"
                      disabled={(!text.trim() && attachments.length === 0) || sending}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--cs-primary)] text-[var(--cs-on-primary)] transition hover:brightness-105 disabled:opacity-35"
                    >
                      <ArrowUp className="h-3.5 w-3.5 stroke-[2.4]" />
                    </motion.button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
