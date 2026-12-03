"use client"

import { useState, useTransition, type MouseEvent } from "react"
import { useFormStatus } from "react-dom"

import { Button, ListRow, Note, Popover, RoundButton } from "@/components/kit"

import { signOut } from "../actions"
import type { ShellPerson } from "../shell-types"
import { loadBellRequests } from "./bell-actions"
import type { BellRequest } from "./bell-requests"
import { ResetDemoRow, ResetDemoSheet } from "./reset-demo"

// The top bar search lives in top-bar-search.tsx (prototype KiK2z8WYtqW3ujuhKijF5u v5).
export { TopBarSearch } from "./top-bar-search"

type Loaded = { state: "loading" } | { state: "failed" } | { state: "ready"; requests: BellRequest[] }

/**
 * The bell (DESIGN.md, Top bar parts): the orange pip counts the Pending
 * Discount and Reopening requests this person may decide, and the access
 * requests waiting for them (#619). Opening the
 * popover loads the list and hides the pip until the next page load, or
 * until more requests arrive.
 */
export function Bell({ pending }: { pending: number }) {
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(0)
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" })
  const [, startLoading] = useTransition()
  const unread = pending > seen ? pending : 0

  function load() {
    setLoaded({ state: "loading" })
    startLoading(async () => {
      try {
        const result = await loadBellRequests()
        setLoaded(result.ok ? { state: "ready", requests: result.data } : { state: "failed" })
      } catch {
        setLoaded({ state: "failed" })
      }
    })
  }

  // A chosen request opens its screen; the popover closes with it.
  function closeOnLink(event: MouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("a")) setOpen(false)
  }

  return (
    <span className="ns-bellw">
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next) {
            setSeen(pending)
            load()
          }
        }}
        trigger={<RoundButton icon="bell" label={unread ? `New requests, ${unread} waiting` : "New requests"} size={40} />}
        title="New requests"
        closeLabel="Close"
      >
        {loaded.state === "loading" && (
          <p role="status" className="ns-pop-line">
            Loading…
          </p>
        )}
        {loaded.state === "failed" && (
          <Note tone="bad" role="alert">
            The requests could not be loaded. Try again in a moment.
          </Note>
        )}
        {loaded.state === "ready" &&
          (loaded.requests.length === 0 ? (
            <p className="ns-pop-line">Nothing is waiting.</p>
          ) : (
            <div className="ns-requests" onClick={closeOnLink}>
              {loaded.requests.map((request) => (
                <ListRow key={request.key} icon={request.icon} title={request.title} caption={request.caption} href={request.href} />
              ))}
            </div>
          ))}
      </Popover>
      {unread > 0 && (
        <i className="ns-pip" aria-hidden="true">
          {unread}
        </i>
      )}
    </span>
  )
}

/** Up to two initials: "Test Admissions" is TA. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("")
}

function SignOutButton() {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant="ghost" pending={pending}>
      Sign out
    </Button>
  )
}

/**
 * The signed-in person's pill: initials, then the name over the role (only
 * the initials on a phone). It opens the account menu with Sign out, and on
 * the demo, for those allowed, Reset demo above it.
 */
export function PersonMenu({ person }: { person: ShellPerson }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [askReset, setAskReset] = useState(false)
  return (
    <>
      <PersonPopover
        person={person}
        open={menuOpen}
        onOpenChange={setMenuOpen}
        onAskReset={() => {
          setMenuOpen(false)
          setAskReset(true)
        }}
      />
      {person.canResetDemo && <ResetDemoSheet open={askReset} onOpenChange={setAskReset} />}
    </>
  )
}

function PersonPopover({
  person,
  open,
  onOpenChange,
  onAskReset,
}: {
  person: ShellPerson
  open: boolean
  onOpenChange: (open: boolean) => void
  onAskReset: () => void
}) {
  return (
    <Popover
      open={open}
      onOpenChange={onOpenChange}
      size="narrow"
      trigger={
        <button type="button" className="ns-me">
          <i aria-hidden="true">{initials(person.name)}</i>
          <span>
            <b>{person.name}</b>
            <small>{person.roleName}</small>
          </span>
        </button>
      }
      title={person.name}
      description={person.roleName}
      closeLabel="Close"
    >
      {person.canResetDemo && <ResetDemoRow onAsk={onAskReset} />}
      <form action={signOut} className="ns-signout">
        <SignOutButton />
      </form>
    </Popover>
  )
}
