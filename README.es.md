# ClickDelta

**Repite un mismo clic en dos versiones locales de tu web y detecta las solicitudes de escritura extra antes de publicarlas.**

[English](README.md) · [Documentación](docs/) · [Clientes MCP](examples/clients/) · Licencia: MIT

Un listener registrado dos veces o un render que se suscribe de nuevo hacen que un clic mande el mismo `POST` tres veces.
Todas las respuestas son `200`, la pantalla se ve igual y el servidor guarda en silencio uno o tres registros.
Las pruebas que miran la pantalla pasan. ClickDelta cuenta las solicitudes.

```text
$ clickdelta compare --config examples/invites.json
ClickDelta FAIL: button "Send invite" sent POST /api/invites 1 → 3 time(s), limit 1

METHOD  ROUTE         STATUS  BASE  CAND  DELTA  LIMIT
POST    /api/invites  200     0     2     +2     1      over limit
POST    /api/invites  201     1     1     0      1      over limit

Baseline : completed | 1 write(s), 0 read(s) | records created: 1
Candidate: completed | 3 write(s), 0 read(s) | records created: 1
Excluded GET /api/invites/recent (1 -> 3): list refresh after sending
Note: candidate: 3 write request(s) but 1 record(s) created; the server absorbed 2 duplicate(s).
```

Esa salida es real: se obtuvo con el motor `jsdom` contra la web de demostración incluida. La herramienta escribe sus mensajes en inglés.

## Qué hace

1. Abre la versión **base** (baseline) y la **candidata** (candidate), cada una en una sesión limpia.
2. Busca un control por su rol y nombre accesible (`button "Send invite"`), como lo haría una persona.
3. Registra solo las solicitudes `fetch`/`XHR` que salen desde el clic hasta que aparece la **señal de término** (`"Invitation sent"`), más un breve tiempo de espera.
4. Las agrupa por método, ruta normalizada y estado, y compara cada ruta de escritura con un límite (1 por defecto).
5. Si se lo indicas, lee un contador local antes y después, para distinguir **tres envíos** de **tres registros guardados**.

El veredicto es `pass`, `fail` o `inconclusive`. Un botón que no está, dos botones con el mismo nombre, un botón deshabilitado o una señal de término que nunca aparece dan **inconclusive**, nunca un aprobado silencioso.

## Inicio rápido

Requiere Node.js 22.22 o superior.

```sh
git clone https://github.com/victorbarrera1/clickdelta.git
cd clickdelta
npm ci
npm run build
npx playwright install chromium   # una vez, unos 150 MB; si no, usa --engine jsdom
npm run demo                      # reprueba la versión defectuosa y aprueba la corregida
```

Prueba la configuración de este README con la web de demostración:

```sh
npm run fixture                                            # terminal 1: inicial, defectuosa y corregida en los puertos 4310 a 4312
node dist/src/cli.js compare --config examples/invites.json --format json   # terminal 2
```

## Configuración

```json
{
  "version": 1,
  "baseline":  { "url": "http://127.0.0.1:4310/", "mailbox": { "countUrl": "http://127.0.0.1:4310/__mailbox" } },
  "candidate": { "url": "http://127.0.0.1:4311/", "mailbox": { "countUrl": "http://127.0.0.1:4311/__mailbox" } },
  "action": { "role": "button", "name": "Send invite" },
  "done":   { "text": "Invitation sent" },
  "limits": { "writesPerRoute": 1 },
  "allow":  [{ "method": "GET", "route": "/api/invites/recent", "reason": "list refresh after sending" }]
}
```

Todos los campos, sus valores por defecto y el JSON Schema están en [docs/configuration.md](docs/configuration.md). `clickdelta validate` muestra tu configuración con los valores por defecto. Las URL deben ser locales salvo que pongas `"allowRemote": true`.

## CLI

| Comando | Qué hace |
|---|---|
| `clickdelta compare -c <archivo>` | Ejecuta la comparación. `--format human\|json\|markdown`, `--json <archivo>`, `--markdown <archivo>` para un comentario en un PR, `--baseline`/`--candidate` para cambiar las URL |
| `clickdelta validate -c <archivo>` | Revisa una configuración y la muestra con valores por defecto |
| `clickdelta schema` | Muestra el JSON Schema de la configuración |
| `clickdelta doctor` | Revisa Node.js y qué motores están disponibles |
| `clickdelta mcp` | Inicia el servidor MCP por stdio |

Códigos de salida: `0` aprobado, `1` reprobado, `2` no concluyente, `3` error de uso, `4` error de ejecución. Con `--format json` los errores también salen en JSON.

## Servidor MCP

`clickdelta mcp` (o el binario `clickdelta-mcp`) ofrece una herramienta, **`compare_flow`**. Recibe un objeto `config` o un `configPath`, y opcionalmente `baselineUrl`/`candidateUrl` y `engine`. Devuelve la tabla en Markdown y el informe JSON completo como contenido estructurado.

| Cliente | Archivo | Estado |
|---|---|---|
| Claude Code | [`.mcp.json`](examples/clients/claude-code/.mcp.json) | sin verificar |
| Cursor | [`.cursor/mcp.json`](examples/clients/cursor/.cursor/mcp.json) | sin verificar |
| OpenAI Codex | [`.codex/config.toml`](examples/clients/codex/.codex/config.toml) | sin verificar |
| Google Antigravity | [`.agents/mcp_config.json`](examples/clients/antigravity/.agents/mcp_config.json) | sin verificar |

"Sin verificar" significa que nadie ha probado todavía ese cliente con este servidor. El servidor se prueba de punta a punta con el cliente oficial del SDK de MCP (`npm run test:mcp`). Más detalles en [examples/clients/README.md](examples/clients/README.md) y [docs/compatibility.md](docs/compatibility.md).

## Motores

- **`chromium`** (por defecto): Playwright con un contexto de navegador nuevo por versión y los service workers bloqueados. Es el motor de referencia.
- **`jsdom`** (experimental): ejecuta los scripts de la página en jsdom, sin descargar un navegador. Sirve para CI sin navegador y páginas simples. No tiene diseño visual, cookies entre solicitudes ni service workers, así que una página que dependa de eso puede comportarse distinto.

## Privacidad

ClickDelta corre en tu equipo y no envía nada a ninguna parte. Los informes guardan método, ruta normalizada, **nombres** de parámetros de consulta (nunca sus valores), estado y conteos. No guarda encabezados, cookies ni cuerpos. Los IDs, correos, UUID y tokens de las rutas pasan a `:int`, `:email`, `:uuid`, `:hex` o `:token`. Rechaza URL remotas salvo que lo autorices.

## Comparación con otras herramientas

| | ClickDelta | Comparadores de HAR (har-diff, sitespeed.io compare) | Meticulous (revisión de red) | Extensiones de "solicitudes duplicadas" |
|---|---|---|---|---|
| Alcance | una interacción, dos versiones | cargas de página completas | sesiones grabadas | lo que tú hagas clic |
| Límite de escrituras por ruta | sí | no | crecimiento total de solicitudes | no |
| Distingue envíos de registros guardados | sí, con un contador | no | no | no |
| Local, sin cuenta | sí | sí | no (servicio alojado) | sí |
| Herramienta MCP para agentes | sí | no | no | no |

Detalles y fuentes en [docs/alternatives.md](docs/alternatives.md).

## Limitaciones

- Una sola acción por ejecución. Los flujos de varios pasos (iniciar sesión y luego hacer clic) están en la [hoja de ruta](docs/roadmap.md).
- El motor `chromium` tiene pruebas que solo corren si Chromium está instalado. En el entorno donde se construyó la versión 0.1.0 no se pudo descargar Chromium, así que esas pruebas aún no se han ejecutado. El flujo de CI instala Chromium y las corre.
- No se cuentan las solicitudes enviadas después de la señal de término y del tiempo de espera (`observeMs`).
- No se cuentan los mensajes por WebSocket, `sendBeacon` ni las solicitudes de service workers.

## Contribuir

Lee [CONTRIBUTING.md](CONTRIBUTING.md). Una buena primera tarea: agregar la opción `--repeat <n>`, que ejecute cada versión n veces y marque los conteos inestables.

## Licencia

[MIT](LICENSE) © victorbarrera1
