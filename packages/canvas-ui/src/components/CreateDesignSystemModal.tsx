import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  AppWindow,
  CheckCircle2,
  Focus,
  Globe,
  ImagePlus,
  Loader2,
  Palette,
  Save,
  Sparkles,
  Trash2,
  X
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type {
  DesignSystemDescriptor,
  DesignSystemMode,
  DesignSystemOrigin,
  DesignSystemsResponse,
  DesignSystemValidationReport,
  PrototypeMeta,
  SampledImagePalette
} from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { samplePaletteFromImages } from "../lib/imagePalette";
import { M3_SPRING_FAST } from "../lib/motion";
import { confirmDeleteDesignSystem } from "../lib/resourceActions";

const MAX_REF_IMAGES = 6;

interface RefImageItem {
  id: string;
  name: string;
  label: string;
  dataUrl: string;
}

function readImageFile(file: File): Promise<string | null> {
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

export function CreateDesignSystemModal() {
  const {
    designSystemModal,
    prototypes,
    activeConversationId,
    setDesignSystemModal,
    setDesignSystemsState,
    upsertPrototype,
    requestFocusPrototype,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      designSystemModal: s.designSystemModal,
      prototypes: s.prototypes,
      activeConversationId: s.activeConversationId,
      setDesignSystemModal: s.setDesignSystemModal,
      setDesignSystemsState: s.setDesignSystemsState,
      upsertPrototype: s.upsertPrototype,
      requestFocusPrototype: s.requestFocusPrototype,
      showToast: s.showToast
    }))
  );

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Create state
  const [origin, setOrigin] = useState<DesignSystemOrigin>("prompt");
  const [name, setName] = useState("");
  const [mode, setMode] = useState<DesignSystemMode>("dark");
  const [prompt, setPrompt] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourcePrototypeId, setSourcePrototypeId] = useState("");
  const [refImages, setRefImages] = useState<RefImageItem[]>([]);
  const [sampledPalette, setSampledPalette] = useState<SampledImagePalette | null>(null);
  const [samplingPalette, setSamplingPalette] = useState(false);
  const [isDraggingImg, setIsDraggingImg] = useState(false);
  const [createSpecimenFrame, setCreateSpecimenFrame] = useState(true);
  const [setAsActive, setSetAsActive] = useState(true);

  // Edit state
  const [editingSystem, setEditingSystem] = useState<DesignSystemDescriptor | null>(null);
  const [validation, setValidation] = useState<DesignSystemValidationReport | null>(null);
  const [editTab, setEditTab] = useState<"tokens" | "doc">("tokens");
  const [tokensCss, setTokensCss] = useState("");
  const [designMd, setDesignMd] = useState("");
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!designSystemModal) return;
    setSaving(false);

    if (designSystemModal.mode === "create") {
      setEditingSystem(null);
      setValidation(null);
      const initialOrigin = designSystemModal.origin ?? "prompt";
      setOrigin(initialOrigin);
      const initialProto = designSystemModal.sourcePrototypeId ?? prototypes[0]?.id ?? "";
      setSourcePrototypeId(initialProto);
      const protoTitle = prototypes.find((p) => p.id === initialProto)?.title;
      setName(
        initialOrigin === "frame" && protoTitle
          ? `${protoTitle.replace(/\s+—.*$/, "").trim()} System`
          : ""
      );
      setMode("dark");
      setPrompt("");
      setSourceUrl("");
      setRefImages([]);
      setSampledPalette(null);
      setCreateSpecimenFrame(true);
      setSetAsActive(true);
      return;
    }

    setLoadingFiles(true);
    setEditTab("tokens");
    void apiFetch(`api/design-systems/${encodeURIComponent(designSystemModal.systemId)}/files`)
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            system: DesignSystemDescriptor;
            tokensCss: string;
            designMd: string;
            validation?: DesignSystemValidationReport | null;
          } | null
        ) => {
          if (data) {
            setEditingSystem(data.system);
            setTokensCss(data.tokensCss);
            setDesignMd(data.designMd);
            setValidation(data.validation ?? null);
          }
        }
      )
      .finally(() => setLoadingFiles(false));
  }, [designSystemModal, prototypes]);

  // Live pixel sampling whenever reference images change
  useEffect(() => {
    if (origin !== "images" || refImages.length === 0) {
      setSampledPalette(null);
      return;
    }
    let cancelled = false;
    setSamplingPalette(true);
    void samplePaletteFromImages(refImages.map((i) => i.dataUrl))
      .then((res) => {
        if (!cancelled) {
          setSampledPalette(res);
          if (res?.detectedMode) setMode(res.detectedMode);
        }
      })
      .finally(() => {
        if (!cancelled) setSamplingPalette(false);
      });
    return () => {
      cancelled = true;
    };
  }, [origin, refImages]);

  const addRefImageFiles = async (files: FileList | File[]) => {
    const imgs = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) return;
    const slots = Math.max(0, MAX_REF_IMAGES - refImages.length);
    if (slots === 0) {
      showToast(`Máximo ${MAX_REF_IMAGES} imágenes de referencia.`, "info");
      return;
    }
    const next: RefImageItem[] = [];
    for (const file of imgs.slice(0, slots)) {
      if (file.size > 12 * 1024 * 1024) {
        showToast(`"${file.name}" supera 12 MB y fue omitida.`, "warn");
        continue;
      }
      const dataUrl = await readImageFile(file);
      if (dataUrl) {
        next.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || "captura.png",
          label: "",
          dataUrl
        });
      }
    }
    if (next.length > 0) {
      setRefImages((prev) => [...prev, ...next].slice(0, MAX_REF_IMAGES));
    }
  };

  // Support Ctrl+V image pasting anywhere in the modal while on "Desde Imágenes"
  useEffect(() => {
    if (!designSystemModal || designSystemModal.mode !== "create" || origin !== "images") return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        void addRefImageFiles(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [designSystemModal, origin, refImages.length]);

  useEffect(() => {
    if (!designSystemModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDesignSystemModal(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [designSystemModal, setDesignSystemModal]);

  const close = () => setDesignSystemModal(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !name.trim()) return;
    if (origin === "prompt" && !prompt.trim()) {
      showToast("Describe la paleta, tipografía y estilo del Design System.", "warn");
      return;
    }
    if (origin === "frame" && !sourcePrototypeId) {
      showToast("Selecciona un frame existente para extraer su Design System.", "warn");
      return;
    }
    if (origin === "images" && refImages.length === 0) {
      showToast("Adjunta o pega (Ctrl+V) al menos 1 imagen de referencia.", "warn");
      return;
    }
    if (origin === "url" && !sourceUrl.trim()) {
      showToast("Ingresa la URL del sitio web para extraer su Design System.", "warn");
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch("api/design-systems", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          origin,
          mode,
          prompt: prompt.trim() || undefined,
          sourceUrl: origin === "url" ? sourceUrl.trim() : null,
          sourcePrototypeId: origin === "frame" ? sourcePrototypeId : null,
          images:
            origin === "images"
              ? refImages.map((img) => ({
                  name: img.name,
                  label: img.label.trim() || undefined,
                  dataUrl: img.dataUrl
                }))
              : undefined,
          sampledPalette: origin === "images" ? sampledPalette : null,
          conversationId: activeConversationId,
          createSpecimenFrame,
          setAsActive
        })
      });
      const data = await res.json().catch(() => ({}));
      if (data.state) {
        setDesignSystemsState(data.state as DesignSystemsResponse);
      }
      if (data.specimenPrototype) {
        upsertPrototype(data.specimenPrototype as PrototypeMeta);
        requestFocusPrototype((data.specimenPrototype as PrototypeMeta).id);
      }
      if (res.ok && data.dispatched) {
        showToast(`Antigravity está creando "${name.trim()}"…`, "success");
        close();
      } else {
        showToast(data.reason || data.error || "No se pudo crear el Design System.", "warn");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingSystem || saving) return;
    setSaving(true);
    try {
      const res = await apiFetch(
        `api/design-systems/${encodeURIComponent(editingSystem.id)}/files`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tokensCss, designMd })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.state) setDesignSystemsState(data.state as DesignSystemsResponse);
        if (data.system) setEditingSystem(data.system as DesignSystemDescriptor);
        if (data.validation) setValidation(data.validation as DesignSystemValidationReport);
        showToast(`Design System "${editingSystem.name}" actualizado`, "success");
        close();
      } else {
        showToast(data.error || "No se pudo guardar.", "warn");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!editingSystem) return;
    confirmDeleteDesignSystem(editingSystem, {
      onDeleted: () => close()
    });
  };

  return (
    <AnimatePresence>
      {designSystemModal && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={close}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={M3_SPRING_FAST}
            onClick={(e) => e.stopPropagation()}
            className="os-squircle w-full max-w-[540px] rounded-[28px] bg-[var(--cs-shell)] p-5 text-[var(--cs-ink)]"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Palette className="h-4 w-4 text-[var(--cs-primary)]" />
                <h2 className="text-[14px] font-semibold">
                  {designSystemModal.mode === "create"
                    ? "Nuevo Design System"
                    : editingSystem?.name || "Editar Design System"}
                </h2>
              </div>
              <button
                type="button"
                onClick={close}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface)] hover:text-[var(--cs-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {designSystemModal.mode === "create" ? (
              <form onSubmit={handleCreate} className="mt-4 flex flex-col gap-3.5">
                <div className="os-squircle grid grid-cols-4 gap-1 rounded-[16px] bg-[var(--cs-surface)] p-1">
                  {(
                    [
                      { id: "prompt" as const, label: "Prompt", icon: Sparkles },
                      { id: "url" as const, label: "Desde URL", icon: Globe },
                      { id: "frame" as const, label: "De Frame", icon: AppWindow },
                      { id: "images" as const, label: "Imágenes", icon: ImagePlus }
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setOrigin(id)}
                      className={`os-squircle flex items-center justify-center gap-1.5 rounded-[12px] py-2 text-[11px] font-medium transition ${
                        origin === id
                          ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                          : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-[1fr_auto] gap-2.5">
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-[var(--cs-ink-2)]">
                      Nombre
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ej. Studio Obsidian, Editorial Papel, Fintech Cobre…"
                      className="os-squircle w-full rounded-[14px] bg-[var(--cs-surface)] px-3.5 py-2.5 text-[13px] text-[var(--cs-ink)] placeholder:text-[var(--cs-ink-3)] outline-none focus:bg-[var(--cs-surface-high)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-[var(--cs-ink-2)]">
                      Modo
                    </label>
                    <div className="os-squircle flex rounded-[14px] bg-[var(--cs-surface)] p-1">
                      {(
                        [
                          { id: "dark" as const, label: "Oscuro" },
                          { id: "light" as const, label: "Claro" }
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setMode(m.id)}
                          className={`os-squircle rounded-[10px] px-2.5 py-1.5 text-[11px] font-medium transition ${
                            mode === m.id
                              ? "bg-[var(--cs-surface-high)] text-[var(--cs-primary)]"
                              : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {origin === "url" && (
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-[var(--cs-ink-2)]">
                      URL del sitio existente (extraído con designlang)
                    </label>
                    <input
                      type="text"
                      required
                      value={sourceUrl}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSourceUrl(val);
                        if (!name.trim()) {
                          try {
                            const host = new URL(
                              /^https?:\/\//i.test(val.trim()) ? val.trim() : `https://${val.trim()}`
                            ).hostname.replace(/^www\./i, "");
                            if (host.includes(".")) {
                              const base = host.split(".")[0];
                              if (base && base.length >= 2) {
                                setName(`${base.charAt(0).toUpperCase()}${base.slice(1)} System`);
                              }
                            }
                          } catch {
                            // wait until valid domain
                          }
                        }
                      }}
                      placeholder="https://linear.app"
                      className="os-squircle w-full rounded-[14px] bg-[var(--cs-surface)] px-3.5 py-2.5 font-mono text-[12.5px] text-[var(--cs-ink)] placeholder:text-[var(--cs-ink-3)] outline-none focus:bg-[var(--cs-surface-high)]"
                    />
                    <p className="mt-1.5 text-[10.5px] text-[var(--cs-ink-3)]">
                      Extrae colores, tipografía, radios, sombras y patrones reales del sitio usando{" "}
                      <span className="font-mono text-[var(--cs-ink-2)]">designlang</span> y los mapea a tokens{" "}
                      <span className="font-mono text-[var(--cs-ink-2)]">--ds-*</span>.
                    </p>
                  </div>
                )}

                {origin === "frame" && (
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-[var(--cs-ink-2)]">
                      Frame origen
                    </label>
                    {prototypes.length === 0 ? (
                      <div className="os-squircle rounded-[14px] bg-[var(--cs-surface)] px-3.5 py-2.5 text-[12px] text-[var(--cs-ink-3)]">
                        No hay frames en el canvas todavía.
                      </div>
                    ) : (
                      <select
                        value={sourcePrototypeId}
                        onChange={(e) => setSourcePrototypeId(e.target.value)}
                        className="os-squircle w-full rounded-[14px] bg-[var(--cs-surface)] px-3.5 py-2.5 text-[12.5px] text-[var(--cs-ink)] outline-none"
                      >
                        {prototypes.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                {origin === "images" && (
                  <div className="flex flex-col gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          void addRefImageFiles(e.target.files);
                        }
                        e.target.value = "";
                      }}
                    />
                    <div
                      onDragOver={(e) => {
                        if (e.dataTransfer?.types.includes("Files")) {
                          e.preventDefault();
                          setIsDraggingImg(true);
                        }
                      }}
                      onDragLeave={() => setIsDraggingImg(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDraggingImg(false);
                        if (e.dataTransfer?.files?.length) {
                          void addRefImageFiles(e.dataTransfer.files);
                        }
                      }}
                      className={`os-squircle rounded-[16px] border border-dashed p-3 transition ${
                        isDraggingImg
                          ? "border-[var(--cs-primary)] bg-[var(--cs-surface-high)]"
                          : "border-[var(--cs-outline-strong)] bg-[var(--cs-surface)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block text-[11.5px] font-medium text-[var(--cs-ink)]">
                            Capturas de referencia ({refImages.length}/{MAX_REF_IMAGES})
                          </span>
                          <span className="block text-[10px] text-[var(--cs-ink-3)]">
                            Arrastra, selecciona o pega con Ctrl+V — mediremos los hex exactos de los píxeles
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={refImages.length >= MAX_REF_IMAGES}
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--cs-surface-high)] px-3 py-1.5 text-[11px] font-medium text-[var(--cs-primary)] transition hover:brightness-110 disabled:opacity-40"
                        >
                          <ImagePlus className="h-3.5 w-3.5" />
                          <span>Añadir</span>
                        </button>
                      </div>

                      {refImages.length > 0 && (
                        <div className="mt-2.5 grid grid-cols-3 gap-2">
                          {refImages.map((img) => (
                            <div
                              key={img.id}
                              className="os-squircle overflow-hidden rounded-[12px] bg-[var(--cs-shell)] p-1"
                            >
                              <div className="relative h-16 w-full overflow-hidden rounded-[9px]">
                                <img
                                  src={img.dataUrl}
                                  alt={img.name}
                                  className="h-full w-full object-cover"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRefImages((prev) => prev.filter((x) => x.id !== img.id))
                                  }
                                  title="Quitar imagen"
                                  className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/75 text-white hover:bg-[var(--cs-coral)]"
                                >
                                  <X className="h-2.5 w-2.5" />
                                </button>
                              </div>
                              <input
                                type="text"
                                value={img.label}
                                onChange={(e) =>
                                  setRefImages((prev) =>
                                    prev.map((x) =>
                                      x.id === img.id ? { ...x, label: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="Etiqueta (ej. Home)"
                                className="mt-1 w-full bg-transparent px-1 text-[10px] text-[var(--cs-ink)] placeholder:text-[var(--cs-ink-3)] outline-none"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Live pixel-sampled palette preview bar */}
                    {(samplingPalette || sampledPalette) && (
                      <div className="os-squircle flex items-center justify-between gap-2 rounded-[14px] bg-[var(--cs-surface)] px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-medium text-[var(--cs-ink-2)]">
                            {samplingPalette ? "Muestreando píxeles…" : "Paleta medida:"}
                          </span>
                          {sampledPalette &&
                            [
                              { label: "bg", hex: sampledPalette.bg },
                              { label: "surface", hex: sampledPalette.surface },
                              { label: "ink", hex: sampledPalette.ink },
                              { label: "accent", hex: sampledPalette.accent },
                              ...(sampledPalette.accent2
                                ? [{ label: "accent2", hex: sampledPalette.accent2 }]
                                : [])
                            ].map((sw) => (
                              <span
                                key={sw.label}
                                title={`${sw.label}: ${sw.hex}`}
                                className="h-4 w-4 rounded-full border border-white/20"
                                style={{ backgroundColor: sw.hex }}
                              />
                            ))}
                        </div>
                        {sampledPalette && (
                          <span className="font-mono text-[9.5px] text-[var(--cs-ink-3)]">
                            {sampledPalette.detectedMode === "dark" ? "Oscuro" : "Claro"} ·{" "}
                            {sampledPalette.bg} / {sampledPalette.accent}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-[var(--cs-ink-2)]">
                    {origin === "url"
                      ? "Notas opcionales (ej. qué secciones o modo priorizar del sitio)"
                      : origin === "images"
                        ? "Notas opcionales (ej. qué priorizar o ignorar de las capturas)"
                        : origin === "frame"
                          ? "Ajustes opcionales al extraer"
                          : "Describe la identidad visual, paleta, fuentes y componentes"}
                  </label>
                  <textarea
                    rows={origin === "images" || origin === "url" ? 2 : 4}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder={
                      origin === "url"
                        ? "Ej. Captura fielmente el tema oscuro, los botones y la escala tipográfica; ignora los banners promocionales…"
                        : origin === "images"
                          ? "Ej. Usa el fondo y botones de la captura 1, y el estilo de tablas de la captura 2. Ignora los colores de las fotos…"
                          : origin === "frame"
                            ? "Ej. Mantén la paleta exacta, formaliza una escala de 6 tamaños y define variantes de botones e inputs…"
                            : "Ej. Design system minimalista editorial cálido: fondo marfil papel #f7f4ee, tinta grafito #141311, acento terracota #d94e2a, Newsreader + Bricolage Grotesque…"
                    }
                    className="os-squircle w-full resize-none rounded-[16px] bg-[var(--cs-surface)] px-3.5 py-3 text-[13px] leading-relaxed text-[var(--cs-ink)] placeholder:text-[var(--cs-ink-3)] outline-none focus:bg-[var(--cs-surface-high)]"
                  />
                </div>

                <div className="os-squircle flex flex-col gap-2 rounded-[16px] bg-[var(--cs-surface)] px-3.5 py-2.5 text-[11.5px] text-[var(--cs-ink-2)]">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={createSpecimenFrame}
                      onChange={(e) => setCreateSpecimenFrame(e.target.checked)}
                      className="accent-[var(--cs-primary)]"
                    />
                    <span>Crear frame Style Guide vivo (swatches, tipografía y componentes)</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={setAsActive}
                      onChange={(e) => setSetAsActive(e.target.checked)}
                      className="accent-[var(--cs-primary)]"
                    />
                    <span>Activar como Design System del proyecto</span>
                  </label>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={close}
                    className="rounded-full px-4 py-2 text-[12px] font-medium text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface)] hover:text-[var(--cs-ink)]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving || !name.trim()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-4 py-2 text-[12px] font-semibold text-[var(--cs-on-primary)] transition hover:brightness-105 disabled:opacity-45"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>
                      {origin === "url"
                        ? "Extraer de URL"
                        : origin === "images"
                          ? "Extraer de Imágenes"
                          : origin === "frame"
                            ? "Extraer Design System"
                            : "Crear Design System"}
                    </span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-4 flex flex-col gap-3">
                {loadingFiles ? (
                  <div className="flex items-center justify-center py-12 text-[12px] text-[var(--cs-ink-2)]">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--cs-primary)]" />
                    Cargando tokens…
                  </div>
                ) : (
                  <>
                    {editingSystem && (
                      <div className="os-squircle flex items-center justify-between gap-3 rounded-[16px] bg-[var(--cs-surface)] px-3.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          {[
                            editingSystem.preview.bg,
                            editingSystem.preview.surface,
                            editingSystem.preview.ink,
                            editingSystem.preview.accent,
                            editingSystem.preview.accent2
                          ]
                            .filter(Boolean)
                            .map((hex, i) => (
                              <span
                                key={i}
                                title={hex}
                                className="h-5 w-5 rounded-full border border-white/15"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                        </div>
                        <div className="min-w-0 flex-1 truncate text-right text-[11px] text-[var(--cs-ink-2)]">
                          {editingSystem.preview.fontDisplay} · {editingSystem.preview.fontSans}
                        </div>
                      </div>
                    )}

                    {validation && (
                      <div className="os-squircle flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[var(--cs-surface)] px-3 py-2 text-[10.5px]">
                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--cs-ink)]">
                          {validation.ok ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
                          ) : (
                            <AlertTriangle className="h-3.5 w-3.5 text-[var(--cs-amber)]" />
                          )}
                          <span>
                            Validación WCAG & Tokens: {validation.score}/100
                          </span>
                        </span>
                        <span className="truncate text-[10px] text-[var(--cs-ink-3)]">
                          {validation.checks
                            .filter((c) => !c.ok)
                            .map((c) => `${c.label}: ${c.detail}`)
                            .join(" · ") || "Contraste AA y tokens obligatorios OK"}
                        </span>
                      </div>
                    )}

                    <div className="os-squircle grid grid-cols-2 gap-1 rounded-[14px] bg-[var(--cs-surface)] p-1">
                      <button
                        type="button"
                        onClick={() => setEditTab("tokens")}
                        className={`os-squircle rounded-[10px] py-1.5 text-[11.5px] font-medium transition ${
                          editTab === "tokens"
                            ? "bg-[var(--cs-surface-high)] text-[var(--cs-primary)]"
                            : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                        }`}
                      >
                        tokens.css
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditTab("doc")}
                        className={`os-squircle rounded-[10px] py-1.5 text-[11.5px] font-medium transition ${
                          editTab === "doc"
                            ? "bg-[var(--cs-surface-high)] text-[var(--cs-primary)]"
                            : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                        }`}
                      >
                        DESIGN.md
                      </button>
                    </div>

                    <textarea
                      rows={12}
                      value={editTab === "tokens" ? tokensCss : designMd}
                      onChange={(e) =>
                        editTab === "tokens"
                          ? setTokensCss(e.target.value)
                          : setDesignMd(e.target.value)
                      }
                      className="os-squircle w-full resize-y rounded-[16px] bg-[var(--cs-surface)] px-3.5 py-3 font-mono text-[12px] leading-relaxed text-[var(--cs-ink)] outline-none"
                    />

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5">
                        {editingSystem?.specimenPrototypeId && (
                          <button
                            type="button"
                            onClick={() => {
                              requestFocusPrototype(editingSystem.specimenPrototypeId!);
                              close();
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cs-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                          >
                            <Focus className="h-3 w-3 text-[var(--cs-primary)]" />
                            <span>Ver Style Guide</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDelete()}
                          className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-medium text-[var(--cs-coral)] hover:bg-[var(--cs-coral)]/15"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Eliminar</span>
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={close}
                          className="rounded-full px-4 py-1.5 text-[12px] font-medium text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface)]"
                        >
                          Cerrar
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleSaveEdit()}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-4 py-1.5 text-[12px] font-semibold text-[var(--cs-on-primary)]"
                        >
                          <Save className="h-3.5 w-3.5" />
                          <span>Guardar</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
