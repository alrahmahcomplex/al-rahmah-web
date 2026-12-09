import type { ReactNode } from "react"

import { SubHeading } from "./card-parts"
import "./kit.css"
import "./previews.css"

/**
 * What a change would do: a boxed list of the people it reaches, under a
 * small title ("Before you save", "If you grant it"). It holds a
 * `ChangePreviewList`, or a loading line or a note while the list is worked
 * out. `titleAs` makes the title a heading where the sheet needs one. The
 * Sibling fee edit and the Sibling group's request sheet.
 */
export function ChangePreview({ title, titleAs = "p", children }: { title: ReactNode; titleAs?: "p" | "h3" | "h4"; children: ReactNode }) {
  return (
    <div className="kit-cpv">
      <SubHeading as={titleAs} className="kit-cpv-h">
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
 * new value on the right with quiet lines under it (`children`). The value
 * can be a Tag, as "If you grant it" shows each child's fee. `here` marks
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

/** A quiet line at the foot of a `ChangePreview`, such as "No sibling's fee changes." or the fee changes a grant makes. */
export function ChangePreviewNone({ children }: { children: ReactNode }) {
  return <p className="kit-cpv-none">{children}</p>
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
