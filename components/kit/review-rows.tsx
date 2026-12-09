import type { ReactNode } from "react"

import "./kit.css"

// Lists inside a sheet or a task card: the families a change moves, and the
// rows of an uploaded sheet to check before they are saved.

/**
 * A short list that scrolls inside its sheet once it is taller than 12rem
 * (Marketing Agents, Promo codes: the families a discount change moves). Each
 * item is a line over a quiet caption, 13.5px, in the kit's row lists
 * (EntryList): 11px rows, a Lavender Mist line between them.
 */
export function CompactList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="kit-entries kit-compact">
      {children}
    </ul>
  )
}

/** One item of a `CompactList`: its line, then the 12.5px quiet caption under it. */
export function CompactItem({ title, caption }: { title: ReactNode; caption: ReactNode }) {
  return (
    <li>
      {title}
      <small>{caption}</small>
    </li>
  )
}

export type ReviewPair = { key: string; label: ReactNode; value: ReactNode }

/** The rows of an uploaded sheet to check, one card each, 10px apart (Import agents). */
export function ReviewRows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ol aria-label={label} className="kit-review-rows">
      {children}
    </ol>
  )
}

/**
 * One row of an uploaded sheet (Import agents): "Row 12" in 600 and its tags,
 * the reason it is refused or flagged, each value as it was uploaded and as it
 * will be saved, and a quiet line under them. A row that changed since it was
 * checked is Orange Tint inside a Sunrise Orange line.
 */
export function ReviewRow({
  label,
  title,
  tags,
  reason,
  pairs,
  foot,
  changed,
}: {
  label: string
  title: ReactNode
  tags?: ReactNode
  reason?: ReactNode
  pairs: readonly ReviewPair[]
  foot?: ReactNode
  changed?: boolean
}) {
  return (
    <li aria-label={label} className="kit-review" data-changed={changed ? "" : undefined}>
      <div className="kit-review-head">
        <span className="kit-review-title">{title}</span>
        {tags}
      </div>
      {reason && <p className="kit-review-why">{reason}</p>}
      <dl>
        {pairs.map((pair) => (
          <div key={pair.key} className="contents">
            <dt>{pair.label}</dt>
            <dd>{pair.value}</dd>
          </div>
        ))}
      </dl>
      {foot && <p className="kit-review-foot">{foot}</p>}
    </li>
  )
}
