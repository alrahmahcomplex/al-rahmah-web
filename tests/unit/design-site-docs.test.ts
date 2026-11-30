// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs"

import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const { allPaths, factsOf, namedRules, openDoc, PAGE_CHARS, pagesOf, ruleFiles, ruleSections, slug } = await import("@/lib/design-site/docs")
const { PARTS } = await import("@/lib/design-site/catalog")
const { HOME_RULES } = await import("@/lib/design-site/home")

// The design docs (lib/design-site/docs.ts): the design system as small
// pages, read from the code. These run against this checkout, so a part
// added to the kit, or a page that grows too big for an AI's context, fails
// here.

/** The paths a page tells its reader to open next. */
const nextPaths = (text: string) => [...text.matchAll(/^- ((?:parts|rules|tokens|icons)[\w./-]*): /gm)].map((match) => match[1])

describe("the design docs", () => {
  it("opens every path, and no answer is bigger than a page", async () => {
    const paths = await allPaths()
    expect(paths.length).toBeGreaterThan(200)
    for (const path of paths) {
      const doc = await openDoc(path)
      expect(doc, path).not.toBeNull()
      // A page, plus the line that names the next one.
      expect(doc!.text.length, path).toBeLessThanOrEqual(PAGE_CHARS + 120)
    }
  })

  it("keeps the pages an AI opens first very small", async () => {
    expect((await openDoc(""))!.text.length).toBeLessThan(1600)
    expect((await openDoc("parts"))!.text.length).toBeLessThan(1400)
    expect((await openDoc("rules"))!.text.length).toBeLessThan(1200)
    expect((await openDoc("icons"))!.text.length).toBeLessThan(1000)
    for (const part of PARTS) expect((await openDoc(`parts/${part.id}`))!.text.length, part.id).toBeLessThan(1500)
  })

  it("names only pages that exist: on the start page, on every part and on every rule", async () => {
    const pages = ["", "tokens", "icons", ...PARTS.flatMap((part) => [`parts/${part.id}`, `parts/${part.id}/code`]), ...(await ruleSections()).map((section) => section.path)]
    for (const page of pages) {
      const text = (await openDoc(page))!.text
      for (const path of nextPaths(text)) {
        if (path.includes("<")) continue
        expect(await openDoc(path), `${page} names ${path}`).not.toBeNull()
      }
    }
    for (const rule of HOME_RULES) if (rule.path) expect(await openDoc(rule.path), rule.path).not.toBeNull()
  })

  it("gives every part an example from the design site, its rules, and code of its own", async () => {
    for (const part of PARTS) {
      const facts = await factsOf(part)
      expect(facts.example, `${part.id}: example`).not.toBeNull()
      expect(facts.rules.length, `${part.id}: rules`).toBe(new Set(part.rules).size)
      expect(facts.code.length, `${part.id}: code`).toBeGreaterThan(0)
      expect(facts.sources.length, `${part.id}: sources`).toBeGreaterThan(0)
    }
  })

  it("cuts a part out of the files it shares with other parts", async () => {
    const note = await factsOf(PARTS.find((part) => part.id === "note")!)
    expect(note.components).toEqual([{ file: "components/kit/details.tsx", names: ["Note"] }])
    expect(note.imports).toEqual(['import { Note } from "@/components/kit"'])
    const code = (await openDoc("parts/note/code"))!.text
    expect(code).toContain("export function Note(")
    // details.tsx also holds the key-value list and the section; kit.css every part.
    expect(code).not.toContain("export function KeyValueList")
    expect(code).toContain(".kit-note")
    expect(code).not.toContain(".kit-btn {")
    expect(code.length).toBeLessThan(3500)
  })

  it("gives a part the components its file passes on from another file, and the CSS of a class built in a template", async () => {
    const selectors = await factsOf(PARTS.find((part) => part.id === "selectors")!)
    expect(selectors.imports).toEqual(['import { ChoiceTiles, DefaultTile } from "@/components/kit"'])
    expect(selectors.components).toEqual([{ file: "components/guided-form/controls.tsx", names: ["ChoiceTiles", "DefaultTile"] }])
    // Row builds its class as `kit-${kind}-row`.
    const tick = (await openDoc("parts/form-parts/code/switch"))!.text
    expect(tick).toContain(".kit-sw-row")
    // Every part that is a component says how to import it.
    for (const part of PARTS) {
      const facts = await factsOf(part)
      if (facts.components.length) expect(facts.imports.length, part.id).toBeGreaterThan(0)
    }
  })

  it("splits a big part into its components, each a page of its own", async () => {
    const index = (await openDoc("parts/form-parts/code"))!.text
    expect(index).toContain("- parts/form-parts/code/datefield: DateField, ")
    expect(index).not.toContain("```")
    const one = (await openDoc("parts/form-parts/code/textarea"))!.text
    expect(one).toContain("export function TextArea")
    expect(one).not.toContain("export function DateField")
  })

  it("gives a long page in numbered pages that join back into the whole", async () => {
    const first = (await openDoc("parts/shell/code/new-shell.css"))!
    const count = Number(/Page 1 of (\d+)\. Open parts\/shell\/code\/new-shell\.css\/2 for the next page\.$/.exec(first.text)?.[1])
    expect(count).toBeGreaterThan(1)
    const last = (await openDoc(`parts/shell/code/new-shell.css/${count}`))!
    expect(last.text).toMatch(new RegExp(`Page ${count} of ${count}\\.$`))
    expect(await openDoc(`parts/shell/code/new-shell.css/${count + 1}`)).toBeNull()
    expect(await openDoc("parts/shell/code/new-shell.css/0")).toBeNull()
    // A page number on a page that has only one is not a page.
    expect(await openDoc("parts/note/2")).toBeNull()
  })

  it("closes a code fence at a page's end and opens it again on the next", () => {
    const text = ["# Title", "", "```css", ...Array.from({ length: 60 }, (_, i) => `.rule-${i} { color: red; }`), "```", "", "After."].join("\n")
    const pages = pagesOf(text, 600)
    expect(pages.length).toBeGreaterThan(2)
    for (const page of pages) {
      expect(page.length).toBeLessThanOrEqual(600 + 4)
      expect((page.match(/^```/gm) ?? []).length % 2, page).toBe(0)
    }
    expect(pages.slice(1, -1).every((page) => page.startsWith("```css\n"))).toBe(true)
    const rules = pages.flatMap((page) => page.match(/^\.rule-\d+ .*$/gm) ?? [])
    expect(rules).toHaveLength(60)
    expect(pagesOf("short")).toEqual(["short"])
  })

  it("gives DESIGN.md's sections unique paths", async () => {
    const paths = (await ruleSections()).map((section) => section.path)
    expect(new Set(paths).size).toBe(paths.length)
    expect(paths).toContain("rules/colors/named-rules")
    expect(paths).toContain("rules/typography/named-rules")
    expect(paths).toContain("rules/dos-and-donts/dont")
  })

  // A rule's page draws paragraphs, flat lists, tables, bold, code and links (app/design/_docs/prose.tsx).
  it("writes the rule files only in what a rule's page can draw: no nested list, no deeper heading", async () => {
    for (const section of await ruleSections()) {
      for (const line of section.body.split("\n")) {
        expect(line, `${section.path}: a nested list or an indented line`).not.toMatch(/^\s+\S/)
        expect(line, `${section.path}: a heading below ###`).not.toMatch(/^#{4,} /)
      }
    }
  })

  // DESIGN.md is a short index; each rule is a file of its own under design/ (30 Nov 2026).
  it("keeps DESIGN.md a short index that lists every rule file once, each named by its heading", async () => {
    const index = readFileSync("DESIGN.md", "utf8")
    // An agent that opens the index pays for it every time: it stays small.
    expect(index.length).toBeLessThan(8000)

    const listed = await ruleFiles()
    expect(new Set(listed).size).toBe(listed.length)
    // Every file under design/ is a rule file: nothing else lives there.
    const onDisk = readdirSync("design", { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => `${entry.parentPath.replaceAll("\\", "/")}/${entry.name}`)
    expect([...listed].sort()).toEqual(onDisk.sort())

    for (const file of listed) {
      const [first, ...rest] = readFileSync(file, "utf8").split("\n")
      const steps = file.replace(/^design\//, "").replace(/\.md$/, "").split("/")
      // A section's file starts "## Heading"; a sub-section's, in its section's folder, "### Heading".
      const heading = new RegExp(`^${"#".repeat(steps.length + 1)} (.+)$`).exec(first)
      expect(heading, `${file}: the first line is its heading`).not.toBeNull()
      expect(slug(heading![1]), file).toBe(steps[steps.length - 1])
      // The index names the file by its heading.
      expect(index, file).toContain(`- [${heading![1]}](${file})`)
      // One heading in a file: its own.
      expect(rest.filter((line) => /^#{1,3} /.test(line)), file).toEqual([])
      // A sub-section's folder is its section's file name.
      if (steps.length === 2) expect(listed, file).toContain(`design/${steps[0]}.md`)
    }
    // The page a file gives is the file's own path: design/components/buttons.md is rules/components/buttons.
    expect((await ruleSections()).map((section) => section.path)).toEqual(listed.map((file) => file.replace(/^design\//, "rules/").replace(/\.md$/, "")))
  })

  /** The lines under one "## Heading" of the index. */
  const indexSection = (name: string) => (new RegExp(`\\n## ${name}\\n([\\s\\S]*?)(?=\\n## |$)`).exec(readFileSync("DESIGN.md", "utf8"))?.[1] ?? "").split("\n").filter((line) => line.trim())
  const fileOf = (path: string) => path.replace(/^rules\//, "design/") + ".md"

  it("gives the same rules for every screen in DESIGN.md as the start page does: the same nine, in order, each with its file", () => {
    const lines = indexSection("Rules for every screen")
    // Each line: "1. The rule. (where its full text is)".
    expect(lines.map((line) => line.replace(/^\d+\. /, "").replace(/ \(.*\)$/, ""))).toEqual(HOME_RULES.map((rule) => rule.text))
    HOME_RULES.forEach((rule, i) => {
      if (rule.path?.startsWith("rules/")) expect(lines[i], rule.text).toContain(`](${fileOf(rule.path)})`)
    })
  })

  it("names each named rule's file in DESIGN.md, and links only files that exist", async () => {
    const rules = await namedRules()
    expect(indexSection("Named rules")).toEqual(rules.map((rule) => `- ${rule.name}: [${fileOf(rule.path)}](${fileOf(rule.path)})`))

    const listed = await ruleFiles()
    const linked = [...readFileSync("DESIGN.md", "utf8").matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1])
    expect(linked.length).toBeGreaterThan(listed.length)
    for (const link of linked) expect(listed, link).toContain(link)
  })
})
