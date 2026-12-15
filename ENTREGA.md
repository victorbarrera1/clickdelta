# Entrega de ClickDelta 0.1.0

Fecha: 15 de diciembre de 2026. Autor: victorbarrera1. Licencia propuesta: MIT.

## Estado

Versión 0.1.0 lista para publicar, **sin publicar**. El repositorio es solo local: ramas `main`, `develop` y `release/0.1.0`, y la etiqueta local `v0.1.0`. No se creó el repositorio en GitHub ni se subió nada a npm.

ClickDelta repite un clic en dos versiones locales de una web y reprueba la versión nueva si manda más solicitudes de escritura de las permitidas. Incluye CLI, servidor MCP con la herramienta `compare_flow`, una web de demostración y pruebas.

## Comandos

```sh
npm ci
npm run build
npm test
npm run demo                     # con Chromium; sin navegador: npm run demo -- --engine jsdom
npm run test:mcp                 # con Chromium; sin navegador: CLICKDELTA_ENGINE=jsdom npm run test:mcp
node dist/src/cli.js compare --config examples/invites.json --format json   # con npm run fixture en otra terminal
```

## Versiones usadas

Linux, Node.js 22.23.5, npm 10.9.9, TypeScript 5.9.3, Vitest 5.1.2, Playwright 1.66.0, jsdom 31.3.0, SDK de MCP 1.32.2, zod 4.6.7.

## Resultados reales (motor jsdom)

| Revisión | Resultado |
|---|---|
| `npm run build` y `npm run typecheck` | sin errores |
| `npm test` | 10 archivos pasan y 1 se omite; **79 pruebas pasan y 11 se omiten** |
| Pruebas omitidas | las 11 de Chromium, porque el navegador no se pudo descargar en este entorno |
| `npm run demo -- --engine jsdom` | inicial vs defectuosa: FAIL, POST 1 → 3, 1 invitación guardada; inicial vs corregida: PASS, POST 1 → 1. Código de salida 0 |
| `CLICKDELTA_ENGINE=jsdom npm run test:mcp` | 5 de 5 revisiones bien: initialize, listado de `compare_flow`, 1 → 3 reprueba, 1 → 1 aprueba, argumentos inválidos dan error |
| `compare --config examples/invites.json` | FAIL con código 1, tal como pide el criterio de aceptación |

Criterios de aceptación cubiertos por pruebas automáticas con jsdom: inicial vs inicial y vs corregida dan 1 → 1 y aprueban; la defectuosa da 1 → 3 en `/api/invites` y reprueba con límite 1; dos GET extra no reprueban; botón ausente y acción que no termina dan no concluyente; el informe separa 3 envíos de 1 invitación guardada.

## Evidencia

- `evidence/local/tests-jsdom.txt`, `demo-jsdom.txt`, `demo-jsdom.json`, `mcp-jsdom.txt`, `mcp-jsdom.json`, `doctor.txt`
- Descripción de cada archivo en `evidence/README.md`

## Compatibilidad por cliente

| Cliente | Archivo | Versión | Sistema | Herramienta detectada | Llamada | Evidencia | Estado |
|---|---|---|---|---|---|---|---|
| Claude Code | `examples/clients/claude-code/.mcp.json` | no probado | – | – | – | – | pendiente |
| Cursor | `examples/clients/cursor/.cursor/mcp.json` | no probado | – | – | – | – | pendiente |
| OpenAI Codex | `examples/clients/codex/.codex/config.toml` | no probado | – | – | – | – | pendiente |
| Google Antigravity | `examples/clients/antigravity/.agents/mcp_config.json` | no probado | – | – | – | – | pendiente |
| Cliente del SDK de MCP 1.32.2 por stdio | `scripts/test-mcp.ts` | 1.32.2 | Linux | sí | correcta | `evidence/local/mcp-jsdom.json` | verificado con jsdom |

Los formatos de los cuatro archivos siguen la documentación de cada cliente leída en diciembre de 2026. Ninguno de los cuatro clientes se ejecutó aquí.

## Limitaciones

- El motor Chromium no se ejecutó en este entorno. El flujo de CI lo instala y corre sus 11 pruebas, la demo y la prueba MCP, pero eso ocurrirá recién cuando el repositorio esté en GitHub.
- jsdom no tiene diseño visual, cookies entre solicitudes ni service workers.
- Una acción por ejecución; no cuenta WebSocket, `sendBeacon` ni lo que ocurra después de `observeMs`.

## Siguiente tarea pendiente

Publicar el repositorio cuando lo autorices, revisar que el CI con Chromium pase y registrar en `docs/compatibility.md` la prueba de cada cliente MCP.

## Descripción para GitHub

Replay one click on two local builds of your web app and fail CI when it sends extra POSTs. CLI + MCP server.

Temas: `playwright`, `network`, `regression-testing`, `duplicate-requests`, `mcp`, `mcp-server`, `ci`, `web-testing`, `frontend`, `typescript`, `accessibility-selectors`, `devtools`

## Guion de demo de 20 segundos

1. 0–4 s: dos ventanas iguales, "initial" y "defective", con el botón "Send invite".
2. 4–8 s: clic en ambas; las dos dicen "Invitation sent". Contadores: POST 1 y POST 3.
3. 8–13 s: `npm run demo` muestra el paso 1 con 1 y 3, veredicto FAIL.
4. 13–18 s: paso 2, inicial vs corregida, 1 y 1, veredicto PASS.
5. 18–20 s: nombre del repo y el comando de instalación.

Detalle en `docs/launch.md`.

## Primera tarea para contribuidores

Agregar `--repeat <n>` a `compare`: ejecutar cada versión n veces, mostrar el mínimo y el máximo por ruta y marcar como inestable la ruta donde difieran.
