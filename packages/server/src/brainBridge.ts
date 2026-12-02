import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import chokidar, { type FSWatcher } from "chokidar";
import {
  IMPECCABLE_COMMANDS,
  type CuratedReferenceMatch,
  type DesignReferenceEntry,
  type ReferenceMode,
  type UiContextPayload
} from "@riquex/shared";
import type { CanvasStore } from "./store.js";
import type { ReferenceLibraryRegistry } from "./references.js";

const SAFE_ID_RE = /^[a-zA-Z0-9._-]{1,128}$/;
const MAX_WATCHED_CONVERSATIONS = 12;

function toPosix(p: string): string {
  return p.replace(/\\/g, "/");
}

function isSafeSegment(value: string | null | undefined): value is string {
  if (!value || typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "." || trimmed === "..") return false;
  return SAFE_ID_RE.test(trimmed);
}

async function copyFileIfChanged(src: string, dst: string): Promise<boolean> {
  try {
    const srcStat = await fsp.stat(src);
    if (!srcStat.isFile()) return false;
    try {
      const dstStat = await fsp.stat(dst);
      if (dstStat.size === srcStat.size && Math.abs(dstStat.mtimeMs - srcStat.mtimeMs) < 50) {
        return false;
      }
    } catch {
      // dst doesn't exist yet
    }
    await fsp.mkdir(path.dirname(dst), { recursive: true });
    await fsp.copyFile(src, dst);
    await fsp.utimes(dst, srcStat.atime, srcStat.mtime).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export interface StagedCuratePaths {
  metaPath: string;
  desktopImagePath: string;
  sectionImagePaths: string[];
  designTokensPath?: string;
}

export interface ScratchActionRequest {
  action: string;
  prototypeId?: string;
  slug?: string;
  title?: string;
  label?: string;
  viewport?: "desktop" | "tablet" | "mobile" | "custom";
  width?: number;
  height?: number;
  interactive?: boolean;
  commentIds?: string[];
  referenceId?: string;
  mode?: "fix" | "report";
}

export interface BrainBridgeCallbacks {
  onFrameSynced: (params: {
    conversationId: string;
    prototypeId: string;
    relFile: string;
    stagedPath: string;
  }) => Promise<void> | void;
  onCurateMetaSynced: (params: {
    conversationId: string;
    referenceId: string;
    stagedMetaPath: string;
  }) => Promise<void> | void;
  onActionRequested?: (params: {
    conversationId: string;
    actions: ScratchActionRequest[];
  }) => Promise<Record<string, unknown>> | Record<string, unknown>;
  resolvePrototypeId?: (conversationId: string, rawPrototypeId: string) => Promise<string> | string;
  isPrototypeCancelled?: (prototypeId: string) => boolean;
  getUiContext?: (conversationId: string) => UiContextPayload | null;
  getServerPort?: () => number;
}

/**
 * Stages files inside each Antigravity conversation's own artifact scratch directory:
 *   ~/.gemini/antigravity/brain/<conversationId>/scratch/riquex-canvas/
 *
 * Antigravity always grants the agent unconditional read/write/edit permissions inside
 * its own conversation brain directory — even when the user is in another workspace (or
 * no workspace) and `Non-Workspace File Access` is set to `ask` or `deny`.
 *
 * The sidecar Node.js server watches the staged folder and mirrors agent edits back into
 * the canonical persistent store (~/.riquex-canvas/) in real time, while also maintaining
 * a live `context.json` and zero-permission `action.json` bridge for native Antigravity chat.
 */
export class BrainBridge {
  readonly appDataDir: string;
  readonly brainRoot: string;
  private store: CanvasStore;
  private references: ReferenceLibraryRegistry;
  private callbacks: BrainBridgeCallbacks;
  private watchers = new Map<string, { watcher: FSWatcher; lastTouchedAt: number }>();
  private artifactDirOverrides = new Map<string, string>();
  private stagedHashes = new Map<string, string>();
  private lastContextHashes = new Map<string, string>();
  private debounceTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    store: CanvasStore,
    references: ReferenceLibraryRegistry,
    callbacks: BrainBridgeCallbacks,
    customAppDataDir?: string
  ) {
    this.store = store;
    this.references = references;
    this.callbacks = callbacks;
    const home = process.env.USERPROFILE || process.env.HOME || os.homedir();
    this.appDataDir =
      customAppDataDir ||
      process.env.ANTIGRAVITY_APP_DATA_DIR ||
      path.join(home, ".gemini", "antigravity");
    this.brainRoot = path.join(this.appDataDir, "brain");
  }

  isValidConversationId(convId: string | null | undefined): convId is string {
    return isSafeSegment(convId);
  }

  /**
   * Registers an explicit artifactDirectoryPath reported by Antigravity hooks so IDE,
   * CLI, and Antigravity 2.0 all resolve to the exact scratch folder the agent sees.
   */
  registerArtifactDir(conversationId: string, artifactDirectoryPath: string | null | undefined): void {
    if (!this.isValidConversationId(conversationId)) return;
    if (!artifactDirectoryPath || typeof artifactDirectoryPath !== "string") return;
    const resolved = path.resolve(artifactDirectoryPath.trim());
    if (!resolved) return;
    this.artifactDirOverrides.set(conversationId, resolved);
  }

  bridgeDir(conversationId: string): string {
    const override = this.artifactDirOverrides.get(conversationId);
    if (override) {
      return path.join(override, "scratch", "riquex-canvas");
    }
    return path.join(this.brainRoot, conversationId, "scratch", "riquex-canvas");
  }

  framesDir(conversationId: string): string {
    return path.join(this.bridgeDir(conversationId), "frames");
  }

  contextFilePath(conversationId: string): string {
    return path.join(this.bridgeDir(conversationId), "context.json");
  }

  actionFilePath(conversationId: string): string {
    return path.join(this.bridgeDir(conversationId), "action.json");
  }

  actionResultFilePath(conversationId: string): string {
    return path.join(this.bridgeDir(conversationId), "action-result.json");
  }

  stagedFrameHtmlPath(conversationId: string, prototypeId: string): string {
    return path.join(this.framesDir(conversationId), prototypeId, "index.html");
  }

  stagedCurateMetaPath(conversationId: string, referenceId: string): string {
    return path.join(this.bridgeDir(conversationId), "curate", referenceId, "meta.json");
  }

  getWatchedConversationIds(): string[] {
    return Array.from(this.watchers.keys());
  }

  private stageKey(conversationId: string, kind: "frames" | "curate", itemId: string): string {
    return `${conversationId}:${kind}:${itemId}`;
  }

  private hashContent(data: Buffer | string): string {
    return crypto.createHash("sha1").update(data).digest("hex");
  }

  private recordStagedHash(
    conversationId: string,
    kind: "frames" | "curate",
    itemId: string,
    data: Buffer | string
  ): void {
    this.stagedHashes.set(this.stageKey(conversationId, kind, itemId), this.hashContent(data));
  }

  private matchesStagedHash(
    conversationId: string,
    kind: "frames" | "curate",
    itemId: string,
    data: Buffer | string
  ): boolean {
    const key = this.stageKey(conversationId, kind, itemId);
    const expected = this.stagedHashes.get(key);
    if (!expected) return false;
    if (this.hashContent(data) === expected) return true;
    this.stagedHashes.delete(key);
    return false;
  }

  /**
   * Ensures we are watching `<brain>/<convId>/scratch/riquex-canvas/` and runs an
   * immediate catch-up sync for any files created before the watcher started.
   */
  async watchConversation(conversationId: string | null | undefined): Promise<void> {
    if (!this.isValidConversationId(conversationId)) return;

    const existing = this.watchers.get(conversationId);
    if (existing) {
      existing.lastTouchedAt = Date.now();
      return;
    }

    // Evict oldest idle watcher if over cap
    if (this.watchers.size >= MAX_WATCHED_CONVERSATIONS) {
      let oldestId: string | null = null;
      let oldestTime = Infinity;
      for (const [id, entry] of this.watchers.entries()) {
        if (entry.lastTouchedAt < oldestTime) {
          oldestTime = entry.lastTouchedAt;
          oldestId = id;
        }
      }
      if (oldestId) {
        const evicted = this.watchers.get(oldestId);
        this.watchers.delete(oldestId);
        void evicted?.watcher.close().catch(() => {});
      }
    }

    const root = this.bridgeDir(conversationId);
    const framesRoot = path.resolve(root, "frames");
    const curateRoot = path.resolve(root, "curate");
    const actionFile = path.resolve(root, "action.json");
    await fsp.mkdir(framesRoot, { recursive: true });
    await fsp.mkdir(curateRoot, { recursive: true });

    const ignoredDirs = new Set(["refs", "captures", "attachments", "skills"]);
    const watcher = chokidar.watch(root, {
      ignoreInitial: true,
      depth: 4,
      ignored: (targetPath: string) => {
        const rel = path.relative(root, path.resolve(targetPath));
        if (!rel || rel === ".") return false;
        const first = rel.split(path.sep)[0];
        if (ignoredDirs.has(first)) return true;
        if (rel === "context.json" || rel === "action-result.json") return true;
        return false;
      },
      awaitWriteFinish: {
        stabilityThreshold: 40,
        pollInterval: 20
      }
    });

    const handleChange = (changedPath: string) => {
      const resolved = path.resolve(changedPath);

      if (resolved === actionFile) {
        this.scheduleSync(`action:${conversationId}`, async () => {
          await this.processActionFile(conversationId, resolved);
        });
        return;
      }

      const relFrames = path.relative(framesRoot, resolved);
      if (relFrames && !relFrames.startsWith("..") && !path.isAbsolute(relFrames)) {
        const parts = relFrames.split(path.sep);
        const protoId = parts[0];
        const relFile = parts.slice(1).join("/");
        if (isSafeSegment(protoId) && relFile) {
          this.scheduleSync(`frame:${conversationId}:${protoId}:${relFile}`, async () => {
            await this.syncFrameFileToCanonical(conversationId, protoId, relFile, resolved);
          });
        }
        return;
      }

      const relCurate = path.relative(curateRoot, resolved);
      if (relCurate && !relCurate.startsWith("..") && !path.isAbsolute(relCurate)) {
        const parts = relCurate.split(path.sep);
        const refId = parts[0];
        const fileName = parts[1];
        if (isSafeSegment(refId) && fileName === "meta.json") {
          this.scheduleSync(`curate:${conversationId}:${refId}`, async () => {
            await this.syncCurateMetaToCanonical(conversationId, refId, resolved);
          });
        }
      }
    };

    watcher.on("add", handleChange);
    watcher.on("change", handleChange);
    watcher.on("error", () => {
      // Ignore transient FS watch errors
    });

    this.watchers.set(conversationId, { watcher, lastTouchedAt: Date.now() });

    // Catch up any files the agent wrote before Canvas connected, pre-stage canonical
    // frames linked to this conversation, and publish a fresh context.json.
    await this.syncConversation(conversationId);
    await this.preStageLinkedPrototypes(conversationId);
    await this.writeContextFile(conversationId);
  }

  /**
   * Permanently removes staged copies of a deleted/cancelled prototype across all
   * conversation scratch directories so deleted frames can never resurrect on future turns.
   */
  async removeStagedPrototype(
    prototypeId: string,
    preferredConvIds: Array<string | null | undefined> = []
  ): Promise<void> {
    if (!isSafeSegment(prototypeId)) return;

    // 1. Cancel any pending debounce timers for this prototype
    for (const [key, timer] of this.debounceTimers.entries()) {
      if (key.includes(`:${prototypeId}:`) || key.endsWith(`:${prototypeId}`)) {
        clearTimeout(timer);
        this.debounceTimers.delete(key);
      }
    }

    // 2. Clear cached staged hashes for this prototype across all conversations
    const hashSuffix = `:frames:${prototypeId}`;
    for (const key of Array.from(this.stagedHashes.keys())) {
      if (key.endsWith(hashSuffix)) {
        this.stagedHashes.delete(key);
      }
    }

    // 3. Collect all candidate frame directories to remove
    const targetDirs = new Set<string>();
    const candidateConvIds = new Set<string>();
    for (const id of preferredConvIds) {
      if (this.isValidConversationId(id)) candidateConvIds.add(id);
    }
    for (const id of this.watchers.keys()) {
      candidateConvIds.add(id);
    }
    for (const id of this.artifactDirOverrides.keys()) {
      candidateConvIds.add(id);
    }

    for (const convId of candidateConvIds) {
      targetDirs.add(path.join(this.framesDir(convId), prototypeId));
    }

    // Also scan brainRoot so even previously unwatched conversations lose any stale copy
    if (fs.existsSync(this.brainRoot)) {
      const brainEntries = await fsp.readdir(this.brainRoot, { withFileTypes: true }).catch(() => []);
      for (const entry of brainEntries) {
        if (!entry.isDirectory() || !isSafeSegment(entry.name)) continue;
        const candidate = path.join(
          this.brainRoot,
          entry.name,
          "scratch",
          "riquex-canvas",
          "frames",
          prototypeId
        );
        if (fs.existsSync(candidate)) {
          targetDirs.add(candidate);
        }
      }
    }

    await Promise.all(
      Array.from(targetDirs).map((dir) =>
        fsp.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 60 }).catch(() => {})
      )
    );

    // 4. Refresh context.json for watched conversations so the deleted frame disappears immediately
    await this.refreshWatchedContexts();
  }

  /**
   * Ensures every canonical prototype linked to `conversationId` has an up-to-date
   * staged copy in `brain/<convId>/scratch/riquex-canvas/frames/<id>/index.html`,
   * so direct-from-chat edits never need to leave the conversation's scratch directory.
   */
  async preStageLinkedPrototypes(conversationId: string): Promise<void> {
    if (!this.isValidConversationId(conversationId)) return;
    const protos = await this.store.listPrototypes().catch(() => []);
    for (const proto of protos) {
      if (proto.linkedConversationId !== conversationId) continue;
      if (this.callbacks.isPrototypeCancelled?.(proto.id)) continue;
      const src = this.store.prototypeHtmlPath(proto.id);
      const dst = this.stagedFrameHtmlPath(conversationId, proto.id);
      const srcStat = await fsp.stat(src).catch(() => null);
      if (!srcStat || !srcStat.isFile()) continue;
      const dstStat = await fsp.stat(dst).catch(() => null);
      if (dstStat && dstStat.isFile()) {
        const [srcContent, dstContent] = await Promise.all([
          fsp.readFile(src, "utf-8").catch(() => null),
          fsp.readFile(dst, "utf-8").catch(() => null)
        ]);
        if (srcContent === null) continue;
        // Never overwrite a real agent-written staged frame with a canonical skeleton loader
        if (
          dstContent &&
          srcContent.includes('data-rq-loader="true"') &&
          !dstContent.includes('data-rq-loader="true"')
        ) {
          await this.syncFrameFileToCanonical(conversationId, proto.id, "index.html", dst);
          continue;
        }
        if (srcStat.mtimeMs > dstStat.mtimeMs + 100 && dstContent !== srcContent) {
          this.recordStagedHash(conversationId, "frames", proto.id, srcContent);
          await fsp.writeFile(dst, srcContent, "utf-8");
        }
        continue;
      }
      const content = await fsp.readFile(src, "utf-8").catch(() => null);
      if (content !== null) {
        this.recordStagedHash(conversationId, "frames", proto.id, content);
        await fsp.mkdir(path.dirname(dst), { recursive: true });
        await fsp.writeFile(dst, content, "utf-8");
      }
    }
  }

  /**
   * Publishes a compact, always-fresh `context.json` inside the conversation's scratch
   * directory so native Antigravity chat has full parity with the extension prompt bar.
   */
  async writeContextFile(conversationId: string | null | undefined): Promise<string | null> {
    if (!this.isValidConversationId(conversationId)) return null;

    const [allProtos, allComments, allRefs, refConfig] = await Promise.all([
      this.store.listPrototypes().catch(() => []),
      this.store.listComments().catch(() => []),
      this.references.listReferences().catch(() => []),
      this.references.readConfig().catch(() => ({ useCuratedReferences: false }))
    ]);

    const convProtos = allProtos.filter(
      (p) =>
        p.linkedConversationId === conversationId && !this.callbacks.isPrototypeCancelled?.(p.id)
    );
    const uiCtx = this.callbacks.getUiContext?.(conversationId) ?? null;
    const validProtoIds = new Set(convProtos.map((p) => p.id));
    const selectedIds = (uiCtx?.selectedPrototypeIds ?? []).filter((id) => validProtoIds.has(id));
    const selectedSet = new Set(selectedIds);

    // Ensure every linked prototype is staged so its filePath is always readable/editable
    for (const proto of convProtos) {
      const dst = this.stagedFrameHtmlPath(conversationId, proto.id);
      if (!fs.existsSync(dst)) {
        const src = this.store.prototypeHtmlPath(proto.id);
        const content = await fsp.readFile(src, "utf-8").catch(() => null);
        if (content !== null) {
          this.recordStagedHash(conversationId, "frames", proto.id, content);
          await fsp.mkdir(path.dirname(dst), { recursive: true });
          await fsp.writeFile(dst, content, "utf-8").catch(() => {});
        }
      }
    }

    // Stage any pinned references from the UI so native chat can read them without prompts
    const pinnedIds = uiCtx?.pinnedReferenceIds ?? [];
    const stagedPinnedRefs: Array<Record<string, unknown>> = [];
    for (const refId of pinnedIds) {
      const entry = allRefs.find((r) => r.id === refId);
      if (!entry) continue;
      const staged = await this.stageReferenceEntryReadOnly(conversationId, entry);
      stagedPinnedRefs.push({
        id: staged.id,
        title: staged.title,
        category: staged.category,
        tone: staged.tone,
        density: staged.density,
        layoutAnatomy: staged.layoutAnatomy,
        whyItWorks: staged.whyItWorks,
        avoidCopying: staged.avoidCopying,
        desktopImagePath: staged.desktopImagePath,
        sectionImagePaths: staged.sectionImagePaths.slice(0, 6),
        designTokensPath: staged.designTokensPath ?? null,
        skeletonHtmlPath: staged.skeletonHtmlPath ?? null
      });
    }

    const port = this.callbacks.getServerPort?.() ?? 4173;
    const contextObj = {
      conversationId,
      serverUrl: `http://127.0.0.1:${port}`,
      framesDir: toPosix(this.framesDir(conversationId)),
      actionFile: toPosix(this.actionFilePath(conversationId)),
      actionResultFile: toPosix(this.actionResultFilePath(conversationId)),
      selectedPrototypeIds: selectedIds,
      promptBarDefaults: {
        viewport: uiCtx?.promptViewport ?? "desktop",
        interactive: uiCtx?.promptInteractive ?? true
      },
      frames: convProtos.map((p) => {
        const pendingComments = allComments
          .filter((c) => c.prototypeId === p.id && c.status !== "resolved")
          .map((c) => ({
            id: c.id,
            status: c.status,
            body: c.body,
            selector: c.dom?.selector ?? null,
            textSnippet: c.dom?.textSnippet?.slice(0, 100) ?? null,
            replies: c.replies.map((r) => ({ author: r.author, body: r.body }))
          }));
        return {
          id: p.id,
          title: p.title,
          viewport: p.viewport,
          width: p.width,
          height: p.height,
          interactive: p.interactive !== false,
          selected: selectedSet.has(p.id),
          generationStatus: p.generationStatus,
          filePath: toPosix(this.stagedFrameHtmlPath(conversationId, p.id)),
          updatedAt: p.updatedAt,
          pendingComments
        };
      }),
      references: {
        useCuratedReferences: refConfig.useCuratedReferences,
        referenceMode: (uiCtx?.referenceMode ?? "faithful") as ReferenceMode,
        pinned: stagedPinnedRefs,
        library: allRefs.slice(0, 40).map((r) => ({
          id: r.id,
          title: r.title,
          category: r.category,
          tone: r.tone,
          tags: r.tags.slice(0, 6)
        }))
      },
      impeccableCommands: IMPECCABLE_COMMANDS.map((c) => c.id)
    };

    const json = JSON.stringify(contextObj, null, 2) + "\n";
    const hash = this.hashContent(json);
    const ctxPath = this.contextFilePath(conversationId);
    if (this.lastContextHashes.get(conversationId) === hash && fs.existsSync(ctxPath)) {
      return toPosix(ctxPath);
    }

    await fsp.mkdir(path.dirname(ctxPath), { recursive: true });
    await fsp.writeFile(ctxPath, json, "utf-8");
    this.lastContextHashes.set(conversationId, hash);
    return toPosix(ctxPath);
  }

  async refreshWatchedContexts(targetConvId?: string | null): Promise<void> {
    const ids = new Set<string>(this.watchers.keys());
    if (this.isValidConversationId(targetConvId)) {
      ids.add(targetConvId);
    }
    await Promise.all(
      Array.from(ids).map((convId) => this.writeContextFile(convId).catch(() => {}))
    );
  }

  private scheduleSync(key: string, fn: () => Promise<void>): void {
    const prev = this.debounceTimers.get(key);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => {
      this.debounceTimers.delete(key);
      void fn().catch(() => {});
    }, 35);
    timer.unref?.();
    this.debounceTimers.set(key, timer);
  }

  /**
   * Forces a one-shot scan of `action.json`, `frames/`, and `curate/` for a conversation
   * (called on watcher startup and on the Antigravity Stop hook so no edit is ever missed).
   */
  async syncConversation(conversationId: string | null | undefined): Promise<void> {
    if (!this.isValidConversationId(conversationId)) return;
    const root = this.bridgeDir(conversationId);

    // 0. Process pending scratch actions first (e.g. delete_frame before scanning frames!)
    const actionFile = path.join(root, "action.json");
    if (fs.existsSync(actionFile)) {
      await this.processActionFile(conversationId, actionFile);
    }

    // 1. Sync frames/<protoId>/index.html
    const framesRoot = path.join(root, "frames");
    if (fs.existsSync(framesRoot)) {
      const frameEntries = await fsp.readdir(framesRoot, { withFileTypes: true }).catch(() => []);
      for (const entry of frameEntries) {
        if (!entry.isDirectory() || !isSafeSegment(entry.name)) continue;
        const htmlPath = path.join(framesRoot, entry.name, "index.html");
        if (fs.existsSync(htmlPath)) {
          await this.syncFrameFileToCanonical(conversationId, entry.name, "index.html", htmlPath);
        }
      }
    }

    // 2. Sync curate/<refId>/meta.json
    const curateRoot = path.join(root, "curate");
    if (fs.existsSync(curateRoot)) {
      const curateEntries = await fsp.readdir(curateRoot, { withFileTypes: true }).catch(() => []);
      for (const entry of curateEntries) {
        if (!entry.isDirectory() || !isSafeSegment(entry.name)) continue;
        const metaPath = path.join(curateRoot, entry.name, "meta.json");
        if (fs.existsSync(metaPath)) {
          await this.syncCurateMetaToCanonical(conversationId, entry.name, metaPath);
        }
      }
    }
  }

  private async processActionFile(conversationId: string, actionPath: string): Promise<void> {
    if (!this.callbacks.onActionRequested) return;
    const raw = await fsp.readFile(actionPath, "utf-8").catch(() => null);
    if (!raw || !raw.trim()) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    const actions: ScratchActionRequest[] = Array.isArray(parsed)
      ? parsed.filter((x): x is ScratchActionRequest => Boolean(x && typeof x === "object" && typeof (x as ScratchActionRequest).action === "string"))
      : parsed && typeof parsed === "object" && typeof (parsed as ScratchActionRequest).action === "string"
        ? [parsed as ScratchActionRequest]
        : [];
    if (actions.length === 0) return;

    // Remove action.json immediately so a second event doesn't double-execute it
    await fsp.rm(actionPath, { force: true }).catch(() => {});

    try {
      const result = await this.callbacks.onActionRequested({ conversationId, actions });
      const resultPath = this.actionResultFilePath(conversationId);
      await fsp.writeFile(
        resultPath,
        JSON.stringify({ ok: true, executedAt: new Date().toISOString(), ...result }, null, 2) + "\n",
        "utf-8"
      );
      await this.writeContextFile(conversationId);
    } catch (err) {
      const resultPath = this.actionResultFilePath(conversationId);
      await fsp
        .writeFile(
          resultPath,
          JSON.stringify(
            {
              ok: false,
              executedAt: new Date().toISOString(),
              error: err instanceof Error ? err.message : String(err)
            },
            null,
            2
          ) + "\n",
          "utf-8"
        )
        .catch(() => {});
    }
  }

  async cleanupStagedAliasDir(conversationId: string, rawPrototypeId: string): Promise<void> {
    if (!this.isValidConversationId(conversationId) || !isSafeSegment(rawPrototypeId)) return;
    this.stagedHashes.delete(`${conversationId}:frames:${rawPrototypeId}`);
    await fsp
      .rm(path.join(this.framesDir(conversationId), rawPrototypeId), {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 60
      })
      .catch(() => {});
  }

  private async syncFrameFileToCanonical(
    conversationId: string,
    rawPrototypeId: string,
    relFile: string,
    stagedPath: string
  ): Promise<void> {
    if (!isSafeSegment(rawPrototypeId)) return;

    const stagedBuf = await fsp.readFile(stagedPath).catch(() => null);
    if (!stagedBuf || stagedBuf.length === 0) return;

    if (relFile === "index.html") {
      if (this.matchesStagedHash(conversationId, "frames", rawPrototypeId, stagedBuf)) return;
      const text = stagedBuf.toString("utf-8");
      if (text.includes('data-rq-loader="true"')) return;
    }

    const resolvedId =
      (await this.callbacks.resolvePrototypeId?.(conversationId, rawPrototypeId)) || rawPrototypeId;
    const prototypeId = isSafeSegment(resolvedId) ? resolvedId : rawPrototypeId;

    // Guard against resurrecting a cancelled frame whose turn finished late
    if (
      this.callbacks.isPrototypeCancelled?.(prototypeId) ||
      (prototypeId !== rawPrototypeId && this.callbacks.isPrototypeCancelled?.(rawPrototypeId))
    ) {
      await this.cleanupStagedAliasDir(conversationId, rawPrototypeId);
      if (prototypeId !== rawPrototypeId) {
        await this.cleanupStagedAliasDir(conversationId, prototypeId);
      }
      return;
    }

    const canonicalTarget = path.join(this.store.prototypeDir(prototypeId), ...relFile.split("/"));
    const canonicalBuf = await fsp.readFile(canonicalTarget).catch(() => null);
    if (canonicalBuf && canonicalBuf.equals(stagedBuf)) {
      if (relFile === "index.html") {
        this.recordStagedHash(conversationId, "frames", rawPrototypeId, stagedBuf);
        if (prototypeId !== rawPrototypeId) {
          const canonicalStaged = this.stagedFrameHtmlPath(conversationId, prototypeId);
          this.recordStagedHash(conversationId, "frames", prototypeId, stagedBuf);
          await fsp.mkdir(path.dirname(canonicalStaged), { recursive: true });
          await fsp.writeFile(canonicalStaged, stagedBuf).catch(() => {});
        }
      }
      return;
    }

    // Re-check cancellation right before mirroring to canonical
    if (this.callbacks.isPrototypeCancelled?.(prototypeId)) {
      await this.cleanupStagedAliasDir(conversationId, rawPrototypeId);
      if (prototypeId !== rawPrototypeId) {
        await this.cleanupStagedAliasDir(conversationId, prototypeId);
      }
      return;
    }

    await this.callbacks.onFrameSynced({
      conversationId,
      prototypeId,
      relFile,
      stagedPath
    });

    if (relFile === "index.html") {
      this.recordStagedHash(conversationId, "frames", rawPrototypeId, stagedBuf);
      if (prototypeId !== rawPrototypeId) {
        const canonicalStaged = this.stagedFrameHtmlPath(conversationId, prototypeId);
        this.recordStagedHash(conversationId, "frames", prototypeId, stagedBuf);
        await fsp.mkdir(path.dirname(canonicalStaged), { recursive: true });
        await fsp.writeFile(canonicalStaged, stagedBuf).catch(() => {});
      }
      await this.writeContextFile(conversationId).catch(() => {});
    }
  }

  private async syncCurateMetaToCanonical(
    conversationId: string,
    referenceId: string,
    stagedMetaPath: string
  ): Promise<void> {
    if (!isSafeSegment(referenceId)) return;
    const stagedRaw = await fsp.readFile(stagedMetaPath, "utf-8").catch(() => null);
    if (!stagedRaw || !stagedRaw.trim()) return;
    if (this.matchesStagedHash(conversationId, "curate", referenceId, stagedRaw)) return;

    // Validate JSON before copying so half-written files never corrupt canonical meta.json
    let parsed: unknown;
    try {
      parsed = JSON.parse(stagedRaw);
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;

    const canonicalMetaPath = path.join(this.references.itemsDir, referenceId, "meta.json");
    if (!fs.existsSync(canonicalMetaPath)) return;

    const canonicalRaw = await fsp.readFile(canonicalMetaPath, "utf-8").catch(() => null);
    if (canonicalRaw !== null && canonicalRaw.trim() === stagedRaw.trim()) {
      this.recordStagedHash(conversationId, "curate", referenceId, stagedRaw);
      return;
    }

    await this.callbacks.onCurateMetaSynced({
      conversationId,
      referenceId,
      stagedMetaPath
    });
    this.recordStagedHash(conversationId, "curate", referenceId, stagedRaw);
  }

  // ---------------------------------------------------------------------------
  // Staging helpers (Canonical -> Brain Scratch)
  // ---------------------------------------------------------------------------

  async stagePrototype(conversationId: string, prototypeId: string): Promise<string> {
    await this.watchConversation(conversationId);
    const dst = this.stagedFrameHtmlPath(conversationId, prototypeId);
    if (this.callbacks.isPrototypeCancelled?.(prototypeId)) {
      return toPosix(dst);
    }
    const src = this.store.prototypeHtmlPath(prototypeId);
    if (fs.existsSync(src)) {
      const [srcStat, srcContent, dstStat] = await Promise.all([
        fsp.stat(src).catch(() => null),
        fsp.readFile(src, "utf-8"),
        fsp.stat(dst).catch(() => null)
      ]);
      if (dstStat && dstStat.isFile()) {
        const dstContent = await fsp.readFile(dst, "utf-8").catch(() => null);
        const srcIsLoader = srcContent.includes('data-rq-loader="true"');
        const dstIsLoader = dstContent ? dstContent.includes('data-rq-loader="true"') : false;
        const dstHasUnsyncedAgentEdit =
          Boolean(dstContent && dstContent.trim()) &&
          !dstIsLoader &&
          (srcIsLoader ||
            ((srcStat ? dstStat.mtimeMs > srcStat.mtimeMs + 20 : false) &&
              !this.matchesStagedHash(conversationId, "frames", prototypeId, dstContent!)));
        if (dstHasUnsyncedAgentEdit) {
          await this.syncFrameFileToCanonical(conversationId, prototypeId, "index.html", dst);
          return toPosix(dst);
        }
        if (dstContent === srcContent) {
          this.recordStagedHash(conversationId, "frames", prototypeId, srcContent);
          return toPosix(dst);
        }
      }
      this.recordStagedHash(conversationId, "frames", prototypeId, srcContent);
      await fsp.mkdir(path.dirname(dst), { recursive: true });
      await fsp.writeFile(dst, srcContent, "utf-8");
    }
    return toPosix(dst);
  }

  async stageCurateReference(
    conversationId: string,
    entry: DesignReferenceEntry
  ): Promise<StagedCuratePaths> {
    await this.watchConversation(conversationId);
    const dstDir = path.join(this.bridgeDir(conversationId), "curate", entry.id);
    await fsp.mkdir(dstDir, { recursive: true });

    const canonicalMetaPath = entry.notesFile.replace(/notes\.md$/i, "meta.json");
    const dstMetaPath = path.join(dstDir, "meta.json");
    if (fs.existsSync(canonicalMetaPath)) {
      const raw = await fsp.readFile(canonicalMetaPath, "utf-8");
      this.recordStagedHash(conversationId, "curate", entry.id, raw);
      await fsp.writeFile(dstMetaPath, raw, "utf-8");
    }

    const desktopExt = path.extname(entry.desktopImagePath) || ".png";
    const dstDesktop = path.join(dstDir, `desktop${desktopExt}`);
    await copyFileIfChanged(entry.desktopImagePath, dstDesktop);

    const stagedSections: string[] = [];
    for (const secSrc of (entry.sectionImagePaths ?? []).slice(0, 6)) {
      if (!secSrc || !fs.existsSync(secSrc)) continue;
      const dstSec = path.join(dstDir, "sections", path.basename(secSrc));
      await copyFileIfChanged(secSrc, dstSec);
      stagedSections.push(toPosix(dstSec));
    }

    let stagedTokens: string | undefined;
    if (entry.designTokensPath && fs.existsSync(entry.designTokensPath)) {
      const dstTok = path.join(dstDir, path.basename(entry.designTokensPath));
      await copyFileIfChanged(entry.designTokensPath, dstTok);
      stagedTokens = toPosix(dstTok);
    }

    return {
      metaPath: toPosix(dstMetaPath),
      desktopImagePath: fs.existsSync(dstDesktop) ? toPosix(dstDesktop) : toPosix(entry.desktopImagePath),
      sectionImagePaths: stagedSections,
      designTokensPath: stagedTokens
    };
  }

  async stageCuratedReferenceMatch(
    conversationId: string,
    ref: CuratedReferenceMatch
  ): Promise<CuratedReferenceMatch> {
    const dstDir = path.join(this.bridgeDir(conversationId), "refs", ref.id);
    await fsp.mkdir(dstDir, { recursive: true });

    const desktopExt = path.extname(ref.desktopImagePath) || ".png";
    const dstDesktop = path.join(dstDir, `desktop${desktopExt}`);
    await copyFileIfChanged(ref.desktopImagePath, dstDesktop);

    const stagedSections: string[] = [];
    for (const secSrc of (ref.sectionImagePaths ?? []).slice(0, 6)) {
      if (!secSrc || !fs.existsSync(secSrc)) continue;
      const dstSec = path.join(dstDir, "sections", path.basename(secSrc));
      await copyFileIfChanged(secSrc, dstSec);
      stagedSections.push(toPosix(dstSec));
    }

    let stagedTokens = ref.designTokensPath;
    if (ref.designTokensPath && fs.existsSync(ref.designTokensPath)) {
      const dstTok = path.join(dstDir, path.basename(ref.designTokensPath));
      await copyFileIfChanged(ref.designTokensPath, dstTok);
      stagedTokens = toPosix(dstTok);
    }

    let stagedSkeleton = ref.skeletonHtmlPath;
    if (ref.skeletonHtmlPath && fs.existsSync(ref.skeletonHtmlPath)) {
      const dstSkel = path.join(dstDir, path.basename(ref.skeletonHtmlPath));
      await copyFileIfChanged(ref.skeletonHtmlPath, dstSkel);
      stagedSkeleton = toPosix(dstSkel);
    }

    return {
      ...ref,
      desktopImagePath: fs.existsSync(dstDesktop) ? toPosix(dstDesktop) : toPosix(ref.desktopImagePath),
      sectionImagePaths: stagedSections.length > 0 ? stagedSections : ref.sectionImagePaths,
      designTokensPath: stagedTokens,
      skeletonHtmlPath: stagedSkeleton
    };
  }

  async stageReferenceEntryReadOnly(
    conversationId: string,
    entry: DesignReferenceEntry
  ): Promise<DesignReferenceEntry> {
    const dstDir = path.join(this.bridgeDir(conversationId), "refs", entry.id);
    await fsp.mkdir(dstDir, { recursive: true });

    const desktopExt = path.extname(entry.desktopImagePath) || ".png";
    const dstDesktop = path.join(dstDir, `desktop${desktopExt}`);
    await copyFileIfChanged(entry.desktopImagePath, dstDesktop);

    const stagedSections: string[] = [];
    for (const secSrc of (entry.sectionImagePaths ?? []).slice(0, 6)) {
      if (!secSrc || !fs.existsSync(secSrc)) continue;
      const dstSec = path.join(dstDir, "sections", path.basename(secSrc));
      await copyFileIfChanged(secSrc, dstSec);
      stagedSections.push(toPosix(dstSec));
    }

    let stagedTokens = entry.designTokensPath;
    if (entry.designTokensPath && fs.existsSync(entry.designTokensPath)) {
      const dstTok = path.join(dstDir, path.basename(entry.designTokensPath));
      await copyFileIfChanged(entry.designTokensPath, dstTok);
      stagedTokens = toPosix(dstTok);
    }

    let stagedSkeleton = entry.skeletonHtmlPath;
    if (entry.skeletonHtmlPath && fs.existsSync(entry.skeletonHtmlPath)) {
      const dstSkel = path.join(dstDir, path.basename(entry.skeletonHtmlPath));
      await copyFileIfChanged(entry.skeletonHtmlPath, dstSkel);
      stagedSkeleton = toPosix(dstSkel);
    }

    return {
      ...entry,
      desktopImagePath: fs.existsSync(dstDesktop) ? toPosix(dstDesktop) : toPosix(entry.desktopImagePath),
      sectionImagePaths: stagedSections.length > 0 ? stagedSections : entry.sectionImagePaths,
      designTokensPath: stagedTokens,
      skeletonHtmlPath: stagedSkeleton
    };
  }

  async stageCaptureFile(conversationId: string, prototypeId: string, srcPath: string): Promise<string> {
    if (!srcPath || !fs.existsSync(srcPath)) return toPosix(srcPath);
    const dst = path.join(
      this.bridgeDir(conversationId),
      "captures",
      prototypeId,
      path.basename(srcPath)
    );
    await copyFileIfChanged(srcPath, dst);
    return toPosix(dst);
  }

  async stageAttachmentFile(conversationId: string, srcPath: string): Promise<string> {
    if (!srcPath || !fs.existsSync(srcPath)) return toPosix(srcPath);
    const dst = path.join(this.bridgeDir(conversationId), "attachments", path.basename(srcPath));
    await copyFileIfChanged(srcPath, dst);
    return toPosix(dst);
  }

  async stageImpeccableFiles(
    conversationId: string,
    skillRoot: string,
    relFiles: string[]
  ): Promise<{ skillRoot: string; files: Record<string, string> }> {
    const dstRoot = path.join(this.bridgeDir(conversationId), "skills", "impeccable");
    const files: Record<string, string> = {};
    for (const rel of relFiles) {
      const src = path.join(skillRoot, ...rel.split("/"));
      const dst = path.join(dstRoot, ...rel.split("/"));
      if (fs.existsSync(src)) {
        await copyFileIfChanged(src, dst);
        files[rel] = toPosix(dst);
      } else {
        files[rel] = toPosix(src);
      }
    }
    return { skillRoot: toPosix(dstRoot), files };
  }

  async dispose(): Promise<void> {
    for (const timer of this.debounceTimers.values()) clearTimeout(timer);
    this.debounceTimers.clear();
    const closers = Array.from(this.watchers.values()).map((w) => w.watcher.close().catch(() => {}));
    this.watchers.clear();
    await Promise.all(closers);
  }
}
