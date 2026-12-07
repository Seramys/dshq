# 报告与徽章

> 完整的 report JSON、SVG 徽章与 registry 发布。
>
> 返回 [README](../README.md)。

## 报告与徽章

一份 report 就是一份可存档、可比较、可发布的证据：

```json
{
  "schemaVersion": 1,
  "plugin": { "name": "dsh-weather-clean", "version": "1.2.0", "path": "examples/clean-plugin" },
  "environment": { "dshVersion": "0.3.1", "node": "22.23.2", "os": "win32-x64" },
  "isolation": "best-effort",
  "runtime": "dsh",
  "score": 94,
  "badge": "clean",
  "coverage": {
    "correctness": "tested",
    "compatibility": "tested",
    "performance": "tested",
    "security": "tested"
  },
  "dimensions": { "correctness": 96, "compatibility": 100, "performance": 88, "security": 92 },
  "stats": { "files": 3, "nodes": 6, "edges": 5, "effects": 5, "leaked": 0, "loadTimeMs": 412 },
  "findings": [
    {
      "ruleId": "perf/load-time-budget",
      "severity": "warn",
      "evidenceStrength": "observed",
      "message": "加载耗时 412ms，接近预算 500ms",
      "fix": "把初始化推迟到首次调用，或减少同步注册。"
    }
  ],
  "generatedAt": "2026-12-07T12:00:00.000Z"
}
```

### 徽章

<img src="../assets/readme/badge-clean.svg" alt="dshq clean badge" />

把 `badge.svg` 加进 README：

```md
[![dshq](https://your-registry.example.com/badge/your-plugin.svg)](https://github.com/Seramys/dshq)
```

### 发布到 registry

```bash
node packages/registry/dist/server.js
node packages/cli/dist/index.js registry publish --report dshq-report.json --url http://127.0.0.1:4323
node packages/cli/dist/index.js registry list --url http://127.0.0.1:4323
```

---

