import { existsSync, globSync, readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { compareOutlines, type OutlineNode } from "../../e2e/skeleton-outline"
import { SKELETON_ROUTES } from "../../e2e/skeleton-routes"

// The skeleton outline spec (e2e/skeleton-outline.spec.ts, #510) covers every
// staff loading.tsx: a new page cannot ship a loading outline the check
// never opens.
describe("the skeleton outline spec's route table", () => {
  const loadingFiles = globSync("app/staff/**/loading.tsx").map((file) => file.replace(/\\/g, "/")).sort()
  const rows = SKELETON_ROUTES.map((row) => row.loading)

  it("has one row for every staff loading.tsx, and no row for a file that is gone", () => {
    expect(loadingFiles.length).toBeGreaterThan(20)
    expect(loadingFiles.filter((file) => !rows.includes(file))).toEqual([])
    expect(rows.filter((file) => !existsSync(file))).toEqual([])
    expect(rows.filter((file, index) => rows.indexOf(file) !== index)).toEqual([])
  })

  it("opens every outline row, and a row that draws none really draws none", () => {
    for (const row of SKELETON_ROUTES) {
      const source = readFileSync(row.loading, "utf8")
      if ("none" in row) {
        expect(row.none.trim(), row.loading).not.toBe("")
        expect(source, row.loading).not.toMatch(/<Skeleton(Page|Block|Header)\b/)
      } else {
        // SkeletonPage, or a page's own skeleton built on it (ListBoardSkeleton).
        expect(source, row.loading).toMatch(/<(SkeletonPage|\w+Skeleton)\b/)
        for (const reason of Object.values(row.optional ?? {})) expect(reason.trim(), row.loading).not.toBe("")
      }
    }
  })
})

// The comparison itself: it passes a skeleton drawn in the page's boxes and
// fails one the page has moved away from.
describe("compareOutlines", () => {
  const box = (tag: string, classes: string, ...kids: OutlineNode[]): OutlineNode => ({ tag, classes: classes ? classes.split(" ") : [], kids })
  const bone: OutlineNode = { bone: true }
  const layoutClasses = new Set(["ag-page", "kit-ph", "kit-ph-line", "kit-ph-title", "ag-stack", "ag-search", "kit-tools", "ag-filters", "kit-card", "kit-note", "kit-fpill"])

  const skeleton = box(
    "div",
    "ag-page",
    box("header", "kit-ph", box("div", "kit-ph-line", bone)),
    bone,
    box("div", "ag-stack", box("div", "ag-search", bone), box("div", "kit-tools ag-filters", bone, bone)),
  )
  const page = (...parts: OutlineNode[]) => box("main", "ns-page", box("div", "ag-page", ...parts))
  const header = box("header", "kit-ph", box("div", "kit-ph-line", box("h1", "kit-ph-title")))
  const card = box("section", "kit-card")
  const stack = box("div", "ag-stack", box("form", "ag-search", box("input", "")), box("nav", "kit-tools ag-filters", box("a", "kit-fpill"), box("a", "kit-fpill")))

  it("passes a page with the skeleton's outline, whatever tags and utility classes it uses", () => {
    expect(compareOutlines({ skeleton, page: page(header, card, stack), layoutClasses })).toEqual([])
    const tailwind = box("section", "kit-card flex gap-2")
    expect(compareOutlines({ skeleton, page: page(header, tailwind, stack), layoutClasses })).toEqual([])
  })

  it("fails when the page gains a part, loses one or moves one", () => {
    expect(compareOutlines({ skeleton, page: page(header, box("div", "kit-note"), card, stack), layoutClasses })).toHaveLength(1)
    expect(compareOutlines({ skeleton, page: page(header, stack), layoutClasses })).toHaveLength(1)
    expect(compareOutlines({ skeleton, page: page(header, stack, card), layoutClasses })).toHaveLength(1)
  })

  it("fails when a box inside a part is renamed or taken away", () => {
    const renamed = box("div", "ag-stack", box("form", "ag-find"), box("nav", "kit-tools ag-filters"))
    expect(compareOutlines({ skeleton, page: page(header, card, renamed), layoutClasses: new Set([...layoutClasses, "ag-find"]) })).toEqual([
      "In div.ag-stack, the page has no .ag-search where the skeleton draws one",
    ])
  })

  it("fails a skeleton name the page and its stylesheet have both renamed away", () => {
    const renamed = box("div", "ag-stack", box("form", "ag-find"), box("nav", "kit-tools ag-filters"))
    const stylesheet = new Set([...layoutClasses].filter((name) => name !== "ag-search").concat("ag-find"))
    expect(compareOutlines({ skeleton, page: page(header, card, renamed), layoutClasses: stylesheet })).toEqual([
      "In div.ag-stack, the page has no .ag-search where the skeleton draws one",
    ])
  })

  it("fails when the page's root box is gone", () => {
    expect(compareOutlines({ skeleton, page: box("main", "ns-page", header, card, stack), layoutClasses })[0]).toMatch(/no box \.ag-page/)
  })

  it("passes over a part the route names as optional, and only that part", () => {
    const withNote = page(header, box("div", "kit-note"), card, stack)
    expect(compareOutlines({ skeleton, page: withNote, layoutClasses, optional: { "kit-note": "shows only when an agent waits" } })).toEqual([])
    expect(compareOutlines({ skeleton, page: page(header, card, stack), layoutClasses, optional: { "kit-note": "shows only when an agent waits" } })).toEqual([])
    expect(compareOutlines({ skeleton, page: page(header, card, card, stack), layoutClasses, optional: { "kit-note": "shows only when an agent waits" } })).toHaveLength(1)
  })

  it("holds a block that carries page classes to the page part with those classes", () => {
    const classes = new Set([...layoutClasses, "rp-wide", "rp-side"])
    const block = (name: string): OutlineNode => ({ bone: true, classes: ["kit-bone", name] })
    const grid = (...kids: OutlineNode[]): OutlineNode => box("div", "ag-page", header, ...kids)
    const skeletonGrid = box("div", "ag-page", box("header", "kit-ph"), block("rp-wide"), block("rp-side"))
    expect(compareOutlines({ skeleton: skeletonGrid, page: box("main", "ns-page", grid(box("section", "kit-card rp-wide"), box("section", "kit-card rp-side"))), layoutClasses: classes })).toEqual([])
    // The two cards swapped places: a bare block would pass, a classed one does not.
    expect(compareOutlines({ skeleton: skeletonGrid, page: box("main", "ns-page", grid(box("section", "kit-card rp-side"), box("section", "kit-card rp-wide"))), layoutClasses: classes })).toHaveLength(1)
  })

  it("ignores classes drawn only in skeletons, and steps into a page's plain wrapper", () => {
    const plain = box("div", "", box("header", "kit-ph kit-skel-title"), bone)
    const loaded = box("main", "ns-page", box("div", "", header, card))
    expect(compareOutlines({ skeleton: plain, page: loaded, layoutClasses })).toEqual([])
  })
})
