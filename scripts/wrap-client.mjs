import { readFile, writeFile } from 'node:fs/promises'

/**
 * DSH's web client does not load plain ESM. Every client module is a CJS-ish
 * factory registered on `window.__ModuleLoader__`, for example:
 *
 *   window.__ModuleLoader__.load({ id: `@scope/pkg`, factory: require => { ... } })
 *
 * tsup emits CJS for us; this script wraps that output in the loader call so
 * the DSH web app can execute the client half.
 */
const id = process.argv[2]
const input = process.argv[3]
const output = process.argv[4]
if (!id || !input || !output) {
  console.error('usage: wrap-client.mjs <moduleId> <input.cjs> <output.js>')
  process.exit(1)
}

const code = await readFile(input, 'utf8')
const wrapped = `window.__ModuleLoader__.load({id:\`${id}\`,factory:require=>{var module={exports:{}};var exports=module.exports;${code}
return module.exports}});
`
await writeFile(output, wrapped, 'utf8')
console.log(`wrapped ${input} -> ${output} (${wrapped.length} bytes)`)
