# dshq v0.1.8

真实模式又修了两处。

- `dsh plugin add` 会把声明了 `dsh.bundle` 的包写进 `dsh.profile.bundles`，而 patch 又 `insert` 一次，同一个插件被加载两遍，重启时报 `cannot create effect on inactive context`。现在安装后从 `bundles` 里移除该条目，只保留 patch 的显式 `insert`。
- `node:*-slim` 镜像不带 CA 证书，插件里读 `/etc/ssl/certs` 会报错，被误判成加载失败。现在用 Node 自带的 CA 包写进一个独立命名卷，运行时只读挂到 `/etc/ssl/certs`。
