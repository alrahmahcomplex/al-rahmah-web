"use client"

import { Icon } from "@/components/icons"
import { cn } from "@/lib/utils"

import { Avatar } from "./avatar"
import { Button } from "./button"
import "./kit.css"
import "./school-parts.css"

/** "ZAINABU MSHAMU" gives "ZM". */
const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0] ?? "")
    .join("")
    .toUpperCase()

/**
 * An access request (school split, prototype v6), at the top of the asker's
 * role on Staff and roles for the people who manage that role. The asker's
 * avatar, "<NAME> asks for access", where and when they asked, then one Add
 * button for each missing permission the reader can give, and Decline. Add
 * selects the box below; nothing changes until Save changes. When every
 * permission asked for is selected (`selected`, by default when there is no
 * Add button left), the card says so in place of the Add buttons. While the
 * decline is sent, Decline reads Declining… and every button waits.
 */
export function AccessRequestCard({
  name,
  from,
  when,
  permissions,
  onAdd,
  onDecline,
  selected = permissions.length === 0,
  declining = false,
  disabled = false,
  className,
}: {
  /** The asker, in capitals. */
  name: string
  /** The page they asked from: "Applicants", "the Family page". */
  from: string
  /** "today 09:14". */
  when: string
  /** The permissions still to add, by their label on Staff and roles. */
  permissions: readonly { id: string; label: string }[]
  onAdd?: (id: string) => void
  onDecline?: () => void
  /** Every permission asked for is selected below. */
  selected?: boolean
  /** The decline is on its way. */
  declining?: boolean
  /** Another change is on its way: the buttons wait. */
  disabled?: boolean
  className?: string
}) {
  return (
    <div role="region" aria-label="Access request" className={cn("kit-ask", className)}>
      <Avatar initials={initialsOf(name)} size={36} />
      <div className="kit-ask-t">
        <b>{name} asks for access</b>
        <small>
          From {from} · {when}
        </small>
        {selected && (
          <small className="kit-ask-ok" data-icon-tone="inherit">
            <Icon name="check" size={16} />
            Selected below. Press Save changes.
          </small>
        )}
        <div className="kit-ask-act">
          {permissions.map((p) => (
            <Button key={p.id} size="small" disabled={disabled || declining} onClick={() => onAdd?.(p.id)}>
              Add “{p.label}”
            </Button>
          ))}
          <Button variant="ghost" size="small" pending={declining} disabled={disabled && !declining} onClick={onDecline}>
            {declining ? "Declining…" : "Decline"}
          </Button>
        </div>
      </div>
    </div>
  )
}
