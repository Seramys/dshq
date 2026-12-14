# dshq v2.0.4

两条会误伤正常插件的误报，由 dsh-costacean 的作者定位并报告。

## 一、`session/event` 被探针用错了签名

真实模式的事件冒烟对所有订阅事件都发 `ctx.emit(event, {})`。但 `session/event` 的监听器签名是 `(session, event)`：

```ts
'session/event'(this: Scoped<Session>, session: Session, event: SessionEvent): void
```

`SessionEvent` 必带 `seq`。探针实际发出的是 `session = {}`、`event = undefined`，正常插件读 `event.seq` 就抛错，于是「探针不会构造这个事件」被记成插件缺陷。

现在探针把需要真实 session 上下文的事件（`session/event`、`session/created`、`session/disposed`）跳过，**并在场景结果里写明跳过了什么**：

```
PASS · 已发射 0 个事件，成功调用 0/0 个工具，没有报错，
       跳过 session/event（探针无法构造真实的 session 上下文）
```

没有伪造假 session：在假数据上跑出的结论只会误导人。

## 二、加载耗时把宿主启动算成了插件耗时

`perf/load-time-budget` 用的算法是 `active.t - probeLoad.t`，而 `probe/load` 写在探针启动时。所以这个数字包含了探针注入 → Cordis 启动 → 整棵宿主插件树加载 → 目标插件 `apply()`。

真实事件日志是决定性的：

```
probe/load            t = …209764
dsh-costacean loading +1676ms
dsh-costacean active  +1689ms
```

插件自己只用了 **13ms**，剩下 1676ms 全是宿主启动。500ms 的预算对任何真实插件都不现实。

现在改成 `active.t - loading.t`，只算插件自己从 `loading` 到 `active` 这一段。老探针没有 `loading` 快照时退回旧口径，但会置 `loadTimeIncludesHostBoot: true`，规则层看到这个标记就不扣分。

## 重扫 dsh-costacean@0.1.1

| | 修复前 | 修复后 |
|---|---|---|
| `loadTimeMs` | 1689 | **24** |
| `perf/load-time-budget` | warn | **消失** |
| `auto/scenario` | error | **pass** |
| score | 95 | **96 / clean** |

## 验证

- `npm run build`、`npm run typecheck`、`npm test`（217 通过 / 3 跳过）全部通过。
- `real-ledger.test.ts` 新增两条回归：`loading → active` 口径；无 `loading` 快照时置标记且规则不扣分。
- 真实重扫：`node packages/cli/dist/index.js doctor --plugin <dsh-costacean> --real`。
