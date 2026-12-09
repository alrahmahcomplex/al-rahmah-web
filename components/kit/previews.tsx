import type { ReactNode } from "react"

import { SubHeading } from "./card-parts"
import "./kit.css"
import "./previews.css"

/**
 * "Before you save": a boxed list of the people a change reaches, under a
 * small title. It holds a `ChangePreviewList`, or a loading line or a note
 * while the list is worked out. Used on one screen: the Sibling fee edit.
 */
export function ChangePreview({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="kit-cpv">
      <SubHeading as="p" className="kit-cpv-h">
        {title}
      </SubHeading>
      {children}
    </div>
  )
}

export function ChangePreviewList({ children }: { children: ReactNode }) {
  return <ul className="kit-cpv-list">{children}</ul>
}

/**
 * One person in a `ChangePreview`: the name and a quiet note on the left, the
 * new value on the right with quiet lines under it (`children`). `here` marks
 * the record's own student in indigo; `dim` makes the value Slate Quiet, as
 * "No change".
 */
export function ChangePreviewRow({
  here,
  name,
  note,
  value,
  dim,
  children,
}: {
  here?: boolean
  name: ReactNode
  note: ReactNode
  value: ReactNode
  dim?: boolean
  children?: ReactNode
}) {
  return (
    <li data-here={here || undefined}>
      <div className="kit-cpv-l">
        <b>{name}</b>
        <small>{note}</small>
      </div>
      <div className="kit-cpv-r">
        <b className={dim ? "kit-cpv-dim" : undefined}>{value}</b>
        {children}
      </div>
    </li>
  )
}

/** A quiet line at the foot of a `ChangePreview`, such as "No sibling's fee changes." */
export function ChangePreviewNone({ children }: { children: ReactNode }) {
  return <p className="kit-cpv-none">{children}</p>
}

/**
 * What a decision would do to each person: the name in bold, a tag at the
 * right, and a line under them in Ink Soft. Used on one screen: the Sibling
 * group's request sheet ("If you grant it").
 */
export function OutcomeList({ children }: { children: ReactNode }) {
  return <ul className="kit-outc">{children}</ul>
}

export function OutcomeRow({ name, tag, children }: { name: ReactNode; tag: ReactNode; children: ReactNode }) {
  return (
    <li>
      <b>{name}</b>
      {tag}
      <small>{children}</small>
    </li>
  )
}

/**
 * The children a change also reaches, as a bulleted list: each name with its
 * Admission Number in tabular figures. It takes the text size around it.
 * Used on a student's record (a Family step, a shared parent) and the Family
 * page's custodian sheet.
 */
export function AffectedList({ items }: { items: readonly { id: string; name: ReactNode; number: ReactNode }[] }) {
  return (
    <ul className="kit-affected">
      {items.map((item) => (
        <li key={item.id}>
          {item.name} <span className="kit-num">{item.number}</span>
        </li>
      ))}
    </ul>
  )
}
