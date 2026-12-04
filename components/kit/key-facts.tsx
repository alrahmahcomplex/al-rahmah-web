import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

import "./key-facts.css"

export type KeyFact = {
  /** The fact's name, such as "Code". Slate Quiet, over the value. */
  name: string
  /** The value. */
  value: ReactNode
  /** One small action after the value: the copy button, Send invite. */
  action?: ReactNode
  /** A quiet word after the value, such as "Standard". */
  note?: ReactNode
  /** The whole value quiet, for a fact not there yet ("After approval"). */
  quiet?: boolean
  /** A code such as "SHO-041": monospace, Rahmah Indigo, as in the code chip. */
  code?: boolean
  /** The value as a link, such as "tel:+255712345678" to call a mobile: indigo, underlined. */
  href?: string
}

/**
 * The key facts strip (#666 decision 25, prototype B1nQxzuAU68nMuy94osFze
 * v8): under a record page's title, up to four facts, each a Slate Quiet name
 * over its value. One row on a wide screen with a thin line between facts;
 * two by two in a white box on a phone. The rest of the record goes in a
 * Details side sheet.
 */
export function KeyFacts({ facts, label = "Key facts", className }: { facts: readonly KeyFact[]; label?: string; className?: string }) {
  return (
    <dl className={cn("kit-facts", className)} aria-label={label}>
      {facts.slice(0, 4).map((fact) => (
        <div key={fact.name} className="kit-fact">
          <dt>{fact.name}</dt>
          <dd data-quiet={fact.quiet ? "" : undefined}>
            {fact.code ? (
              <b className="kit-fact-code">{fact.value}</b>
            ) : fact.href ? (
              <a className="kit-fact-link" href={fact.href}>
                {fact.value}
              </a>
            ) : (
              fact.value
            )}
            {fact.note && <span className="kit-fact-note">{fact.note}</span>}
            {fact.action}
          </dd>
        </div>
      ))}
    </dl>
  )
}
