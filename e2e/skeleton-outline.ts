// The comparison behind e2e/skeleton-outline.spec.ts (#510): does a page's
// loading skeleton have the page's outline? It compares names only (the
// page's own layout classes), never sizes, colours or pixels.
//
// A skeleton is drawn in the page's own boxes (design/states/loading.md), so
// its layout classes are the page's. The check:
//   1. The skeleton's own class names the page's root box (`kit-pagestack`); with
//      none, the page's parts sit straight in the shell's <main>.
//   2. Top-level parts, in order: each skeleton part is the page part at the
//      same place. A box, or a block that carries page classes (`rp-wide`),
//      must carry the page part's layout classes; a bare block stands for
//      whatever part is there. The page may have more parts only where its
//      route row names them as optional.
//   3. Inside each matched part, the skeleton's layout classes appear in the
//      page part in the same order (the page may hold more). Boxes inside a
//      bare block are not checked.

export type OutlineNode = { bone: true; classes?: string[] } | { tag: string; classes: string[]; kids: OutlineNode[] }

/**
 * Serialises the element under `root` for the comparison. Runs in the
 * browser (page.evaluate), so it uses nothing from outside.
 */
export function readOutline(root: Element): OutlineNode {
  const skip = (element: Element) => element.classList.contains("sr-only") || ["SCRIPT", "TEMPLATE", "STYLE", "NOSCRIPT"].includes(element.tagName)
  const read = (element: Element): OutlineNode =>
    element.classList.contains("kit-bone")
      ? { bone: true, classes: [...element.classList] }
      : { tag: element.tagName.toLowerCase(), classes: [...element.classList], kids: [...element.children].filter((kid) => !skip(kid)).map(read) }
  return read(root)
}

/** Class names drawn only in skeletons (`kit-skel-title`, `iv-skel-year`): no page carries them. */
export const isSkeletonOnly = (name: string) => /(^|-)skel(-|$)/.test(name) || name === "kit-bone"

type Box = Extract<OutlineNode, { tag: string }>

const isBox = (node: OutlineNode): node is Box => !("bone" in node)

export function compareOutlines({
  skeleton,
  page,
  layoutClasses,
  optional = {},
}: {
  /** The skeleton's role="status" box. */
  skeleton: OutlineNode
  /** The shell's <main> once the page has loaded. */
  page: OutlineNode
  /** Every class name the app's own stylesheets define. Names in the same families (`ag-`) count too. */
  layoutClasses: ReadonlySet<string>
  /** Top-level page parts the skeleton may leave out, by layout class. */
  optional?: Record<string, string>
}): string[] {
  // A name in one of the app's class families (`ag-`, `kit-`) counts even when
  // no stylesheet defines it: a page may carry a bare hook (`hm-qa`), and a
  // skeleton name the page and its stylesheet have both renamed away must
  // still fail rather than drop out of the check.
  const families = new Set([...layoutClasses].filter((name) => name.includes("-")).map((name) => name.split("-")[0]))
  const isLayout = (name: string) => (layoutClasses.has(name) || (name.includes("-") && families.has(name.split("-")[0]))) && !isSkeletonOnly(name)
  const layout = (node: OutlineNode) => (node.classes ?? []).filter(isLayout)
  const label = (node: OutlineNode) => `${isBox(node) ? node.tag : "block"}${layout(node).map((name) => `.${name}`).join("")}`
  if (!isBox(skeleton) || !isBox(page)) return ["The skeleton or the page has no box to compare"]

  // 1. The page's root box.
  const rootClasses = layout(skeleton)
  let root: Box | null = page
  if (rootClasses.length) {
    const find = (node: Box): Box | null =>
      rootClasses.every((name) => node.classes.includes(name)) ? node : node.kids.filter(isBox).reduce<Box | null>((found, kid) => found ?? find(kid), null)
    root = find(page)
    if (!root) return [`The page has no box ${rootClasses.map((name) => `.${name}`).join("")}, the skeleton's own class`]
  } else {
    // A page without a class of its own may sit in one plain wrapper.
    while (root.kids.length === 1 && isBox(root.kids[0]) && layout(root.kids[0]).length === 0) root = root.kids[0]
  }

  // 2. Top-level parts, aligned in order; optional page parts may be passed over.
  const parts = skeleton.kids
  const pageParts = root.kids
  const fits = (part: OutlineNode, pagePart: OutlineNode) => layout(part).every((name) => layout(pagePart).includes(name))
  const passable = (pagePart: OutlineNode) => layout(pagePart).some((name) => name in optional)
  const pairs: [OutlineNode, OutlineNode][] = []
  const align = (i: number, j: number): boolean => {
    if (i === parts.length) return pageParts.slice(j).every(passable)
    if (j === pageParts.length) return false
    if (fits(parts[i], pageParts[j]) && align(i + 1, j + 1)) {
      pairs.unshift([parts[i], pageParts[j]])
      return true
    }
    return passable(pageParts[j]) && align(i, j + 1)
  }
  if (!align(0, 0)) {
    return [`The top-level parts differ.\n  skeleton: ${parts.map(label).join(" | ")}\n  page:     ${pageParts.map(label).join(" | ")}`]
  }

  // 3. Inside each part, the skeleton's boxes in the page's order.
  const names = (node: OutlineNode, out: string[][] = []): string[][] => {
    const own = layout(node)
    if (own.length) out.push(own)
    if (isBox(node)) node.kids.forEach((kid) => names(kid, out))
    return out
  }
  const inside = (node: OutlineNode) => (isBox(node) ? node.kids.flatMap((kid) => names(kid)) : [])
  const problems: string[] = []
  for (const [part, pagePart] of pairs) {
    const inPage = inside(pagePart)
    let at = 0
    for (const want of inside(part)) {
      let found = at
      while (found < inPage.length && !want.every((name) => inPage[found].includes(name))) found += 1
      if (found === inPage.length) problems.push(`In ${label(pagePart)}, the page has no .${want.join(".")} where the skeleton draws one`)
      else at = found + 1
    }
  }
  return problems
}
