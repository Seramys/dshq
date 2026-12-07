<div align="center">

<img src="assets/readme/hero.png" alt="dshq — DSH plugin 품질 게이트 및 인증: 시작된다 ≠ 깨끗하게 언로드된다" width="100%" />

# dshq

**DSH plugin 품질 게이트 및 인증** · doctor · test · inspect · profile · certify

[![License: MIT](https://img.shields.io/badge/License-MIT-635BFF?style=flat-square)](LICENSE) [![Node](https://img.shields.io/badge/Node-%E2%89%A520-3ECFBE?style=flat-square)](package.json) [![DSH](https://img.shields.io/badge/DSH-0.2.x%20%7C%200.3.x-5B8BF0?style=flat-square)](#real-dsh-runtime) [![Report schema](https://img.shields.io/badge/Report%20schema-v1-8B7BFF?style=flat-square)](#rules-and-scoring) [![PRs welcome](https://img.shields.io/badge/PRs-welcome-F27D6B?style=flat-square)](#contributing)

> “시작된다 ≠ 깨끗하게 언로드된다. 로드된다 ≠ 프로덕션에 올릴 수 있다.”

**DeepSeek Harness(DSH) 생태계를 위한 plugin 품질 게이트 및 인증. 모든 plugin은 프로덕션 전에 출하 검사를 받습니다.**

Plugin 작성자는 5분 안에 재현 가능한 리포트와 clean 배지를 얻습니다. 플랫폼 팀은 명령 하나로 크로스 버전 로드/언로드 매트릭스를 실행하고 CI에서 기준 미달 plugin을 차단합니다. 엔터프라이즈는 allowlist, 최소 점수, 감사 로그, 자체 호스팅 가능한 registry를 얻습니다.

[직접 보기](#see-it) · [3단계 설정](#visual-quickstart) · [비주얼 콘솔](#visual-console) · [다섯 가지 뷰](#views) · [CLI(개발자)](#cli-quickstart) · [명령어 맵](#command-map) · [동작 방식](#how-it-works) · [전체 문서](docs/README.md)

**언어 / Languages:** [中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

</div>

---

## 왜 dshq인가

DSH plugin을 작성하는 일은 빠릅니다. 하지만 **깔끔하게 unload**되고, **DSH 업그레이드에서도 살아남고**, **엔터프라이즈 검토를 통과**하게 만드는 일은 느립니다.

DSH 생태계에 부족한 것은 또 하나의 plugin 마켓플레이스가 아닙니다. plugin 품질을 실행 가능하고 비교 가능하며 인용 가능한 것으로 바꿔 주는 계층이 부족합니다:

- **깔끔하게 unload되는가?** effect 누수, 중복 등록, lifecycle 순서, HMR 잔여물.
- **업그레이드에서도 살아남는가?** DSH 버전을 넘나드는 실제 프로세스 load/unload 매트릭스.
- **엔터프라이즈가 신뢰할 수 있는가?** allowlist, 최소 점수, clean 게이트, 감사 로그, private registry.
- **CI에서 차단할 수 있는가?** 재현 가능한 종료 코드, `report.json`, README badge, PR 코멘트.

dshq는 이 모든 것을 패널 하나에 담았습니다. DSH에 설치하고 열기만 하면 모든 plugin의 점수, 그래프, effect, 버전 매트릭스를 한눈에 볼 수 있습니다.

[3단계 설정 →](#visual-quickstart)

> **원칙: 외부 runner가 판사이고, DSH plugin은 대시보드이며, `@dshq/core`는 법전입니다.**
>
> plugin은 관찰하고 트리거할 뿐입니다. load와 unload, 매트릭스, CI 판정은 별도 프로세스에서 일어납니다. “plugin을 unload하는 일”을 테스트하는 코드는 unload 대상 plugin 안에 존재할 수 없습니다 — 이것이 **self-unload paradox**입니다.

---

## dshq가 하는 것 / 하지 않는 것

<img src="assets/readme/what-is.ko.png" alt="dshq가 하는 것 / 하지 않는 것: plugin 품질을 위한 실행 계층, 재현 가능한 CLI, 버전 간 매트릭스, 읽기 전용 패널, 엔터프라이즈 거버넌스와 격리. 마켓플레이스, UI 전용 대시보드, 단일 버전 도구, core를 수정하는 plugin, APM, 보안 경계가 아님." width="100%" />

---

<a id="see-it"></a>

## 직접 보기

DSH에 설치하면 보게 되는 화면입니다.

<img src="assets/readme/console-tour.png" alt="dshq 콘솔 투어: 개요, plugin 상세, 버전 매트릭스, 엔터프라이즈 정책" width="100%" />

plugin 상세 페이지에서는 검진 한 번에 담긴 전체 증거 체인을 확인할 수 있습니다:

<table>
  <tr>
    <td width="50%"><img src="assets/readme/console-graph.png" alt="의존성 그래프" /></td>
    <td width="50%"><img src="assets/readme/console-effects.png" alt="Effect 원장" /></td>
  </tr>
  <tr>
    <td align="center"><sub>의존성 그래프: plugin / service / tool / event / command / UI</sub></td>
    <td align="center"><sub>Effect 원장: 모든 등록이 회수되는지 확인. leak이 0이면 clean</sub></td>
  </tr>
</table>

---


---

<a id="visual-quickstart"></a>

## 3단계 설정 (비주얼, 권장)

> 대부분의 사용자에게는 명령어가 필요하지 않습니다. 패널을 설치하고, DSH를 재시작한 다음, “검진 실행”을 클릭하세요.

### 1. DSHQ 패널 설치

DSH 안에서 설치하는 것을 권장합니다:

```bash
dsh plugin --profile desktop add @dshq/dsh-plugin
```

또는 DSH 데스크톱의 **설정 → 플러그인**에서 `@dshq/dsh-plugin`을 검색하세요.

소스에서 설치(개발용):

```bash
npm install
npm run build
node scripts/desktop-panel.mjs install
```

### 2. DeepSeek Harness 재시작 후 DSHQ 열기

재시작한 뒤 **Settings → DSHQ** 또는 사이드바의 DSHQ 항목을 여세요. 패널이 `127.0.0.1:4322`에서 로컬 콘솔을 자동으로 시작하며, 첫 실행은 20초 정도 걸릴 수 있습니다.

### 3. “검진 실행” 클릭

다음과 같은 내용이 보입니다:

- workspace 점수, 추이, 차원별 점수
- 모든 plugin의 **clean / warning / broken** badge
- 의존성 그래프, effect 원장, 시나리오 trace, 버전 매트릭스, findings와 수정 제안
- 원클릭 “검진 다시 실행”과 “버전 매트릭스 실행”

<p align="center"><img src="assets/readme/console-plugin-detail.png" alt="검진 후 plugin 상세: 점수, 그래프, effect, findings" width="100%" /></p>
<p align="center"><sub>검진이 끝난 뒤 plugin을 하나 열면 그래프, effect, 시나리오 trace, findings, 매트릭스로 이어지는 전체 증거 체인을 볼 수 있습니다.</sub></p>

> 패널이 보이지 않거나 제거해야 하나요? [DSH 패널 설치와 개발](docs/panel.md)을 참고하세요.
>
> 명령줄이 더 편한가요? [CLI 빠른 시작](#cli-quickstart)으로 이동하세요. 일상적인 사용에는 대부분 필요하지 않습니다.

---


---

<a id="visual-console"></a>

## 비주얼 콘솔

패널을 열면 이 콘솔이 나타납니다.

`packages/web`은 Vite + React 콘솔입니다. 데스크톱 앱의 디자인 언어를 따릅니다: `#f5f6fa` 캔버스, 흰색 서피스, `#ecedf2` 테두리, `#635BFF → #8B7BFF` 브랜드 그라디언트, Inter / Segoe UI / PingFang SC 타이포그래피.

<img src="assets/readme/console-pages.ko.png" alt="비주얼 콘솔, 일곱 페이지" width="100%" />

포트:

- `4321` — `npm run dev:web` 개발 서버
- `4322` — `dshq inspect` 로컬 콘솔
- `4323` — registry

### 실시간 점검 모드

`--report` 없이 `dshq inspect`를 실행하면 기본적으로 실제 DSH runtime을 사용합니다:

```powershell
node packages/cli/dist/index.js inspect --profile desktop --matrix 0.2.2-rc.5,0.3.0
```

- 5초마다 profile을 스캔합니다. 새 plugin이나 버전 변경은 매트릭스까지 자동으로 큐에 들어갑니다.
- 결과는 `~/.dshq/cache/inspect-desktop.json`에 캐시되며, 페이지를 새로고침해도 DSH가 다시 시작되지 않습니다.
- `GET /api/status`는 진행 상황을 보고하고, `POST /api/run`은 전체 점검이나 특정 매트릭스를 트리거합니다.
- `--runtime-mode mock`은 빠른 미리보기 전용이며, UI에는 “模拟模式（非真实数据）” (시뮬레이션, 실제 데이터 아님)로 표시됩니다.
- `--report <file>`을 주면 해당 고정 report만 제공합니다.

### 테마와 단축키

- 라이트 / 다크 테마. 시스템 설정을 따르거나 직접 지정할 수 있습니다.
- 모션 감소 (`prefers-reduced-motion`도 존중합니다).
- `⌘K` / `Ctrl+K`로 페이지와 plugin을 위한 명령 팔레트를 엽니다.
- DSH 패널에 임베드되면 호스트 사이드바에 따라 상단/측면 레이아웃을 전환하며, 좁은 iframe에서는 상단 내비게이션을 우선합니다.

---


---

<a id="views"></a>

## 다섯 가지 뷰, 다섯 가지 질문

패널을 열기만 하면 됩니다. 먼저 익힐 것은 없습니다. 각 뷰는 하나의 질문에 답합니다:

<img src="assets/readme/five-views.ko.png" alt="다섯 가지 뷰, 다섯 가지 질문" width="100%" />

> 개발자는 CLI에서 같은 기능을 호출할 수 있습니다. [명령어 맵](#command-map)을 참고하세요.

---


---


<a id="cli-quickstart"></a>
<a id="real-dsh-runtime"></a>

## CLI 빠른 시작 (개발자 / CI)

> DSH를 비주얼로만 사용한다면 위의 3단계로 충분합니다. 아래는 개발자, CI, 일괄 점검을 위한 진입점입니다.

**요구 사항**: Node ≥ 20 (실제 DSH는 Node ≥ 24.9 필요), npm ≥ 10, Windows / macOS / Linux.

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

단계별 예제, 플래그, 환경 변수, scan / matrix / profile / inspect에 대한 자세한 내용: **[docs/cli.md](docs/cli.md)**.

---


<a id="cli-demo"></a>

## 개발자 데모: 명령 하나

<img src="assets/readme/terminal.png" alt="실제 dshq doctor 출력: clean 100, leaky 69" width="100%" />

<p align="center"><sub>실제 출력: <code>clean-plugin</code>은 100점 clean, <code>leaky-plugin</code>은 69점 broken (1 error + 3 warnings). 전체 출력은 <a href="docs/cli.md">docs/cli.md</a>에서 확인하세요.</sub></p>

---

<a id="command-map"></a>

## 명령어 맵

| 명령어 | 용도 |
|---|---|
| `dshq scan --list-profiles` | 이 머신에 있는 DSH profile 목록 |
| `dshq scan --profile <name>` | profile에 있는 서드파티 plugin 목록 |
| `dshq check --profile <name>` | profile을 스캔하고 모든 plugin에 doctor를 실행 |
| `dshq doctor --plugin <dir>` | 그래프, effect, lifecycle, 규칙, 점수 (기본은 mock runtime) |
| `dshq doctor --plugin <dir> --real` | 실제 DSH 프로세스에서 plugin을 load/unload |
| `dshq doctor --matrix 0.2.3,0.3.0` | DSH 버전 매트릭스 연결 |
| `dshq doctor --scenario "scenarios/*.yaml"` | 점검 중 시나리오 실행 |
| `dshq test --scenario <glob>` | 시나리오만 실행하고 PASS/FAIL 출력 |
| `dshq matrix --dsh 0.2.3,0.3.0` | 매트릭스만 실행 |
| `dshq profile --report <json>` | trace 소요 시간, token, 비용 집계 |
| `dshq report --report <json> --out <html>` | 독립 실행형 HTML report |
| `dshq badge --report <json> --out <svg>` | SVG badge |
| `dshq inspect` | 로컬 콘솔. `--report`를 주면 고정 report, 없으면 실시간 profile |
| `dshq registry publish --report <json>` | registry에 게시 |
| `dshq registry list` | registry의 plugin 목록 |

> 전체 플래그, 환경 변수, scan / matrix / profile: **[docs/cli.md](docs/cli.md)**.

---

<a id="how-it-works"></a>

## 동작 방식

<img src="assets/readme/architecture.png" alt="dshq 아키텍처: 외부 runner가 판사, plugin은 대시보드, core는 법전" width="100%" />

**외부 runner가 판사이고, DSH plugin은 대시보드이며, `@dshq/core`는 법전입니다.** plugin은 관찰하고 트리거할 뿐입니다. load와 unload, 매트릭스, CI 판정은 별도 프로세스에서 일어납니다. “plugin을 unload하는 일”을 테스트하는 코드는 unload 대상 plugin 안에 존재할 수 없습니다 — 이것이 self-unload paradox입니다.

probe와 증거 강도, mock runtime, plugin 계약에 대한 자세한 내용: **[docs/architecture.md](docs/architecture.md)**.

---

<a id="rules-and-scoring"></a>

## 규칙과 점수 계산

<img src="assets/readme/quality-model.png" alt="dshq 품질 모델: 네 가지 차원, 세 가지 badge" width="100%" />

- **clean**: 관찰된 error가 없고, 점수 ≥ 90, 모든 차원이 테스트됨 (또는 `--allow-untested`)
- **warning**: error 없음, 70 ≤ 점수 < 90
- **broken**: error가 하나라도 있거나, 점수 < 70

15개 규칙, 점수 계산식, 증거 강도, `inferred` 엄격 모드: **[docs/rules.md](docs/rules.md)**.

---

## Report와 badge

<img src="assets/readme/badge-clean.svg" alt="dshq clean badge" />

```bash
node packages/cli/dist/index.js registry publish --report dshq-report.json --url http://127.0.0.1:4323
```

report JSON 전체 구조, badge 사용법, registry 게시: **[docs/report.md](docs/report.md)**.

---

## Registry와 엔터프라이즈 정책

`packages/registry`는 의존성 없는 Node HTTP 서비스입니다: report 저장, SVG badge, allowlist, 최소 점수, clean 게이트, 감사 로그를 모두 HTTP 계약으로 노출하며, 프로덕션에서는 Postgres / D1로 교체할 수 있습니다.

HTTP 엔드포인트, 엔터프라이즈 정책, 스토리지, 강한 격리, RBAC: **[docs/registry.md](docs/registry.md)**.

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
      - uses: Seramys/dshq@v1
        with:
          plugin: .
          profile: web
          matrix: "0.2.3,0.3.0"
          fail-on: error
```

action 입력 전체, PR 코멘트, 저장소 CI: **[docs/ci.md](docs/ci.md)**.

---

## 예제 plugin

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

실제 DSH 예제:

```powershell
$env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"
node packages/cli/dist/index.js doctor --plugin examples/real-plugin --real --allow-untested
node packages/cli/dist/index.js doctor --plugin examples/real-leaky --real --allow-untested
```

---

## 저장소 구조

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

## 개발과 테스트

```bash
npm install
npm run build
npm test
npm run typecheck
```

- `npm test`: 74개 통과, real-DSH 통합 테스트 1개는 기본적으로 건너뜁니다.
- 실제 DSH: `$env:DSHQ_TEST_REAL="1"; $env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"; npx vitest run packages/core/tests/real-dsh.test.ts`
- README 스크린샷 재생성: `node scripts/capture-readme.mjs` (Chrome과 `npm run dev:web` 실행 필요).

테스트, 비주얼 회귀, 패키지 관련 전체 안내: **[docs/testing.md](docs/testing.md)**.

---

## 로드맵

<img src="assets/readme/roadmap.ko.png" alt="dshq 로드맵" width="100%" />

---

## FAQ / 문제 해결

<details>
<summary><b>그냥 DSH plugin으로 해결하면 되지 않나요?</b></summary>

self-unload paradox 때문입니다. “plugin을 unload하는 일”을 테스트하는 코드는 테스트 대상 plugin 안에 존재할 수 없습니다. 잘못된 plugin은 프로세스를 죽일 수도 있고, CI에는 종료 코드가 필요하며, 버전 매트릭스에는 서로 다른 DSH 프로세스가 필요합니다.

</details>

<details>
<summary><b>`--real`에는 무엇이 필요한가요?</b></summary>

Node ≥ 24.9, 사용 가능한 `@deepseek-ai/dsh`, 그리고 plugin의 빌드된 JS 엔트리(`main` / `module`이 `.js` / `.mjs` / `.cjs`를 가리킴)가 필요합니다.

</details>

<details>
<summary><b>clean badge에 버전 매트릭스가 왜 필요한가요?</b></summary>

매트릭스가 없으면 `compatibility`는 `untested`입니다. 점수는 높을 수 있지만 버전 간 지원을 증명하지는 않습니다. `--matrix`를 실행하거나, `--allow-untested`를 명시적으로 허용해야 합니다.

</details>

<details>
<summary><b>dshq로 신뢰할 수 없는 plugin을 실행해도 되나요?</b></summary>

안전하지 않습니다. MVP는 best-effort 격리입니다: 임시 workspace, 임시 DSH home, 기본 네트워크 차단, timeout, 프로세스 트리 kill. **보안 경계가 아닙니다.**

</details>

더 많은 질문(데모 데이터, Windows 환경 변수, 원격 registry, OIDC): **[docs/faq.md](docs/faq.md)**.

---

## 보안과 한계

- **MVP는 best-effort 격리입니다**: 임시 workspace, 임시 DSH home, 기본 네트워크 차단, 리소스/시간 제한, 프로세스 트리 kill. report에는 `isolation: best-effort`가 표시됩니다.
- **보안 경계가 아닙니다**: 컨테이너 / Firecracker / gVisor는 엔터프라이즈 단계에 속하며, report에는 `isolation: sandbox`가 표시됩니다.
- **report는 기본적으로 마스킹되지 않습니다.** 경로에 포함된 사용자 이름이 그대로 남을 수 있으니, 게시 전에 확인하세요.
- **신뢰할 수 없는 PR에서 `--allow-network`를 자동으로 실행하지 마세요.**
- 기본 runtime은 Cordis 형태의 mock이며, `--real`은 실제 DSH 프로세스를 시작합니다.

---

<a id="contributing"></a>

## 기여하기

세 가지 종류의 기여를 환영합니다:

1. **규칙**: 새 규칙에는 ground truth와 최소 두 개의 예제 plugin이 필요합니다. 오탐을 어떻게 배제하는지는 issue에 설명해 주세요.
2. **예제**: 새로운 clean / leaky / broken plugin, 시나리오 YAML, real-plugin 적용 사례.
3. **문서와 비주얼**: README, 번역, 콘솔 스크린샷, 브랜드 자산.

제출 전에:

```bash
npm run build
npm test
npm run typecheck
```

> `schema v1`은 동결되었습니다. 새 필드는 minor 변경이고, 호환성을 깨는 변경은 v2입니다. rule ID는 릴리스 후 다시 사용하지 않습니다.

---

## 라이선스

MIT — 사용하고, 바꾸고, 그 위에 만들어도 됩니다. [LICENSE](LICENSE)를 참고하세요.

---

<div align="center">

**DSH plugin을 작성할 수 있는 사람은 많습니다. 감히 production에 올리는 사람은 적습니다.**<br>
dshq는 그 숫자를 늘립니다.

<sub>MIT License © dshq contributors</sub>

</div>

---

## English

**dshq** is the health-check center for DeepSeek Harness (DSH) plugins, built around five commands: **doctor, test, inspect, profile, and certify**. Most people start visually: install the DSHQ panel, restart DSH, and click “Run checkup” to see scores, dependency graphs, effect ledgers, and version matrices without opening a terminal. Developers and CI can run the same checks from the CLI to produce reports and badges and gate releases with an exit code. **Principle: the external runner is the judge, the DSH plugin is the dashboard, and `@dshq/core` is the law.** Read the full [English README](README.en.md).

**Other languages:** [中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)
