/**
 * Regenerate packages/dsh-plugin/src/qmark-data.ts from the chosen brand mark.
 *
 *   node scripts/gen-qmark-data.mjs
 *
 * The source of truth is brand/dshq/png/qmark-96.png (the Q-ring + whale mark).
 * Never hand-edit qmark-data.ts: the sidebar icon must match the plugin icon.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'brand', 'dshq', 'png', 'qmark-96.png')
const target = path.join(root, 'packages', 'dsh-plugin', 'src', 'qmark-data.ts')

const uri = `data:image/png;base64,${readFileSync(source).toString('base64')}`
writeFileSync(
  target,
  [
    '// Generated from brand/dshq/png/qmark-96.png — the chosen Q + whale mark.',
    '// Regenerate with: node scripts/gen-qmark-data.mjs',
    'export const QMARK_DATA_URI =',
    `  ${JSON.stringify(uri)}`,
    '',
  ].join('\n'),
  'utf8',
)
console.log(`qmark-data.ts ← ${path.relative(root, source)} (${uri.length} bytes)`)
