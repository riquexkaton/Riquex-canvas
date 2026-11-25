import fs from "node:fs/promises";
import path from "node:path";
import chokidar from "chokidar";
import { WsEvent } from "@riquex/shared";
import { CanvasStore } from "./store.js";
import type { AgentPresenceManager } from "./agents.js";

export function startPrototypeWatcher(
  store: CanvasStore,
  broadcast: (event: WsEvent) => void,
  uiDistDir?: string,
  agents?: AgentPresenceManager
) {
  const debounceMap = new Map<string, NodeJS.Timeout>();
  let uiReloadTimer: NodeJS.Timeout | null = null;
  const resolvedUiIndex = uiDistDir ? path.resolve(uiDistDir, "index.html") : null;
  const resolvedSystemsDir = path.resolve(store.designSystemsDir);

  const watchTargets = [
    store.prototypesDir,
    store.designSystemDir,
    store.workspaceSkillsDir,
    store.commentsFile,
    store.clarificationsFile
  ];
  if (resolvedUiIndex) {
    watchTargets.push(resolvedUiIndex);
  }

  const watcher = chokidar.watch(watchTargets, {
    ignoreInitial: true,
    awaitWriteFinish: {
      stabilityThreshold: 120,
      pollInterval: 40
    }
  });

  const handleFileEvent = (filePath: string) => {
    const normalized = path.resolve(filePath);

    if (resolvedUiIndex && normalized === resolvedUiIndex) {
      if (uiReloadTimer) clearTimeout(uiReloadTimer);
      uiReloadTimer = setTimeout(() => {
        uiReloadTimer = null;
        broadcast({ type: "ui:reload", timestamp: Date.now() });
      }, 220);
      return;
    }

    if (normalized === path.resolve(store.commentsFile)) {
      void store.listComments().then((comments) => {
        for (const comment of comments) {
          broadcast({ type: "comment:updated", comment });
        }
      });
      return;
    }

    if (normalized === path.resolve(store.clarificationsFile)) {
      void store.listClarifications().then((sessions) => {
        for (const clarification of sessions) {
          broadcast({ type: "clarification:updated", clarification });
        }
      });
      return;
    }

    if (normalized.startsWith(path.resolve(store.workspaceSkillsDir))) {
      const key = "__skills__";
      const existing = debounceMap.get(key);
      if (existing) clearTimeout(existing);
      debounceMap.set(
        key,
        setTimeout(() => {
          debounceMap.delete(key);
          broadcast({ type: "skills:updated", timestamp: Date.now() });
        }, 120)
      );
      return;
    }

    // Selective reload for Design Systems: only reload frames linked to the edited DS,
    // or all frames if global design-system/tokens.css changed.
    if (normalized.startsWith(path.resolve(store.designSystemDir))) {
      const relToSystems = path.relative(resolvedSystemsDir, normalized);
      const isSpecificSystem = !relToSystems.startsWith("..") && !path.isAbsolute(relToSystems);
      const changedSystemId = isSpecificSystem ? relToSystems.split(path.sep)[0] : null;
      const key = changedSystemId ? `__ds_${changedSystemId}__` : "__design_systems__";

      const existing = debounceMap.get(key);
      if (existing) clearTimeout(existing);
      debounceMap.set(
        key,
        setTimeout(() => {
          debounceMap.delete(key);
          broadcast({ type: "design-systems:updated", timestamp: Date.now() });
          if (normalized.endsWith(".css")) {
            void store.listPrototypes().then((protos) => {
              for (const p of protos) {
                if (changedSystemId && p.designSystem?.id !== changedSystemId) continue;
                broadcast({
                  type: "prototype:reload",
                  prototypeId: p.id,
                  changedFile: path.basename(normalized),
                  timestamp: Date.now()
                });
              }
            });
          }
        }, 120)
      );
      return;
    }

    const relToProtos = path.relative(store.prototypesDir, normalized);
    if (relToProtos.startsWith("..")) return;
    const segments = relToProtos.split(path.sep);
    const prototypeId = segments[0];
    if (!prototypeId) return;

    const existingTimer = debounceMap.get(prototypeId);
    if (existingTimer) clearTimeout(existingTimer);

    debounceMap.set(
      prototypeId,
      setTimeout(async () => {
        debounceMap.delete(prototypeId);
        if (path.basename(normalized) === "prototype.json") {
          const meta = await store.getPrototype(prototypeId);
          if (meta) {
            broadcast({ type: "prototype:updated", prototype: meta });
          }
          return;
        }
        const meta = await store.getPrototype(prototypeId);
        if (meta) {
          broadcast({ type: "prototype:updated", prototype: meta });
          broadcast({
            type: "prototype:reload",
            prototypeId,
            changedFile: segments.slice(1).join("/"),
            timestamp: Date.now()
          });
          if (path.basename(normalized) === "index.html") {
            const snippet = await fs.readFile(normalized, "utf-8").catch(() => "");
            if (snippet.includes('data-rq-loader="true"')) {
              broadcast({
                type: "prototype:review-state",
                prototypeId,
                reviewing: true,
                label: "Elaborando…"
              });
              void agents?.touchPrototypeActivity(prototypeId, "thinking", "Preparando frame…");
            } else {
              void agents?.touchPrototypeActivity(prototypeId, "editing", "Escribiendo diseño…");
              if (meta.lastAudit && !meta.lastAudit.stale) {
                const marked = await store.updatePrototype(prototypeId, {
                  lastAudit: { ...meta.lastAudit, stale: true }
                });
                if (marked) {
                  broadcast({ type: "prototype:updated", prototype: marked });
                }
              }
            }
          }
        }
      }, 80)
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
