import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  ConcreteWorkflowId,
  DesignSkillRef,
  DesignWorkflowDescriptor,
  DesignWorkflowId,
  ViewportPreset,
  WorkflowClassification,
  WorkflowsConfig,
  WorkflowsConfigSchema,
  WorkflowsResponse
} from "@riquex/shared";
import { CanvasStore } from "./store.js";
import { DesignSkillRegistry } from "./skills.js";

interface WorkflowBlueprint {
  id: ConcreteWorkflowId;
  name: string;
  shortLabel: string;
  description: string;
  recipeSummary: string;
  recommendedViewport: "desktop" | "tablet" | "mobile";
  register: "product" | "brand";
  primarySkillId: string;
  primaryFallbacks: string[];
  primaryReferenceRelPath?: string;
  secondarySkillId?: string;
  secondaryReferenceRelPath?: string;
  qaSkillId?: string;
  qaReferenceRelPath?: string;
  supportsMobbin: boolean;
  frameCount: number;
  platformRules: string[];
  forbiddenCliches: string[];
}

const WORKFLOW_BLUEPRINTS: WorkflowBlueprint[] = [
  {
    id: "web-app",
    name: "Web App / SaaS",
    shortLabel: "Web App",
    description: "Dashboards, paneles admin, CRMs y herramientas operativas de alta claridad.",
    recipeSummary: "Impeccable (Product) · UX Pro Max · Gate Anti-Slop + WCAG",
    recommendedViewport: "desktop",
    register: "product",
    primarySkillId: "impeccable",
    primaryFallbacks: ["ui-ux-pro-max", "frontend-design"],
    primaryReferenceRelPath: "reference/product.md",
    secondarySkillId: "ui-ux-pro-max",
    qaSkillId: "web-design-guidelines",
    qaReferenceRelPath: "references/command.md",
    supportsMobbin: true,
    frameCount: 1,
    platformRules: [
      "Modo PRODUCTO: el diseño sirve al usuario operativo. Cero heroes gigantes de marketing ni relleno decorativo.",
      "Prioriza densidad cómoda, navegación clara (sidebar/topbar), filtros útiles, tablas o listas escaneables y estados reales (activo, pendiente, vacío).",
      "Incluye interactividad funcional real en el prototipo (tabs, filtros, drawer/modal o selección de filas) y datos coherentes con el dominio.",
      "Respeta accesibilidad real: contraste >= 4.5:1, foco visible en controles y etiquetas claras en inputs."
    ],
    forbiddenCliches: [
      "Hero gigante estilo landing dentro de un panel operativo",
      "Tarjetas KPI infladas con emojis (🚀/✨) y porcentajes falsos sin contexto",
      "Paleta morado/índigo neón sobre negro genérico"
    ]
  },
  {
    id: "mobile-app",
    name: "App Mobile",
    shortLabel: "Mobile App",
    description: "Apps iOS/Android/PWA pensadas para pulgar, navegación táctil y ergonomía real.",
    recipeSummary: "UI/UX Pro Max · Frontend Design · Gate Mobile (44px) + Anti-Slop",
    recommendedViewport: "mobile",
    register: "product",
    primarySkillId: "ui-ux-pro-max",
    primaryFallbacks: ["impeccable", "frontend-design"],
    secondarySkillId: "frontend-design",
    supportsMobbin: true,
    frameCount: 1,
    platformRules: [
      "Diseño nativo móvil (390px): todos los botones y controles interactivos DEBEN medir al menos 44×44px con separación cómoda.",
      "Usa ergonomía de pulgar: navegación inferior (bottom tab bar) o acciones principales accesibles abajo, safe areas y encabezados compactos.",
      "PROHIBIDO usar tablas anchas horizontales, interacciones que dependan solo de hover o tipografía cuerpo menor a 13px.",
      "Cero desbordamiento horizontal: cada card, chip y lista debe encajar limpiamente dentro de 390px."
    ],
    forbiddenCliches: [
      "Web de escritorio encogida a 390px con hamburguesa genérica y tablas cortadas",
      "Botones diminutos (<44px) o texto microscópico (<12px)",
      "Emojis usados como iconos de la barra de navegación"
    ]
  },
  {
    id: "landing",
    name: "Landing Comercial",
    shortLabel: "Landing",
    description: "Sitios de empresa, producto, SaaS marketing o negocio local con voz llana y real.",
    recipeSummary: "Taste Skill 2.5 · Paleta OKLCH · Gate Anti-Slop + Snapshot",
    recommendedViewport: "desktop",
    register: "brand",
    primarySkillId: "taste-skill",
    primaryFallbacks: ["frontend-design", "impeccable"],
    secondarySkillId: "impeccable",
    secondaryReferenceRelPath: "reference/brand.md",
    supportsMobbin: false,
    frameCount: 1,
    platformRules: [
      "Di claramente qué se ofrece en el primer pantallazo con voz humana directa (cero buzzwords de IA).",
      "Muestra el producto real o fotografía creíble con aspect ratio correcto (`object-fit: cover`); evita ilustraciones SVG improvisadas.",
      "Una idea clara por sección con ritmo variado: evita encadenar bloques idénticos de 3 tarjetas repetitivas.",
      "Usa márgenes simétricos, contraste WCAG AA+ y tipografía con intención (evita caer en Inter + morado por defecto)."
    ],
    forbiddenCliches: [
      "Eyebrow pill decorativa con emoji encima del H1 ('✨ Impulsado por IA')",
      "Titular con `background-clip: text` en gradiente arcoíris/morado",
      "Copy genérico tipo 'Eleva tu negocio', 'Todo en uno', 'Acme Corp' o 'John Doe'"
    ]
  },
  {
    id: "editorial",
    name: "Editorial / Awwwards",
    shortLabel: "Awwwards",
    description: "Landings cinemáticas, portfolios, lanzamientos de marca y sitios de alto impacto visual.",
    recipeSummary: "Awwwards Quality · Frontend Design · Gate Anti-Slop + Snapshot por bandas",
    recommendedViewport: "desktop",
    register: "brand",
    primarySkillId: "build-awwwards-quality-sites",
    primaryFallbacks: ["frontend-design", "taste-skill"],
    secondarySkillId: "frontend-design",
    supportsMobbin: false,
    frameCount: 1,
    platformRules: [
      "Modo BRAND / EDITORIAL: define una tesis visual memorable donde tipografía display, imagen focal y ritmo cuenten una misma historia.",
      "Varía la composición entre secciones (editorial asimétrica, manifiesto tipográfico, galería full-bleed, índice interactivo); cero grids repetitivos de 3 cards.",
      "Si incluyes motion (GSAP / transiciones CSS), garantiza que NINGUNA sección visible quede atrapada en `opacity: 0` en el render inicial.",
      "Assets honestos: usa fotografía real o genera 1–2 imágenes editoriales a medida si el brief lo amerita; nunca dibujes ilustraciones complejas en SVG a mano ni uses iniciales falsas como avatares."
    ],
    forbiddenCliches: [
      "Hero SaaS genérico de 2 columnas con pill badge + 2 botones + 3 estadísticas",
      "Secciones invisibles atrapadas en `opacity: 0` por animaciones de scroll",
      "Glassmorphism excesivo, glow neón morado o copy corporativo vacío"
    ]
  },
  {
    id: "explore-3x",
    name: "Explorar ×3 Direcciones",
    shortLabel: "Explorar ×3",
    description: "Genera 3 propuestas radicalmente distintas lado a lado en el canvas para elegir dirección.",
    recipeSummary: "Oil UI (Divergencia) · 3 Ejes Ortogonales · Comparativa en Canvas",
    recommendedViewport: "desktop",
    register: "brand",
    primarySkillId: "oil-ui",
    primaryFallbacks: ["impeccable", "frontend-design"],
    supportsMobbin: false,
    frameCount: 3,
    platformRules: [
      "Genera 3 propuestas verdaderamente distintas (NO el mismo layout recoloreado): Dirección 1 (Editorial/Tipográfica), Dirección 2 (Funcional/Estructural), Dirección 3 (Atmosférica/Contrastada).",
      "Cada propuesta debe tener una 'Estrella Polar' clara y aplicar sustracción visual (quitar todo elemento que no aporte).",
      "Mantén el mismo contenido y propósito del usuario en las 3 para que la comparación lado a lado sea justa y accionable."
    ],
    forbiddenCliches: [
      "3 clones con el mismo layout cambiando únicamente el color del botón",
      "Sobrecargar las 3 opciones con decoraciones y tarjetas genéricas"
    ]
  }
];

export interface ResolvedWorkflowPlan {
  requestedWorkflowId: DesignWorkflowId;
  workflowId: ConcreteWorkflowId;
  workflowName: string;
  shortLabel: string;
  classification: WorkflowClassification | null;
  register: "product" | "brand";
  recommendedViewport: "desktop" | "tablet" | "mobile";
  frameCount: number;
  primarySkill: DesignSkillRef | null;
  primaryReferenceFile: string | null;
  secondarySkill: DesignSkillRef | null;
  secondaryReferenceFile: string | null;
  qaSkill: DesignSkillRef | null;
  qaReferenceFile: string | null;
  copySkill: DesignSkillRef | null;
  useMobbinPatterns: boolean;
  platformRules: string[];
  forbiddenCliches: string[];
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, "/");
}

function resolveOptionalRefFile(
  skill: DesignSkillRef | null,
  relPath?: string
): string | null {
  if (!skill || !relPath) return null;
  const full = path.join(skill.skillDir, relPath);
  return fs.existsSync(full) ? normalizePosix(full) : null;
}

/**
 * Fast, deterministic bilingual (ES/EN) intent classifier for Auto workflow routing.
 */
export function classifyPromptToWorkflow(
  prompt: string,
  viewport?: ViewportPreset
): WorkflowClassification {
  const raw = prompt.trim();
  const text = raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  // 1. Explicit exploration / multi-direction intent
  if (
    /\b(3 direcciones|3 propuestas|3 opciones|tres direcciones|tres propuestas|explorar direcciones|varias direcciones|comparar estilos|explore 3|three directions)\b/.test(
      text
    )
  ) {
    return {
      workflowId: "explore-3x",
      workflowName: "Explorar ×3 Direcciones",
      shortLabel: "Explorar ×3",
      confidence: "high",
      reason: "Detectada solicitud de exploración multi-dirección (×3 propuestas).",
      recommendedViewport: viewport === "mobile" ? "mobile" : "desktop"
    };
  }

  // 2. Editorial / Awwwards / cinematic / portfolio signals (takes precedence over plain "landing")
  const editorialScore = [
    /\b(awwwards|award|fwa|site of the day|cinematica|cinematico|cinematic|editorial|brutalist|brutalista|avant[- ]garde|high[- ]concept|storytelling|gsap|scroll[- ]?driven|lenis|three\.?js|shader|webgl)\b/.test(
      text
    )
      ? 3
      : 0,
    /\b(portafolio|portfolio|estudio creativo|creative studio|agencia creativa|arquitectura|galeria|gallery|museo|luxury|lujo|moda|fashion|lookbook|manifiesto|exposicion)\b/.test(
      text
    )
      ? 2
      : 0,
    /\b(impacto visual|ultra premium|interactiva|animaciones avanzadas|hero cinematografico)\b/.test(
      text
    )
      ? 2
      : 0
  ].reduce((a, b) => a + b, 0);

  if (editorialScore >= 2) {
    return {
      workflowId: "editorial",
      workflowName: "Editorial / Awwwards",
      shortLabel: "Awwwards",
      confidence: editorialScore >= 3 ? "high" : "medium",
      reason: "Detectada intención editorial, cinemática o nivel Awwwards.",
      recommendedViewport: "desktop"
    };
  }

  // 3. Mobile App signals
  const mobileScore = [
    /\b(app movil|app mobile|mobile app|aplicacion movil|ios|android|iphone|flutter|react native|pwa movil|pantalla movil|bottom bar|tab bar)\b/.test(
      text
    )
      ? 3
      : 0,
    viewport === "mobile" ? 2 : 0,
    /\b(billetera|wallet|delivery|pedidos movil|fitness app|tracker movil|onboarding movil)\b/.test(
      text
    )
      ? 2
      : 0
  ].reduce((a, b) => a + b, 0);

  // 4. Web App / SaaS / Dashboard signals
  const webAppScore = [
    /\b(dashboard|web app|webapp|saas|crm|erp|admin|panel de control|backoffice|console|consola|workspace|plataforma interna|sistema de gestion|gestionar|inventario|facturacion|billing|analytics|metricas|kpi|kanban|tickets|inbox|settings|configuracion|autorizador)\b/.test(
      text
    )
      ? 3
      : 0,
    /\b(tabla|table|filtros|crud|formulario complejo|sidebar|reportes|usuarios|roles|permisos|monitoreo|olt|isp|pos|punto de venta)\b/.test(
      text
    )
      ? 2
      : 0
  ].reduce((a, b) => a + b, 0);

  // 5. Commercial Landing / Website signals
  const landingScore = [
    /\b(landing|landing page|pagina web|sitio web|website|homepage|home page|waitlist|lista de espera|pricing|precios|lanzamiento|producto|startup|empresa|negocio|tienda|ecommerce|cafeteria|restaurante|hotel|clinica|agencia)\b/.test(
      text
    )
      ? 2
      : 0
  ].reduce((a, b) => a + b, 0);

  if (mobileScore >= 3 && mobileScore >= webAppScore) {
    return {
      workflowId: "mobile-app",
      workflowName: "App Mobile",
      shortLabel: "Mobile App",
      confidence: "high",
      reason: "Detectada solicitud de aplicación móvil.",
      recommendedViewport: "mobile"
    };
  }

  if (webAppScore >= 2 && webAppScore >= landingScore) {
    return {
      workflowId: "web-app",
      workflowName: "Web App / SaaS",
      shortLabel: "Web App",
      confidence: webAppScore >= 3 ? "high" : "medium",
      reason: "Detectada herramienta operativa, dashboard o Web App SaaS.",
      recommendedViewport: "desktop"
    };
  }

  if (mobileScore >= 2 && landingScore === 0) {
    return {
      workflowId: "mobile-app",
      workflowName: "App Mobile",
      shortLabel: "Mobile App",
      confidence: "medium",
      reason: "Detectado viewport móvil para interfaz de app.",
      recommendedViewport: "mobile"
    };
  }

  if (landingScore >= 2) {
    return {
      workflowId: "landing",
      workflowName: "Landing Comercial",
      shortLabel: "Landing",
      confidence: "high",
      reason: "Detectada landing comercial o sitio de producto/empresa.",
      recommendedViewport: "desktop"
    };
  }

  // Fallback by viewport or general commercial landing
  if (viewport === "mobile") {
    return {
      workflowId: "mobile-app",
      workflowName: "App Mobile",
      shortLabel: "Mobile App",
      confidence: "low",
      reason: "Viewport móvil activo.",
      recommendedViewport: "mobile"
    };
  }

  return {
    workflowId: "landing",
    workflowName: "Landing Comercial",
    shortLabel: "Landing",
    confidence: "low",
    reason: "Flujo equilibrado por defecto para diseño web.",
    recommendedViewport: "desktop"
  };
}

export class DesignWorkflowRegistry {
  private store: CanvasStore;
  private skills: DesignSkillRegistry;
  readonly configFile: string;

  constructor(store: CanvasStore, skills: DesignSkillRegistry) {
    this.store = store;
    this.skills = skills;
    this.configFile = path.join(store.canvasDir, "workflows-config.json");
  }

  async readConfig(): Promise<WorkflowsConfig> {
    try {
      const raw = await fsp.readFile(this.configFile, "utf-8");
      const parsed = WorkflowsConfigSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
    } catch {
      // default config
    }
    return {
      defaultWorkflowId: "auto",
      useMobbinPatterns: false
    };
  }

  async updateConfig(patch: Partial<WorkflowsConfig>): Promise<WorkflowsConfig> {
    const current = await this.readConfig();
    const next: WorkflowsConfig = {
      defaultWorkflowId: patch.defaultWorkflowId ?? current.defaultWorkflowId,
      useMobbinPatterns:
        patch.useMobbinPatterns !== undefined
          ? patch.useMobbinPatterns
          : current.useMobbinPatterns
    };
    await fsp.mkdir(this.store.canvasDir, { recursive: true });
    await fsp.writeFile(this.configFile, JSON.stringify(next, null, 2) + "\n", "utf-8");
    return next;
  }

  async listWorkflows(): Promise<WorkflowsResponse> {
    const [config, skillsState] = await Promise.all([
      this.readConfig(),
      this.skills.listSkills()
    ]);
    const installedMap = new Map(skillsState.skills.map((s) => [s.id, s]));

    const autoDescriptor: DesignWorkflowDescriptor = {
      id: "auto",
      name: "Auto (Detectar flujo)",
      shortLabel: "Auto",
      description:
        "Analiza tu prompt y viewport para activar automáticamente el flujo y las skills ideales.",
      recipeSummary: "Clasificador inteligente · 1 Director de Arte · Gate Anti-Slop",
      recommendedViewport: null,
      primarySkillId: null,
      primarySkillName: null,
      primarySkillInstalled: true,
      primaryReferenceRelPath: null,
      secondarySkillId: null,
      secondarySkillName: null,
      secondarySkillInstalled: true,
      supportsMobbin: true,
      frameCount: 1,
      missingSkillIds: []
    };

    const concreteDescriptors: DesignWorkflowDescriptor[] = WORKFLOW_BLUEPRINTS.map((bp) => {
      const primary = installedMap.get(bp.primarySkillId) ?? null;
      const secondary = bp.secondarySkillId ? installedMap.get(bp.secondarySkillId) ?? null : null;
      const missing: string[] = [];
      if (!primary) missing.push(bp.primarySkillId);
      if (bp.secondarySkillId && !secondary) missing.push(bp.secondarySkillId);

      return {
        id: bp.id,
        name: bp.name,
        shortLabel: bp.shortLabel,
        description: bp.description,
        recipeSummary: bp.recipeSummary,
        recommendedViewport: bp.recommendedViewport,
        primarySkillId: bp.primarySkillId,
        primarySkillName: primary?.name ?? bp.primarySkillId,
        primarySkillInstalled: Boolean(primary),
        primaryReferenceRelPath: bp.primaryReferenceRelPath ?? null,
        secondarySkillId: bp.secondarySkillId ?? null,
        secondarySkillName: secondary?.name ?? bp.secondarySkillId ?? null,
        secondarySkillInstalled: bp.secondarySkillId ? Boolean(secondary) : true,
        supportsMobbin: bp.supportsMobbin,
        frameCount: bp.frameCount,
        missingSkillIds: missing
      };
    });

    return {
      workflows: [autoDescriptor, ...concreteDescriptors],
      defaultWorkflowId: config.defaultWorkflowId,
      useMobbinPatterns: config.useMobbinPatterns
    };
  }

  async resolveWorkflowPlan(params: {
    workflowId: DesignWorkflowId;
    prompt: string;
    viewport?: ViewportPreset;
    useMobbinPatterns?: boolean;
  }): Promise<ResolvedWorkflowPlan> {
    const config = await this.readConfig();
    const classification =
      params.workflowId === "auto"
        ? classifyPromptToWorkflow(params.prompt, params.viewport)
        : null;
    const concreteId: ConcreteWorkflowId =
      params.workflowId === "auto"
        ? classification!.workflowId
        : params.workflowId;

    const bp =
      WORKFLOW_BLUEPRINTS.find((w) => w.id === concreteId) ?? WORKFLOW_BLUEPRINTS[2];

    // Resolve primary skill with graceful fallback if not installed
    let primarySkill = await this.skills.resolveSkillRef(bp.primarySkillId);
    let primaryReferenceFile = resolveOptionalRefFile(primarySkill, bp.primaryReferenceRelPath);
    if (!primarySkill) {
      for (const fb of bp.primaryFallbacks) {
        const candidate = await this.skills.resolveSkillRef(fb);
        if (candidate) {
          primarySkill = candidate;
          primaryReferenceFile = null;
          break;
        }
      }
    }

    const secondarySkill =
      bp.secondarySkillId && bp.secondarySkillId !== primarySkill?.id
        ? await this.skills.resolveSkillRef(bp.secondarySkillId)
        : null;
    const secondaryReferenceFile = resolveOptionalRefFile(
      secondarySkill,
      bp.secondaryReferenceRelPath
    );

    const qaSkill = bp.qaSkillId ? await this.skills.resolveSkillRef(bp.qaSkillId) : null;
    const qaReferenceFile = resolveOptionalRefFile(qaSkill, bp.qaReferenceRelPath);
    const copySkill = await this.skills.resolveSkillRef("humanizer");

    const useMobbin =
      bp.supportsMobbin &&
      (params.useMobbinPatterns !== undefined
        ? params.useMobbinPatterns
        : config.useMobbinPatterns);

    return {
      requestedWorkflowId: params.workflowId,
      workflowId: bp.id,
      workflowName: bp.name,
      shortLabel: bp.shortLabel,
      classification,
      register: bp.register,
      recommendedViewport: bp.recommendedViewport,
      frameCount: bp.frameCount,
      primarySkill,
      primaryReferenceFile,
      secondarySkill,
      secondaryReferenceFile,
      qaSkill,
      qaReferenceFile,
      copySkill,
      useMobbinPatterns: useMobbin,
      platformRules: bp.platformRules,
      forbiddenCliches: bp.forbiddenCliches
    };
  }
}
