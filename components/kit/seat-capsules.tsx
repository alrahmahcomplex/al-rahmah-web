import Link from "next/link"
import type { CSSProperties, HTMLAttributes, ReactNode } from "react"

import { cn } from "@/lib/utils"

import "./seat-map.css"

/** One class's seats as a capsule (#405, #581; the over shade from prototype "Class Over Places" v3). */
export type SeatCapsule = {
  key: string
  /** The class's name under the capsule; shown when the capsule is a link. */
  name: string
  /** Seats in the class's streams. */
  seats: number
  /** Children placed who paid in full, paid part, and current students who have not paid. */
  paid: number
  partial: number
  current: number
  /** Of those, the children over the seats (#590): the red shade on top. */
  over: number
  /** What the label says: "7 empty", or null for a full class ("Full"). */
  empty: number | null
  /** The class page; the whole capsule is then the link. */
  href?: string
  /** A screen reader's name for the capsule. */
  label: string
  /** More attributes for the capsule (a link) or its track, such as a tooltip's. */
  attrs?: HTMLAttributes<HTMLElement> & Record<`data-${string}`, string | undefined>
}

/**
 * The Seats capsules: one capsule per class, the seats filled stacked flat
 * from its foot, paid in full, then partial payment, then current students;
 * children over the seats stack on top in Red and the empty part turns Red
 * Tint. Over it "N empty", a red "Full" or a red "N over". In a narrow space
 * the words stand up.
 */
export function SeatCapsules({ capsules, className, after }: { capsules: readonly SeatCapsule[]; className?: string; after?: ReactNode }) {
  const opens = capsules.length > 0 && capsules.every((c) => c.href)
  return (
    <div className={cn("kit-caps-wrap", className)}>
      <div className="kit-caps" data-go={opens ? "" : undefined} style={{ "--n": capsules.length } as CSSProperties}>
        {capsules.map((capsule) => {
          const { paid, partial, current, over, seats } = capsule
          const value = paid + partial + current
          // The empty seats are never netted against the children over: a
          // class with one stream over and another with room shows both.
          const room = Math.max(seats, value + (capsule.empty ?? 0))
          const held = room === 0 ? 0 : (value / room) * 100
          // The children over the seats arrived last: their share comes off
          // the partial payers first, then those paid in full, then current students.
          let rest = over
          const take = (n: number) => {
            const cut = Math.min(n, rest)
            rest -= cut
            return n - cut
          }
          const part = take(partial)
          const full = take(paid)
          const cur = take(current)
          const words = (
            <em className="kit-num" data-full={capsule.empty === null && over === 0 ? "" : undefined}>
              {over > 0 ? (
                <>
                  {capsule.empty ? <span>{capsule.empty} empty</span> : null}{" "}
                  <b>{over} over</b>
                </>
              ) : capsule.empty === null ? (
                "Full"
              ) : (
                `${capsule.empty} empty`
              )}
            </em>
          )
          const stack =
            value > 0 ? (
              <span className="kit-caps-stack" style={{ height: `${Math.max(6, held)}%` }}>
                {full > 0 && <i data-k="paid" style={{ flexGrow: full }} />}
                {part > 0 && <i data-k="partial" style={{ flexGrow: part }} />}
                {cur > 0 && <i data-k="current" style={{ flexGrow: cur }} />}
                {over > 0 && <i data-k="over" style={{ flexGrow: over }} />}
              </span>
            ) : null
          if (opens && capsule.href) {
            return (
              <Link key={capsule.key} href={capsule.href} className="kit-cap kit-cap-go" aria-label={capsule.label} {...capsule.attrs}>
                {words}
                <span className="kit-caps-track" data-over={over > 0 || undefined} data-anchor="">
                  {stack}
                </span>
                <small className="kit-cap-name">{capsule.name}</small>
              </Link>
            )
          }
          return (
            <div key={capsule.key} className="kit-cap">
              {words}
              <span role="img" aria-label={capsule.label} className="kit-caps-track" data-over={over > 0 || undefined} {...capsule.attrs}>
                {stack}
              </span>
            </div>
          )
        })}
      </div>
      {!opens && after}
    </div>
  )
}

export type SeatCapsuleKind = "paid" | "partial" | "current" | "over" | "free"

/** What the capsules' shades mean. */
export function SeatCapsuleKey({ label, items }: { label: string; items: readonly { kind: SeatCapsuleKind; name: string }[] }) {
  return (
    <ul className="kit-caps-key" aria-label={label}>
      {items.map((item) => (
        <li key={item.kind}>
          <i data-k={item.kind} aria-hidden="true" />
          {item.name}
        </li>
      ))}
    </ul>
  )
}
