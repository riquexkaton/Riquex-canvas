# Guía de Pruebas Beta (5 minutos)

Gracias por probar **Riquex Canvas Design**. Esta guía rápida te ayuda a validar el flujo principal y detectar cualquier problema en tu sistema operativo.

## 1. Instalación

```bash
npx riquex-canvas@beta
```

Verifica que el instalador termine sin errores. Luego abre (o recarga) **Antigravity** y abre **Riquex Canvas** desde el botón **`+`** del panel lateral derecho.

## 2. Escenarios recomendados para probar

1. **Crear frame desde el chat de Antigravity**
   - Pide en el chat: *"Crea una landing page moderna para una app de finanzas en el canvas"*.
   - **Esperado:** aparece el frame en el canvas automáticamente con estilos Tailwind v4 e íconos Lucide.
2. **Crear frame desde la barra inferior del canvas**
   - Escribe un prompt directo en la barra inferior del canvas y envíalo.
   - **Esperado:** aparece el loader animado y al terminar el agente se reemplaza por el diseño final.
3. **Comentario anclado a un elemento DOM**
   - Haz clic en un botón, título o tarjeta dentro de un frame, escribe un cambio (p. ej. *"Cambia el color del botón a esmeralda y hazlo más grande"*) y envíalo.
   - **Esperado:** el agente edita el archivo, el frame se recarga en vivo y el comentario se resuelve automáticamente.
4. **Biblioteca de referencias (imagen o URL)**
   - Abre el panel de referencias, sube una captura o pega una URL para extraer secciones, fíjala y genera un nuevo frame.
   - **Esperado:** el frame respeta composición, paleta y proporciones de la referencia.
5. **Persistencia al reiniciar**
   - Cierra y vuelve a abrir el panel de **Riquex Canvas** (o reinicia Antigravity).
   - **Esperado:** tus frames y referencias siguen intactos (guardados en `~/.riquex-canvas/`).

## 3. Cómo reportar un fallo o sugerencia

Si algo no funcionó como esperabas, corre:

```bash
npx riquex-canvas@beta --doctor
```

Y abre un issue en [GitHub Issues](https://github.com/riquexkaton/Riquex-canvas/issues/new?template=bug_report.md) pegando esa salida junto a una breve descripción (o captura).
