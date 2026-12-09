import type { ReactNode } from "react"

import { Card } from "./card"
import "./kit.css"

/**
 * A rail of choices beside the chosen one's pane (Staff and roles): a
 * filling card whose list scrolls inside it, a Section title on top, a Mist
 * line between rows. On a phone the rows are a strip that scrolls sideways.
 * Each row is a RailItem holding a ListRow.
 */
export function RailCard({ label, title, children, after }: { label: string; title: ReactNode; children: ReactNode; after?: ReactNode }) {
  return (
    <Card fill className="kit-rail">
      <nav aria-label={label}>
        <h2 className="kit-sec-title">{title}</h2>
        <ul className="kit-rail-list">{children}</ul>
        {after}
      </nav>
    </Card>
  )
}

export function RailItem({ children }: { children: ReactNode }) {
  return <li>{children}</li>
}

/** Tick boxes with their names, two columns from 640px (Staff and roles). Plain lines too, when nothing can be ticked. */
export function TickList({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="kit-ticks">
      {children}
    </ul>
  )
}

/** A tick box's name, Slate Quiet when it is off, with a tag such as Added after it. */
export function TickLabel({ htmlFor, off, tag, children }: { htmlFor: string; off?: boolean; tag?: ReactNode; children: ReactNode }) {
  return (
    <div className="kit-tick-line">
      <label htmlFor={htmlFor} data-off={off || undefined}>
        {children}
      </label>
      {tag}
    </div>
  )
}

/** A TickLabel with a quiet 12.5px line under it, such as what the box needs. */
export function TickText({ caption, captionId, children }: { caption?: ReactNode; captionId?: string; children: ReactNode }) {
  return (
    <div className="kit-tick-text">
      {children}
      {caption && (
        <p id={captionId} className="kit-tick-cap">
          {caption}
        </p>
      )}
    </div>
  )
}

/** People in a list (Staff and roles' People in this role): a Mist line between them. */
export function PersonList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="kit-people">
      {children}
    </ul>
  )
}

/**
 * One person: the name in 600 (Slate Quiet when switched off) with "(you)",
 * the email under it, a tag and the actions beside them, then why an action
 * is off, in quiet lines.
 */
export function PersonRow({
  id,
  name,
  you = false,
  off = false,
  email,
  tag,
  actions,
  reasons = [],
  reasonsId,
  children,
}: {
  id?: string
  name: string
  you?: boolean
  off?: boolean
  email: ReactNode
  tag?: ReactNode
  /** Small ghost buttons. */
  actions?: ReactNode
  /** Why an action is off; the buttons name this list with aria-describedby. */
  reasons?: readonly string[]
  reasonsId?: string
  /** Anything else the row holds, such as the sheet an action opens. */
  children?: ReactNode
}) {
  return (
    <li id={id} aria-label={name} className="kit-person">
      <div className="kit-person-top">
        <div className="kit-person-who">
          <p className="kit-person-name" data-off={off || undefined}>
            {name}
            {you && <span> (you)</span>}
          </p>
          <p className="kit-person-mail">{email}</p>
        </div>
        {tag}
        {actions && <div className="kit-person-acts">{actions}</div>}
      </div>
      {reasons.length > 0 && (
        <ul id={reasonsId} className="kit-person-reasons">
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {children}
    </li>
  )
}
