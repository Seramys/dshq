import ts from 'typescript'
import type { LeakRisk, SpawnSite } from './types.js'

export interface AstEvent {
  name: string
  line: number
}

export interface AstFindings {
  events: AstEvent[]
  spawns: SpawnSite[]
  leakRisks: LeakRisk[]
  /** 解析失败时调用方可以退回正则扫描。 */
  failed: boolean
}

const FUNCTION_KINDS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.FunctionExpression,
  ts.SyntaxKind.ArrowFunction,
  ts.SyntaxKind.MethodDeclaration,
  ts.SyntaxKind.Constructor,
  ts.SyntaxKind.GetAccessor,
  ts.SyntaxKind.SetAccessor,
])

function isFunctionLike(node: ts.Node): boolean {
  return FUNCTION_KINDS.has(node.kind)
}

function lineOf(sourceFile: ts.SourceFile, node: ts.Node): number {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
}

function calleeName(call: ts.CallExpression): string | undefined {
  const callee = call.expression
  if (ts.isIdentifier(callee)) return callee.text
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text
  return undefined
}

function receiverText(call: ts.CallExpression, sourceFile: ts.SourceFile): string {
  const callee = call.expression
  return ts.isPropertyAccessExpression(callee) ? callee.expression.getText(sourceFile) : ''
}

/** `x?.addEventListener(...)` 的 callee 是 PropertyAccessChain，不是 PropertyAccessExpression。 */
function propertyParts(
  expression: ts.Expression,
): { receiver: ts.Expression; name: string } | undefined {
  if (ts.isPropertyAccessExpression(expression)) {
    return { receiver: expression.expression, name: expression.name.text }
  }
  if (ts.isElementAccessExpression(expression) && ts.isStringLiteral(expression.argumentExpression)) {
    return { receiver: expression.expression, name: expression.argumentExpression.text }
  }
  return undefined
}

/** 去掉 `(x)`、`x as T`、`x!` 这些不改变运行对象的包装。 */
function unwrap(expression: ts.Expression): ts.Expression {
  let current = expression
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression
  }
  return current
}

/** `child_process.exec(...)` / `require('node:child_process').execFile(...)` 都算。 */
function isChildProcessReceiver(expression: ts.Expression, sourceFile: ts.SourceFile): boolean {
  const text = expression.getText(sourceFile)
  if (text === 'child_process') return true
  return /child_process['"]?\s*\)?$/.test(text)
}

function hasOnceOption(call: ts.CallExpression): boolean {
  for (const argument of call.arguments) {
    if (!ts.isObjectLiteralExpression(argument)) continue
    for (const property of argument.properties) {
      if (!ts.isPropertyAssignment(property)) continue
      const name = property.name.getText()
      if (name === 'once' && property.initializer.getText() === 'true') return true
      if (name === 'signal') return true
    }
  }
  return false
}

function nearestScope(node: ts.Node, sourceFile: ts.SourceFile): ts.Node {
  let current: ts.Node | undefined = node.parent
  while (current) {
    if (isFunctionLike(current)) return current
    current = current.parent
  }
  return sourceFile
}

type CleanupKind = 'timer' | 'listener' | 'process' | 'worker'

function cleanupKindOf(call: ts.CallExpression): CleanupKind | undefined {
  const name = calleeName(call)
  if (!name) return undefined
  if (name === 'clearInterval' || name === 'clearTimeout') return 'timer'
  if (name === 'removeEventListener') return 'listener'
  if (name === 'terminate') return 'worker'
  if (name === 'off' || name === 'removeListener') {
    if (call.expression.getText().startsWith('process.')) return 'process'
  }
  return undefined
}

function collectCleanups(scope: ts.Node): Set<CleanupKind> {
  const found = new Set<CleanupKind>()
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const kind = cleanupKindOf(node)
      if (kind) found.add(kind)
    }
    ts.forEachChild(node, visit)
  }
  visit(scope)
  return found
}

export function analyzeAst(
  content: string,
  file: string,
  fileName = file,
): AstFindings {
  const kind = file.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : file.endsWith('.jsx')
      ? ts.ScriptKind.JSX
      : file.endsWith('.ts')
        ? ts.ScriptKind.TS
        : ts.ScriptKind.JS
  const sourceFile = ts.createSourceFile(fileName, content, ts.ScriptTarget.Latest, true, kind)
  const parseDiagnostics =
    (sourceFile as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics ?? []
  const lines = content.split(/\r?\n/)
  const events: AstEvent[] = []
  const spawns: SpawnSite[] = []
  const leakRisks: LeakRisk[] = []
  const riskKeys = new Set<string>()
  const cleanupCache = new Map<ts.Node, Set<CleanupKind>>()

  const consts = new Map<string, ts.Expression>()
  const resolved = new Map<string, string>()
  const resolving = new Set<string>()

  const collectConsts = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      consts.set(node.name.text, node.initializer)
    }
    ts.forEachChild(node, collectConsts)
  }
  collectConsts(sourceFile)

  const evaluateString = (expression: ts.Expression): string | undefined => {
    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
      return expression.text
    }
    if (ts.isParenthesizedExpression(expression)) return evaluateString(expression.expression)
    if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = evaluateString(expression.left)
      const right = evaluateString(expression.right)
      if (left !== undefined && right !== undefined) return left + right
      return undefined
    }
    if (ts.isIdentifier(expression)) {
      if (resolved.has(expression.text)) return resolved.get(expression.text)
      if (resolving.has(expression.text)) return undefined
      const initializer = consts.get(expression.text)
      if (!initializer) return undefined
      resolving.add(expression.text)
      const value = evaluateString(initializer)
      resolving.delete(expression.text)
      if (value !== undefined) resolved.set(expression.text, value)
      return value
    }
    return undefined
  }

  const pushRisk = (node: ts.Node, risk: LeakRisk) => {
    const key = `${risk.kind}:${risk.line}:${risk.snippet}`
    if (riskKeys.has(key)) return
    riskKeys.add(key)
    leakRisks.push(risk)
  }

  const cleanupsFor = (node: ts.Node): Set<CleanupKind> => {
    const scope = nearestScope(node, sourceFile)
    let cleanups = cleanupCache.get(scope)
    if (!cleanups) {
      cleanups = collectCleanups(scope)
      cleanupCache.set(scope, cleanups)
    }
    return cleanups
  }

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const name = calleeName(node)
      const line = lineOf(sourceFile, node)
      const snippet = lines[line - 1]?.trim() ?? ''

      if (name === 'on' || name === 'once') {
        const owner = receiverText(node, sourceFile)
        if (owner === 'ctx' || owner === 'this.ctx') {
          const event = node.arguments[0] ? evaluateString(node.arguments[0]) : undefined
          if (event) events.push({ name: event, line })
        }
      }

      const processCall = [
        'spawn',
        'exec',
        'execFile',
        'spawnSync',
        'execSync',
        'execFileSync',
      ].includes(name ?? '')
      const isBare = ts.isIdentifier(node.expression)
      const parts = propertyParts(node.expression)
      if (processCall && (isBare || (parts && isChildProcessReceiver(parts.receiver, sourceFile)))) {
        spawns.push({ file, line, snippet })
      }

      const receiver = receiverText(node, sourceFile)
      if (name === 'setInterval') {
        if (!cleanupsFor(node).has('timer')) pushRisk(node, { file, line, snippet, kind: 'timer' })
      } else if (name === 'addEventListener') {
        const signalReceiver = /signal|abort/i.test(receiver)
        if (!signalReceiver && !hasOnceOption(node) && !cleanupsFor(node).has('listener')) {
          pushRisk(node, { file, line, snippet, kind: 'listener' })
        }
      } else if (name === 'on' && /^process\./.test(node.expression.getText(sourceFile))) {
        if (!cleanupsFor(node).has('process')) pushRisk(node, { file, line, snippet, kind: 'process' })
      }
    }

    if (ts.isNewExpression(node)) {
      const name = node.expression.getText(sourceFile)
      if (name === 'Worker' || name === 'globalThis.Worker') {
        const line = lineOf(sourceFile, node)
        const snippet = lines[line - 1]?.trim() ?? ''
        if (!cleanupsFor(node).has('worker')) {
          pushRisk(node, { file, line, snippet, kind: 'worker' })
        }
      }
    }

    const globalParts =
      ts.isPropertyAccessExpression(node) || ts.isPropertyAccessChain(node)
        ? propertyParts(node)
        : undefined
    if (globalParts && unwrap(globalParts.receiver).getText(sourceFile) === 'globalThis') {
      const parent = node.parent
      const isCallee =
        (ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression === node
      // `globalThis.x = 1` 是写入全局状态；读/调用不算泄漏风险。
      const isWrite =
        ts.isBinaryExpression(parent) &&
        parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        parent.left === node
      if (!isCallee && isWrite) {
        const line = lineOf(sourceFile, node)
        const snippet = lines[line - 1]?.trim() ?? ''
        pushRisk(node, { file, line, snippet, kind: 'global' })
      }
    }

    ts.forEachChild(node, visit)
  }
  visit(sourceFile)

  return {
    events,
    spawns,
    leakRisks,
    failed: parseDiagnostics.length > 0,
  }
}
