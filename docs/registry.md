# Registry 与企业策略

> HTTP 契约、企业策略、存储、硬隔离与 RBAC。
>
> 返回 [README](../README.md)。

## Registry 与企业策略

`packages/registry` 是一个零依赖的 Node HTTP 服务：

```bash
npm run build:registry
node packages/registry/dist/server.js
# or: npm run dev:registry
```

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/health` | 健康检查 |
| POST | `/api/reports` | 发布 report（可选 token） |
| GET | `/api/plugins` | 插件列表（最新版本） |
| GET | `/api/reports/:plugin` | 最新报告 |
| GET | `/api/reports/:plugin/:version` | 指定版本 |
| GET | `/badge/:plugin.svg` | SVG 徽章 |
| GET | `/api/enterprise/policy` | 当前策略（read 权限） |
| PUT | `/api/enterprise/policy` | 更新策略（admin token） |
| GET | `/api/enterprise/audit` | 最近 100 条审计（read 权限） |
| GET | `/api/enterprise/status` | 策略 + 插件 + 审计摘要 |

发布时会执行企业策略：

- `allowlist` 非空时，只允许名单内的插件。
- `minScore`：低于最低分的报告拒绝。
- `requireClean`：只允许 `clean` 徽章。
- 每次发布 / 策略变更写入 `data/audit.json`（记录 `actor` 角色）；报告存 `data/reports.json`，策略存 `data/policy.json`，全部原子写入。
- 审计保留条数由 `DSHQ_REGISTRY_AUDIT_MAX` 控制（默认 1000）。
- 生产环境可以把 JSON 存储替换为 Postgres / D1；HTTP 契约不变。

### 存储：文件或 Postgres

```powershell
# 默认：JSON 文件（data/reports.json）
node packages/registry/dist/server.js

# Postgres
npm install pg   # 可选依赖，按需安装
$env:DSHQ_STORE='postgres'
$env:DSHQ_DATABASE_URL='postgres://user:pass@host:5432/dshq'
node packages/registry/dist/server.js
```

- 表结构自动创建：`dshq_reports`（报告）+ `dshq_kv`（策略/审计）；
- 没装 `pg` 时会明确报错，不会静默退回文件；
- 策略与审计都通过同一存储适配器读写，文件模式仍是 `data/policy.json` / `data/audit.json`。

### 硬隔离（容器）

```powershell
dshq doctor --plugin ./my-plugin --real --sandbox
```

- 后端按可用性自动选择：Docker → Podman → bubblewrap（Linux 轻量沙箱）；
- 首次使用会检查镜像是否在本地，缺失时自动拉取并给出说明；
- `DSHQ_SANDBOX_BACKEND` 可指定后端；
- 容器里跑真实 DSH：插件目录只读挂载、临时目录可写、`--cap-drop ALL`、`no-new-privileges`、
  CPU/内存/进程数限制、默认断网（`--allow-network` 才放开）；
- 没有容器运行时会**明确报错**，不会假装隔离成功；
- 报告里的 `isolation` 会写成 `sandbox`。

### 远程 / RBAC

默认只监听 `127.0.0.1`，没有 token 时仅本机可用。远程部署：

```powershell
$env:DSHQ_REGISTRY_HOST='0.0.0.0'
$env:DSHQ_REGISTRY_TOKENS='{"read":"<read>","publish":"<publish>","admin":"<admin>"}'
$env:DSHQ_REGISTRY_REQUIRE_READ='1'  # 可选：读也需要 token
node packages/registry/dist/server.js
```

- `read`：GET 报告 / 策略 / 审计。
- `publish`：read + POST 报告。
- `admin`：publish + 修改策略。
- 远程监听且没有任何 token 时会**拒绝启动**，避免裸奔。
- 网页端「设置 → 注册表连接」可以填地址和 token（只存本机 localStorage）。
- CLI：`dshq registry publish --url <url> --token <publish/admin>`。

### 环境与动作权限

策略从「一个全局门槛」扩展为场景级授权：

```json
{
  "minScore": 70,
  "environments": {
    "production": { "minScore": 95, "requireClean": true, "roles": ["admin"] },
    "staging": { "minScore": 80, "roles": ["publish", "admin"] }
  },
  "actions": {
    "publish": { "roles": ["publish", "admin"] },
    "deploy": { "roles": ["admin"] },
    "run-real": { "roles": ["admin"] }
  }
}
```

- 发布时带 `X-DSHQ-Environment: production` 就走该环境的规则；未登记的环境直接拒绝；
- `POST /api/enterprise/authorize` 给 CI 用：`{action, environment, plugin, score, badge}` → 放行/拒绝并写审计；
- CLI：`dshq registry authorize --action deploy --environment production --plugin x --score 92`，
  退出码 0 放行 / 3 拒绝 / 2 调用失败；
- 本地开放模式（无 token/OIDC）按 `open` 处理：不做角色限制，但分数/徽章/白名单照样生效；
- 企业页可以增删环境、单独调门槛、勾选每个环境和动作允许的角色。

---

