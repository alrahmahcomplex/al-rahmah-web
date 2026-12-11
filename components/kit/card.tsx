"use client"

import { useCallback, useId, useRef, useState, type FormHTMLAttributes, type HTMLAttributes, type ReactNode, type Ref } from "react"

import { cn } from "@/lib/utils"

import { ScrollBar } from "./scroll-bar"
import { useScrolls } from "./use-scrolls"
import "./kit.css"

export type CardProps = Omit<HTMLAttributes<HTMLElement>, "title"> & {
  /** The card's heading, an h2 in the Card title style. Names the section for a screen reader. */
  title?: ReactNode
  /** A Slate Quiet line under the title. */
  caption?: ReactNode
  /** Buttons, a link or a chip beside the title: the card then opens with a `CardHead`. Needs `title`; without one they don't show. */
  actions?: ReactNode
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
  /** 20px 22px 16px inside at every width: a card around a log of rows and its page numbers. Used on one screen: Home's Activity log. */
  log?: boolean
  /** 8px at the sides at 860px and narrower, for a wide drawing that needs the width. Used on one screen: a stream page's classroom. */
  snug?: boolean
  /**
   * Its parts one under another, 14px apart, as a CardStack, with no wrapper
   * of their own: a card that is only a stack (the applicant record's
   * cards, a student on the Family page). A `title` is then the stack's
   * first part, 14px above the next, not the 12px under a title over a
   * CardStack. Ignored with `fill`.
   */
  stack?: boolean
  /**
   * At most 48rem wide, a reading width for a long timeline: an applicant's
   * History. A SkeletonBlock standing for it takes `className="kit-card-reading"`.
   */
  reading?: boolean
}

/** A resting white card: 24px corners, the thin Indigo Line, the Card shadow. */
export function Card({ title, caption, actions, titleId, fill, foot, flat, list, log, snug, stack, reading, className, children, ...props }: CardProps) {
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
      {title && actions ? (
        <CardHead title={title} caption={caption} titleId={headingId} actions={actions} />
      ) : (
        <>
          {title && (
            <h2 id={headingId} className="kit-card-title">
              {title}
            </h2>
          )}
          {caption && <p className="kit-card-cap">{caption}</p>}
        </>
      )}
      {children}
    </>
  )
  if (!fill) {
    return (
      <section
        aria-labelledby={title ? headingId : undefined}
        className={cn("kit-card", stack && "kit-card-stack", reading && "kit-card-reading", className)}
        data-flat={flat ? "" : undefined}
        data-list={list ? "" : undefined}
        data-log={log ? "" : undefined}
        data-snug={snug ? "" : undefined}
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

/**
 * A card's head (#508 step 2): the title (an h2, or an h3 inside a section)
 * and its caption on the left, the actions top-right, 6px apart. On a phone
 * the actions wrap under the title. 12px below it comes the card's body.
 */
export function CardHead({
  title,
  caption,
  actions,
  titleId,
  captionId,
  level = 2,
  quiet,
  note,
  noteId,
  className,
}: {
  title: ReactNode
  caption?: ReactNode
  /** Buttons, a link or a chip. */
  actions?: ReactNode
  titleId?: string
  /** The caption's id, for a button the caption explains. */
  captionId?: string
  level?: 2 | 3
  /** The title in Slate Quiet, for a thing that is put away, such as a retired role. */
  quiet?: boolean
  /** A quiet 12.5px line across the head's full width, under the title and actions, such as why an action is off. */
  note?: ReactNode
  /** The note's id, for the button it explains. */
  noteId?: string
  className?: string
}) {
  const Heading = level === 3 ? "h3" : "h2"
  return (
    <div className={cn("kit-card-head", className)}>
      <div className="kit-card-head-t">
        <Heading id={titleId} className="kit-card-title" data-quiet={quiet ? "" : undefined}>
          {title}
        </Heading>
        {caption && (
          <p id={captionId} className="kit-card-cap">
            {caption}
          </p>
        )}
      </div>
      {actions && <div className="kit-card-head-a">{actions}</div>}
      {note ? (
        <p id={noteId} className="kit-card-head-note">
          {note}
        </p>
      ) : null}
    </div>
  )
}

/**
 * A card's body: its parts stacked 14px apart (#508 step 2). After a title, 12px down;
 * inside another card stack, the outer stack's 14px alone. A form can be the stack itself
 * (`as="form"`, with the form's own props and ref).
 * `narrow` keeps it at most 36rem wide (the School fee card, Group links);
 * `narrow="centre"` also centres it, for a page of one small card (the agents'
 * app's waiting, welcome and switched-off cards).
 */
export function CardStack({ narrow, className, ...props }: CardStackProps) {
  const look = { className: cn("kit-card-stack", className), "data-narrow": narrow === "centre" ? "centre" : narrow ? "" : undefined }
  const { as = "div", ...rest } = props
  if (as === "form") return <form {...(rest as FormHTMLAttributes<HTMLFormElement>)} {...look} />
  const Tag = as
  return <Tag {...(rest as HTMLAttributes<HTMLElement>)} {...look} />
}

type CardStackProps = { narrow?: boolean | "centre" } & (
  | ({ as: "form"; ref?: Ref<HTMLFormElement> } & FormHTMLAttributes<HTMLFormElement>)
  | ({ as?: "div" | "section"; ref?: Ref<HTMLElement> } & HTMLAttributes<HTMLElement>)
)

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
 * unconfirmed Family match); `"whisper"`, `"chrome"` and `"mist"` fill it
 * with that Lavender tint, no line, and its quiet text turns Quiet on tint.
 * `centred` centres its parts and words, for a case shown beside another
 * (the design site's Back and Go back, or Home).
 * Used on a student's record; the tints on the design site's Sections card.
 */
export function InsetBox({
  as: Tag = "div",
  tone,
  centred,
  className,
  children,
  ...props
}: HTMLAttributes<HTMLElement> & {
  as?: "div" | "section" | "article"
  tone?: "wait" | "whisper" | "chrome" | "mist"
  /** Its parts and words centred. */
  centred?: boolean
}) {
  return (
    <Tag className={cn("kit-inset", className)} data-tone={tone} data-centred={centred ? "" : undefined} {...props}>
      {children}
    </Tag>
  )
}

/**
 * Actions that stick to the bottom of the stage's scroll inside an ordinary
 * (not filling) kit card, stretched to its edges over a Lavender Mist line.
 * Goes last in the card. Used on one screen: Import agents' check.
 */
export function CardStickyFoot({ children }: { children: ReactNode }) {
  return <div className="kit-card-stickyfoot">{children}</div>
}
