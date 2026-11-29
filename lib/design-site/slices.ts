// Cuts one part out of the files it shares with other parts (design docs,
// 29 Nov 2026): a component's own declarations out of a .tsx file, and the
// CSS rules for its classes out of a stylesheet. Plain text work on the
// repository's own formatting: every top-level declaration starts in column
// 0. tests/unit/design-site-slices.test.ts runs it against the kit.

export type Block = {
  name: string
  exported: boolean
  /** function, const, type, interface, class or enum. */
  kind: string
  /** The first and last line in the file, counted from 1. */
  start: number
  end: number
  text: string
}

const DECLARATION = /^(export\s+)?(?:default\s+)?(?:async\s+)?(function|const|let|type|interface|class|enum)\s+([A-Za-z_$][\w$]*)/
const COMMENT_LINE = /^(\/\/|\/\*|\s\*|\*\/)/

/** A file's top-level declarations, each with the comment above it. */
export function topLevelBlocks(source: string): Block[] {
  const lines = source.split("\n")
  const starts: { line: number; from: number; match: RegExpExecArray }[] = []
  lines.forEach((text, line) => {
    const match = DECLARATION.exec(text)
    if (!match) return
    // The comment straight above belongs to the declaration.
    let from = line
    while (from > 0 && COMMENT_LINE.test(lines[from - 1])) from--
    starts.push({ line, from, match })
  })
  return starts.map(({ from, match }, i) => {
    let end = (starts[i + 1]?.from ?? lines.length) - 1
    while (end > from && lines[end].trim() === "") end--
    return {
      name: match[3],
      exported: Boolean(match[1]),
      kind: match[2],
      start: from + 1,
      end: end + 1,
      text: lines.slice(from, end + 1).join("\n"),
    }
  })
}

/** The names a file gives from another file: export { ChoiceTiles, Row as Line } from "./controls". Types are left out. */
export function reExports(source: string): { name: string; original: string; from: string }[] {
  const found: { name: string; original: string; from: string }[] = []
  for (const list of source.matchAll(/^export\s*\{([^}]+)\}\s*from\s*"([^"]+)"/gm)) {
    for (const entry of list[1].split(",")) {
      const match = /^\s*(?!type\s)([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?\s*$/.exec(entry)
      if (match) found.push({ name: match[2] ?? match[1], original: match[1], from: list[2] })
    }
  }
  return found
}

const WORD = /[A-Za-z_$][\w$]*/g

/** The words a piece of code holds: names of anything it could use. */
export function wordsIn(text: string): Set<string> {
  return new Set(text.match(WORD) ?? [])
}

/**
 * The blocks with these names and every block of the same file they use, in
 * the file's order. `deep` false stops at the named blocks.
 */
export function blocksFor(blocks: readonly Block[], names: Iterable<string>, deep = true): Block[] {
  const byName = new Map(blocks.map((block) => [block.name, block]))
  const taken = new Set<string>()
  const queue = [...names].filter((name) => byName.has(name))
  while (queue.length) {
    const name = queue.pop()!
    if (taken.has(name)) continue
    taken.add(name)
    if (!deep) continue
    for (const word of wordsIn(byName.get(name)!.text)) if (byName.has(word) && !taken.has(word)) queue.push(word)
  }
  return blocks.filter((block) => taken.has(block.name))
}

type CssItem = { prelude: string; body: string; text: string; line: number }

/** The top-level rules and at-rules of a stylesheet, or of an at-rule's body. Comments are dropped. */
export function cssItems(source: string, firstLine = 1): CssItem[] {
  const items: CssItem[] = []
  let i = 0
  let line = firstLine
  let start = -1
  let startLine = line
  let open = -1
  let depth = 0
  while (i < source.length) {
    const char = source[i]
    if (char === "/" && source[i + 1] === "*") {
      const close = source.indexOf("*/", i + 2)
      const end = close === -1 ? source.length : close + 2
      line += source.slice(i, end).split("\n").length - 1
      i = end
      continue
    }
    if (char === '"' || char === "'") {
      let j = i + 1
      while (j < source.length && source[j] !== char) j += source[j] === "\\" ? 2 : 1
      if (start === -1) {
        start = i
        startLine = line
      }
      i = j + 1
      continue
    }
    if (char === "\n") line++
    if (start === -1 && !/\s/.test(char) && char !== "}") {
      start = i
      startLine = line
    }
    if (char === "{") {
      if (depth === 0) open = i
      depth++
    } else if (char === "}") {
      depth--
      if (depth === 0 && start !== -1) {
        items.push({ prelude: source.slice(start, open).trim(), body: source.slice(open + 1, i), text: source.slice(start, i + 1), line: startLine })
        start = -1
      }
    } else if (char === ";" && depth === 0) {
      // A statement with no block (@import, @charset): not a rule.
      start = -1
    }
    i++
  }
  return items
}

const CLASS = /\.(-?[_a-zA-Z][\w-]*)/g
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "")

/** Every class a stylesheet names in a selector. */
export function classesInCss(source: string): Set<string> {
  const found = new Set<string>()
  const read = (items: CssItem[]) => {
    for (const item of items) {
      if (item.prelude.startsWith("@")) {
        if (/^@(media|container|supports|layer)/.test(item.prelude)) read(cssItems(item.body))
        continue
      }
      for (const match of item.prelude.matchAll(CLASS)) found.add(match[1])
    }
  }
  read(cssItems(source))
  return found
}

const selectorHas = (selector: string, classes: ReadonlySet<string>) => [...selector.matchAll(CLASS)].some((match) => classes.has(match[1]))

const PLAIN_CLASS = /[a-z][a-z0-9]*(?:-[a-z0-9]+)+/g
// A class with a made part in its middle: kit-${kind}-row in a template is kit-sw-row and kit-ck-row.
const MADE_CLASS = /([a-z][a-z0-9]*(?:-[a-z0-9]+)*-)\$\{[^}]*\}((?:-[a-z0-9]+)+)/g

/**
 * The classes of a stylesheet that a piece of code names: written out, or
 * built in a template with one made part between a written start and end. A
 * template that ends in its made part (gf-${layout}) names no class here: it
 * would match every class with that start.
 */
export function classesNamed(code: string, inCss: ReadonlySet<string>): Set<string> {
  const named = new Set((code.match(PLAIN_CLASS) ?? []).filter((name) => inCss.has(name)))
  for (const made of code.matchAll(MADE_CLASS)) {
    const fits = new RegExp("^" + made[1] + "[a-z0-9]+" + made[2] + "$")
    for (const name of inCss) if (fits.test(name)) named.add(name)
  }
  return named
}

/**
 * The rules of a stylesheet whose selectors name one of these classes: plain
 * rules, the matching rules inside @media and @container, and the keyframes
 * those rules run. Null when nothing matches.
 */
export function cssFor(source: string, classes: ReadonlySet<string>): { text: string; lines: number } | null {
  const items = cssItems(source)
  const kept: string[] = []
  const later: { name: string; text: string }[] = []
  for (const item of items) {
    if (!item.prelude.startsWith("@")) {
      if (selectorHas(item.prelude, classes)) kept.push(withoutComments(item.text).trim())
      continue
    }
    const keyframes = /^@keyframes\s+([\w-]+)/.exec(item.prelude)
    if (keyframes) {
      later.push({ name: keyframes[1], text: item.text.trim() })
      continue
    }
    if (!/^@(media|container|supports|layer)/.test(item.prelude)) continue
    const inner = cssItems(item.body)
      .filter((rule) => !rule.prelude.startsWith("@") && selectorHas(rule.prelude, classes))
      .map((rule) => `  ${withoutComments(rule.text).trim()}`)
    if (inner.length) kept.push(`${item.prelude} {\n${inner.join("\n")}\n}`)
  }
  if (kept.length === 0) return null
  const body = kept.join("\n")
  for (const frames of later) if (new RegExp(`\\b${frames.name}\\b`).test(body)) kept.push(frames.text)
  const text = kept.join("\n")
  return { text, lines: text.split("\n").length }
}

