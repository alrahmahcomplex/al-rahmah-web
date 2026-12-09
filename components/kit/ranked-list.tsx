import Link from "next/link"
import type { ReactNode } from "react"

import { Icon } from "@/components/icons"

import "./kit.css"

/** Children in order (Seats' waiting list): rows of the kit's row lists (EntryList), a Mist line between them. */
export function RankedList({ children }: { children: ReactNode }) {
  return <ol className="kit-entries kit-ranked">{children}</ol>
}

/**
 * One child in a RankedList: the place in quiet figures, the name as a link
 * over a quiet line, and an action at the end in Red, such as Decline. On a
 * phone the action takes its own line.
 */
export function RankedRow({
  rank,
  name,
  href,
  caption,
  action,
}: {
  rank: ReactNode
  name: ReactNode
  href: string
  caption: ReactNode
  action?: { href: string; label: ReactNode; ariaLabel?: string }
}) {
  return (
    <li>
      <span className="kit-rank-no">{rank}.</span>
      <span className="kit-rank-who">
        <Link href={href} className="kit-rank-name">
          {name}
        </Link>
        <span className="kit-rank-cap">{caption}</span>
      </span>
      {action && (
        <Link href={action.href} aria-label={action.ariaLabel} className="kit-rank-act">
          {action.label}
        </Link>
      )}
    </li>
  )
}

/** Children a change moves (a stream that changes who it takes): rows of the kit's row lists, no box. */
export function MoveList({ children }: { children: ReactNode }) {
  return <ol className="kit-entries kit-moves">{children}</ol>
}

/** One child in a MoveList: place, name, and where they go, or "No seat yet" in Red (`to` null). */
export function MoveRow({ rank, name, to, none = "No seat yet" }: { rank: ReactNode; name: ReactNode; to: ReactNode | null; none?: ReactNode }) {
  return (
    <li>
      <span className="kit-rank-no">{rank}.</span>
      <span className="kit-rank-name">{name}</span>
      <span className="kit-move-dest" data-none={to === null || undefined}>
        {to === null ? (
          none
        ) : (
          <>
            <Icon name="right" size={16} />
            {to}
          </>
        )}
      </span>
    </li>
  )
}

/** Things that move up one step (Bring up streams): rows of the kit's row lists, a Mist line between them. */
export function BringList({ children }: { children: ReactNode }) {
  return <ol className="kit-entries kit-bring">{children}</ol>
}

/** One row of a BringList: from, the up arrow, to in 600, a tag, a quiet line, and a note in Sunrise Deep on a line of its own. */
export function BringRow({ from, to, tag, caption, note }: { from: ReactNode; to: ReactNode; tag?: ReactNode; caption?: ReactNode; note?: ReactNode }) {
  return (
    <li>
      <span className="kit-bring-from">{from}</span>
      <Icon name="up" size={16} />
      <span className="kit-bring-to">{to}</span>
      {tag}
      {caption && <span className="kit-rank-cap">{caption}</span>}
      {note && <small className="kit-bring-note">{note}</small>}
    </li>
  )
}
