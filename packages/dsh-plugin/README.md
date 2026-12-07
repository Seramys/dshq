# @dshq/dsh-plugin

**DSHQ — the quality gate for DeepSeek Harness (DSH) plugins.**

A sidebar/settings panel plus a local console: workspace score, dependency graph, effect ledger, scenario trace, findings and the DSH version matrix. One click runs a factory inspection; no terminal required for day-to-day use.

> It boots ≠ it unloads cleanly. dshq checks what a plugin leaves behind after unload — effect leaks, lifecycle order, HMR residue — and runs the same load/unload check across DSH versions.

## Install in DSH

1. Open **DSH → Plugins → Add plugin**.
2. Enter `@dshq/dsh-plugin` and install.
3. Restart DeepSeek Harness.
4. Open **Settings → DSHQ**, click **Run checkup**.

Or from the CLI:

```bash
dsh plugin --profile desktop add @dshq/dsh-plugin
dsh plugin --profile web add @dshq/dsh-plugin
```

The package declares `dsh.bundle` (see `cordis.patch.yml`), so `dsh plugin add` activates the panel automatically. The panel starts the local console at `127.0.0.1:4322` automatically. Set `DSHQ_AUTOSTART=0` to disable auto-start.

## What you get

- workspace score and trend, per-plugin **clean / warning / broken** badges
- dependency graph, effect ledger, scenario trace, findings and fixes
- DSH version matrix (load/unload across versions)
- one-click **Re-run checkup** and **Run version matrix**
- `report.json` schema v1, SVG badge and CI exit code

## Links

- Main README: <https://github.com/Seramys/dshq>
- Full docs: <https://github.com/Seramys/dshq/tree/main/docs>
- License: MIT
