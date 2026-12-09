import type { HTMLAttributes, ReactNode } from "react"

import { cn } from "@/lib/utils"

import { Avatar, InitialsDisc } from "./avatar"
import { BackButton, type BackButtonProps } from "./back-button"
import { Card } from "./card"
import { TagRow } from "./chips"
import { SkeletonBlock } from "./states"
import "./kit.css"
import "./record-header.css"

/**
 * The top of a student's record: the round Back, the initials disc, the name
 * with its chips, the facts line under it (the Admission Number first, then
 * the others with dots between), and the actions on the right. It wraps on a
 * phone. Used on one screen: a student's record (and its Request reopening page).
 */
export function RecordHeader({
  back,
  initials,
  title,
  chips,
  number,
  facts,
  actions,
}: {
  /** The round Back left of the disc; left out on a current student's page. */
  back?: Pick<BackButtonProps, "fallback" | "within" | "pageParams" | "onBack">
  initials: string
  title: ReactNode
  /** Status chips and line tags after the name, with `RecordSince` where it belongs. */
  chips?: ReactNode
  /** The Admission Number, first in the facts line. */
  number: ReactNode
  /** The other facts, each a short phrase; a boolean, null or undefined one is left out. */
  facts: readonly ReactNode[]
  actions?: ReactNode
}) {
  return (
    <header className="kit-rh">
      <div className="kit-rh-who">
        {back && <BackButton {...back} className="kit-ph-back kit-rh-back" />}
        <InitialsDisc initials={initials} />
        <div className="min-w-0">
          <div className="kit-rh-title">
            <h1 className="kit-ph-title">{title}</h1>
            {chips && <TagRow>{chips}</TagRow>}
          </div>
          <p className="kit-rh-facts">
            <span className="kit-strong kit-num" aria-label="Admission Number">
              {number}
            </span>
            {facts
              .filter((fact) => fact !== false && fact !== true && fact !== null && fact !== undefined)
              .map((fact, i) => [
                <span key={`d${i}`} aria-hidden="true">
                  ·
                </span>,
                <span key={`f${i}`}>{fact}</span>,
              ])}
          </p>
        </div>
      </div>
      <div className="kit-rh-act">{actions}</div>
    </header>
  )
}

/**
 * A `RecordHeader` while its page loads, in the header's own boxes: the round
 * Back, the disc, the name and the facts line, then a pill for each action
 * width in `actions` (left out: no actions box).
 */
export function RecordHeaderSkeleton({ actions }: { actions?: readonly number[] }) {
  return (
    <div className="kit-rh">
      <div className="kit-rh-who">
        <SkeletonBlock width={40} height={40} shape="pill" className="kit-rh-back" />
        <SkeletonBlock width={48} height={48} shape="pill" />
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <SkeletonBlock width={280} height={32} className="max-w-full" />
          <SkeletonBlock width={360} height={16} className="max-w-full" />
        </div>
      </div>
      {actions && (
        <div className="kit-rh-act">
          {actions.map((width, i) => (
            <SkeletonBlock key={i} width={width} height={36} shape="pill" />
          ))}
        </div>
      )}
    </div>
  )
}

/** "since 3 Nov 2026" after the status chip in a `RecordHeader`: Slate Quiet, 13px. */
export function RecordSince({ children }: { children: ReactNode }) {
  return <span className="kit-rh-since">{children}</span>
}

/**
 * A card's head for one person: a 40px initial, the name in the card title's
 * face at 18px with a quiet number under it, and the chips on the right,
 * wrapping under on a narrow card. Used on one screen: the Family page.
 */
export function PersonCardHead({
  initial,
  name,
  nameId,
  number,
  chips,
}: {
  initial: string
  name: ReactNode
  /** The heading's id, which names the card. */
  nameId: string
  number: ReactNode
  chips?: ReactNode
}) {
  return (
    <div className="kit-pch">
      <Avatar initials={initial} size={40} />
      <div className="kit-pch-tx">
        <h2 id={nameId} className="kit-pch-name">
          {name}
        </h2>
        <small className="kit-num">{number}</small>
      </div>
      <div className="kit-pch-chips">{chips}</div>
    </div>
  )
}

type StepCardProps = Omit<HTMLAttributes<HTMLElement>, "title"> & {
  title: ReactNode
  /** The heading's id, which names the step. Without one, name it with `aria-label`. */
  titleId?: string
  /** Inside another card: no card box of its own. */
  nested?: boolean
}

/**
 * A step to take: the title and a 14px Ink Soft line under it on the left,
 * the action on the right, which wraps under them on a phone. Inline forms
 * that open from the action take the whole row (`basis-full`). Used on one
 * screen: a student's record (Next step, Record the School fee, Refund the parent).
 */
export function StepCard({ title, caption, titleId, nested, className, children, ...props }: StepCardProps & { caption: ReactNode }) {
  const head = (
    <div>
      <h2 id={titleId} className="kit-card-title">
        {title}
      </h2>
      <p className="kit-card-cap">{caption}</p>
    </div>
  )
  if (nested) {
    return (
      <section aria-labelledby={titleId} className={cn("kit-step", className)} {...props}>
        {head}
        {children}
      </section>
    )
  }
  return (
    <Card aria-labelledby={titleId} className={cn("kit-step", className)} {...props}>
      {head}
      {children}
    </Card>
  )
}

/**
 * Why nothing can be done here: the title, then what closed it and what
 * comes next, 12px apart in 14px text. Used on one screen: a student's
 * record (a closed application, and a refund that closed it).
 */
export function ClosedCard({ title, titleId, nested, className, children, ...props }: StepCardProps) {
  const head = (
    <h2 id={titleId} className="kit-card-title">
      {title}
    </h2>
  )
  if (nested) {
    return (
      <section aria-labelledby={titleId} className={cn("kit-closed", className)} {...props}>
        {head}
        {children}
      </section>
    )
  }
  return (
    <Card aria-labelledby={titleId} className={cn("kit-closed", className)} {...props}>
      {head}
      {children}
    </Card>
  )
}
