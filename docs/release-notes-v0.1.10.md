# dshq v0.1.10

## 真实模式：修掉两个会让插件永远等不到 active 的缺陷

1. **压缩产物的插件名解析不出来。** 插件打包后导出常写成 `export { Mt as apply, Tt as name }`，插件名在局部变量 `Tt` 里。之前只认 `var name = "…"` 这种形状，解析失败就拿包名当候选；可 fiber 用的是导出名（`cost-meter`），包名是 `dsh-cost-meter`，两边对不上，dshq 等满 60 秒也等不到 active。
2. **Windows 上的挂载路径。** docker 通过 execa 直接 spawn，不经过 shell，`C:\...` 的反斜杠不会被转换，dockerd 报 `The system cannot find the file specified`，容器根本起不来。现在挂载路径统一转成 `C:/...`。

## 验证

`dsh-cost-meter` 在 Docker 沙箱里从 69 / broken 变成 99 / clean：44 个 effect、0 泄漏。剩下两条告警是它自己的外部进程和加载耗时。
