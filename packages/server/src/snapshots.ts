import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import type {
  DomHealthReport,
  PrototypeSnapshotResult,
  ResponsiveViewportAudit,
  ResponsiveViewportKey,
  ResponsiveViewportSummary,
  VirtualViewportSpec,
  WsEvent
} from "@riquex/shared";
import { DomHealthReportSchema, ResponsiveViewportKeySchema } from "@riquex/shared";
import type { CanvasStore } from "./store.js";
import { scanPrototypeWithImpeccable } from "./impeccable.js";
import { runAntiSlopAudit } from "./antiSlop.js";

export interface IncomingResponsiveCapture {
  key: ResponsiveViewportKey;
  label?: string;
  width: number;
  height: number;
  slices?: string[];
  totalHeight?: number;
  domHealth?: unknown;
}

const DEFAULT_EXTRA_VIEWPORTS: VirtualViewportSpec[] = [
  {
    key: "mobile",
    label: "Mobile 390×844",
    width: 390,
    height: 844,
    captureMode: "always",
    maxWidth: 390,
    maxBands: 2
  },
  {
    key: "compact720",
    label: "Laptop 720p (1280×720)",
    width: 1280,
    height: 720,
    captureMode: "on-issue",
    maxWidth: 920,
    maxBands: 2
  },
  {
    key: "wide",
    label: "Wide 2K/4K (2560×1440)",
    width: 2560,
    height: 1440,
    captureMode: "on-issue",
    maxWidth: 960,
    maxBands: 1
  }
];

function evaluateDomBlockingReasons(
  domHealth: DomHealthReport,
  opts: { prefix?: string; enforceMobileTouch?: boolean }
): string[] {
  const p = opts.prefix ? `[${opts.prefix}] ` : "";
  const reasons: string[] = [];
  if (domHealth.hasHorizontalOverflow || domHealth.overflowIssues.length > 0) {
    reasons.push(
      `${p}Desbordamiento/recorte detectado (${domHealth.overflowIssues.length || 1} elemento(s), +${domHealth.overflowAmountPx}px)`
    );
  }
  if (domHealth.overlapIssues.length > 0) {
    reasons.push(
      `${p}Solapamiento o texto/botón tapado (${domHealth.overlapIssues.length} elemento(s))`
    );
  }
  if (domHealth.contrastIssues.length > 0) {
    reasons.push(
      `${p}Contraste WCAG insuficiente en ${domHealth.contrastIssues.length} elemento(s)`
    );
  }
  if (domHealth.brokenImages.length > 0 || domHealth.mediaIssues.length > 0) {
    reasons.push(
      `${p}Problemas de imágenes/SVG (${Math.max(domHealth.brokenImages.length, domHealth.mediaIssues.length)})`
    );
  }
  if (domHealth.invisibleSections.length > 0) {
    reasons.push(
      `${p}Sección visible atrapada en opacity: 0 (${domHealth.invisibleSections.length})`
    );
  }
  if (domHealth.consoleErrors.length > 0) {
    reasons.push(`${p}Errores de consola JS (${domHealth.consoleErrors.length})`);
  }
  if (opts.enforceMobileTouch && domHealth.smallTouchTargets > 0) {
    reasons.push(`${p}Targets táctiles < 44px en mobile (${domHealth.smallTouchTargets})`);
  }
  if (domHealth.scaleIssues.length > 0) {
    reasons.push(
      `${p}Problemas de escala/proporción (${domHealth.scaleIssues.map((s) => s.kind).join(", ")})`
    );
  }
  return reasons;
}

function countDomIssues(domHealth: DomHealthReport, enforceMobileTouch: boolean): number {
  return (
    domHealth.overflowIssues.length +
    domHealth.overlapIssues.length +
    domHealth.contrastIssues.length +
    domHealth.mediaIssues.length +
    domHealth.invisibleSections.length +
    domHealth.scaleIssues.length +
    domHealth.consoleErrors.length +
    (enforceMobileTouch ? domHealth.smallTouchTargets : 0)
  );
}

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
    opts?: {
      maxWidth?: number;
      quality?: number;
      timeoutMs?: number;
      label?: string;
      checkResponsive?: boolean;
    }
  ): Promise<PrototypeSnapshotResult> {
    const proto = await this.store.getPrototype(prototypeId);
    if (!proto) {
      throw new Error(`Prototipo no encontrado: ${prototypeId}`);
    }

    const requestId = `snap_${crypto.randomBytes(6).toString("hex")}`;
    const checkResponsive = opts?.checkResponsive ?? proto.viewport !== "mobile";
    const extraViewports = checkResponsive ? DEFAULT_EXTRA_VIEWPORTS : [];
    const timeoutMs = opts?.timeoutMs ?? (checkResponsive ? 16000 : 9500);

    this.setReviewing(
      prototypeId,
      true,
      opts?.label ?? (checkResponsive ? "Auditando Desktop + Mobile + 720p/2K…" : "Revisando…"),
      28000
    );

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
        quality: opts?.quality ?? 0.78,
        extraViewports
      });
    });
  }

  private async writeSlicesToDisk(
    protoId: string,
    rawSlices: string[],
    stamp: number,
    suffix?: string
  ): Promise<{ capturePaths: string[]; captureUrls: string[] }> {
    const capturePaths: string[] = [];
    const captureUrls: string[] = [];
    if (rawSlices.length === 0) return { capturePaths, captureUrls };

    await fs.mkdir(this.store.capturesDir, { recursive: true });
    const tag = suffix ? `-${suffix}` : "";
    for (let i = 0; i < rawSlices.length; i++) {
      const item = rawSlices[i];
      if (typeof item !== "string" || !item.startsWith("data:image/")) continue;
      const match = item.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
      if (!match) continue;
      const ext = match[1] === "png" ? "png" : "jpg";
      const fileName =
        rawSlices.length === 1
          ? `latest-${protoId}${tag}.${ext}`
          : `latest-${protoId}${tag}-p${i + 1}.${ext}`;
      const filePath = path.join(this.store.capturesDir, fileName);
      await fs.writeFile(filePath, Buffer.from(match[2], "base64"));
      capturePaths.push(filePath);
      captureUrls.push(`/captures/${fileName}?t=${stamp}`);
    }
    return { capturePaths, captureUrls };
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
    responsiveCaptures?: IncomingResponsiveCapture[];
  }): Promise<{ ok: boolean; error?: string }> {
    const entry = this.pending.get(payload.requestId);
    if (!entry) {
      return { ok: false, error: "Solicitud de captura expirada o desconocida." };
    }

    // Ignore empty / hidden 0x0 webview responses without cancelling the pending request
    const rawDom = payload.domHealth as { viewportWidth?: number } | undefined;
    const hasSlices =
      (Array.isArray(payload.slices) && payload.slices.length > 0) ||
      (typeof payload.dataUrl === "string" && payload.dataUrl.startsWith("data:image/"));
    if (
      (typeof payload.width === "number" && payload.width < 20 && !hasSlices) ||
      (rawDom && typeof rawDom.viewportWidth === "number" && rawDom.viewportWidth === 0 && !hasSlices)
    ) {
      return { ok: false, error: "Webview oculto/0x0 ignorado; esperando panel visible." };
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

      const stamp = Date.now();
      const { capturePaths, captureUrls } = await this.writeSlicesToDisk(
        proto.id,
        rawSlices,
        stamp
      );

      const capturePath = capturePaths[0] ?? "";
      const captureUrl = captureUrls[0] ?? "";

      // Process virtual multi-resolution captures (Mobile 390px, Laptop 720p, Wide 2K/4K)
      const responsiveReports: ResponsiveViewportAudit[] = [];
      let mobileCapturePaths: string[] = [];
      let mobileCaptureUrls: string[] = [];
      let compactCapturePaths: string[] = [];
      let compactCaptureUrls: string[] = [];
      let wideCapturePaths: string[] = [];
      let wideCaptureUrls: string[] = [];

      const responsiveSummary: ResponsiveViewportSummary = {
        mobileOk: true,
        mobileIssues: 0,
        compactOk: true,
        compactIssues: 0,
        wideOk: true,
        wideIssues: 0
      };

      const incomingResponsive = Array.isArray(payload.responsiveCaptures)
        ? payload.responsiveCaptures
        : [];

      for (const item of incomingResponsive) {
        const parsedKey = ResponsiveViewportKeySchema.safeParse(item?.key);
        if (!parsedKey.success) continue;
        const key = parsedKey.data;
        const vpDom: DomHealthReport = DomHealthReportSchema.parse(
          item.domHealth ?? {
            viewportWidth: item.width || 390,
            viewportHeight: item.height || 844,
            scrollWidth: item.width || 390,
            scrollHeight: item.height || 844,
            hasHorizontalOverflow: false,
            overflowAmountPx: 0,
            brokenImages: [],
            consoleErrors: [],
            smallTouchTargets: 0,
            emptyLinks: 0
          }
        );

        const vpSlices = Array.isArray(item.slices) ? item.slices : [];
        const saved = await this.writeSlicesToDisk(proto.id, vpSlices, stamp, key);
        const prefix =
          key === "mobile"
            ? "Mobile 390px"
            : key === "compact720"
              ? "720p 1280×720"
              : "2K/4K 2560×1440";
        const enforceMobileTouch = key === "mobile";
        const vpBlocking = evaluateDomBlockingReasons(vpDom, { prefix, enforceMobileTouch });
        const vpIssueCount = countDomIssues(vpDom, enforceMobileTouch);

        if (key === "mobile") {
          mobileCapturePaths = saved.capturePaths;
          mobileCaptureUrls = saved.captureUrls;
          responsiveSummary.mobileOk = vpBlocking.length === 0;
          responsiveSummary.mobileIssues = vpIssueCount;
        } else if (key === "compact720") {
          compactCapturePaths = saved.capturePaths;
          compactCaptureUrls = saved.captureUrls;
          responsiveSummary.compactOk = vpBlocking.length === 0;
          responsiveSummary.compactIssues = vpIssueCount;
        } else if (key === "wide") {
          wideCapturePaths = saved.capturePaths;
          wideCaptureUrls = saved.captureUrls;
          responsiveSummary.wideOk = vpBlocking.length === 0;
          responsiveSummary.wideIssues = vpIssueCount;
        }

        responsiveReports.push({
          key,
          label: item.label || prefix,
          width: item.width || vpDom.viewportWidth,
          height: item.height || vpDom.viewportHeight,
          ok: vpBlocking.length === 0,
          blockingReasons: vpBlocking,
          capturePaths: saved.capturePaths,
          captureUrls: saved.captureUrls,
          domHealth: vpDom
        });
      }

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

      const blockingReasons: string[] = [
        ...evaluateDomBlockingReasons(domHealth, {
          enforceMobileTouch: proto.viewport === "mobile"
        }),
        ...responsiveReports.flatMap((r) => r.blockingReasons)
      ];
      if (antiSlopReport.p0Count > 0) {
        blockingReasons.push(`Hallazgos Anti-Slop P0 (${antiSlopReport.p0Count})`);
      }
      if (scan.findings.length > 0) {
        const names = scan.findings
          .slice(0, 4)
          .map((f) => f.antipattern)
          .join(", ");
        blockingReasons.push(
          `Hallazgos Impeccable Anti-Slop (${scan.findings.length}: ${names})`
        );
      }

      const mustFixBeforeFinish = blockingReasons.length > 0;
      const domIssueCount =
        countDomIssues(domHealth, proto.viewport === "mobile") +
        responsiveReports.reduce(
          (acc, r) => acc + countDomIssues(r.domHealth, r.key === "mobile"),
          0
        );
      const effectiveScore = Math.max(
        0,
        antiSlopReport.score - scan.findings.length * 10
      );

      const updatedProto = await this.store.updatePrototype(proto.id, {
        lastAudit: {
          score: effectiveScore,
          p0Count: antiSlopReport.p0Count + scan.findings.length,
          p1Count: antiSlopReport.p1Count,
          domIssueCount,
          mustFix: mustFixBeforeFinish,
          stale: false,
          blockingReasons,
          responsive: responsiveReports.length > 0 ? responsiveSummary : undefined,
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
        mobileCapturePaths,
        mobileCaptureUrls,
        compactCapturePaths,
        compactCaptureUrls,
        wideCapturePaths,
        wideCaptureUrls,
        width: payload.width ?? domHealth.viewportWidth,
        height: payload.height ?? domHealth.viewportHeight,
        totalHeight: payload.totalHeight ?? domHealth.scrollHeight,
        domHealth,
        responsiveReports,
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
