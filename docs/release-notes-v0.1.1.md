# dshq v0.1.1 — Quality gate & certification for DSH plugins

> It boots ≠ it unloads cleanly.

**v0.1.1 is the install fix + positioning release.** The panel package now declares `dsh.bundle` and ships `cordis.patch.yml`, so `dsh plugin add @dshq/dsh-plugin` actually activates the panel. The earlier 0.1.0 build declared only `dsh.client`, which DSH installs as a plain dependency and never activates.

## What changed

- `@dshq/dsh-plugin` now declares `dsh.bundle` and includes `cordis.patch.yml`.
- The panel activates automatically after **Plugins → Add plugin → `@dshq/dsh-plugin`**; no manual `cordis.patch.yml` edit.
- README and npm metadata now position dshq as the **quality gate & certification** layer for DSH plugins: real unload, effect leaks, lifecycle, HMR, cross-version matrix, score, badge, CI gate and registry.
- New hero and social preview: **能启动 ≠ 能卸载 / 能加载 ≠ 能上生产**.
- The composite GitHub Action can be pinned at `Seramys/dshq@v1`; it runs `dshq doctor` and outputs `score`, `badge`, `errors`, `warnings`.

## Install

```bash
dsh plugin --profile desktop add @dshq/dsh-plugin@0.1.1
```

Or in DSH: **Plugins → Add plugin → `@dshq/dsh-plugin` → restart → Settings → DSHQ**.

## 说明

If you installed the earlier 0.1.0 build and the panel never appeared, remove any manual patch row you added, then install 0.1.1. The bundle now carries the row.

## Links

- Repo: <https://github.com/Seramys/dshq>
- Report schema v1 and docs: <https://github.com/Seramys/dshq/tree/main/docs>
- License: MIT
