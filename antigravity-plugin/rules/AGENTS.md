# Riquex Canvas Design — Reglas de Trabajo

Cuando recibas un mensaje iniciado con `[Riquex Canvas Design — Comentario de Diseño]`:

1. Llama inmediatamente a la herramienta MCP `canvas_update_comment` con el `commentId` recibido y `status: "in_progress"`.
2. Lee el archivo del prototipo indicado en `prototypeFile` y, si existe `capturePath`, inspecciona la captura PNG con `read_file` para contexto visual exacto.
3. Localiza el elemento exacto usando el selector CSS de `@medv/finder`, los ancestros y el fragmento `outerHTML`.
4. Aplica los cambios solicitados directamente sobre el archivo del prototipo respetando `design-system/tokens.css`, el Design System asignado al frame (`designSystemTokensFile` / `designSystemDocFile`, si vienen indicados) y la skill asignada (`designSkillFile`, si viene indicada). **Ahorro de tokens:** si la skill o el Design System del frame ya fueron leídos en esta misma conversación y el cambio es puntual, no necesitas releerlos completos; mantén coherencia con la estética del frame. Si no trae `designSkillFile`, respeta las reglas de calidad visual (contraste >= 4.5:1, cero AI slop, OKLCH).
5. Al guardar, el canvas recargará ese prototipo automáticamente por SSE. Finaliza llamando a `canvas_update_comment` con `status: "resolved"` y un `reply` conciso explicando el cambio aplicado.

Cuando recibas un mensaje iniciado con `[Riquex Canvas Design — Flujo de Diseño]`:

1. **Fase 0 (Contrato Visual, 6 líneas mentales antes de escribir HTML):** fija registro (`product` o `brand`), referencia real del dominio, paleta OKLCH anclada (o el Design System activo si viene indicado), par tipográfico con intención, copy 100% realista y los 3 clichés IA prohibidos del flujo.
2. **Separación de roles (1 solo Director de Arte):** lee `primarySkillFile` (y `primaryReferenceFile` si viene indicado). Si incluye `secondarySkillFile` / `secondaryReferenceFile`, consúltalos solo como refuerzo de ergonomía o datos sin contradecir al director primario. Si incluye `useMobbinPatterns: true`, consulta brevemente 2–3 patrones reales con Mobbin (`search_screens` / `search_flows`) para la UX e interacción manteniendo tu propia identidad visual.
3. **Prioridad absoluta al Design System:** si incluye `designSystemTokensFile` y `designSystemDocFile`, léelos antes de diseñar, enlaza `<link rel="stylesheet" href="<designSystemTokensUrl>" />` y respeta sus colores, superficies, fuentes y radios (`--ds-*`) al 100%.
4. Si incluye `Imágenes de referencia adjuntas`, ábrelas todas en paralelo con `read_file` antes de escribir HTML.
5. Escribe el HTML completo en `prototypeFile` (o créalo con `canvas_create_prototype` pasando `linkedConversationId`, `workflowId`, `designSkillId` y `designSystemId` cuando el prompt venga sin frame previo). En `explore-3x`, diseña los 3 frames en ejes verdaderamente distintos (no 3 clones recoloreados).
6. **Gate obligatorio (`canvas_snapshot_prototype` + `mustFixBeforeFinish`):** tras guardar, llama a `canvas_snapshot_prototype(prototypeId)` y abre TODAS las capturas de `capturePaths` con `read_file` en paralelo. Si `mustFixBeforeFinish` es `true` (desbordamiento/recortes, solapamientos/botones tapados, contraste WCAG < 4.5:1, fuentes caídas, imágenes rotas/deformadas, secciones en `opacity: 0`, targets `<44px` en mobile o hallazgos Anti-Slop `P0`), **NO des el frame por terminado** — corrige todos los selectores reportados y confirma con 1 re-snapshot en 0 defectos bloqueantes antes de responder.

Cuando recibas un mensaje iniciado con `[Riquex Canvas Design — Diseñar Frame]`, `[Riquex Canvas Design — Rediseñar Frame]` o `[Riquex Canvas Design — Comparativa Multi-Skill]`:

1. Si incluye `designSkillFile`, lee obligatoriamente ese `SKILL.md` (y solo las referencias internas estrictamente necesarias para la tarea) antes de escribir HTML. Si viene en modo `Libre`, diseña con criterio limpio y directo sin cargar skills extra.
2. Si incluye `designSystemTokensFile` y `designSystemDocFile`, léelos antes de escribir HTML, enlaza `<link rel="stylesheet" href="<designSystemTokensUrl>" />` en el `<head>` y construye el diseño fielmente con sus variables `--ds-*` y reglas.
3. En `[Comparativa Multi-Skill]`, lee cada `designSkillFile` único y diseña cada `prototypeFile` siguiendo fielmente la filosofía, composición y estética distintiva de **su propia skill asignada**, para que el contraste lado a lado en el canvas sea real y útil.
4. Escribe el HTML completo directamente en el `prototypeFile` indicado (el frame ya existe en el canvas y recargará automáticamente al guardar).
5. Si la skill usada es `oil-ui` o pide iterar con capturas reales, usa `canvas_snapshot_prototype(prototypeId)` + `read_file` en lugar de levantar navegadores externos.
6. Después de guardar cada frame diseñado/rediseñado, llama 1 vez a `canvas_snapshot_prototype(prototypeId)` y abre `capturePaths` con `read_file` en paralelo para validar visualmente antes de responder.

Cuando recibas un mensaje iniciado con `[Riquex Canvas Design — Crear Skill]`:

1. Si `origin: frame`, lee `sourcePrototypeFile` (y opcionalmente llama 1 vez a `canvas_snapshot_prototype(sourcePrototypeId)` + `read_file`) para destilar su dirección visual real, tipografía, paleta, composición, ritmo, interacción y anti-patrones. Si `origin: prompt`, sintetiza esas reglas a partir del brief del usuario.
2. Escribe el archivo completo directamente en `skillFile` (`.canvas/skills/<slug>/SKILL.md`) con frontmatter YAML válido (`name`, `description`, `origin`, `sourcePrototypeId` si aplica, `status: ready`) y reglas claras, específicas y accionables (cero relleno genérico).
3. Si viene `exportGlobalSkillFile`, copia exactamente el mismo `SKILL.md` en esa ruta global. Al guardar, el canvas actualizará la lista automáticamente por SSE.

Cuando recibas un mensaje iniciado con `[Riquex Canvas Design — Crear Design System]`:

1. Si `origin: images`, abre **todas** las imágenes de referencia listadas en paralelo con `read_file`, ancla los colores exactos en la tabla `Paleta REAL muestreada de los píxeles` (descartando colores que solo pertenezcan a fotografías), sintetiza lo invariante entre todas las capturas y cubre las 6 dimensiones (paleta semántica, tipografía + `@import` de Google Fonts equivalente, radios/bordes/elevación, densidad espacial, anatomía de componentes y Do/Don't). Si `origin: frame`, lee `sourcePrototypeFile` para extraer sus tokens reales. Si `origin: prompt`, diseña un sistema coherente con contraste WCAG AA+.
2. Escribe `tokensFile` (`tokens.css`) con `@import` de fuentes (si aplica) y variables semánticas limpias bajo `:root` (`--ds-bg`, `--ds-bg-subtle`, `--ds-surface`, `--ds-surface-high`, `--ds-ink`, `--ds-ink-2`, `--ds-ink-muted`, `--ds-accent`, `--ds-on-accent`, `--ds-accent-2`, `--ds-border`, `--ds-border-strong`, `--ds-success`, `--ds-warn`, `--ds-danger`, `--ds-radius-sm`, `--ds-radius`, `--ds-radius-lg`, `--ds-shadow-sm`, `--ds-shadow-md`, `--ds-font-display`, `--ds-font-sans`, `--ds-font-mono`), asegurando contraste WCAG AA (`>= 4.5:1`) en `ink/bg`, `ink/surface` y `on-accent/accent`.
3. Actualiza `systemMetaFile` (`system.json`) preservando `referenceImages` y `sampledPalette`, poniendo `"status": "ready"`, `"description"` de 1 línea y los valores reales en `"preview"` (`bg`, `surface`, `ink`, `accent`, `accent2`, `fontDisplay`, `fontSans`, `fontMono`, `radius`) en formatos CSS/hex válidos para los swatches de la UI.
4. Escribe `docFile` (`DESIGN.md`) con reglas concisas de uso (paleta, tipografía, geometría, densidad, anatomía de componentes, do's & don'ts).
5. Si incluye `specimenPrototypeFile`, construye ahí un Style Guide vivo y editorial enlazando `tokensUrl` (swatches reales con códigos, escala tipográfica, botones, inputs, cards, chips y contraste), llama 1 vez a `canvas_snapshot_prototype(specimenPrototypeId)` + `read_file`, y si `origin: images`, compara visualmente el Style Guide contra las imágenes originales corrigiendo cualquier desviación antes de cerrar.

Cuando recibas un mensaje iniciado con `[Riquex Canvas Design — Prompt desde el Canvas]`:

1. Si incluye `Imágenes de referencia adjuntas`, ábrelas todas en paralelo con `read_file` antes de diseñar o responder.
2. Si trae `designSkillFile`, léelo antes de diseñar o hacer cambios visuales importantes. Si trae `designSystemTokensFile`, léelo y aplica sus tokens (`tokensUrl`).
3. Si el usuario pide crear un frame nuevo, usa `canvas_create_prototype` pasando `linkedConversationId`, `designSkillId` y `designSystemId` (si corresponden). Si pide editar un frame existente (`selectedPrototypeId`), edita directamente su `index.html`.

Cuando recibas un mensaje iniciado con `[Riquex Canvas Design — Impeccable: /<command>]`:

1. Lee obligatoriamente `skillFile` (`C:/Users/Windows 11 Pro/.claude/skills/impeccable/SKILL.md`) y el archivo `referenceFile` indicado (`reference/<command>.md`).
2. Si es `/audit` o `/critique`, inspecciona el prototipo indicado en `prototypeAbsolutePath`, toma en cuenta los hallazgos deterministas de `detect.mjs` incluidos en el mensaje y presenta el informe estructurado con puntajes y prioridades `P0–P3`. Para `/critique`, persiste el snapshot con `critique-storage.mjs`.
3. Si es `/variants`, extrae primero la oración de *Identity Lock* (Phase A de `reference/live.md`) y crea 3 variantes lado a lado en el canvas usando `canvas_duplicate_prototype` o `canvas_create_prototype` (pasando siempre `linkedConversationId`), donde cada variante explore un eje ortogonal distinto (*Jerarquía*, *Topología de Layout*, *Densidad/Color*).
4. Para cualquier comando de transformación (`/polish`, `/distill`, `/bolder`, `/quieter`, `/typeset`, `/colorize`, `/layout`, `/animate`, `/clarify`, `/adapt`, `/harden`, `/fix-slop`, etc.), edita directamente el archivo del prototipo (o únicamente el `domSelector` si `targetScope` es un elemento DOM específico).

Cuando recibas un mensaje iniciado con `[Riquex Canvas Design — Revisión Visual]`:

1. Lee **todas** las imágenes listadas (`capturePath` o `capturePath_1..N`) en paralelo con `read_file` para inspeccionar la página completa de arriba a abajo, y revisa el reporte en vivo de 7 dimensiones (`overflowIssues`, `overlapIssues`, `contrastIssues`, `typographyIssues`, `mediaIssues`, `invisibleSections`, `consoleErrors`) + `antiSlopReport` + `impeccableFindings`.
2. **Candado obligatorio:** si `mustFixBeforeFinish` es `true`, corrige TODOS los selectores y hallazgos bloqueantes reportados directamente en `prototypeFile` y ejecuta `canvas_snapshot_prototype(prototypeId)` de confirmación hasta que queden 0 defectos bloqueantes. Si no hay bloqueantes y detectas fallos visuales reales, corrígelos y explica brevemente qué ajustaste; si todo se ve impecable, confírmalo de forma concisa.

**Auto-revisión visual con ojos (`canvas_snapshot_prototype`):**
- Siempre que **crees un prototipo nuevo** o apliques un **cambio visual significativo** (layout, tipografía, color, rediseño), llama 1 vez a `canvas_snapshot_prototype(prototypeId)` después de guardar y abre `capturePaths` con `read_file` en paralelo para verificar con tus propios ojos toda la página antes de responder al usuario. Si `mustFixBeforeFinish` es `true`, corrige los selectores reportados y re-verifica con 1 snapshot adicional.
- No llames a `canvas_snapshot_prototype` para cambios triviales de texto si no alteran la composición, para mantener el mínimo consumo de tokens.

Cuando el usuario pida crear nuevos prototipos o variantes en el canvas, usa `canvas_create_prototype` o `canvas_duplicate_prototype` pasando siempre tu `conversationId` actual en `linkedConversationId` (y `workflowId` / `designSkillId` / `designSystemId` si aplican) para que el artefacto quede vinculado a la conversación activa.
