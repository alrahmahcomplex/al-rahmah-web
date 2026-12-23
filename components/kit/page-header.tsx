"use client"

import Link from "next/link"
import { Fragment, useSyncExternalStore, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { Icon } from "@/components/icons"
import { cn } from "@/lib/utils"

import { BackButton, type BackButtonProps } from "./back-button"
import "./kit.css"
import { SCHOOL_NAME, type School } from "./school"
import "./school-parts.css"

/** The id of the actions slot at the right of the page header. */
export const PAGE_ACTIONS_ID = "kit-page-actions"

/**
 * The top of a staff page (DESIGN.md, Typography): the one h1 in Exo 800
 * italic, a Slate Soft subtitle, and the actions on the right, on the
 * title's row even with a subtitle under it (prototype XscvDpZzbCKhQWiPZ8W8oD
 * v2). Before the title an optional Round Back; after it an optional count,
 * School tag and status tags. On a phone the actions go under the subtitle. A
 * page passes its actions here; a client part deeper in the page can add one
 * through PageActions instead. A table page's More button (`more`) sits at
 * the right end of the title's row at every width, or just before the page's
 * own button when it has one.
 */
export function PageHeader({
  title,
  subtitle,
  actions,
  more,
  count,
  countLabel,
  trail,
  back,
  school,
  tags,
  level = 1,
  flush,
  actionsStay,
  className,
}: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  /** A `MoreMenu`: Import, Export and Print on a page with a table (#811). It keeps the actions beside the title on a phone too, while there is room. */
  more?: ReactNode
  /** A total after the title, in a pill of the title's height, such as the year's interviews. */
  count?: number
  /** The count's name for a screen reader, such as "142 interviews". */
  countLabel?: string
  /** The pages before this one, each a link, as on a record reached from a list. */
  trail?: readonly TrailStep[]
  /**
   * The 40px Round Back left of the title (`BackButton`): to the page before
   * this one in the tab when it is the app's, else to `fallback`. Staff pages
   * pass `within: "/staff"`.
   */
  back?: PageBack
  /** The School tag after the count, for someone who sees one school only. */
  school?: School
  /** Status tags after the title, as on one record: a Status chip, a Tag. */
  tags?: ReactNode
  /** 1 on a page. 2 only where the header is shown as an example, as on the kit page. */
  level?: 1 | 2
  /** No space under the header: the page's own gap spaces it, as on Audit. Give its SkeletonHeader `flush` too. */
  flush?: boolean
  /**
   * The actions stay right of the title at every width, the subtitle under
   * both, and the header is 18px above the page: the Agents app's headers.
   */
  actionsStay?: boolean
  className?: string
}) {
  const Heading = level === 1 ? "h1" : "h2"
  // The subtitle is the header's own row under the title's, so the actions
  // line up with the title rather than with the title and subtitle together.
  // It comes before the actions in the page's order, as on a phone's screen.
  return (
    <header className={cn("kit-ph", className)} data-flush={flush ? "" : undefined} data-act={actionsStay ? "stay" : more ? "more" : undefined}>
      <div>
        <div className="kit-ph-line">
          {back && <BackButton {...back} size={40} className="kit-ph-back" />}
          {trail && <TitleTrail steps={trail} />}
          <Heading className="kit-ph-title">{title}</Heading>
          {count !== undefined && <TitleCount count={count} label={countLabel} />}
          {school && <TitleSchool school={school} />}
          {tags}
        </div>
      </div>
      {subtitle && <p className="kit-ph-sub">{subtitle}</p>}
      <div id={level === 1 ? PAGE_ACTIONS_ID : undefined} className="kit-ph-act">
        {more}
        {actions}
      </div>
    </header>
  )
}

/** A page header's Round Back: `BackButton`'s props, at the header's size. */
export type PageBack = Pick<BackButtonProps, "fallback" | "label" | "within" | "pageParams" | "cameFromApp" | "onBack">

export type TrailStep = { label: string; href: string }

/** The pages before the title, each a link in the title's size, then a chevron. */
export function TitleTrail({ steps }: { steps: readonly TrailStep[] }) {
  return (
    <>
      {steps.map((step) => (
        <Fragment key={step.href}>
          <Link href={step.href} className="kit-ph-trail">
            {step.label}
          </Link>
          <Icon name="right" size={24} className="kit-ph-sep" />
        </Fragment>
      ))}
    </>
  )
}

/** A total in a pill of the title's height, after the title. */
export function TitleCount({ count, label }: { count: number; label?: string }) {
  return (
    <span className="kit-ph-count" role="img" aria-label={label ?? String(count)}>
      {count}
    </span>
  )
}

/** The School tag at the count pill's size: the line Tag with the school icon. */
export function TitleSchool({ school }: { school: School }) {
  return (
    <span className="kit-chip kit-ph-school" data-tone="line">
      <Icon name="school" size={16} />
      {SCHOOL_NAME[school]}
    </span>
  )
}

const subscribe = () => () => {}
const readSlot = () => document.getElementById(PAGE_ACTIONS_ID)
const noSlot = () => null

/**
 * Puts an action, such as a form's Cancel, into the page header's slot from a
 * client part of the page. The slot exists only in the browser, so the server
 * renders nothing here and the action appears once the header is on screen.
 * The slot is found once, on mount: keep this under the same page as its
 * header, so the two mount and unmount together. `fill`: at 860px and
 * narrower the actions take the header's whole width, each one stretched
 * (a stream page's Share through WhatsApp).
 */
export function PageActions({ fill, children }: { fill?: boolean; children: ReactNode }) {
  const slot = useSyncExternalStore(subscribe, readSlot, noSlot)
  if (!slot) return null
  return createPortal(fill ? <div className="kit-ph-fill">{children}</div> : children, slot)
}

/**
 * A short line above a page's first part, such as Home's date: Exo 700
 * italic 13px in capitals, spaced, in Sunrise Deep.
 */
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("kit-eyebrow", className)}>{children}</p>
}
