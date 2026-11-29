# Riquex Canvas Design (Beta)

Canvas infinito interactivo dentro del panel lateral de **Google Antigravity** para crear, iterar y comentar prototipos **HTML + Tailwind v4 + Lucide + Chart.js** en tiempo real.

## Instalación rápida (1 comando)

Funciona igual en **Windows, macOS y Linux** (requiere **Node.js `>= 20`**):

```bash
npx riquex-canvas@latest
```

### Otros comandos útiles

```bash
# Verificar estado de la instalación y generar diagnóstico para reportar bugs
npx riquex-canvas@latest --doctor

# Desinstalar el plugin (conserva tus diseños en ~/.riquex-canvas)
npx riquex-canvas@latest --uninstall
```

## Primeros pasos en Antigravity

1. Abre (o recarga) **Antigravity**.
2. Ve a **Customizations → Installed** y confirma que **Riquex Canvas Design** esté activo.
3. En el panel lateral derecho, haz clic en **`+`** → **Riquex Canvas**.
4. Prueba pedirle a Antigravity:
   - *"Crea una landing page moderna en el canvas"*
   - *"Diseña un dashboard oscuro con métricas y una gráfica"*
5. Haz clic en cualquier elemento del frame para dejar un **comentario anclado al DOM** y enviarlo al agente.

## Requisitos opcionales

- **Chrome, Edge, Brave o Chromium**: se usa automáticamente (vía `playwright-core`) si utilizas la **extracción de referencias desde URL** o la **revisión visual**. Si no tienes ninguno instalado, el canvas principal sigue funcionando normalmente.

## ¿Encontraste un problema en la beta?

1. Ejecuta `npx riquex-canvas@latest --doctor` en tu terminal.
2. Abre un [Issue en GitHub](https://github.com/riquexkaton/Riquex-canvas/issues/new?template=bug_report.md) pegando la salida del comando.

## Desarrollo local (monorepo)

```bash
pnpm install
pnpm build
pnpm pack:plugin
```

Esto genera el plugin autocontenido y el paquete listo para publicar en `dist/npm-package/`.

## Licencia

[MIT](./LICENSE)
