<div align="center">

<img src="assets/readme/hero.png" alt="dshq — compuertas de calidad y certificación para plugins de DSH: arranca ≠ se descarga limpio" width="100%" />

# dshq

**Compuertas de calidad y certificación para plugins de DSH** · doctor · test · inspect · profile · certify

[![Licencia: MIT](https://img.shields.io/badge/License-MIT-635BFF?style=flat-square)](LICENSE) [![Node](https://img.shields.io/badge/Node-%E2%89%A520-3ECFBE?style=flat-square)](package.json) [![DSH](https://img.shields.io/badge/DSH-0.2.x%20%7C%200.3.x-5B8BF0?style=flat-square)](#real-dsh-runtime) [![Esquema del report](https://img.shields.io/badge/Report%20schema-v1-8B7BFF?style=flat-square)](#rules-and-scoring) [![PRs bienvenidos](https://img.shields.io/badge/PRs-welcome-F27D6B?style=flat-square)](#contributing)

> «Arranca ≠ se descarga limpio. Carga ≠ está listo para producción.»

**Compuertas de calidad y certificación para el ecosistema DeepSeek Harness (DSH). Cada plugin pasa una inspección de fábrica antes de producción.**

Los autores de plugins obtienen en cinco minutos un informe reproducible y un badge clean. Los equipos de plataforma ejecutan una matriz de carga/descarga entre versiones con un solo comando y bloquean plugins no aptos en CI. Las empresas obtienen allowlists, puntuación mínima, auditoría y un registry autoalojable.

[Míralo en acción](#see-it) · [Instalación en tres pasos](#visual-quickstart) · [Consola visual](#visual-console) · [Cinco vistas](#views) · [CLI (desarrolladores)](#cli-quickstart) · [Mapa de comandos](#command-map) · [Cómo funciona](#how-it-works) · [Documentación completa](docs/README.md)

**Idiomas / Languages:** [中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

</div>

---

## Por qué dshq

Escribir un plugin de DSH es rápido. Hacer que **se descargue limpiamente**, **sobreviva a una actualización de DSH** y **pase la revisión empresarial** es lento.

Lo que le falta al ecosistema de DSH no es otro marketplace de plugins. Le falta una capa que convierta la calidad de los plugins en algo ejecutable, comparable y citable:

- **¿Se descarga limpiamente?** Fugas de effects, registros duplicados, orden del ciclo de vida, residuos de HMR.
- **¿Sobrevivirá a las actualizaciones?** Una matriz de carga/descarga en procesos reales entre versiones de DSH.
- **¿Puede confiar en él una empresa?** Allowlists, puntuaciones mínimas, clean gates, registros de auditoría y un registry privado.
- **¿Puede CI bloquearlo?** Un código de salida reproducible, `report.json`, un badge en el README y un comentario en el PR.

dshq reúne todo esto en un panel: instálalo en DSH, ábrelo y consulta la puntuación, el grafo, los effects y la matriz de versiones de cada plugin.

[Instalación en tres pasos →](#visual-quickstart)

> **Principio: el runner externo es el juez, el plugin de DSH es el tablero y `@dshq/core` es la ley.**
>
> El plugin solo observa y dispara acciones. La carga, la descarga, las matrices y los veredictos de CI ocurren en un proceso separado. El código que prueba la «descarga de un plugin» no puede vivir dentro del plugin que se está descargando: esa es la **paradoja de la autodescarga**.

---

## Qué es y qué no es

<img src="assets/readme/what-is.es.png" alt="Qué es y qué no es dshq: una capa de ejecución para la calidad de plugins, con CLI reproducible, matriz entre versiones, panel de solo lectura, gobernanza y aislamiento; no es un marketplace, un panel solo de UI, una herramienta de una sola versión, un plugin que modifica el core, un APM ni una frontera de seguridad." width="100%" />

---

<a id="see-it"></a>

## Míralo en acción

Esto es lo que ves después de instalarlo en DSH.

<img src="assets/readme/console-tour.png" alt="Recorrido por la consola de dshq: resumen, detalle del plugin, matriz de versiones, política empresarial" width="100%" />

La página de detalle del plugin muestra toda la cadena de evidencia que hay detrás de una revisión de salud:

<table>
  <tr>
    <td width="50%"><img src="assets/readme/console-graph.png" alt="Grafo de dependencias" /></td>
    <td width="50%"><img src="assets/readme/console-effects.png" alt="Registro de effects" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Grafo de dependencias: plugin / service / tool / event / command / UI</sub></td>
    <td align="center"><sub>Registro de effects: si cada registro se recupera; 0 fugas equivale a clean</sub></td>
  </tr>
</table>

---


---

<a id="visual-quickstart"></a>

## Instalación en tres pasos (visual, recomendada)

> La mayoría de los usuarios nunca necesita un comando. Instala el panel, reinicia DSH y haz clic en “Run checkup”.

### 1. Instala el panel DSHQ

Instala desde DSH (recomendado):

```bash
dsh plugin --profile desktop add @dshq/dsh-plugin
```

O usa **Ajustes → Plugins** en la app de DSH y busca `@dshq/dsh-plugin`.

Desde el código fuente (desarrollo):

```bash
npm install
npm run build
node scripts/desktop-panel.mjs install
```

### 2. Reinicia DeepSeek Harness y abre DSHQ

Después de reiniciar, abre **Settings → DSHQ** o la entrada DSHQ de la barra lateral. El panel inicia automáticamente la consola local en `127.0.0.1:4322`; el primer arranque puede tardar unos 20 segundos.

### 3. Haz clic en “Run checkup”

Verás:

- la puntuación del workspace, su tendencia y las puntuaciones por dimensión
- un badge **clean / warning / broken** para cada plugin
- grafo de dependencias, registro de effects, traza de escenarios, matriz de versiones, hallazgos y correcciones
- “Re-run checkup” y “Run version matrix” con un solo clic

<p align="center"><img src="assets/readme/console-plugin-detail.png" alt="Detalle del plugin tras una revisión: puntuación, grafo, effects y hallazgos" width="100%" /></p>
<p align="center"><sub>Después de una revisión, abre cualquier plugin para ver toda la cadena de evidencia: grafo, effects, traza de escenarios, hallazgos y matriz.</sub></p>

> ¿No ves el panel o necesitas desinstalarlo? Consulta [Instalación y desarrollo del panel DSH](docs/panel.md).
>
> ¿Prefieres la línea de comandos? Salta al [inicio rápido de la CLI](#cli-quickstart). La mayoría del uso diario no la necesita.

---


---

<a id="visual-console"></a>

## Consola visual

El panel abre esta consola.

`packages/web` es una consola Vite + React. Sigue el lenguaje de diseño de la app de escritorio: lienzo `#f5f6fa`, superficies blancas, bordes `#ecedf2`, un degradado de marca `#635BFF → #8B7BFF` y tipografía Inter / Segoe UI / PingFang SC.

<img src="assets/readme/console-pages.es.png" alt="Consola visual, siete páginas" width="100%" />

Puertos:

- `4321` — servidor de desarrollo de `npm run dev:web`
- `4322` — consola local de `dshq inspect`
- `4323` — registry

### Modo de inspección en vivo

Sin `--report`, `dshq inspect` usa el runtime real de DSH por defecto:

```powershell
node packages/cli/dist/index.js inspect --profile desktop --matrix 0.2.2-rc.5,0.3.0
```

- Escanea el profile cada 5 segundos; los plugins nuevos o los cambios de versión se encolan automáticamente, incluida la matriz.
- Guarda los resultados en caché en `~/.dshq/cache/inspect-desktop.json`; actualizar la página no reinicia DSH.
- `GET /api/status` informa del progreso; `POST /api/run` lanza una revisión completa o una matriz concreta.
- `--runtime-mode mock` sirve solo para vistas previas rápidas; la UI lo etiqueta como “模拟模式（非真实数据）” (simulación, no datos reales).
- Con `--report <file>`, sirve únicamente ese report fijo.

### Tema y atajos

- Tema claro / oscuro; sigue al sistema o se puede fijar manualmente.
- Movimiento reducido (también se respeta `prefers-reduced-motion`).
- `⌘K` / `Ctrl+K` abre la paleta de comandos para páginas y plugins.
- Cuando se integra en el panel de DSH, la navegación alterna entre los diseños superior y lateral según la barra lateral del host; los iframes estrechos prefieren la navegación superior.

---


---

<a id="views"></a>

## Cinco vistas, cinco preguntas

Abre el panel; no hay nada que aprender antes. Cada vista responde a una pregunta:

<img src="assets/readme/five-views.es.png" alt="Cinco vistas, cinco preguntas" width="100%" />

> Los desarrolladores pueden usar las mismas capacidades desde la CLI; consulta el [mapa de comandos](#command-map).

---


---

<a id="cli-quickstart"></a>
<a id="real-dsh-runtime"></a>

## Inicio rápido de la CLI (desarrolladores / CI)

> Si solo usas DSH de forma visual, los tres pasos anteriores bastan. Lo que sigue es el punto de entrada para desarrolladores, CI y revisiones por lotes.

**Requisitos**: Node ≥ 20; DSH real requiere Node ≥ 24.9; npm ≥ 10; Windows / macOS / Linux.

```bash
git clone https://github.com/Seramys/dshq.git
cd dshq
npm install
npm run build
```

```bash
# Clean plugin: 100 / clean
node packages/cli/dist/index.js doctor --plugin examples/clean-plugin --allow-untested

# Leaky plugin: 69 / broken (1 error + 3 warnings)
node packages/cli/dist/index.js doctor --plugin examples/leaky-plugin --allow-untested
```

```bash
# Report + HTML + badge
node packages/cli/dist/index.js doctor --plugin examples/clean-plugin --allow-untested --out dshq-report.json
node packages/cli/dist/index.js report --report dshq-report.json --out report.html
node packages/cli/dist/index.js badge --report dshq-report.json --out badge.svg
```


```powershell
# Real DSH (Windows PowerShell)
$env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"
node packages/cli/dist/index.js doctor --plugin examples/real-plugin --real --allow-untested

# Scan installed plugins
node packages/cli/dist/index.js check --profile desktop --real --allow-untested
```

Ejemplos completos paso a paso, flags, variables de entorno, scan / matrix / profile / inspect: **[docs/cli.md](docs/cli.md)**.

---


<a id="cli-demo"></a>

## Demo para desarrolladores: un solo comando

<img src="assets/readme/terminal.png" alt="Salida real de dshq doctor: clean 100, leaky 69" width="100%" />

<p align="center"><sub>Salida real: <code>clean-plugin</code> obtiene 100 clean y <code>leaky-plugin</code> obtiene 69 broken (1 error + 3 warnings). Salida completa en <a href="docs/cli.md">docs/cli.md</a>.</sub></p>

---

<a id="command-map"></a>

## Mapa de comandos

| Comando | Propósito |
|---|---|
| `dshq scan --list-profiles` | Lista los profiles de DSH de esta máquina |
| `dshq scan --profile <name>` | Lista los plugins de terceros de un profile |
| `dshq check --profile <name>` | Escanea un profile y ejecuta doctor en cada plugin |
| `dshq doctor --plugin <dir>` | Grafo, effects, ciclo de vida, reglas y puntuación (runtime mock por defecto) |
| `dshq doctor --plugin <dir> --real` | Carga y descarga el plugin en un proceso DSH real |
| `dshq doctor --matrix 0.2.3,0.3.0` | Adjunta una matriz de versiones de DSH |
| `dshq doctor --scenario "scenarios/*.yaml"` | Ejecuta escenarios durante la revisión |
| `dshq test --scenario <glob>` | Ejecuta solo los escenarios e imprime PASS/FAIL |
| `dshq matrix --dsh 0.2.3,0.3.0` | Ejecuta la matriz por sí sola |
| `dshq profile --report <json>` | Agrega el tiempo de traza, los tokens y el coste |
| `dshq report --report <json> --out <html>` | Report HTML autónomo |
| `dshq badge --report <json> --out <svg>` | Badge SVG |
| `dshq inspect` | Consola local; `--report` para un report fijo; si no, profile en vivo |
| `dshq registry publish --report <json>` | Publica en un registry |
| `dshq registry list` | Lista los plugins de un registry |

> Flags completos, variables de entorno, scan / matrix / profile: **[docs/cli.md](docs/cli.md)**.

---

<a id="how-it-works"></a>

## Cómo funciona

<img src="assets/readme/architecture.png" alt="Arquitectura de dshq: el runner externo es el juez, el plugin es el tablero y el core es la ley" width="100%" />

**El runner externo es el juez, el plugin de DSH es el tablero y `@dshq/core` es la ley.** El plugin solo observa y dispara acciones; la carga, la descarga, las matrices y los veredictos de CI ocurren en un proceso separado. El código que prueba la «descarga de un plugin» no puede vivir dentro del plugin que se está descargando: esa es la paradoja de la autodescarga.

Probe, fuerza de la evidencia, runtime mock y el contrato de plugins: **[docs/architecture.md](docs/architecture.md)**.

---

<a id="rules-and-scoring"></a>

## Reglas y puntuación

<img src="assets/readme/quality-model.png" alt="Modelo de calidad de dshq: cuatro dimensiones, tres badges" width="100%" />

- **clean**: ningún error observado, puntuación ≥ 90 y todas las dimensiones probadas (o `--allow-untested`)
- **warning**: ningún error, 70 ≤ puntuación < 90
- **broken**: cualquier error, o puntuación < 70

Las 15 reglas, la fórmula de puntuación, la fuerza de la evidencia y el modo estricto `inferred`: **[docs/rules.md](docs/rules.md)**.

---

## Reports y badges

<img src="assets/readme/badge-clean.svg" alt="Badge clean de dshq" />

```bash
node packages/cli/dist/index.js registry publish --report dshq-report.json --url http://127.0.0.1:4323
```

El JSON completo del report, el uso de badges y la publicación en un registry: **[docs/report.md](docs/report.md)**.

---

## Registry y política empresarial

`packages/registry` es un servicio HTTP de Node sin dependencias: almacenamiento de reports, badges SVG, allowlist, puntuación mínima, clean gate y registro de auditoría, todo expuesto mediante un contrato HTTP; en producción se puede sustituir por Postgres / D1.

Endpoints HTTP, política empresarial, almacenamiento, aislamiento fuerte y RBAC: **[docs/registry.md](docs/registry.md)**.

---

## GitHub Action

```yaml
name: dshq
on: [pull_request]
jobs:
  quality:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - uses: Seramys/dshq@v2
        with:
          plugin: .
          profile: web
          matrix: "0.2.3,0.3.0"
          fail-on: error
```

Entradas completas de la Action, comentarios en los PR y CI del repositorio: **[docs/ci.md](docs/ci.md)**.

---

## Plugins de ejemplo

```text
examples/
  clean-plugin/     # mock clean plugin: tool + service + event + effect + command
  leaky-plugin/     # mock: missing service, setInterval, globalThis, addEventListener
  broken-plugin/    # mock: self-cycle, missing service, dispose throws, exec
  real-plugin/      # real DSH clean plugin (built JS entry)
  real-leaky/       # real DSH leaky plugin (timer + global)
  scenarios/
    clean.yaml
    leaky.yaml
    broken.yaml
    real-echo.yaml
  reports/
    clean.json / leaky.json / broken.json / real.json
    leaky.html / real.html
    leaky.svg / real.svg
```

```bash
node packages/cli/dist/index.js doctor --plugin examples/clean-plugin
node packages/cli/dist/index.js doctor --plugin examples/leaky-plugin
node packages/cli/dist/index.js doctor --plugin examples/broken-plugin
```

Ejemplos con DSH real:

```powershell
$env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"
node packages/cli/dist/index.js doctor --plugin examples/real-plugin --real --allow-untested
node packages/cli/dist/index.js doctor --plugin examples/real-leaky --real --allow-untested
```

---

## Estructura del repositorio

```text
dshq/
├── packages/
│   ├── core/          # types, analysis, mock runtime, real DSH adapter, rules, score, report
│   ├── probe/         # injected probe for real DSH: lifecycle and effect labels
│   ├── cli/           # doctor / test / matrix / profile / report / badge / inspect / registry
│   ├── web/           # Vite + React console
│   ├── registry/      # zero-dependency registry + enterprise policy + audit
│   └── dsh-plugin/    # DSH server + client halves
├── examples/          # clean / leaky / broken / real plugins and scenarios
├── brand/             # brand assets and README visual sources
├── docs/              # design docs and GitHub repository metadata
├── assets/readme/     # README PNG / SVG
├── action.yml         # GitHub composite action
└── .github/workflows/ # repo CI
```

---

## Desarrollo y pruebas

```bash
npm install
npm run build
npm test
npm run typecheck
```

- `npm test`: 74 pasan, 1 test de integración con DSH real omitido por defecto.
- DSH real: `$env:DSHQ_TEST_REAL="1"; $env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"; npx vitest run packages/core/tests/real-dsh.test.ts`
- Regenera las capturas del README: `node scripts/capture-readme.mjs` (requiere Chrome y `npm run dev:web`).

Pruebas completas, regresión visual y notas de los paquetes: **[docs/testing.md](docs/testing.md)**.

---

## Roadmap

<img src="assets/readme/roadmap.es.png" alt="Roadmap de dshq" width="100%" />

---

## FAQ / solución de problemas

<details>
<summary><b>¿Por qué no basta con instalar un plugin de DSH?</b></summary>

La paradoja de la autodescarga: el código que prueba la «descarga de un plugin» no puede vivir dentro del plugin que se prueba. Además, un plugin defectuoso puede tumbar el proceso, CI necesita un código de salida y una matriz de versiones necesita procesos de DSH distintos.

</details>

<details>
<summary><b>¿Qué requiere `--real`?</b></summary>

Node ≥ 24.9, un `@deepseek-ai/dsh` utilizable y una entrada JS compilada para el plugin (`main` / `module` apuntando a `.js` / `.mjs` / `.cjs`).

</details>

<details>
<summary><b>¿Por qué un badge clean requiere una matriz de versiones?</b></summary>

Sin matriz, `compatibility` queda como `untested`; la puntuación puede ser alta, pero no demuestra compatibilidad entre versiones. Ejecuta `--matrix` o acepta explícitamente `--allow-untested`.

</details>

<details>
<summary><b>¿Puede dshq ejecutar plugins que no son de confianza?</b></summary>

No de forma segura. El MVP aplica un aislamiento de mejor esfuerzo: workspace temporal, DSH home temporal, sin red por defecto, timeouts y terminación del árbol de procesos. **No es una frontera de seguridad**.

</details>

Más preguntas (datos de demo, variables de entorno en Windows, registry remoto, OIDC): **[docs/faq.md](docs/faq.md)**.

---

## Seguridad y límites

- **El MVP aplica un aislamiento de mejor esfuerzo**: workspace temporal, DSH home temporal, sin red por defecto, límites de recursos y de tiempo, y terminación del árbol de procesos. Los reports se marcan como `isolation: best-effort`.
- **No es una frontera de seguridad**: containers / Firecracker / gVisor pertenecen a la fase empresarial; los reports se marcan como `isolation: sandbox`.
- **Los reports no se redactan por defecto** en cuanto a los nombres de usuario que aparecen en las rutas. Compruébalo antes de publicar.
- **No ejecutes `--allow-network` automáticamente en PRs que no sean de confianza.**
- El runtime por defecto es un mock con forma de Cordis; `--real` inicia un proceso DSH real.

---

<a id="contributing"></a>

## Contribuir

Hay tres tipos de contribuciones bienvenidas:

1. **Reglas**: una regla nueva necesita una verdad de referencia y al menos dos plugins de ejemplo; explica en el issue cómo se excluyen los falsos positivos.
2. **Ejemplos**: nuevos plugins clean / leaky / broken, YAML de escenarios y adaptaciones de plugins reales.
3. **Documentación y material visual**: README, traducciones, capturas de la consola y recursos de marca.

Antes de enviar:

```bash
npm run build
npm test
npm run typecheck
```

> `schema v1` está congelado; los campos nuevos son cambios menores y los cambios incompatibles pasan a v2. Los IDs de las reglas nunca se reutilizan tras su publicación.

---

## Licencia

MIT: úsalo, modifícalo y construye sobre él. Consulta [LICENSE](LICENSE).

---

<div align="center">

**Mucha gente sabe escribir un plugin de DSH. Pocos se atreven a ponerlo en producción.**<br>
dshq hace que ese número crezca.

<sub>Licencia MIT © colaboradores de dshq</sub>

</div>

---

## English

**dshq** is the health-check center for DeepSeek Harness (DSH) plugins, pairing five commands — `doctor`, `test`, `inspect`, `profile`, and `certify` — with a visual console that shows scores, graphs, effects, and version matrices. The recommended install is visual-first: add the `@dshq/dsh-plugin` panel to DSH, restart the app, and click “Run checkup”; no terminal is required. Its guiding principle is that the external runner is the judge, the DSH plugin is the dashboard, and `@dshq/core` is the law. Read the complete guide in [README.en.md](README.en.md).

**Idiomas / Languages:** [中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)
