import fs from "node:fs/promises";
import path from "node:path";
import chokidar from "chokidar";
import { PrototypeMeta, VIEWPORT_DIMENSIONS, WsEvent } from "@riquex/shared";
import { CanvasStore, detectPrototypeMetaFromHtml } from "./store.js";

export type PrototypeSuppressScope = "all" | "meta";

const suppressedPrototypes = new Map<string, number>();
const cancelledPrototypes = new Map<string, number>();
const activeDebounceMap = new Map<string, NodeJS.Timeout>();
const activePendingFilesMap = new Map<string, Set<string>>();
let suppressedSettingsUntil = 0;
let suppressedCommentsUntil = 0;

export function suppressPrototypeWatcher(
  prototypeId: string,
  ttlMs = 500,
  scope: PrototypeSuppressScope = "all"
): void {
  suppressedPrototypes.set(`${prototypeId}:${scope}`, Date.now() + ttlMs);
}

export function suppressSettingsWatcher(ttlMs = 600): void {
  suppressedSettingsUntil = Date.now() + ttlMs;
}

export function suppressCommentsWatcher(ttlMs = 600): void {
  suppressedCommentsUntil = Date.now() + ttlMs;
}

function isPrototypeFileSuppressed(prototypeId: string, fileName: string): boolean {
  const now = Date.now();
  const allKey = `${prototypeId}:all`;
  const allUntil = suppressedPrototypes.get(allKey);
  if (allUntil) {
    if (now < allUntil) return true;
    suppressedPrototypes.delete(allKey);
  }
  if (fileName === "prototype.json") {
    const metaKey = `${prototypeId}:meta`;
    const metaUntil = suppressedPrototypes.get(metaKey);
    if (metaUntil) {
      if (now < metaUntil) return true;
      suppressedPrototypes.delete(metaKey);
    }
  }
  return false;
}

export function markPrototypeCancelled(prototypeId: string, ttlMs = 120_000): void {
  cancelledPrototypes.set(prototypeId, Date.now() + ttlMs);
}

export function clearPrototypeCancelled(prototypeId: string): void {
  cancelledPrototypes.delete(prototypeId);
}

export function isPrototypeCancelled(prototypeId: string): boolean {
  const until = cancelledPrototypes.get(prototypeId);
  if (!until) return false;
  if (Date.now() > until) {
    cancelledPrototypes.delete(prototypeId);
    return false;
  }
  return true;
}

export function clearPendingWatcherEvents(prototypeId: string): void {
  const existingTimer = activeDebounceMap.get(prototypeId);
  if (existingTimer) {
    clearTimeout(existingTimer);
    activeDebounceMap.delete(prototypeId);
  }
  activePendingFilesMap.delete(prototypeId);
}

export function startPrototypeWatcher(
  store: CanvasStore,
  broadcast: (event: WsEvent) => void,
  options?: {
    uiDistDir?: string;
    getActiveConversationId?: () => string | null;
    onPrototypeDirDeleted?: (prototypeId: string) => void;
    onPrototypeChanged?: (prototypeId: string, linkedConversationId: string | null) => void;
    shouldDeferCompletion?: (prototypeId: string, meta: PrototypeMeta) => boolean;
    onDeferredFileChange?: (prototypeId: string, meta: PrototypeMeta) => void;
  }
) {
  const debounceMap = activeDebounceMap;
  const pendingFilesMap = activePendingFilesMap;
  let uiReloadTimer: NodeJS.Timeout | null = null;
  let settingsTimer: NodeJS.Timeout | null = null;
  let commentsTimer: NodeJS.Timeout | null = null;
  const resolvedUiIndex = options?.uiDistDir
    ? path.resolve(options.uiDistDir, "index.html")
    : null;
  const resolvedSettingsFile = path.resolve(store.settingsFile);
  const resolvedCommentsFile = path.resolve(store.commentsFile);

  const watchTargets = [store.prototypesDir, resolvedSettingsFile, resolvedCommentsFile];
  if (resolvedUiIndex) {
    watchTargets.push(resolvedUiIndex);
  }

  const watcher = chokidar.watch(watchTargets, {
    ignoreInitial: true,
    awaitWriteFinish: {
      stabilityThreshold: 30,
      pollInterval: 20
    }
  });

  const handleFileEvent = (filePath: string) => {
    const normalized = path.resolve(filePath);

    if (resolvedUiIndex && normalized === resolvedUiIndex) {
      if (uiReloadTimer) clearTimeout(uiReloadTimer);
      uiReloadTimer = setTimeout(() => {
        uiReloadTimer = null;
        broadcast({ type: "ui:reload", timestamp: Date.now() });
      }, 180);
      return;
    }

    if (normalized === resolvedSettingsFile) {
      if (Date.now() < suppressedSettingsUntil) return;
      if (settingsTimer) clearTimeout(settingsTimer);
      settingsTimer = setTimeout(async () => {
        settingsTimer = null;
        const settings = await store.readSettings();
        broadcast({ type: "settings:updated", settings });
      }, 60);
      return;
    }

    if (normalized === resolvedCommentsFile) {
      if (Date.now() < suppressedCommentsUntil) return;
      if (commentsTimer) clearTimeout(commentsTimer);
      commentsTimer = setTimeout(async () => {
        commentsTimer = null;
        const comments = await store.listComments();
        broadcast({ type: "comments:sync", comments });
      }, 60);
      return;
    }

    const relToProtos = path.relative(store.prototypesDir, normalized);
    if (relToProtos.startsWith("..")) return;
    const segments = relToProtos.split(path.sep);
    const prototypeId = segments[0];
    if (!prototypeId) return;

    if (isPrototypeCancelled(prototypeId)) {
      void fs.rm(store.prototypeDir(prototypeId), { recursive: true, force: true }).catch(() => {});
      return;
    }

    const fileName = path.basename(normalized);
    if (isPrototypeFileSuppressed(prototypeId, fileName)) {
      return;
    }

    const relFile = segments.slice(1).join("/");
    const fileSet = pendingFilesMap.get(prototypeId) ?? new Set<string>();
    fileSet.add(relFile);
    pendingFilesMap.set(prototypeId, fileSet);

    const existingTimer = debounceMap.get(prototypeId);
    if (existingTimer) clearTimeout(existingTimer);

    debounceMap.set(
      prototypeId,
      setTimeout(async () => {
        debounceMap.delete(prototypeId);
        const changedFiles = Array.from(pendingFilesMap.get(prototypeId) ?? []);
        pendingFilesMap.delete(prototypeId);
        if (changedFiles.length === 0) return;

        if (isPrototypeCancelled(prototypeId)) {
          void fs.rm(store.prototypeDir(prototypeId), { recursive: true, force: true }).catch(() => {});
          return;
        }

        const nonMetaFiles = changedFiles.filter((f) => path.basename(f) !== "prototype.json");
        if (nonMetaFiles.length === 0) {
          const meta = await store.getPrototype(prototypeId);
          if (meta) {
            broadcast({ type: "prototype:updated", prototype: meta });
            options?.onPrototypeChanged?.(prototypeId, meta.linkedConversationId ?? null);
          }
          return;
        }

        const isNewDir = !(await fs
          .access(store.prototypeMetaPath(prototypeId))
          .then(() => true)
          .catch(() => false));

        let meta = await store.getPrototype(
          prototypeId,
          options?.getActiveConversationId?.() ?? null
        );
        if (!meta) return;

        const hasIndexHtml = nonMetaFiles.some(
          (f) => f === "index.html" || path.basename(f) === "index.html"
        );
        const deferCompletion = Boolean(
          options?.shouldDeferCompletion?.(prototypeId, meta)
        );
        let isLoaderHtml = false;
        let metaChanged = false;

        if (hasIndexHtml) {
          const snippet = await fs
            .readFile(store.prototypeHtmlPath(prototypeId), "utf-8")
            .catch(() => "");
          isLoaderHtml = snippet.includes('data-rq-loader="true"');

          if (!isLoaderHtml) {
            const patch: Partial<
              Pick<
                typeof meta,
                | "generationStatus"
                | "generationKind"
                | "generationLabel"
                | "interactive"
                | "viewport"
                | "width"
                | "height"
                | "title"
              >
            > = {};
            if (meta.generationStatus === "generating" && !deferCompletion) {
              patch.generationStatus = "ready";
              patch.generationKind = undefined;
              patch.generationLabel = undefined;
            }
            const detected = detectPrototypeMetaFromHtml(snippet);
            if (detected.interactive !== undefined && detected.interactive !== meta.interactive) {
              patch.interactive = detected.interactive;
            }
            if (detected.viewport && detected.viewport !== meta.viewport) {
              patch.viewport = detected.viewport;
              if (detected.viewport !== "custom") {
                const dims = VIEWPORT_DIMENSIONS[detected.viewport];
                patch.width = detected.width ?? dims.width;
                patch.height = detected.height ?? dims.height;
              }
            }
            if (detected.width !== undefined && detected.width !== meta.width) {
              patch.width = detected.width;
            }
            if (detected.height !== undefined && detected.height !== meta.height) {
              patch.height = detected.height;
            }
            if (detected.explicitTitle && detected.explicitTitle !== meta.title) {
              patch.title = detected.explicitTitle;
            } else if (
              meta.generationStatus === "generating" &&
              detected.htmlTitle &&
              detected.htmlTitle !== meta.title
            ) {
              patch.title = detected.htmlTitle;
            }
            if (Object.keys(patch).length > 0) {
              suppressPrototypeWatcher(prototypeId, 400, "meta");
              const updated = await store.updatePrototype(prototypeId, patch);
              if (updated) {
                meta = updated;
                metaChanged = true;
              }
            }

            // Auto-resolve active comments immediately only when NOT deferring to end-of-turn
            if (!deferCompletion) {
              suppressCommentsWatcher();
              const resolvedComments = await store.resolveActiveCommentsForPrototype(prototypeId);
              for (const c of resolvedComments) {
                broadcast({ type: "comment:updated", comment: c });
              }
            }
          }
        }

        if (deferCompletion) {
          if (!isLoaderHtml) {
            if (metaChanged) {
              broadcast({ type: "prototype:updated", prototype: meta });
            }
            options?.onDeferredFileChange?.(prototypeId, meta);
            options?.onPrototypeChanged?.(prototypeId, meta.linkedConversationId ?? null);
          }
          return;
        }

        broadcast({ type: "prototype:updated", prototype: meta });
        options?.onPrototypeChanged?.(prototypeId, meta.linkedConversationId ?? null);
        if (isNewDir) {
          broadcast({ type: "canvas:focus", prototypeId });
        }
        broadcast({
          type: "prototype:reload",
          prototypeId,
          changedFile: hasIndexHtml ? "index.html" : nonMetaFiles[0],
          timestamp: Date.now()
        });
      }, 25)
    );
  };

  watcher.on("add", handleFileEvent);
  watcher.on("change", handleFileEvent);
  watcher.on("unlink", handleFileEvent);
  watcher.on("unlinkDir", (dirPath: string) => {
    const rel = path.relative(store.prototypesDir, path.resolve(dirPath));
    if (!rel || rel.startsWith("..") || rel.includes(path.sep)) return;
    clearPendingWatcherEvents(rel);
    options?.onPrototypeDirDeleted?.(rel);
    broadcast({ type: "prototype:deleted", prototypeId: rel });
  });

  return watcher;
}
