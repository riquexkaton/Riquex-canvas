import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import chokidar, { type FSWatcher } from "chokidar";
import type { CuratedReferenceMatch, DesignReferenceEntry } from "@riquex/shared";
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
 * the canonical persistent store (~/.riquex-canvas/) in real time.
 */
export class BrainBridge {
  readonly appDataDir: string;
  readonly brainRoot: string;
  private store: CanvasStore;
  private references: ReferenceLibraryRegistry;
  private callbacks: BrainBridgeCallbacks;
  private watchers = new Map<string, { watcher: FSWatcher; lastTouchedAt: number }>();
  private stagedHashes = new Map<string, string>();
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

  bridgeDir(conversationId: string): string {
    return path.join(this.brainRoot, conversationId, "scratch", "riquex-canvas");
  }

  framesDir(conversationId: string): string {
    return path.join(this.bridgeDir(conversationId), "frames");
  }

  stagedFrameHtmlPath(conversationId: string, prototypeId: string): string {
    return path.join(this.framesDir(conversationId), prototypeId, "index.html");
  }

  stagedCurateMetaPath(conversationId: string, referenceId: string): string {
    return path.join(this.bridgeDir(conversationId), "curate", referenceId, "meta.json");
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
    await fsp.mkdir(path.join(root, "frames"), { recursive: true });
    await fsp.mkdir(path.join(root, "curate"), { recursive: true });

    const watcher = chokidar.watch([path.join(root, "frames"), path.join(root, "curate")], {
      ignoreInitial: true,
      depth: 4,
      awaitWriteFinish: {
        stabilityThreshold: 40,
        pollInterval: 20
      }
    });

    const handleChange = (changedPath: string) => {
      const resolved = path.resolve(changedPath);
      const framesRoot = path.resolve(root, "frames");
      const curateRoot = path.resolve(root, "curate");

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

    // Catch up any files the agent wrote before Canvas connected, then pre-stage
    // any canonical frames linked to this conversation so direct-chat edits find them.
    await this.syncConversation(conversationId);
    await this.preStageLinkedPrototypes(conversationId);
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
      const src = this.store.prototypeHtmlPath(proto.id);
      const dst = this.stagedFrameHtmlPath(conversationId, proto.id);
      const srcStat = await fsp.stat(src).catch(() => null);
      if (!srcStat || !srcStat.isFile()) continue;
      const dstStat = await fsp.stat(dst).catch(() => null);
      if (!dstStat || srcStat.mtimeMs > dstStat.mtimeMs + 100) {
        const content = await fsp.readFile(src, "utf-8").catch(() => null);
        if (content !== null) {
          this.recordStagedHash(conversationId, "frames", proto.id, content);
          await fsp.mkdir(path.dirname(dst), { recursive: true });
          await fsp.writeFile(dst, content, "utf-8");
        }
      }
    }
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
   * Forces a one-shot scan of `frames/` and `curate/` for a conversation (called on
   * watcher startup and on the Antigravity Stop hook so no edit is ever missed).
   */
  async syncConversation(conversationId: string | null | undefined): Promise<void> {
    if (!this.isValidConversationId(conversationId)) return;
    const root = this.bridgeDir(conversationId);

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

  private async syncFrameFileToCanonical(
    conversationId: string,
    prototypeId: string,
    relFile: string,
    stagedPath: string
  ): Promise<void> {
    if (!isSafeSegment(prototypeId)) return;
    const stagedBuf = await fsp.readFile(stagedPath).catch(() => null);
    if (!stagedBuf || stagedBuf.length === 0) return;

    if (relFile === "index.html") {
      if (this.matchesStagedHash(conversationId, "frames", prototypeId, stagedBuf)) return;
      const text = stagedBuf.toString("utf-8");
      if (text.includes('data-rq-loader="true"')) return;
    }

    const canonicalTarget = path.join(this.store.prototypeDir(prototypeId), ...relFile.split("/"));
    const canonicalBuf = await fsp.readFile(canonicalTarget).catch(() => null);
    if (canonicalBuf && canonicalBuf.equals(stagedBuf)) {
      return;
    }

    await this.callbacks.onFrameSynced({
      conversationId,
      prototypeId,
      relFile,
      stagedPath
    });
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
      return;
    }

    await this.callbacks.onCurateMetaSynced({
      conversationId,
      referenceId,
      stagedMetaPath
    });
  }

  // ---------------------------------------------------------------------------
  // Staging helpers (Canonical -> Brain Scratch)
  // ---------------------------------------------------------------------------

  async stagePrototype(conversationId: string, prototypeId: string): Promise<string> {
    await this.watchConversation(conversationId);
    const dst = this.stagedFrameHtmlPath(conversationId, prototypeId);
    const src = this.store.prototypeHtmlPath(prototypeId);
    await fsp.mkdir(path.dirname(dst), { recursive: true });
    if (fs.existsSync(src)) {
      const content = await fsp.readFile(src, "utf-8");
      this.recordStagedHash(conversationId, "frames", prototypeId, content);
      await fsp.writeFile(dst, content, "utf-8");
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
