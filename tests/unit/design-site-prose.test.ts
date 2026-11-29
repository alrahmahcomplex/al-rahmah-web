import { describe, expect, it } from "vitest"

import { proseBlocks } from "@/app/design/_docs/prose"

// A rule's text on its own page of the design site: DESIGN.md's paragraphs,
// bullet lists, numbered steps and its table, each as its own block.

describe("a rule's text", () => {
  it("keeps numbered steps apart, as a numbered list", () => {
    const text = ["**The Kit First Rule.** A part goes into the kit first:", "1. The prototype draws it.", "2. The build adds it to the kit,", "   in every state.", "3. Only then does a screen use it.", "", "After the steps."].join("\n")
    expect(proseBlocks(text)).toEqual([
      { kind: "p", text: "**The Kit First Rule.** A part goes into the kit first:" },
      { kind: "ol", items: ["The prototype draws it.", "The build adds it to the kit, in every state.", "Only then does a screen use it."] },
      { kind: "p", text: "After the steps." },
    ])
  })

  it("reads bullets, a bullet list straight after numbered steps, and a table", () => {
    const text = ["- **Do** one thing.", "- **Don't** do", "  the other.", "1. Then this.", "", "| Role | Font |", "|---|---|", "| Page title | Exo italic |"].join("\n")
    expect(proseBlocks(text)).toEqual([
      { kind: "ul", items: ["**Do** one thing.", "**Don't** do the other."] },
      { kind: "ol", items: ["Then this."] },
      { kind: "table", head: ["Role", "Font"], rows: [["Page title", "Exo italic"]] },
    ])
  })
})
