// @vitest-environment node
import { describe, expect, it } from "vitest"

import { blocksFor, classesInCss, cssFor, cssItems, topLevelBlocks } from "@/lib/design-site/slices"

// lib/design-site/slices.ts cuts one part out of a shared file: a
// component's declarations out of a .tsx file, its rules out of a stylesheet.

const SOURCE = `"use client"

import { cn } from "@/lib/utils"

export type Tone = "good" | "bad"

const ICON: Record<Tone, string> = { good: "check", bad: "alert" }

function helper(tone: Tone) {
  return ICON[tone]
}

/**
 * A note.
 */
export function Note({ tone }: { tone: Tone }) {
  return <div className={cn("kit-note")}>{helper(tone)}</div>
}

// A list, which uses nothing above.
export function List({
  items,
}: {
  items: string[]
}) {
  return <ul className="kit-list">{items.join()}</ul>
}
`

describe("topLevelBlocks", () => {
  const blocks = topLevelBlocks(SOURCE)

  it("finds every top-level declaration with the comment above it", () => {
    expect(blocks.map((block) => `${block.kind} ${block.name}${block.exported ? " exported" : ""}`)).toEqual(["type Tone exported", "const ICON", "function helper", "function Note exported", "function List exported"])
    const note = blocks.find((block) => block.name === "Note")!
    expect(note.text.startsWith("/**\n * A note.\n */\nexport function Note")).toBe(true)
    expect(note.text.endsWith("}")).toBe(true)
    expect(SOURCE.split("\n").slice(note.start - 1, note.end).join("\n")).toBe(note.text)
    expect(blocks.find((block) => block.name === "List")!.text).toMatch(/^\/\/ A list, which uses nothing above\.\nexport function List\(\{\n/)
  })

  it("takes a block with everything of the file it uses, and nothing else", () => {
    expect(blocksFor(blocks, ["Note"]).map((block) => block.name)).toEqual(["Tone", "ICON", "helper", "Note"])
    expect(blocksFor(blocks, ["List"]).map((block) => block.name)).toEqual(["List"])
    expect(blocksFor(blocks, ["Note"], false).map((block) => block.name)).toEqual(["Note"])
    expect(blocksFor(blocks, ["Missing"])).toEqual([])
  })
})

const CSS = `/* ---------- notes ---------- */
.kit-note { color: var(--ink); animation: kit-in 1s; }
.kit-note > .gf-ic, .kit-list li { margin: 0; }
/* a comment with a brace { that is not a rule */
.kit-notebook { color: red; }
.kit-list::after { content: "}"; }
@media (max-width: 860px) {
  .kit-note { padding: 4px; }
  .kit-list { padding: 8px; }
}
@media (min-width: 900px) { .kit-list { gap: 2px; } }
@keyframes kit-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes kit-out { to { opacity: 0; } }
`

describe("the CSS of one part", () => {
  it("reads rules and at-rules, past comments and strings that hold braces", () => {
    const items = cssItems(CSS)
    expect(items.map((item) => item.prelude)).toEqual([
      ".kit-note",
      ".kit-note > .gf-ic, .kit-list li",
      ".kit-notebook",
      ".kit-list::after",
      "@media (max-width: 860px)",
      "@media (min-width: 900px)",
      "@keyframes kit-in",
      "@keyframes kit-out",
    ])
    expect(items[0].line).toBe(2)
    expect([...classesInCss(CSS)].sort()).toEqual(["gf-ic", "kit-list", "kit-note", "kit-notebook"])
  })

  it("keeps the rules that name a class, inside @media too, and the keyframes they run", () => {
    const css = cssFor(CSS, new Set(["kit-note"]))!
    expect(css.text).toBe(
      [
        ".kit-note { color: var(--ink); animation: kit-in 1s; }",
        ".kit-note > .gf-ic, .kit-list li { margin: 0; }",
        "@media (max-width: 860px) {",
        "  .kit-note { padding: 4px; }",
        "}",
        "@keyframes kit-in { from { opacity: 0; } to { opacity: 1; } }",
      ].join("\n"),
    )
    // kit-note is not kit-notebook.
    expect(css.text).not.toContain("kit-notebook")
    expect(cssFor(CSS, new Set(["kit-nothing"]))).toBeNull()
  })
})
