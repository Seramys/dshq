# dshq v0.1.7

真实模式的几处修正。

- 插件改用 `npm pack` 打成 tarball 再安装。链接目录安装时插件留在 profile 之外，`import '@deepseek-ai/...'` 解析不到宿主包，会卡在 `did not reach active`。
- 清理临时目录失败（Windows 上容器刚退出时目录被占用）不再算体检失败。
- 文件变更热重载没在时间窗口内触发时，标为“未验证”而不是错误。没观测到重载不等于插件会崩。
