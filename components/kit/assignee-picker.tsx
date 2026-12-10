import type { ReactNode } from "react"

import "./kit.css"

/**
 * Who a record is assigned to (#508): the name in 600, or the quiet
 * `empty` words, with `action` (Assign or Change) at the row's right; under
 * it, while `open`, an outlined box with its quiet `listTitle` over the
 * people to pick from (`children`, a FilterChoices). Used on one screen:
 * Applicants' side sheet.
 */
export function AssigneePicker({
  name,
  empty,
  action,
  open,
  listTitle,
  children,
}: {
  name?: ReactNode
  empty: ReactNode
  action?: ReactNode
  open: boolean
  listTitle: ReactNode
  children: ReactNode
}) {
  return (
    <>
      <div className="kit-assign">
        {name ? <b>{name}</b> : <span className="kit-quiet">{empty}</span>}
        {action}
      </div>
      {open && (
        <div className="kit-assign-list">
          <p className="kit-small">{listTitle}</p>
          {children}
        </div>
      )}
    </>
  )
}
