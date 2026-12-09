"use client"

import { useCallback, useId, useRef, useState, type HTMLAttributes, type ReactNode, type Ref } from "react"

import { cn } from "@/lib/utils"

import { ScrollBar } from "./scroll-bar"
import { useScrolls } from "./use-scrolls"
import "./kit.css"

export type CardProps = Omit<HTMLAttributes<HTMLElement>, "title"> & {
  /** The card's heading, an h2 in the Card title style. Names the section for a screen reader. */
  title?: ReactNode
  /** A Slate Quiet line under the title. */
  caption?: ReactNode
  /** The heading's id; one is made when left out. A card with a title is a region named by it. */
  titleId?: string
  /**
   * Takes the height it is given and scrolls its content inside, above
   * `foot`, with the app's scrollbar just outside its right edge. For a
   * card that fills the stage (`data-stage-fill` in the shell). A filling
   * card comes in a wrapper that holds the bar; lay out the wrapper.
   */
  fill?: boolean
  /** The bottom edge of a filling card, such as a `SaveBar`. */
  foot?: ReactNode
  /** No shadow, and 18px 20px inside at every width: a card level with the flat cards beside it, as Home's chart. */
  flat?: boolean
  /** 8px above and below, the sides as ever: a card that holds only a list of rows. */
  list?: boolean
}

/** A resting white card: 24px corners, the thin Indigo Line, the Card shadow. */
export function Card({ title, caption, titleId, fill, foot, flat, list, className, children, ...props }: CardProps) {
  const madeId = useId()
  const headingId = titleId ?? madeId
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const [body, setBody] = useState<HTMLDivElement | null>(null)
  const scrolls = useScrolls(body)
  // One function for the card's life: a new one each render would detach and attach the body again.
  const holdBody = useCallback((el: HTMLDivElement | null) => {
    bodyRef.current = el
    setBody(el)
  }, [])
  const content = (
    <>
      {title && (
        <h2 id={headingId} className="kit-card-title">
          {title}
        </h2>
      )}
      {caption && <p className="kit-card-cap">{caption}</p>}
      {children}
    </>
  )
  if (!fill) {
    return (
      <section
        aria-labelledby={title ? headingId : undefined}
        className={cn("kit-card", className)}
        data-flat={flat ? "" : undefined}
        data-list={list ? "" : undefined}
        {...props}
      >
        {content}
      </section>
    )
  }
  return (
    <div className="kit-card-wrap">
      <section aria-labelledby={title ? headingId : undefined} className={cn("kit-card", className)} data-fill {...props}>
        {/* In the tab order only while it scrolls, so the keyboard can scroll a body that holds only text. */}
        <div
          ref={holdBody}
          className="kit-card-body"
          tabIndex={scrolls ? 0 : undefined}
        >
          {content}
        </div>
        {foot}
      </section>
      <ScrollBar target={bodyRef} />
    </div>
  )
}

/** The one card on a page that holds the task: 40px corners, no outline, the Indigo lift (The One Lift Rule). */
export function TaskCard({ className, children, ref, ...props }: HTMLAttributes<HTMLElement> & { ref?: Ref<HTMLElement> }) {
  return (
    <section ref={ref} className={cn("kit-task", className)} {...props}>
      {children}
    </section>
  )
}

/**
 * An outlined box inside a card that holds one item on its own, such as the
 * current interview: 20px corners and the 1.5px Indigo Line. `tone="wait"`
 * gives it the wait note's tint, for something that waits on staff (an
 * unconfirmed Family match). Used on one screen: a student's record.
 */
export function InsetBox({
  as: Tag = "div",
  tone,
  className,
  children,
  ...props
}: HTMLAttributes<HTMLElement> & { as?: "div" | "section" | "article"; tone?: "wait" }) {
  return (
    <Tag className={cn("kit-inset", className)} data-tone={tone} {...props}>
      {children}
    </Tag>
  )
}

/**
 * Actions that stick to the bottom of the stage's scroll inside an ordinary
 * (not filling) Card, stretched to the card's edges over a Lavender Mist line.
 * Goes last in the card. Used on one screen: Import agents' check.
 */
export function CardStickyFoot({ children }: { children: ReactNode }) {
  return <div className="kit-card-stickyfoot">{children}</div>
}
