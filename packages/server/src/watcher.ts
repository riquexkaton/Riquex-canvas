import fs from "node:fs/promises";
import path from "node:path";
import chokidar from "chokidar";
import { WsEvent } from "@riquex/shared";
import { CanvasStore } from "./store.js";

const suppressedPrototypes = new Map<string, number>();

export function suppressPrototypeWatcher(prototypeId: string, ttlMs = 500): void {
  suppressedPrototypes.set(prototypeId, Date.now() + ttlMs);
}

export function startPrototypeWatcher(
  store: CanvasStore,
  broadcast: (event: WsEvent) => void,
  options?: {
    uiDistDir?: string;
    getActiveConversationId?: () => string | null;
  }
) {
  const debounceMap = new Map<string, NodeJS.Timeout>();
  let uiReloadTimer: NodeJS.Timeout | null = null;
  const resolvedUiIndex = options?.uiDistDir
    ? path.resolve(options.uiDistDir, "index.html")
    : null;

  const watchTargets = [store.prototypesDir];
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

    const relToProtos = path.relative(store.prototypesDir, normalized);
    if (relToProtos.startsWith("..")) return;
    const segments = relToProtos.split(path.sep);
    const prototypeId = segments[0];
    if (!prototypeId) return;

    const suppressUntil = suppressedPrototypes.get(prototypeId);
    if (suppressUntil && Date.now() < suppressUntil) {
      return;
    }
    if (suppressUntil) {
      suppressedPrototypes.delete(prototypeId);
    }

    const existingTimer = debounceMap.get(prototypeId);
    if (existingTimer) clearTimeout(existingTimer);

    debounceMap.set(
      prototypeId,
      setTimeout(async () => {
        debounceMap.delete(prototypeId);
        const fileName = path.basename(normalized);

        if (fileName === "prototype.json") {
          const meta = await store.getPrototype(prototypeId);
          if (meta) {
            broadcast({ type: "prototype:updated", prototype: meta });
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

        if (fileName === "index.html") {
          const snippet = await fs.readFile(normalized, "utf-8").catch(() => "");
          const isLoader = snippet.includes('data-rq-loader="true"');

          if (!isLoader) {
            if (meta.generationStatus === "generating") {
              const updated = await store.updatePrototype(prototypeId, {
                generationStatus: "ready",
                generationLabel: undefined
              });
              if (updated) meta = updated;
            }

            // Auto-resolve any in_progress/queued comments for this frame when edited
            const resolvedComments = await store.resolveActiveCommentsForPrototype(prototypeId);
            for (const c of resolvedComments) {
              broadcast({ type: "comment:updated", comment: c });
            }
          }
        }

        broadcast({ type: "prototype:updated", prototype: meta });
        if (isNewDir) {
          broadcast({ type: "canvas:focus", prototypeId });
        }
        broadcast({
          type: "prototype:reload",
          prototypeId,
          changedFile: segments.slice(1).join("/"),
          timestamp: Date.now()
        });
      }, 20)
    );
  };

  watcher.on("add", handleFileEvent);
  watcher.on("change", handleFileEvent);
  watcher.on("unlink", handleFileEvent);
  watcher.on("unlinkDir", (dirPath: string) => {
    const rel = path.relative(store.prototypesDir, path.resolve(dirPath));
    if (!rel || rel.startsWith("..") || rel.includes(path.sep)) return;
    broadcast({ type: "prototype:deleted", prototypeId: rel });
  });

  return watcher;
}
