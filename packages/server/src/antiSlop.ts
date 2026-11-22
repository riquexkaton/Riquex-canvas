import type {
  AntiSlopFinding,
  AntiSlopReport,
  ConcreteWorkflowId,
  ViewportPreset
} from "@riquex/shared";

export interface AntiSlopAuditOptions {
  workflowId?: ConcreteWorkflowId | null;
  viewport?: ViewportPreset;
  hasDesignSystem?: boolean;
}

function findLineNumber(source: string, index: number): number {
  if (index <= 0) return 1;
  let line = 1;
  for (let i = 0; i < index && i < source.length; i++) {
    if (source.charCodeAt(i) === 10) line++;
  }
  return line;
}

function stripScriptAndStyle(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ");
}

/**
 * Deterministic 0-token Anti-Slop scanner complementing Impeccable's detect.mjs.
 * Detects AI design clichés (palette, copy, icons, layout) and platform-specific defects.
 */
export function runAntiSlopAudit(
  html: string,
  options: AntiSlopAuditOptions = {}
): AntiSlopReport {
  const findings: AntiSlopFinding[] = [];
  const seen = new Set<string>();

  const push = (finding: AntiSlopFinding) => {
    if (seen.has(finding.id)) return;
    seen.add(finding.id);
    findings.push(finding);
  };

  const bodyOnly = stripScriptAndStyle(html);
  const visibleText = bodyOnly.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  // 1. Gradient text cliché (background-clip: text + gradient)
  const gradTextMatch = html.match(
    /(?:bg-clip-text|background-clip\s*:\s*text|-webkit-background-clip\s*:\s*text)/i
  );
  if (gradTextMatch && gradTextMatch.index !== undefined) {
    push({
      id: "gradient-text",
      severity: "P0",
      category: "visual",
      name: "Texto con gradiente (cliché IA)",
      description:
        "Evita `background-clip: text` / `bg-clip-text` en titulares; usa contraste tipográfico real, peso o color sólido.",
      line: findLineNumber(html, gradTextMatch.index),
      snippet: gradTextMatch[0]
    });
  }

  // 2. Generic AI dark + neon purple/indigo combo when NOT driven by a custom Design System
  if (!options.hasDesignSystem) {
    const hasDarkSlopBg =
      /(bg-(?:slate|zinc|gray|neutral)-950|#0[0-9a-f]{5}|#1[0-3][0-9a-f]{4}|oklch\(\s*0\.1[0-7])/i.test(
        html
      );
    const indigoPurpleMatches = html.match(
      /(?:indigo-[456]00|purple-[456]00|violet-[456]00|#6366f1|#8b5cf6|#a855f7|#7c3aed)/gi
    );
    if (hasDarkSlopBg && indigoPurpleMatches && indigoPurpleMatches.length >= 3) {
      const idx = html.search(
        /(?:indigo-[456]00|purple-[456]00|violet-[456]00|#6366f1|#8b5cf6|#a855f7|#7c3aed)/i
      );
      push({
        id: "ai-indigo-dark-palette",
        severity: "P0",
        category: "visual",
        name: "Paleta oscura + índigo/morado genérica de IA",
        description:
          "Combina fondo oscuro genérico con acentos índigo/morado repetidos. Ancla una paleta original en OKLCH acorde al dominio real.",
        line: idx >= 0 ? findLineNumber(html, idx) : undefined,
        snippet: indigoPurpleMatches.slice(0, 3).join(", ")
      });
    }
  }

  // 3. Decorative backdrop-filter blur overuse (> 3 occurrences)
  const blurMatches = html.match(/(?:backdrop-filter\s*:\s*blur|backdrop-blur)/gi);
  if (blurMatches && blurMatches.length > 3) {
    const idx = html.search(/(?:backdrop-filter\s*:\s*blur|backdrop-blur)/i);
    push({
      id: "glassmorphism-overuse",
      severity: "P1",
      category: "visual",
      name: `Abuso de glassmorphism (${blurMatches.length} usos)`,
      description:
        "Demasiadas capas con `backdrop-filter: blur` diluyen la jerarquía y delatan estética generada. Limita el blur a superficies funcionales clave (<= 2).",
      line: idx >= 0 ? findLineNumber(html, idx) : undefined
    });
  }

  // 4. Emojis used as UI icons inside buttons, headings, or badges
  const uiEmojiRegex =
    /<(h[1-6]|button|a|span|div)[^>]*>[^<]{0,24}[🚀✨⚡🔥💡🎯💎🌟🎉🏆🤖🧠📊📈💼🛡️][^<]{0,40}<\/\1>/gi;
  const emojiMatches = Array.from(bodyOnly.matchAll(uiEmojiRegex));
  if (emojiMatches.length >= 2) {
    const first = emojiMatches[0];
    push({
      id: "emoji-as-ui-icon",
      severity: "P0",
      category: "visual",
      name: `Emojis usados como iconos UI (${emojiMatches.length} ocurrencias)`,
      description:
        "Reemplaza emojis decorativos (🚀, ✨, ⚡, 🎯) por iconografía SVG limpia (Lucide / Solar / Iconify) o tipografía sin adornos.",
      line: first.index !== undefined ? findLineNumber(bodyOnly, first.index) : undefined,
      snippet: first[0].replace(/<[^>]+>/g, "").trim().slice(0, 60)
    });
  }

  // 5. Cliché floating eyebrow pill above H1 ("✨ Powered by AI", "Nuevo · ...", etc.)
  const eyebrowMatch = bodyOnly.match(
    /<(?:span|div|p)[^>]*rounded-full[^>]*>[^<]{0,10}(?:✨|🚀|⚡|Nuevo|New|Beta|AI[- ]?Powered|Impulsado por IA|Introducing)[^<]{0,50}<\/(?:span|div|p)>\s*(?:<[^>]+>\s*){0,2}<h1\b/i
  );
  if (eyebrowMatch && eyebrowMatch.index !== undefined) {
    push({
      id: "cliche-eyebrow-pill",
      severity: "P1",
      category: "layout",
      name: "Píldora cliché encima del H1",
      description:
        "Evita el patrón repetido de badge redondeado decorativo justo arriba del titular principal; deja que el titular o la pieza visual abran con fuerza propia.",
      line: findLineNumber(bodyOnly, eyebrowMatch.index),
      snippet: eyebrowMatch[0].replace(/<[^>]+>/g, " ").trim().slice(0, 70)
    });
  }

  // 6. Cliché AI marketing copy & fake placeholder names
  const clicheCopyPatterns: Array<{ regex: RegExp; label: string; severity: "P0" | "P1" }> = [
    { regex: /\blorem ipsum\b/i, label: "Lorem ipsum", severity: "P0" },
    {
      regex: /\b(?:acme corp|acme inc|john doe|jane doe|jane smith|sarah chen|alex rivera)\b/i,
      label: "Nombres falsos de relleno (Acme / John Doe / Sarah Chen)",
      severity: "P0"
    },
    {
      regex:
        /\b(?:eleva tu|potencia tu|revoluciona tu|sin esfuerzo|todo en uno|siguiente nivel|next-gen|unlock the power|supercharge your|seamlessly|game-changer|delve into)\b/i,
      label: "Copy genérico de IA",
      severity: "P1"
    }
  ];

  for (const pat of clicheCopyPatterns) {
    const m = visibleText.match(pat.regex);
    if (m) {
      const idx = html.search(pat.regex);
      push({
        id: `copy-${pat.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24)}`,
        severity: pat.severity,
        category: "copy",
        name: pat.label,
        description: `Se detectó "${m[0]}". Sustituye por copy concreto, llano y realista propio del dominio del usuario.`,
        line: idx >= 0 ? findLineNumber(html, idx) : undefined,
        snippet: m[0]
      });
    }
  }

  // 7. Side-stripe colored border cards (border-l-4 / border-left: 4px solid ...)
  const sideStripe = html.match(
    /(?:border-l-[24]|border-left\s*:\s*[3-6]px\s+solid\s+(?!transparent))/i
  );
  if (sideStripe && sideStripe.index !== undefined) {
    push({
      id: "side-stripe-border",
      severity: "P1",
      category: "visual",
      name: "Borde lateral de acento (side-stripe cliché)",
      description:
        "Evita franjas laterales gruesas de color en tarjetas/alertas; usa separación tonal, tipografía o un borde sutil uniforme.",
      line: findLineNumber(html, sideStripe.index),
      snippet: sideStripe[0]
    });
  }

  // 8. Platform-specific checks
  const isMobile = options.workflowId === "mobile-app" || options.viewport === "mobile";
  if (isMobile) {
    // Wide un-wrapped HTML tables inside mobile apps
    if (/<table\b/i.test(bodyOnly) && !/overflow-x-(?:auto|scroll)/i.test(html)) {
      const idx = html.search(/<table\b/i);
      push({
        id: "mobile-unwrapped-table",
        severity: "P0",
        category: "platform",
        name: "Tabla HTML sin adaptación móvil",
        description:
          "En App Mobile evita tablas anchas sin contenedor scrollable; usa listas apiladas o cards compactas ergonómicas para pulgar.",
        line: idx >= 0 ? findLineNumber(html, idx) : undefined
      });
    }
  }

  if (options.workflowId === "web-app") {
    // Huge marketing hero headline inside a dashboard/web-app
    const giantHero = html.match(/<h1[^>]*class="[^"]*\btext-(?:6xl|7xl|8xl|9xl)\b[^"]*"/i);
    if (giantHero && giantHero.index !== undefined) {
      push({
        id: "webapp-marketing-hero",
        severity: "P1",
        category: "platform",
        name: "Titular tamaño landing dentro de una Web App",
        description:
          "En Web App / SaaS el diseño sirve al producto: usa jerarquía operativa compacta en vez de titulares de landing (`text-6xl+`).",
        line: findLineNumber(html, giantHero.index),
        snippet: giantHero[0].slice(0, 70)
      });
    }
  }

  // 9. Humanizer Copy Audit (visible text only, excluding script/style/tags)
  const humanizerText = bodyOnly
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (humanizerText.length > 40) {
    const aiBuzzMatches = humanizerText.match(
      /\b(revoluciona(r|ndo)?|impulsad[oa] por ia|lleva tu .{1,32} al siguiente nivel|soluci[oó]n integral|potencia tu|eleva tu|todo en uno|delve|tapestry|game[- ]changer|cutting[- ]edge|next[- ]gen|supercharge|unleash|reimagine|seamless(?:ly)?|unlock the power|en el mundo actual)\b/gi
    );
    if (aiBuzzMatches && aiBuzzMatches.length > 0) {
      const unique = Array.from(new Set(aiBuzzMatches.map((m) => m.toLowerCase()))).slice(0, 4);
      push({
        id: "humanizer-ai-buzzwords",
        severity: aiBuzzMatches.length >= 3 ? "P0" : "P1",
        category: "copy",
        name: "Copy robótico de IA detectado (Humanizer)",
        description: `Reemplaza frases cliché de IA (${unique.join(", ")}) por lenguaje directo, concreto y específico del dominio.`,
        snippet: unique.join(" · ")
      });
    }

    const negParallel = humanizerText.match(
      /\b(no es solo [^.,;!?]{3,45},?\s*(es|sino)\b|it'?s not just [^.,;!?]{3,45},?\s*(it'?s|but)\b)/i
    );
    if (negParallel) {
      push({
        id: "humanizer-negative-parallelism",
        severity: "P1",
        category: "copy",
        name: "Paralelismo negativo formuláico (Humanizer)",
        description:
          "Evita estructuras mecánicas tipo 'No es solo X, es Y' / 'It's not just X, it's Y'; di directamente qué hace el producto.",
        snippet: negParallel[0].slice(0, 70)
      });
    }

    const emDashCount = (humanizerText.match(/—/g) || []).length;
    if (emDashCount >= 6) {
      push({
        id: "humanizer-emdash-overuse",
        severity: "P2",
        category: "copy",
        name: `Abuso de rayas largas '—' (${emDashCount} en el texto visible)`,
        description:
          "Reduce las rayas largas '—' en el copy de interfaz; usa puntos, comas o frases más cortas.",
        snippet: `${emDashCount}× "—"`
      });
    }
  }

  // 10. Multi-resolution / Mobile Responsive readiness check on desktop frames
  if (!isMobile && html.length > 400) {
    const hasMediaQuery = /@media\s*\([^)]*(?:max-width|min-width|max-height)/i.test(html);
    const hasTailwindResponsive = /\b(?:sm|md|lg|xl|2xl):[a-z0-9-]+/i.test(html);
    const hasWideMinWidth = /min-width\s*:\s*(?:4[2-9]\d|[5-9]\d{2}|\d{4})px/i.test(html);
    const absoluteCount = (html.match(/position\s*:\s*absolute/gi) || []).length;
    if (!hasMediaQuery && !hasTailwindResponsive && (hasWideMinWidth || absoluteCount >= 3)) {
      push({
        id: "missing-responsive-rules",
        severity: "P1",
        category: "layout",
        name: "Sin adaptación responsive para Mobile y distintas resoluciones",
        description:
          "El frame usa anchos mínimos rígidos o múltiples capas `position: absolute` sin `@media` ni clases responsive (`sm:/md:/lg:`). Añade reflow móvil (`<= 768px`) y escala fluida para 720p, 1080p, 2K y 4K."
      });
    }
  }

  // Compute score (/100)
  const p0Count = findings.filter((f) => f.severity === "P0").length;
  const p1Count = findings.filter((f) => f.severity === "P1").length;
  const p2Count = findings.filter((f) => f.severity === "P2").length;
  const score = Math.max(0, 100 - p0Count * 22 - p1Count * 9 - p2Count * 4);

  return {
    score,
    p0Count,
    p1Count,
    findings
  };
}
