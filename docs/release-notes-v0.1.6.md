# dshq v0.1.6

沙箱三档隔离：Docker 容器 → WSL2（bubblewrap / unshare）→ 尽力隔离。

`dshq sandbox doctor` 会打印每一层的检测结果：

```bash
dshq sandbox doctor
dshq sandbox doctor --json
```

| 层 | 条件 | 隔离手段 |
| --- | --- | --- |
| 1 | Docker / Podman daemon 可用 | 容器：只读挂载、`--cap-drop ALL`、`--network none`、CPU/内存/PID 限额 |
| 2 | WSL2 + bubblewrap | VM + 命名空间：只读根、独立 PID/NET、默认断网 |
| 2b | WSL2，bwrap 装不上 | 退回 `unshare -Urmpf` |
| 3 | 都没有 | 退回 best-effort，报告里写一条 `runtime/sandbox` 警告 |

沙箱内会装一份 Linux 版 DSH，因为宿主上的 `dsh.cmd` 在容器里跑不了。
