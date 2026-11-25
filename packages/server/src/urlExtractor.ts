import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { chromium, type Browser } from "playwright-core";
import type {
  ExtractedSectionCandidate,
  ExtractUrlInput,
  ReferenceCategory,
  ReferenceSectionMetrics,
  ReferenceTone,
  UrlExtractionResult
} from "@riquex/shared";

function normalizePosix(p: string): string {
  return p.replace(/\\/g, "/");
}

function slugifyHostname(url: string): string {
  try {
    const u = new URL(url);
    return u.hostname
      .replace(/^www\./i, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36);
  } catch {
    return "site";
  }
}

function resolveBrowserExecutable(): { executablePath?: string; channel?: "chrome" | "msedge" } {
  const envPath = process.env.RIQUEX_BROWSER_PATH || process.env.CHROME_PATH;
  if (envPath && fs.existsSync(envPath)) {
    return { executablePath: envPath };
  }

  const platform = process.platform;
  const candidates: string[] = [];

  if (platform === "win32") {
    const pf = process.env.ProgramFiles || "C:\\Program Files";
    const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    const local = process.env.LocalAppData || "";
    candidates.push(
      path.join(pf, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
      ...(local ? [path.join(local, "Google", "Chrome", "Application", "chrome.exe")] : []),
      path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
      ...(local ? [path.join(local, "Microsoft", "Edge", "Application", "msedge.exe")] : [])
    );
  } else if (platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium"
    );
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/microsoft-edge"
    );
  }

  for (const c of candidates) {
    if (c && fs.existsSync(c)) {
      return { executablePath: c };
    }
  }

  return { channel: "chrome" };
}

async function launchBrowser(): Promise<Browser> {
  const launchTarget = resolveBrowserExecutable();
  const baseArgs = [
    "--disable-blink-features=AutomationControlled",
    "--no-sandbox",
    "--disable-dev-shm-usage"
  ];

  try {
    return await chromium.launch({
      headless: true,
      ...launchTarget,
      args: baseArgs
    });
  } catch (err) {
    // Fallback to msedge channel if chrome channel failed
    if (launchTarget.channel === "chrome") {
      return await chromium.launch({
        headless: true,
        channel: "msedge",
        args: baseArgs
      });
    }
    throw err;
  }
}

interface RawExtractedSection {
  tag: string;
  selector: string;
  bbox: { x: number; y: number; width: number; height: number };
  headingText: string;
  textSnippet: string;
  cleanHtmlPreview: string;
  suggestedCategory: ReferenceCategory;
  suggestedTitle: string;
  metrics: ReferenceSectionMetrics;
}

interface RawPagePayload {
  pageTitle: string;
  pageDescription: string;
  docWidth: number;
  docHeight: number;
  fontFamilies: string[];
  paletteSummary: {
    bg: string;
    text: string;
    tone: ReferenceTone;
  };
  sections: RawExtractedSection[];
}

export async function extractUrlSections(
  input: ExtractUrlInput,
  stagingRootDir: string
): Promise<UrlExtractionResult> {
  const parsedUrl = new URL(input.url);
  if (!/^https?:$/i.test(parsedUrl.protocol)) {
    throw new Error("Solo se admiten URLs http:// o https://");
  }

  const hostSlug = slugifyHostname(input.url);
  const extractionId = `${hostSlug}-${crypto.randomBytes(3).toString("hex")}`;
  const stagingDir = path.join(stagingRootDir, extractionId);
  await fsp.mkdir(stagingDir, { recursive: true });

  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    });
    const page = await context.newPage();

    await page.goto(input.url, {
      waitUntil: "domcontentloaded",
      timeout: 30000
    });

    // Wait briefly for networkidle without failing on analytics/websockets
    await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
    await page.evaluate(() => document.fonts?.ready).catch(() => {});

    // Wait for Awwwards-style fullscreen preloaders / splash screens to finish (up to 8s)
    const preloaderDeadline = Date.now() + 8000;
    while (Date.now() < preloaderDeadline) {
      const hasPreloader = await page
        .evaluate(() => {
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const els = Array.from(document.querySelectorAll<HTMLElement>("div, section, aside"));
          for (const el of els) {
            const st = getComputedStyle(el);
            if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) < 0.1) {
              continue;
            }
            if (st.position !== "fixed") continue;
            const r = el.getBoundingClientRect();
            if (r.width >= vw * 0.85 && r.height >= vh * 0.85) {
              const cls = `${el.id} ${typeof el.className === "string" ? el.className : ""}`.toLowerCase();
              const txt = (el.innerText || "").trim();
              const looksLikeLoader =
                /preload|loader|loading|splash|intro|curtain|cursor-wait/.test(cls) ||
                st.cursor === "wait" ||
                /^\d{1,3}%?$/.test(txt) ||
                txt.length === 0;
              if (looksLikeLoader) return true;
            }
          }
          return false;
        })
        .catch(() => false);
      if (!hasPreloader) break;
      await page.waitForTimeout(350);
    }

    // Progressive scroll to trigger lazy-load & scroll-reveal animations
    await page.evaluate(async () => {
      const maxScroll = Math.min(document.documentElement.scrollHeight, 9000);
      const step = 650;
      for (let y = 0; y < maxScroll; y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 90));
      }
      window.scrollTo(0, 0);
    });

    if (input.waitMs > 0) {
      await page.waitForTimeout(input.waitMs);
    }

    // Dismiss obvious cookie banners/overlays so crops stay clean
    await page.evaluate(() => {
      const overlayPatterns =
        /cookie|consent|gdpr|onetrust|cookiebot|didomi|usercentrics|privacy-banner/i;
      const fixedEls = Array.from(document.querySelectorAll<HTMLElement>("div, aside, section, dialog"));
      for (const el of fixedEls) {
        const st = getComputedStyle(el);
        if (st.position !== "fixed" && st.position !== "sticky") continue;
        const idClass = `${el.id || ""} ${typeof el.className === "string" ? el.className : ""}`;
        const aria = el.getAttribute("aria-label") || "";
        if (overlayPatterns.test(idClass) || overlayPatterns.test(aria)) {
          const rect = el.getBoundingClientRect();
          if (rect.height > 40 && rect.height < window.innerHeight * 0.7) {
            el.style.setProperty("display", "none", "important");
          }
        }
      }
    });

    // Segment the DOM into top-level semantic sections & compute real metrics
    const rawPage: RawPagePayload = await page.evaluate((maxSections: number) => {
      const parseRgb = (raw: string): [number, number, number, number] | null => {
        const m = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/i);
        if (!m) return null;
        return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
      };

      const rgbToHex = (raw: string): string => {
        const p = parseRgb(raw);
        if (!p || p[3] < 0.05) return "";
        const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
        return `#${hex(p[0])}${hex(p[1])}${hex(p[2])}`;
      };

      const luminance = (raw: string): number | null => {
        const p = parseRgb(raw);
        if (!p || p[3] < 0.05) return null;
        const lin = (c: number) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * lin(p[0]) + 0.7152 * lin(p[1]) + 0.0722 * lin(p[2]);
      };

      const detectTone = (bgStr: string): "light" | "dark" | "tinted" => {
        const p = parseRgb(bgStr);
        if (!p || p[3] < 0.05) return "light";
        const lum = luminance(bgStr) ?? 1;
        if (lum < 0.22) return "dark";
        const maxC = Math.max(p[0], p[1], p[2]);
        const minC = Math.min(p[0], p[1], p[2]);
        const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
        if (sat > 0.14 && lum < 0.85) return "tinted";
        return "light";
      };

      const effectiveBg = (el: HTMLElement | null): string => {
        let cur: HTMLElement | null = el;
        while (cur) {
          const bg = getComputedStyle(cur).backgroundColor;
          const p = parseRgb(bg);
          if (p && p[3] >= 0.15) return bg;
          cur = cur.parentElement;
        }
        return getComputedStyle(document.body).backgroundColor || "rgb(255, 255, 255)";
      };

      const buildSelector = (el: HTMLElement): string => {
        if (el.id && /^[a-zA-Z][\w-]*$/.test(el.id)) {
          return `#${el.id}`;
        }
        const parts: string[] = [];
        let cur: HTMLElement | null = el;
        let depth = 0;
        while (cur && cur.tagName !== "BODY" && cur.tagName !== "HTML" && depth < 4) {
          const tag = cur.tagName.toLowerCase();
          const parent: HTMLElement | null = cur.parentElement;
          if (!parent) break;
          const sameTagSiblings = Array.from(parent.children).filter(
            (c) => c.tagName === cur!.tagName
          );
          const idx = sameTagSiblings.indexOf(cur) + 1;
          parts.unshift(sameTagSiblings.length > 1 ? `${tag}:nth-of-type(${idx})` : tag);
          cur = parent;
          depth++;
        }
        return parts.join(" > ") || el.tagName.toLowerCase();
      };

      const isVisible = (el: HTMLElement): boolean => {
        const st = getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) < 0.05) {
          return false;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width < 320 || rect.height < 48) return false;
        // Skip fullscreen fixed overlays/backdrops (not real content sections)
        const tag = el.tagName.toLowerCase();
        if (
          st.position === "fixed" &&
          tag !== "header" &&
          tag !== "nav" &&
          rect.height >= window.innerHeight * 0.75
        ) {
          const textLen = (el.innerText || "").trim().length;
          if (textLen < 30 && !el.querySelector("h1, h2, img, video")) {
            return false;
          }
        }
        return true;
      };

      // Unwrap single-wrapper containers (#__next, #root, #app, main wrappers)
      const collectTopLevelBlocks = (): HTMLElement[] => {
        const result: HTMLElement[] = [];
        const docH = Math.max(document.documentElement.scrollHeight, window.innerHeight);

        const unwrap = (container: HTMLElement, depth: number): void => {
          const children = Array.from(container.children).filter(
            (c): c is HTMLElement => c instanceof HTMLElement && isVisible(c)
          );
          if (children.length === 0) return;

          // If a container has only 1 giant child covering most of the page, dive into it
          if (children.length === 1 && depth < 5) {
            const only = children[0];
            const rect = only.getBoundingClientRect();
            const tag = only.tagName.toLowerCase();
            if (
              rect.height > Math.min(docH * 0.65, 1600) &&
              !["header", "nav", "footer"].includes(tag)
            ) {
              unwrap(only, depth + 1);
              return;
            }
          }

          for (const child of children) {
            const tag = child.tagName.toLowerCase();
            if (["script", "style", "noscript", "template", "svg"].includes(tag)) continue;
            const rect = child.getBoundingClientRect();

            // Expand <main> or giant generic <div> wrappers that hold multiple sections
            const isGenericWrapper =
              tag === "main" ||
              (tag === "div" &&
                rect.height > 1500 &&
                depth < 4 &&
                child.querySelectorAll(":scope > section, :scope > article, :scope > div, :scope > header, :scope > footer").length >= 2);

            if (isGenericWrapper) {
              unwrap(child, depth + 1);
            } else {
              result.push(child);
            }
          }
        };

        unwrap(document.body, 0);
        return result;
      };

      const classifySection = (
        el: HTMLElement,
        idx: number,
        total: number,
        y: number,
        h: number,
        heading: string,
        text: string,
        layoutType: string
      ): { category: ReferenceCategory; title: string } => {
        const tag = el.tagName.toLowerCase();
        const combined = `${el.id} ${typeof el.className === "string" ? el.className : ""} ${heading} ${text.slice(0, 200)}`.toLowerCase();

        if ((tag === "header" || tag === "nav") && y < 220 && h < 240) {
          return { category: "navbar", title: "Barra de navegación" };
        }
        if (tag === "footer" || (idx === total - 1 && /copyright|©|privacy|terms|all rights/i.test(text))) {
          return { category: "footer", title: "Footer" };
        }
        if (y < 260 && h >= 240) {
          return {
            category: "hero",
            title: heading ? `Hero — ${heading.slice(0, 44)}` : "Hero principal"
          };
        }
        if (/\b(pricing|plans|precios|planes|\/mo|\/month|per month|enterprise|starter|pro plan)\b/i.test(combined)) {
          return { category: "pricing", title: heading ? `Pricing — ${heading.slice(0, 40)}` : "Tabla de precios" };
        }
        if (/\b(trusted by|used by|customers|testimonials|what people say|reviews|logos)\b/i.test(combined) && h < 680) {
          return { category: "social-proof", title: heading ? `Social Proof — ${heading.slice(0, 38)}` : "Prueba social / Testimonios" };
        }
        if (/\b(get started|start free|book a demo|ready to|try it|join now|empezar)\b/i.test(combined) && h < 560 && idx >= total - 3) {
          return { category: "cta", title: heading ? `CTA — ${heading.slice(0, 42)}` : "Banda CTA de cierre" };
        }
        if (/\b(bento|grid)\b/i.test(combined) && layoutType === "grid") {
          return { category: "bento", title: heading ? `Bento — ${heading.slice(0, 40)}` : "Bento Grid" };
        }
        if (el.querySelector("table") || /\b(dashboard|workspace|analytics|metrics)\b/i.test(combined)) {
          return {
            category: el.querySelector("table") ? "data-table" : "dashboard-shell",
            title: heading ? `App UI — ${heading.slice(0, 40)}` : "Interfaz de producto"
          };
        }
        if (heading) {
          return { category: "feature-band", title: heading.slice(0, 52) };
        }
        return { category: "feature-band", title: `Sección ${idx + 1}` };
      };

      const sanitizeSnippet = (el: HTMLElement): string => {
        const clone = el.cloneNode(true) as HTMLElement;
        clone.querySelectorAll("script, style, noscript, iframe, svg path, svg polygon").forEach((n) => n.remove());
        clone.querySelectorAll("*").forEach((node) => {
          if (node instanceof HTMLElement) {
            for (const attr of Array.from(node.attributes)) {
              if (!["class", "id", "role", "aria-label", "type"].includes(attr.name)) {
                node.removeAttribute(attr.name);
              }
            }
          }
        });
        return clone.outerHTML.replace(/\s+/g, " ").trim().slice(0, 1100);
      };

      const blocks = collectTopLevelBlocks();
      const scrollX = window.scrollX;
      const scrollY = window.scrollY;

      // Deduplicate overlapping blocks and sort top-to-bottom
      const normalized = blocks
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            el,
            x: Math.max(0, Math.round(r.left + scrollX)),
            y: Math.max(0, Math.round(r.top + scrollY)),
            width: Math.round(r.width),
            height: Math.round(r.height)
          };
        })
        .filter((b) => b.width >= 320 && b.height >= 52 && b.y < 14000)
        .sort((a, b) => a.y - b.y);

      const deduped: typeof normalized = [];
      for (const item of normalized) {
        const overlapsExisting = deduped.some(
          (prev) =>
            item.y >= prev.y - 8 &&
            item.y + item.height <= prev.y + prev.height + 8 &&
            Math.abs(item.x - prev.x) < 40
        );
        if (!overlapsExisting) deduped.push(item);
        if (deduped.length >= maxSections) break;
      }

      const pageFontSet = new Set<string>();
      const sections: RawExtractedSection[] = deduped.map((item, idx) => {
        const el = item.el;
        const st = getComputedStyle(el);
        const bgRaw = effectiveBg(el);
        const hEl = el.querySelector<HTMLElement>("h1, h2, h3");
        const pEl = el.querySelector<HTMLElement>("p");
        const btnEl = el.querySelector<HTMLElement>("a[class*='btn'], a[class*='button'], button");

        const hSt = hEl ? getComputedStyle(hEl) : null;
        const pSt = pEl ? getComputedStyle(pEl) : null;
        const btnSt = btnEl ? getComputedStyle(btnEl) : null;

        const fonts = new Set<string>();
        for (const f of [hSt?.fontFamily, pSt?.fontFamily, st.fontFamily]) {
          if (!f) continue;
          const primary = f.split(",")[0]?.replace(/["']/g, "").trim();
          if (primary) {
            fonts.add(primary);
            pageFontSet.add(primary);
          }
        }

        // Detect inner container grid/flex layout
        const innerGrid =
          st.display.includes("grid") || st.display.includes("flex")
            ? el
            : el.querySelector<HTMLElement>("[class*='grid'], [class*='flex'], :scope > div");
        const innerSt = innerGrid ? getComputedStyle(innerGrid) : st;
        const layoutType: "grid" | "flex" | "block" = innerSt.display.includes("grid")
          ? "grid"
          : innerSt.display.includes("flex")
            ? "flex"
            : "block";

        const headingText = (hEl?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 120);
        const textSnippet = (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 260);
        const classified = classifySection(
          el,
          idx,
          deduped.length,
          item.y,
          item.height,
          headingText,
          textSnippet,
          layoutType
        );

        const padTop = parseFloat(st.paddingTop) || 0;
        const padBottom = parseFloat(st.paddingBottom) || 0;

        return {
          tag: el.tagName.toLowerCase(),
          selector: buildSelector(el),
          bbox: { x: item.x, y: item.y, width: item.width, height: item.height },
          headingText,
          textSnippet,
          cleanHtmlPreview: sanitizeSnippet(el),
          suggestedCategory: classified.category,
          suggestedTitle: classified.title,
          metrics: {
            width: item.width,
            height: item.height,
            paddingY: Math.round((padTop + padBottom) / 2),
            maxWidth: innerSt.maxWidth !== "none" ? innerSt.maxWidth : st.maxWidth !== "none" ? st.maxWidth : `${item.width}px`,
            layoutType,
            gridColumns: layoutType === "grid" ? innerSt.gridTemplateColumns : "",
            gap: innerSt.gap && innerSt.gap !== "normal" ? innerSt.gap : "",
            fontFamilies: Array.from(fonts),
            headingPx: hSt ? Math.round(parseFloat(hSt.fontSize)) : null,
            bodyPx: pSt ? Math.round(parseFloat(pSt.fontSize)) : null,
            borderRadius: btnSt?.borderRadius || st.borderRadius || "0px",
            backgroundColor: rgbToHex(bgRaw),
            textColor: rgbToHex(hSt?.color || pSt?.color || st.color),
            accentColor: btnSt ? rgbToHex(btnSt.backgroundColor) : "",
            hasMedia: Boolean(el.querySelector("img, video, picture, canvas")),
            hasInteractive: Boolean(el.querySelector("button, input, select, [role='tab'], details"))
          }
        };
      });

      const bodyBg = effectiveBg(document.body);
      const bodyText = getComputedStyle(document.body).color;
      const metaDesc =
        document.querySelector('meta[name="description"]')?.getAttribute("content") || "";

      return {
        pageTitle: document.title || "",
        pageDescription: metaDesc.trim().slice(0, 240),
        docWidth: Math.max(document.documentElement.scrollWidth, window.innerWidth),
        docHeight: Math.max(document.documentElement.scrollHeight, window.innerHeight),
        fontFamilies: Array.from(pageFontSet),
        paletteSummary: {
          bg: rgbToHex(bodyBg),
          text: rgbToHex(bodyText),
          tone: detectTone(bodyBg)
        },
        sections
      };
    }, input.maxSections);

    // Capture full-page overview (capped so huge pages stay fast & lightweight)
    let fullPageImagePath: string | null = null;
    try {
      const overviewHeight = Math.min(rawPage.docHeight, 5200);
      const overviewFile = path.join(stagingDir, "full-page.jpg");
      await page.screenshot({
        path: overviewFile,
        type: "jpeg",
        quality: 72,
        fullPage: true,
        clip: { x: 0, y: 0, width: 1440, height: Math.max(400, overviewHeight) }
      });
      fullPageImagePath = normalizePosix(overviewFile);
    } catch {
      fullPageImagePath = null;
    }

    // Capture cropped desktop screenshot per section
    const candidates: ExtractedSectionCandidate[] = [];
    for (let i = 0; i < rawPage.sections.length; i++) {
      const sec = rawPage.sections[i];
      const sectionId = `sec-${String(i + 1).padStart(2, "0")}`;
      const desktopFile = path.join(stagingDir, `${sectionId}-desktop.jpg`);

      const clipX = Math.max(0, Math.min(sec.bbox.x, rawPage.docWidth - 10));
      const clipY = Math.max(0, Math.min(sec.bbox.y, rawPage.docHeight - 10));
      const clipW = Math.max(100, Math.min(sec.bbox.width, rawPage.docWidth - clipX, 1440));
      const clipH = Math.max(52, Math.min(sec.bbox.height, rawPage.docHeight - clipY, 1800));

      try {
        await page.screenshot({
          path: desktopFile,
          type: "jpeg",
          quality: 84,
          fullPage: true,
          clip: { x: clipX, y: clipY, width: clipW, height: clipH }
        });
      } catch {
        continue;
      }

      candidates.push({
        sectionId,
        index: i,
        tag: sec.tag,
        selector: sec.selector,
        suggestedCategory: sec.suggestedCategory,
        suggestedTitle: sec.suggestedTitle,
        bbox: sec.bbox,
        desktopImagePath: normalizePosix(desktopFile),
        mobileImagePath: null,
        metrics: sec.metrics,
        headingText: sec.headingText,
        textSnippet: sec.textSnippet,
        cleanHtmlPreview: sec.cleanHtmlPreview
      });
    }

    // Optional mobile pass (390x844)
    if (input.includeMobile && candidates.length > 0) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(500);
      for (const cand of candidates) {
        try {
          const loc = page.locator(cand.selector).first();
          if ((await loc.count()) > 0 && (await loc.isVisible())) {
            const mobileFile = path.join(stagingDir, `${cand.sectionId}-mobile.jpg`);
            await loc.screenshot({ path: mobileFile, type: "jpeg", quality: 82 });
            cand.mobileImagePath = normalizePosix(mobileFile);
          }
        } catch {
          // ignore mobile crop failures for hidden/re-mounted sections
        }
      }
    }

    const result: UrlExtractionResult = {
      extractionId,
      url: input.url,
      hostname: parsedUrl.hostname.replace(/^www\./i, ""),
      pageTitle: rawPage.pageTitle,
      pageDescription: rawPage.pageDescription,
      extractedAt: new Date().toISOString(),
      stagingDir: normalizePosix(stagingDir),
      fullPageImagePath,
      fontFamilies: rawPage.fontFamilies,
      paletteSummary: rawPage.paletteSummary,
      sections: candidates
    };

    await fsp.writeFile(
      path.join(stagingDir, "extraction.json"),
      JSON.stringify(result, null, 2) + "\n",
      "utf-8"
    );

    return result;
  } finally {
    await browser.close().catch(() => {});
  }
}
