import "server-only"

import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { Fragment, isValidElement, type ReactNode } from "react"

import { ICONS, type IconName } from "@/components/icons/registry"
import { DESIGN_ORIGIN } from "@/lib/site-hosts"

import { PART_GROUPS, PARTS, findPart, partsIn, type Part } from "./catalog"
import { HOME_RULES, HOME_TITLE, HOME_LEAD } from "./home"
import { blocksFor, classesInCss, classesNamed, cssFor, reExports, topLevelBlocks, wordsIn, type Block } from "./slices"

// The design system as small pages (design docs, 29 Nov 2026), read from the
// code itself. One tree of paths feeds the design site's pages, llms.txt and
// the MCP server:
//
//   (start)                 the top rules and the four lists
//   parts                   every part's name, by group
//   parts/<id>              one part: what it is, its import, where to go next
//   parts/<id>/example      the part's example on the design site
//   parts/<id>/code         the part's own code and CSS, cut out of shared files
//   rules                   the rule files that DESIGN.md lists (design/)
//   rules/<section>[/<sub>] one section
//   tokens, tokens/values   the token names; their values
//   icons, icons/<name>     the icon names; one icon's SVG
//
// A page is small and names the paths to open next, so an AI reads only what
// it needs. The files travel with the functions that read them
// (next.config.ts, outputFileTracingIncludes); each is read once per server
// instance.

export type Doc = { path: string; title: string; text: string }

const cache = new Map<string, Promise<string>>()

/** A file from the repository root, or null when it is not there. */
export function repoFile(path: string): Promise<string | null> {
  if (path.includes("..")) return Promise.resolve(null)
  let read = cache.get(path)
  if (!read) {
    // Not traced from here: next.config.ts lists the files these functions read
    // (outputFileTracingIncludes), so only those ship, not the whole project.
    read = readFile(join(/* turbopackIgnore: true */ process.cwd(), path), "utf8").then((text) => text.replaceAll("\r\n", "\n"))
    cache.set(path, read)
  }
  return read.catch(() => {
    cache.delete(path)
    return null
  })
}

/** A value worked out once per server instance. */
function once<T>(make: () => Promise<T>): () => Promise<T> {
  let made: Promise<T> | undefined
  return () => {
    made ??= make().catch((error) => {
      made = undefined
      throw error
    })
    return made
  }
}

const lineCount = (text: string) => text.split("\n").length
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`
/** What a text costs an AI to read, to the nearest 50 tokens: "about 350 tokens". */
export const cost = (text: string) => `about ${Math.max(50, Math.round(text.length / 200) * 50)} tokens`

// ---------- rules: the files DESIGN.md lists, by section ----------

export type RuleSection = {
  /** "rules/components/buttons". */
  path: string
  heading: string
  level: 2 | 3
  /** The section's own text under its heading; for a ## section, up to its first ###. */
  body: string
  children: RuleSection[]
}

/** A heading as a path step: "The staff shell (desktop, from 861px)" is the-staff-shell-desktop-from-861px. */
export const slug = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")

/** The rule files DESIGN.md lists, in its order: "design/components/buttons.md". */
export const ruleFiles = once(async (): Promise<string[]> => {
  const index = (await repoFile("DESIGN.md")) ?? ""
  // Only the list under "## Rule files": the index's other sections link rule files too.
  const list = /\n## Rule files\n([\s\S]*?)(?=\n## |$)/.exec(index)?.[1]
  const files = [...(list ?? "").matchAll(/\]\((design\/[\w./-]+\.md)\)/g)].map((match) => match[1])
  if (files.length === 0) throw new Error('DESIGN.md lists no rule file under "## Rule files"')
  return files
})

/**
 * The design rules as one text. DESIGN.md is a short index; each section is a
 * file of its own under design/, which starts with its heading (## for a
 * section, ### for a sub-section). Joined in the index's order they read as
 * one document.
 */
async function rulesText(): Promise<string> {
  const files = await ruleFiles()
  const texts = await Promise.all(files.map((file) => repoFile(file)))
  return texts
    .map((text, i) => {
      // Without its file a section's sub-sections would hang on the section before it, under wrong paths: fail instead.
      if (!text?.trim()) throw new Error(`The rule file ${files[i]} is missing or empty`)
      return text.trim()
    })
    .join("\n\n")
}

/** The rules as a tree: the ## sections, each with its ### sections. */
export const ruleTree = once(async (): Promise<RuleSection[]> => {
  const lines = (await rulesText()).split("\n")
  const tree: RuleSection[] = []
  let current: RuleSection | null = null
  let fenced = false
  const body: string[] = []
  const close = () => {
    if (current) current.body = body.join("\n").trim()
    body.length = 0
  }
  for (const line of lines) {
    if (line.startsWith("```")) fenced = !fenced
    const match = fenced ? null : /^(#{2,3}) (.+)$/.exec(line)
    if (!match) {
      body.push(line)
      continue
    }
    close()
    const heading = match[2].trim()
    if (match[1].length === 2 || tree.length === 0) {
      current = { path: `rules/${slug(heading)}`, heading, level: 2, body: "", children: [] }
      tree.push(current)
    } else {
      const parent = tree[tree.length - 1]
      current = { path: `${parent.path}/${slug(heading)}`, heading, level: 3, body: "", children: [] }
      parent.children.push(current)
    }
  }
  close()
  return tree
})

/** Every section of the tree in one list, parents before their children. */
export async function ruleSections(): Promise<RuleSection[]> {
  return (await ruleTree()).flatMap((section) => [section, ...section.children])
}

/** The named rules the rule files write in bold ("**The Kit First Rule.** …"), each with the section that holds it. */
export const namedRules = once(async (): Promise<{ name: string; text: string; path: string }[]> => {
  const rules: { name: string; text: string; path: string }[] = []
  for (const section of await ruleSections()) {
    const blocks = section.body.split(/\n{2,}/)
    for (const block of blocks) {
      const match = /^\*\*(The [^*]+? Rule)\.?\*\*/.exec(block)
      if (match) rules.push({ name: match[1], text: block.trim(), path: section.path })
    }
  }
  return rules
})

/** The section a part's catalogue entry names by its heading ("Buttons"), or undefined. */
async function sectionByHeading(heading: string): Promise<RuleSection | undefined> {
  const wanted = heading.trim().toLowerCase()
  const sections = await ruleSections()
  return sections.find((s) => s.heading.toLowerCase() === wanted) ?? sections.find((s) => s.heading.toLowerCase().includes(wanted))
}

function ruleText(section: RuleSection): string {
  const head = `${"#".repeat(section.level === 2 ? 1 : 2)} ${section.heading}`
  const next = section.children.length ? ["", "Open next:", ...section.children.map((child) => `- ${child.path}: ${cost(child.body)}.`)] : []
  return [head, ...(section.body ? ["", section.body] : []), ...next].join("\n")
}

async function rulesIndex(): Promise<string> {
  const tree = await ruleTree()
  return [
    "# Rules",
    "",
    "The design rules, from DESIGN.md. Open one section. A name after a colon is a sub-section: open rules/<section>/<name>.",
    "",
    ...tree.map((section) => (section.children.length ? `- ${section.path}: ${section.children.map((child) => child.path.split("/").pop()).join(", ")}` : `- ${section.path}`)),
  ].join("\n")
}

// ---------- parts: one part cut out of the files it shares ----------

const DEMO_PAGE = "app/design/_kit/kit-page.tsx"
/** A part's code goes on one page up to this size; a bigger part gets a page per component. */
const ONE_PAGE = 7000

type Located = Block & { file: string }

/** The design site's example code: every part's card by its part id, and every top-level declaration of the example files. */
const demos = once(async () => {
  const page = (await repoFile(DEMO_PAGE)) ?? ""
  const siblings = [...new Set([...page.matchAll(/from "\.\/([\w-]+)"/g)].map((match) => match[1]))]
  const files = [DEMO_PAGE, ...siblings.map((name) => `app/design/_kit/${name}.tsx`)]
  const byName = new Map<string, Located>()
  for (const file of files) {
    const source = await repoFile(file)
    if (!source) continue
    for (const block of topLevelBlocks(source)) if (!byName.has(block.name)) byName.set(block.name, { ...block, file })
    // A card exported under another name: export { DiscountReviews as SheetCard }.
    for (const list of source.matchAll(/^export \{([^}]+)\}/gm)) {
      for (const pair of list[1].matchAll(/([A-Za-z_]\w*)\s+as\s+([A-Za-z_]\w*)/g)) {
        const block = byName.get(pair[1])
        if (block && !byName.has(pair[2])) byName.set(pair[2], block)
      }
    }
  }
  const cards = new Map<string, string>()
  const map = /const CARDS\b[^\n]*=\s*\{\n([\s\S]*?)\n\}/.exec(page)?.[1] ?? ""
  for (const match of map.matchAll(/^\s*"?([\w-]+)"?:\s*([A-Za-z_]\w*),?\s*$/gm)) cards.set(match[1], match[2])
  return { byName, cards }
})

/** A part's example: its card on the design site and the example functions that card draws. */
async function exampleOf(part: Part): Promise<Located[]> {
  const { byName, cards } = await demos()
  const first = byName.get(cards.get(part.id) ?? "")
  if (!first) return []
  const taken = new Map<string, Located>([[first.name, first]])
  const queue = [first]
  while (queue.length) {
    const block = queue.pop()!
    for (const word of wordsIn(block.text)) {
      const used = byName.get(word)
      // Only the functions an example draws: a list of fixture rows says nothing about the part.
      if (!used || taken.has(used.name) || used.kind !== "function" || !/^[A-Z]/.test(word)) continue
      taken.set(used.name, used)
      queue.push(used)
    }
  }
  return [first, ...[...taken.values()].filter((block) => block !== first)]
}

const isCode = (file: string) => /\.tsx?$/.test(file)
const isCss = (file: string) => file.endsWith(".css")

/** Where a file's exports are imported from: its folder when the folder's index.ts gives the name, else the file. */
async function importPath(file: string, name: string): Promise<string> {
  const folder = file.slice(0, file.lastIndexOf("/"))
  const index = (await repoFile(`${folder}/index.ts`)) ?? ""
  const given = new RegExp(`export\\s*\\{[^}]*\\b${name}\\b[^}]*\\}|export \\* from`).test(index)
  return `@/${given ? folder : file.replace(/\.tsx?$/, "")}`
}

const KIT_CSS = [...new Set(PARTS.flatMap((part) => part.files).filter(isCss))]

/** Line numbers as ranges, runs a few lines apart joined: "11-82,97-119". */
function ranges(blocks: readonly Block[]): string {
  const runs: [number, number][] = []
  for (const block of blocks) {
    const last = runs[runs.length - 1]
    if (last && block.start - last[1] <= 3) last[1] = block.end
    else runs.push([block.start, block.end])
  }
  return runs.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(",")
}

/** The CSS of the kit for the classes a piece of code names, a section per stylesheet. */
async function cssOf(code: string): Promise<{ sections: string[]; sources: string[] }> {
  const sections: string[] = []
  const sources: string[] = []
  for (const file of KIT_CSS) {
    const source = await repoFile(file)
    if (!source) continue
    const classes = classesNamed(code, classesInCss(source))
    const css = classes.size ? cssFor(source, classes) : null
    if (!css) continue
    sources.push(`${file} (${plural(css.lines, "line")} of ${lineCount(source)})`)
    sections.push(`## ${file}\n\n\`\`\`css\n${css.text}\n\`\`\``)
  }
  return { sections, sources }
}

/** The file a module path names, from the file that imports it: "@/components/kit/x" or "./x". Null when it is not a file here. */
async function moduleFile(from: string, importer: string): Promise<string | null> {
  const base = from.startsWith("@/") ? from.slice(2) : from.startsWith(".") ? join(importer, "..", from).replaceAll("\\", "/") : null
  if (!base) return null
  for (const file of [`${base}.tsx`, `${base}.ts`]) if ((await repoFile(file)) !== null) return file
  return null
}

/** A component of a part: the file that holds its code, and the file of the part that gives it its name. */
type Piece = { name: string; original: string; codeFile: string; givenBy: string; blocks: Block[] }

/** The components a part's file gives that its example uses: declared in the file, or passed on from another file. */
async function piecesOf(file: string, used: ReadonlySet<string>): Promise<Piece[]> {
  const source = await repoFile(file)
  if (!source) return []
  const component = (name: string) => /^[A-Z]/.test(name) && used.has(name)
  const blocks = topLevelBlocks(source)
  const pieces: Piece[] = blocks
    .filter((block) => block.exported && block.kind !== "type" && block.kind !== "interface" && component(block.name))
    .map((block) => ({ name: block.name, original: block.name, codeFile: file, givenBy: file, blocks }))
  for (const passed of reExports(source)) {
    if (!component(passed.name)) continue
    const codeFile = await moduleFile(passed.from, file)
    const theirs = codeFile ? topLevelBlocks((await repoFile(codeFile)) ?? "") : []
    if (codeFile && theirs.some((block) => block.name === passed.original)) pieces.push({ name: passed.name, original: passed.original, codeFile, givenBy: file, blocks: theirs })
  }
  return pieces
}

/** One page of a part's code: the whole part, or one component or file of a big part. */
export type CodePage = { leaf: string; label: string; text: string }

export type PartFacts = {
  part: Part
  /** The components the part is, by the file that holds them. */
  components: { file: string; names: string[] }[]
  /** One import line per place the components come from. */
  imports: string[]
  /** Where the part's code is in the repository: "components/kit/button.tsx:58-119". */
  sources: string[]
  example: { file: string; text: string } | null
  /** The part's code: one page (leaf "") or, for a big part, a page per component or file. */
  code: CodePage[]
  rules: RuleSection[]
}

/** Everything the pages say about one part, worked out from the code. */
export async function partFacts(part: Part): Promise<PartFacts> {
  const example = await exampleOf(part)
  const exampleText = example.map((block) => block.text).join("\n\n")
  const used = wordsIn(exampleText)
  const head = [`# ${part.title}: code`, "", "The code of this part only. Import the part: do not copy this code into a screen.", ""]

  // The part's components: what its example uses out of what its files export.
  const components: PartFacts["components"] = []
  const sources: string[] = []
  const whole: string[] = []
  const each: CodePage[] = []
  let wholeCode = ""
  const pairs: { name: string; place: string }[] = []
  const pieces: Piece[] = []
  for (const file of part.files.filter(isCode)) {
    for (const piece of await piecesOf(file, used)) if (!pieces.some((one) => one.codeFile === piece.codeFile && one.original === piece.original)) pieces.push(piece)
  }
  // A whole part names its components for the import line, but its code is its files as they are.
  if (part.whole) for (const piece of pieces) pairs.push({ name: piece.name, place: await importPath(piece.givenBy, piece.name) })
  // By the file that holds the code, in the order the part names its files.
  for (const file of [...new Set((part.whole ? [] : pieces).map((piece) => piece.codeFile))]) {
    const mine = pieces.filter((piece) => piece.codeFile === file)
    const blocks = mine[0].blocks
    components.push({ file, names: mine.map((piece) => piece.name) })
    for (const piece of mine) pairs.push({ name: piece.name, place: await importPath(piece.givenBy, piece.name) })
    const own = blocksFor(
      blocks,
      mine.map((piece) => piece.original),
    )
    sources.push(`${file}:${ranges(own)}`)
    const text = own.map((block) => block.text).join("\n\n")
    wholeCode += `${text}\n`
    whole.push(`## ${file}\n\n\`\`\`tsx\n${text}\n\`\`\``)
    for (const piece of mine) {
      const theirs = blocksFor(blocks, [piece.original])
      const code = theirs.map((block) => block.text).join("\n\n")
      const css = await cssOf(code)
      each.push({
        leaf: piece.name.toLowerCase(),
        label: piece.name,
        text: [`# ${part.title}: ${piece.name}`, "", `## ${file}:${ranges(theirs)}`, "", "```tsx", code, "```", ...css.sections.flatMap((section) => ["", section])].join("\n"),
      })
    }
  }

  let code: CodePage[]
  if (components.length === 0) {
    // Nothing to cut out (the tokens, the shell, a part that is one whole file): the files as they are.
    const files: CodePage[] = []
    for (const file of part.files) {
      const source = await repoFile(file)
      if (source === null) continue
      sources.push(file)
      const lang = isCss(file) ? "css" : file.endsWith(".md") ? "markdown" : "tsx"
      files.push({ leaf: file.slice(file.lastIndexOf("/") + 1).toLowerCase(), label: file, text: `## ${file}\n\n\`\`\`${lang}\n${source.trimEnd()}\n\`\`\`` })
    }
    const all = [...head, ...files.flatMap((file) => [file.text, ""])].join("\n").trimEnd()
    code = all.length <= ONE_PAGE || files.length < 2 ? [{ leaf: "", label: part.title, text: all }] : files.map((file) => ({ ...file, text: `# ${part.title}: ${file.label}\n\n${file.text}` }))
  } else {
    const css = await cssOf(wholeCode)
    sources.push(...css.sources)
    const all = [...head, ...[...whole, ...css.sections].flatMap((piece) => [piece, ""])].join("\n").trimEnd()
    code = all.length <= ONE_PAGE || each.length < 2 ? [{ leaf: "", label: part.title, text: all }] : each
  }

  const places = [...new Set(pairs.map((pair) => pair.place))]
  const rules = (await Promise.all(part.rules.map(sectionByHeading))).filter((section): section is RuleSection => Boolean(section))
  return {
    part,
    components,
    imports: places.map((place) => `import { ${pairs.filter((pair) => pair.place === place).map((pair) => pair.name).join(", ")} } from "${place}"`),
    sources,
    example: example.length ? { file: example[0].file, text: exampleText } : null,
    code,
    rules: [...new Set(rules)],
  }
}

const facts = new Map<string, Promise<PartFacts>>()
export const factsOf = (part: Part) => {
  let found = facts.get(part.id)
  if (!found) {
    found = partFacts(part)
    facts.set(part.id, found)
    found.catch(() => facts.delete(part.id))
  }
  return found
}

export const partPath = (part: Part) => `parts/${part.id}`

/** The page that lists a big part's code pages, or the one page of a small part. */
function codeText(part: Part, code: readonly CodePage[]): string {
  if (code.length === 1 && code[0].leaf === "") return code[0].text
  return [
    `# ${part.title}: code`,
    "",
    "This part has more than one piece. Open only the piece that you need.",
    "",
    ...code.map((page) => `- ${partPath(part)}/code/${page.leaf}: ${page.label}, ${cost(page.text)}.`),
  ].join("\n")
}

async function partText(part: Part): Promise<string> {
  const { imports, sources, example, code, rules } = await factsOf(part)
  const path = partPath(part)
  const split = code.length > 1
  return [
    `# ${part.title}`,
    "",
    `${path}. Group: ${part.group}.`,
    part.summary,
    "",
    ...(imports.length ? ["Import:", ...imports, ""] : []),
    `In the repository: ${sources.join("; ")}.`,
    "",
    "Open next:",
    ...(example ? [`- ${path}/example: a working example, ${cost(example.text)}.`] : []),
    split ? `- ${path}/code: the code of this part only, in ${code.length} pieces.` : `- ${path}/code: the code and CSS of this part only, ${cost(code[0].text)}.`,
    ...rules.map((rule) => `- ${rule.path}: the rules, ${cost(rule.body)}.`),
  ].join("\n")
}

function partsIndex(): string {
  return [
    "# Parts",
    "",
    `${PARTS.length} parts. Open parts/<name> for one part.`,
    "",
    ...PART_GROUPS.map((group) => `${group}: ${partsIn(group).map((part) => part.id).join(", ")}`),
  ].join("\n")
}

// ---------- tokens ----------

/** The tokens of app/tokens.css as the page reads them first: name and value, in the file's order. */
export const tokens = once(async (): Promise<{ name: string; value: string }[]> => {
  const css = ((await repoFile("app/tokens.css")) ?? "").replace(/\/\*[\s\S]*?\*\//g, "")
  const seen = new Map<string, string>()
  for (const match of css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) if (!seen.has(match[1])) seen.set(match[1], match[2].replace(/\s+/g, " ").trim())
  return [...seen].map(([name, value]) => ({ name, value }))
})

async function tokensIndex(): Promise<string> {
  const all = await tokens()
  return [
    "# Tokens",
    "",
    "Colours, shadows, lines and times. Use a token as var(--name). Do not write its value in a screen.",
    "",
    all.map((token) => token.name).join(", "),
    "",
    "Open next:",
    `- tokens/values: each token with its value, ${plural(all.length, "line")}.`,
    "- rules/colors: when to use each colour.",
  ].join("\n")
}

// ---------- icons ----------

const attrName = (prop: string) => prop.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;")

/** An icon's lines as SVG markup: the registry holds only <path>, <circle> and <rect> elements, alone or in a fragment. */
export function svgMarkup(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(svgMarkup).join("")
  if (!isValidElement(node)) return ""
  const { children, ...props } = node.props as Record<string, unknown> & { children?: ReactNode }
  if (node.type === Fragment) return svgMarkup(children)
  if (typeof node.type !== "string") return ""
  const attrs = Object.entries(props)
    .filter(([, value]) => typeof value === "string" || typeof value === "number")
    .map(([key, value]) => ` ${attrName(key)}="${escape(String(value))}"`)
    .join("")
  return `<${node.type}${attrs}>${svgMarkup(children)}</${node.type}>`
}

const ICON_NAMES = Object.keys(ICONS) as IconName[]

/** One icon of set 1 as SVG: the main line, then the detail in its own layer. */
export function iconSvg(name: IconName): string {
  const { outline, detail } = ICONS[name]
  const second = detail ? `<g class="gf-ic-detail">${svgMarkup(detail)}</g>` : ""
  return `<svg class="gf-ic" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><g class="gf-ic-line">${svgMarkup(outline)}</g>${second}</svg>`
}

function iconsIndex(): string {
  return [
    "# Icons",
    "",
    'Set 1. Use the Icon component with a name: <Icon name="search" />. Do not put icon paths in a screen.',
    'import { Icon } from "@/components/icons"',
    "",
    ICON_NAMES.join(", "),
    "",
    "Open next:",
    "- icons/<name>: the SVG of one icon, for a prototype outside the repository.",
    "- parts/icons: the Icon component.",
  ].join("\n")
}

function iconText(name: IconName): string {
  return [`# Icon: ${name}`, "", "The line is indigo at rest. The detail (gf-ic-detail) is orange when the icon is in use.", "", iconSvg(name)].join("\n")
}

// ---------- the start page ----------

function startText(): string {
  return [
    `# ${HOME_TITLE}`,
    "",
    HOME_LEAD,
    "",
    "## Rules",
    "",
    ...HOME_RULES.map((rule, i) => `${i + 1}. ${rule.text}${rule.path ? ` (${rule.path})` : ""}`),
    "",
    "## Open next",
    "",
    "Open one path at a time. Open only the pages that you need.",
    "",
    `- parts: the names of all ${PARTS.length} parts, by group.`,
    "- rules: the design rules, by section.",
    "- tokens: the names of the colours, shadows and times.",
    "- icons: the icon names.",
    "",
    'To search, use find with one or two words. Example: "date".',
  ].join("\n")
}

// ---------- open and find ----------

/** A path as a person or an AI may write it: no slashes at its ends, lower case. */
export const cleanPath = (path: string) =>
  path
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, "")

/** The whole page at a path, however long, or null when there is none. "" is the start page. */
async function wholeDoc(clean: string): Promise<Doc | null> {
  if (clean === "" || clean === "start") return { path: "", title: HOME_TITLE, text: startText() }
  if (clean === "parts") return { path: clean, title: "Parts", text: partsIndex() }
  if (clean === "rules") return { path: clean, title: "Rules", text: await rulesIndex() }
  if (clean === "tokens") return { path: clean, title: "Tokens", text: await tokensIndex() }
  if (clean === "icons") return { path: clean, title: "Icons", text: iconsIndex() }
  if (clean === "tokens/values") {
    const all = await tokens()
    return { path: clean, title: "Token values", text: ["# Token values", "", ...all.map((token) => `${token.name}: ${token.value}`)].join("\n") }
  }
  const [root, name, leaf, piece, ...rest] = clean.split("/")
  if (root === "icons" && name && !leaf) {
    return (ICON_NAMES as string[]).includes(name) ? { path: clean, title: `Icon: ${name}`, text: iconText(name as IconName) } : null
  }
  if (root === "parts" && name && rest.length === 0) {
    const part = PARTS.find((p) => p.id === name)
    if (!part) return null
    if (!leaf) return { path: clean, title: part.title, text: await partText(part) }
    const found = await factsOf(part)
    if (leaf === "code" && !piece) return { path: clean, title: `${part.title}: code`, text: codeText(part, found.code) }
    if (leaf === "code") {
      const page = found.code.find((one) => one.leaf !== "" && one.leaf === piece)
      return page ? { path: clean, title: `${part.title}: ${page.label}`, text: page.text } : null
    }
    if (leaf === "example" && !piece && found.example) {
      return { path: clean, title: `${part.title}: example`, text: [`# ${part.title}: example`, "", `From ${found.example.file}, the card of this part on the design site.`, "", "```tsx", found.example.text, "```"].join("\n") }
    }
    return null
  }
  if (root === "rules") {
    const section = (await ruleSections()).find((s) => s.path === clean)
    return section ? { path: clean, title: section.heading, text: ruleText(section) } : null
  }
  return null
}

/** The most one answer holds: about 2,000 tokens. A longer page comes in numbered pages. */
export const PAGE_CHARS = 8000

/** A text cut into pages at line ends, an open code fence closed at the cut and opened again after it. */
export function pagesOf(text: string, most = PAGE_CHARS): string[] {
  if (text.length <= most) return [text]
  const pages: string[] = []
  let page: string[] = []
  let size = 0
  let fence = ""
  for (const line of text.split("\n")) {
    if (size + line.length + 1 > most && page.length > 0) {
      pages.push([...page, ...(fence ? ["```"] : [])].join("\n"))
      page = fence ? [fence] : []
      size = fence.length
    }
    page.push(line)
    size += line.length + 1
    if (line.startsWith("```")) fence = fence ? "" : line
  }
  if (page.length) pages.push(page.join("\n"))
  return pages
}

/**
 * The page at a path, or null when there is none. A long page comes in
 * numbered pages: <path> is the first, <path>/2 the second.
 */
export async function openDoc(path: string): Promise<Doc | null> {
  const clean = cleanPath(path)
  const numbered = /^(.*?)\/(\d+)$/.exec(clean)
  const doc = (await wholeDoc(clean)) ?? (numbered ? await wholeDoc(numbered[1]) : null)
  if (!doc) return null
  const pages = pagesOf(doc.text)
  const number = doc.path === clean || !numbered ? 1 : Number(numbered[2])
  if (number < 1 || number > pages.length) return null
  if (pages.length === 1) return doc
  const next = number < pages.length ? ` Open ${doc.path}/${number + 1} for the next page.` : ""
  return { path: number === 1 ? doc.path : `${doc.path}/${number}`, title: doc.title, text: `${pages[number - 1]}\n\nPage ${number} of ${pages.length}.${next}` }
}

type Hit = { path: string; line: string; score: number }

/** The pages that match some words, best first: parts, rule sections, named rules, icons and tokens. */
export async function findDocs(query: string, most = 8): Promise<string> {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 1)
  if (words.length === 0) return 'Send one or two words. Example: find "date".'
  const score = (strong: string, weak = "") => {
    const first = strong.toLowerCase()
    const second = weak.toLowerCase()
    let total = 0
    for (const word of words) {
      if (first.includes(word)) total += 3
      else if (second.includes(word)) total += 1
      else return 0
    }
    return total
  }
  const hits: Hit[] = []
  for (const part of PARTS) {
    const points = score(`${part.id} ${part.title}`, `${part.summary} ${part.group}`)
    if (points) hits.push({ path: partPath(part), line: `${part.title}. ${part.summary}`, score: points + 0.5 })
  }
  for (const rule of await namedRules()) {
    const points = score(rule.name, rule.text)
    if (points) hits.push({ path: rule.path, line: `${rule.name}.`, score: points })
  }
  for (const section of await ruleSections()) {
    const points = score(section.heading, section.body)
    if (points) hits.push({ path: section.path, line: `Rules: ${section.heading}, ${cost(section.body)}.`, score: points })
  }
  for (const name of ICON_NAMES) {
    const points = score(name)
    if (points) hits.push({ path: `icons/${name}`, line: `Icon. Use <Icon name="${name}" />.`, score: points })
  }
  for (const token of await tokens()) {
    const points = score(token.name)
    if (points) hits.push({ path: "tokens/values", line: `${token.name}: ${token.value}`, score: points })
  }
  if (hits.length === 0) return `Nothing matches "${query.trim()}". Try one word, or open parts for every part name.`
  hits.sort((a, b) => b.score - a.score)
  // When a name holds every word, a page that only mentions the words in its text is noise.
  const named = hits[0].score >= words.length * 3 ? hits.filter((hit) => hit.score > words.length + 0.5) : hits
  const shown = named.slice(0, most)
  const left = named.length - shown.length
  return [`# Find: ${query.trim()}`, "", ...shown.map((hit) => `- ${hit.path}: ${hit.line}`), ...(left > 0 ? ["", `${left} more. Use more words to see fewer.`] : [])].join("\n")
}

/** What an AI is told when a page's files cannot be read on this server. */
export const DOCS_UNREADABLE = "The design docs could not be read just now. Try again in a moment. If it keeps failing, tell the person who looks after the site."

/** What to say for a path that has no page: the nearest pages, or where to start. */
export async function noDoc(path: string): Promise<string> {
  const last = cleanPath(path).split("/").filter(Boolean).pop() ?? ""
  const near = last ? await findDocs(last.replaceAll("-", " "), 5) : ""
  const found = near.startsWith("# Find") ? near.split("\n").slice(2).join("\n") : ""
  return [`No page at "${path.trim()}".`, ...(found ? ["", "Near it:", found] : []), "", "Open the start page (no path) for the lists."].join("\n")
}

/** Every path that has a page, for the tests and the size budget. */
export async function allPaths(): Promise<string[]> {
  const parts: string[] = []
  for (const part of PARTS) {
    const found = await factsOf(part)
    parts.push(partPath(part), `${partPath(part)}/code`, ...found.code.filter((page) => page.leaf).map((page) => `${partPath(part)}/code/${page.leaf}`))
    if (found.example) parts.push(`${partPath(part)}/example`)
  }
  return ["", "parts", "rules", "tokens", "tokens/values", "icons", ...parts, ...(await ruleSections()).map((s) => s.path), ...ICON_NAMES.map((name) => `icons/${name}`)]
}

/**
 * Where llms.txt and the MCP server answer for a request from `origin`:
 * design.'s short addresses there, the app's /design-api/ ones on every other
 * host (localhost, Previews), which has no short addresses.
 */
export function designAddresses(origin: string): { llms: string; mcp: string } {
  return origin === DESIGN_ORIGIN
    ? { llms: `${DESIGN_ORIGIN}/llms.txt`, mcp: `${DESIGN_ORIGIN}/mcp` }
    : { llms: `${origin}/design-api/llms`, mcp: `${origin}/design-api/mcp` }
}

/** A page for an AI that opens links: the page, then how to open the paths it names. */
export function withLinkHelp(text: string, origin: string): string {
  return [text, "", "---", `To open a path, add it to this link: ${designAddresses(origin).llms}?key=<the same password>&path=<path>`, "To search, add &find=<words> in place of &path."].join("\n")
}

export { findPart }
