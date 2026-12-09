/**
 * 确认 dshq 真的进了公共插件索引。
 *
 *   node scripts/check-index.mjs             # 查 dsh-plugin-catalog
 *   node scripts/check-index.mjs --wait 600  # 最多等 10 分钟（每 60 秒重试）
 *
 * 为什么不能合并完就以为收录了：
 *
 * - 站点页面（awesome-dsh-plugin.com）在合并触发的 build 里就会更新；
 * - `dsh-plugin-catalog` 这个 npm 包只在**每日定时任务**里发布
 *   （build-site.yml 里 `if: schedule || workflow_dispatch`），合并不会触发。
 *
 * 所以合并当天索引里查不到是正常的，等当晚的 nightly。这个脚本用来区分
 * “还没到 nightly”和“真的被跳过了”。
 */
const INDEX_URL = 'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json'
const NEEDLE = 'dshq'

const waitArg = process.argv.indexOf('--wait')
const waitSeconds = waitArg >= 0 ? Number(process.argv[waitArg + 1] ?? 600) : 0
const deadline = Date.now() + waitSeconds * 1000

async function check() {
  const response = await fetch(INDEX_URL, { headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`索引下载失败：HTTP ${response.status}`)
  const json = await response.json()
  const entries = Array.isArray(json) ? json : (json.plugins ?? json.entries ?? [])
  const hits = entries.filter((entry) =>
    JSON.stringify(entry).toLowerCase().includes(NEEDLE),
  )
  return { total: entries.length, hits }
}

for (;;) {
  try {
    const { total, hits } = await check()
    if (hits.length) {
      console.log(`✓ dshq 在索引里（${total} 条中 ${hits.length} 条命中）`)
      for (const hit of hits.slice(0, 3)) {
        console.log(`  ${hit.title ?? hit.name} — ${hit.homepage ?? hit.repository?.url ?? ''}`)
      }
      process.exit(0)
    }
    console.log(`… 索引 ${total} 条，还没有 dshq`)
  } catch (error) {
    console.log(`… 查询失败：${error instanceof Error ? error.message : String(error)}`)
  }
  if (Date.now() >= deadline) {
    console.error('✗ 索引里仍然没有 dshq（合并后重建有延迟，过一段时间再跑）')
    process.exit(1)
  }
  await new Promise((resolve) => setTimeout(resolve, 60_000))
}
