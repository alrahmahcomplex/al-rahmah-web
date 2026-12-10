import { Fragment, type ReactNode } from "react"

import { Table } from "@/components/kit"

// A rule's text, from its file under design/, on its own page (the design
// docs, 29 Nov 2026). The rule files write paragraphs, flat bullet and
// numbered lists, tables, bold, code and links; this draws those and nothing else. Reading text only: every control
// on the page is a kit part.

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|<https?:\/\/[^>\s]+>|\[[^\]]+\]\([^)\s]+\))/

function inline(text: string): ReactNode {
  return text.split(INLINE).map((piece, i) => {
    if (piece.startsWith("**") && piece.endsWith("**") && piece.length > 4) return <b key={i}>{inline(piece.slice(2, -2))}</b>
    if (piece.startsWith("`") && piece.endsWith("`") && piece.length > 2) return <code key={i}>{piece.slice(1, -1)}</code>
    const bare = /^<(https?:\/\/[^>\s]+)>$/.exec(piece)
    const named = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(piece)
    const href = bare?.[1] ?? named?.[2]
    if (href && /^https?:\/\//.test(href)) {
      return (
        <a key={i} href={href} target="_blank" rel="noreferrer">
          {named?.[1] ?? href}
        </a>
      )
    }
    // A link to a file of the repository is words here: the site has no such page.
    if (named) return <Fragment key={i}>{named[1]}</Fragment>
    return <Fragment key={i}>{piece}</Fragment>
  })
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim())

type Block = { kind: "p"; text: string } | { kind: "ul"; items: string[] } | { kind: "ol"; items: string[] } | { kind: "table"; head: string[]; rows: string[][] }

const BULLET = /^[-*] /
const NUMBER = /^\d+\. /

/** The blocks of a text: paragraphs, bullet lists (a line that starts "- "), numbered lists ("1. ") and tables (lines that start "|"). */
export function proseBlocks(text: string): Block[] {
  const blocks: Block[] = []
  for (const chunk of text.split(/\n{2,}/)) {
    const lines = chunk.split("\n").filter((line) => line.trim() !== "")
    let rest: string[] = []
    const flush = () => {
      if (rest.length) blocks.push({ kind: "p", text: rest.join(" ") })
      rest = []
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (line.startsWith("|")) {
        flush()
        const table = [line]
        while (lines[i + 1]?.startsWith("|")) table.push(lines[++i])
        const [head, , ...rows] = table
        blocks.push({ kind: "table", head: cells(head), rows: rows.map(cells) })
      } else if (BULLET.test(line) || NUMBER.test(line)) {
        flush()
        const mark = BULLET.test(line) ? BULLET : NUMBER
        const starts = (next: string | undefined) => next !== undefined && (BULLET.test(next) || NUMBER.test(next) || next.startsWith("|"))
        const items: string[] = []
        i--
        while (lines[i + 1] !== undefined && mark.test(lines[i + 1])) {
          items.push(lines[++i].replace(mark, ""))
          // An item runs on over the lines under it until the next item.
          while (lines[i + 1] !== undefined && !starts(lines[i + 1])) items[items.length - 1] += ` ${lines[++i].trim()}`
        }
        blocks.push({ kind: mark === BULLET ? "ul" : "ol", items })
      } else {
        rest.push(line.trim())
      }
    }
    flush()
  }
  return blocks
}

export function Prose({ text, label }: { text: string; label: string }) {
  return (
    <div className="kit-prose">
      {proseBlocks(text).map((block, i) => {
        if (block.kind === "p") return <p key={i}>{inline(block.text)}</p>
        if (block.kind === "ul" || block.kind === "ol") {
          const List = block.kind
          return (
            <List key={i}>
              {block.items.map((item, j) => (
                <li key={j}>{inline(item)}</li>
              ))}
            </List>
          )
        }
        return (
          <Table
            key={i}
            label={label}
            columns={block.head.map((header, column) => ({ header, rowHeader: column === 0, cell: (row: string[]) => inline(row[column] ?? "") }))}
            rows={block.rows}
            rowKey={(row) => row[0]}
          />
        )
      })}
    </div>
  )
}
