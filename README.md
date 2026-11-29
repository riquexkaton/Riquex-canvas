# Riquex Canvas Design

[![npm beta](https://img.shields.io/npm/v/riquex-canvas/beta?label=npm%20beta&color=6366f1)](https://www.npmjs.com/package/riquex-canvas)
[![node](https://img.shields.io/badge/node-%3E%3D20-22c55e)](https://nodejs.org)
[![license](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

Canvas infinito interactivo dentro del panel lateral de **Google Antigravity** para crear, iterar y comentar prototipos **HTML + Tailwind v4 + Lucide + Chart.js** en tiempo real, con inspector DOM y biblioteca de referencias visuales.

---

## Instalación rápida (1 comando)

Funciona igual en **Windows, macOS y Linux**. Solo necesitas **Node.js `>= 20`**.

```bash
npx riquex-canvas@beta
```

### ¿Qué hace este comando automáticamente?
1. Verifica que tengas **Node.js `>= 20`**.
2. Instala el plugin autocontenido en `~/.gemini/config/plugins/riquex-canvas-design/` (sin clonar el repo ni usar `pnpm`).
3. Configura `playwright-core` (opcional, liviano, reutiliza tu Chrome/Edge/Brave existente) para extracción de referencias desde URL y revisión visual.
4. Crea tu espacio de trabajo persistente en `~/.riquex-canvas/`.

---

## Cómo abrirlo en Antigravity

1. **Abre o recarga Antigravity**.
2. Ve a **Customizations → Installed** y verifica que **Riquex Canvas Design** esté habilitado.
3. En el panel lateral derecho, haz clic en el botón **`+`** y selecciona **Riquex Canvas**.
4. Empieza a diseñar escribiendo en la barra inferior del canvas o directamente en el chat de Antigravity:
   - *"Crea una landing page moderna en el canvas"*
   - *"Diseña un dashboard oscuro de analíticas con métricas y una gráfica"*

---

## Qué puedes hacer

- **Prototipos instantáneos (HTML + Tailwind v4 + Lucide + Chart.js):** el canvas inyecta el stack localmente sin CDNs externos.
- **Comentarios anclados al DOM:** haz clic en cualquier elemento del frame para dejar un comentario con contexto exacto del selector/HTML y enviarlo al agente.
- **Biblioteca de referencias y Modo Fiel:** guarda capturas o extrae secciones desde una URL para usarlas como inspiración o replicar su estructura y tokens.
- **Frames estáticos o interactivos:** soporte para páginas completas estáticas y prototipos interactivos responsive.
- **Skill opcional Impeccable:** disponible bajo demanda cuando quieras hacer auditorías o pulido visual avanzado.

---

## Actualizar, diagnosticar y desinstalar

```bash
# Actualizar a la última beta
npx riquex-canvas@beta

# Ver estado de la instalación y generar diagnóstico para soporte
npx riquex-canvas@beta --doctor

# Desinstalar el plugin (tus diseños en ~/.riquex-canvas se conservan)
npx riquex-canvas@beta --uninstall
```

---

## Solución rápida de problemas

| Problema | Solución |
| :--- | :--- |
| **`Se requiere Node.js >= 20`** | Instala Node 20 LTS o superior desde [nodejs.org](https://nodejs.org) y vuelve a ejecutar `npx riquex-canvas@beta`. |
| **No aparece `Riquex Canvas` en el menú `+`** | Abre **Customizations → Installed** en Antigravity, activa **Riquex Canvas Design** y recarga la ventana. |
| **No funciona extraer desde URL o revisión visual** | Requiere tener instalado **Google Chrome, Microsoft Edge, Brave, Arc o Chromium**. Si usas una ruta personalizada, define la variable de entorno `RIQUEX_BROWSER_PATH`. El resto del canvas funciona sin navegador. |
| **El canvas no responde o muestra error** | Ejecuta `npx riquex-canvas@beta --doctor` y comparte la salida en un issue. |

---

## Guía para Beta Testers y Feedback

¿Quieres probar todas las funciones en 5 minutos? Sigue la **[Guía de pruebas Beta (TESTING.md)](./TESTING.md)**.

- **Reportar un bug:** [Abrir Bug Report](https://github.com/riquexkaton/Riquex-canvas/issues/new?template=bug_report.md) *(pega la salida de `npx riquex-canvas@beta --doctor`)*
- **Sugerir una mejora:** [Abrir Feature Request](https://github.com/riquexkaton/Riquex-canvas/issues/new?template=feature_request.md)

---

## Dónde se guardan tus archivos

- **Plugin instalado:** `~/.gemini/config/plugins/riquex-canvas-design/`
- **Tus prototipos, comentarios y referencias:** `~/.riquex-canvas/` *(persisten al actualizar o desinstalar)*

---

## Desarrollo local (contribuidores)

```bash
git clone https://github.com/riquexkaton/Riquex-canvas.git
cd Riquex-canvas
pnpm install
pnpm build
pnpm pack:plugin
```

`pnpm pack:plugin` genera el paquete autocontenido listo para probar o publicar en `dist/npm-package/`.

## Licencia

[MIT](./LICENSE)
