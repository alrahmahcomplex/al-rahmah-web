import type { ReactNode } from "react"

import "./kit.css"

/**
 * The line under name boxes that shows the whole name as it is typed:
 * 13.5px Ink Soft, the name 600 Ink with its letters a little apart. It keeps
 * its one line of room while empty, so the form doesn't jump when the first
 * letter comes. Screen readers hear each change (`aria-live`).
 */
export function LiveName({ id, label, name }: { id?: string; label: ReactNode; name: string }) {
  return (
    <p id={id} className="kit-live-name" aria-live="polite">
      {name && (
        <>
          {label} <b>{name}</b>
        </>
      )}
    </p>
  )
}

export type NamePairSide = { label: ReactNode; name: ReactNode }

/**
 * Two names side by side to compare, as the name on this application beside
 * the one on another child's record: a 0.75px Indigo outline, a dashed line
 * between, each name 15px under its small Ink Soft label.
 */
export function NamePair({ a, b }: { a: NamePairSide; b: NamePairSide }) {
  return (
    <div className="kit-name-pair">
      {[a, b].map((side, i) => (
        <div key={i}>
          <small>{side.label}</small>
          <b>{side.name}</b>
        </div>
      ))}
    </div>
  )
}
