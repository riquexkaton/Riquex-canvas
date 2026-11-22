import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import type { DomHealthReport, PrototypeSnapshotResult, WsEvent } from "@riquex/shared";
import { DomHealthReportSchema } from "@riquex/shared";
import type { CanvasStore } from "./store.js";
import { scanPrototypeWithImpeccable } from "./impeccable.js";
import { runAntiSlopAudit } from "./antiSlop.js";

interface PendingSnapshot {
  prototypeId: string;
  resolve: (result: PrototypeSnapshotResult) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export class SnapshotBroker {
  private pending = new Map<string, PendingSnapshot>();
  private reviewTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly store: CanvasStore,
    private readonly broadcast: (event: WsEvent) => void
  ) {}

  setReviewing(prototypeId: string, reviewing: boolean, label?: string, autoClearMs = 28000) {
    const prev = this.reviewTimers.get(prototypeId);
    if (prev) {
      clearTimeout(prev);
      this.reviewTimers.delete(prototypeId);
    }

    this.broadcast({
      type: "prototype:review-state",
      prototypeId,
      reviewing,
      label
    });

    if (reviewing && autoClearMs > 0) {
      const timer = setTimeout(() => {
        this.reviewTimers.delete(prototypeId);
        this.broadcast({
          type: "prototype:review-state",
          prototypeId,
          reviewing: false
        });
      }, autoClearMs);
      this.reviewTimers.set(prototypeId, timer);
    }
  }

  async requestSnapshot(
    prototypeId: string,
    opts?: { maxWidth?: number; quality?: number; timeoutMs?: number; label?: string }
  ): Promise<PrototypeSnapshotResult> {
    const proto = await this.store.getPrototype(prototypeId);
    if (!proto) {
      throw new Error(`Prototipo no encontrado: ${prototypeId}`);
    }

    const requestId = `snap_${crypto.randomBytes(6).toString("hex")}`;
    const timeoutMs = opts?.timeoutMs ?? 9000;

    this.setReviewing(prototypeId, true, opts?.label ?? "Revisando…", 26000);

    return new Promise<PrototypeSnapshotResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        this.setReviewing(prototypeId, false);
        reject(
          new Error(
            `Tiempo agotado esperando captura de "${prototypeId}". Asegúrate de tener el panel de Riquex Canvas abierto con el frame visible.`
          )
        );
      }, timeoutMs);

      this.pending.set(requestId, { prototypeId, resolve, reject, timer });

      this.broadcast({
        type: "prototype:snapshot-request",
        requestId,
        prototypeId,
        maxWidth: opts?.maxWidth ?? 1024,
        quality: opts?.quality ?? 0.78
      });
    });
  }

  async completeSnapshot(payload: {
    requestId: string;
    prototypeId: string;
    dataUrl?: string | null;
    slices?: string[];
    width?: number;
    height?: number;
    totalHeight?: number;
    domHealth?: unknown;
  }): Promise<{ ok: boolean; error?: string }> {
    const entry = this.pending.get(payload.requestId);
    if (!entry) {
      return { ok: false, error: "Solicitud de captura expirada o desconocida." };
    }
    clearTimeout(entry.timer);
    this.pending.delete(payload.requestId);

    try {
      const proto = await this.store.getPrototype(entry.prototypeId);
      if (!proto) {
        throw new Error(`Prototipo no encontrado: ${entry.prototypeId}`);
      }

      const domHealth: DomHealthReport = DomHealthReportSchema.parse(
        payload.domHealth ?? {
          viewportWidth: proto.width,
          viewportHeight: proto.height,
          scrollWidth: proto.width,
          scrollHeight: proto.height,
          hasHorizontalOverflow: false,
          overflowAmountPx: 0,
          brokenImages: [],
          consoleErrors: [],
          smallTouchTargets: 0,
          emptyLinks: 0
        }
      );

      const rawSlices =
        Array.isArray(payload.slices) && payload.slices.length > 0
          ? payload.slices
          : payload.dataUrl
            ? [payload.dataUrl]
            : [];

      const capturePaths: string[] = [];
      const captureUrls: string[] = [];
      const stamp = Date.now();

      if (rawSlices.length > 0) {
        await fs.mkdir(this.store.capturesDir, { recursive: true });
        for (let i = 0; i < rawSlices.length; i++) {
          const item = rawSlices[i];
          if (typeof item !== "string" || !item.startsWith("data:image/")) continue;
          const match = item.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
          if (!match) continue;
          const ext = match[1] === "png" ? "png" : "jpg";
          const fileName =
            rawSlices.length === 1
              ? `latest-${proto.id}.${ext}`
              : `latest-${proto.id}-p${i + 1}.${ext}`;
          const filePath = path.join(this.store.capturesDir, fileName);
          await fs.writeFile(filePath, Buffer.from(match[2], "base64"));
          capturePaths.push(filePath);
          captureUrls.push(`/captures/${fileName}?t=${stamp}`);
        }
      }

      const capturePath = capturePaths[0] ?? "";
      const captureUrl = captureUrls[0] ?? "";

      // Include zero-token Impeccable + Anti-Slop deterministic findings alongside visual snapshot
      const htmlPath = this.store.prototypeHtmlPath(proto.id);
      const [scan, rawHtml] = await Promise.all([
        scanPrototypeWithImpeccable(this.store, proto),
        fs.readFile(htmlPath, "utf-8").catch(() => "")
      ]);
      const antiSlopReport = runAntiSlopAudit(rawHtml, {
        workflowId: proto.workflowId ?? null,
        viewport: proto.viewport,
        hasDesignSystem: Boolean(proto.designSystem)
      });

      const blockingReasons: string[] = [];
      if (domHealth.hasHorizontalOverflow || domHealth.overflowIssues.length > 0) {
        blockingReasons.push(
          `Desbordamiento/recorte detectado (${domHealth.overflowIssues.length || 1} elemento(s), +${domHealth.overflowAmountPx}px)`
        );
      }
      if (domHealth.overlapIssues.length > 0) {
        blockingReasons.push(
          `Solapamiento o botón bloqueado (${domHealth.overlapIssues.length} elemento(s))`
        );
      }
      if (domHealth.contrastIssues.length > 0) {
        blockingReasons.push(
          `Contraste WCAG insuficiente en ${domHealth.contrastIssues.length} elemento(s)`
        );
      }
      if (domHealth.brokenImages.length > 0 || domHealth.mediaIssues.length > 0) {
        blockingReasons.push(
          `Problemas de imágenes/SVG (${Math.max(domHealth.brokenImages.length, domHealth.mediaIssues.length)})`
        );
      }
      if (domHealth.invisibleSections.length > 0) {
        blockingReasons.push(
          `Sección visible atrapada en opacity: 0 (${domHealth.invisibleSections.length})`
        );
      }
      if (domHealth.consoleErrors.length > 0) {
        blockingReasons.push(`Errores de consola JS (${domHealth.consoleErrors.length})`);
      }
      if (proto.viewport === "mobile" && domHealth.smallTouchTargets > 0) {
        blockingReasons.push(
          `Targets táctiles < 44px en mobile (${domHealth.smallTouchTargets})`
        );
      }
      if (antiSlopReport.p0Count > 0) {
        blockingReasons.push(`Hallazgos Anti-Slop P0 (${antiSlopReport.p0Count})`);
      }

      const mustFixBeforeFinish = blockingReasons.length > 0;
      const domIssueCount =
        domHealth.overflowIssues.length +
        domHealth.overlapIssues.length +
        domHealth.contrastIssues.length +
        domHealth.mediaIssues.length +
        domHealth.invisibleSections.length +
        domHealth.consoleErrors.length;

      const updatedProto = await this.store.updatePrototype(proto.id, {
        lastAudit: {
          score: antiSlopReport.score,
          p0Count: antiSlopReport.p0Count,
          p1Count: antiSlopReport.p1Count,
          domIssueCount,
          mustFix: mustFixBeforeFinish,
          updatedAt: new Date().toISOString()
        }
      });
      if (updatedProto) {
        this.broadcast({ type: "prototype:updated", prototype: updatedProto });
      }

      const result: PrototypeSnapshotResult = {
        prototypeId: proto.id,
        capturePath,
        captureUrl,
        capturePaths,
        captureUrls,
        width: payload.width ?? domHealth.viewportWidth,
        height: payload.height ?? domHealth.viewportHeight,
        totalHeight: payload.totalHeight ?? domHealth.scrollHeight,
        domHealth,
        impeccableFindingsCount: scan.findings.length,
        impeccableFindings: scan.findings.slice(0, 8).map((f) => ({
          antipattern: f.antipattern,
          name: f.name,
          description: f.description,
          line: f.line
        })),
        antiSlopReport,
        mustFixBeforeFinish,
        blockingReasons,
        capturedAt: new Date().toISOString()
      };

      entry.resolve(result);
      return { ok: true };
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      entry.reject(error);
      return { ok: false, error: error.message };
    }
  }
}
