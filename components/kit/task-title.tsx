import type { ReactNode, Ref } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

/**
 * The title of a public step or result: Exo 800 italic Indigo, balanced,
 * 26px; it takes focus without a ring when a step changes. `size="big"`
 * (26–32px) is for the landing page, 404 and 500. `intro` is the 14px line
 * under it. A guided form's question is one too (`QuestionTitle`, an h2).
 */
export function TaskTitle({
  id,
  as: Tag = "h1",
  size,
  intro,
  introId,
  introSize,
  focusable,
  ref,
  className,
  children,
}: {
  id?: string
  /** h2: a guided form's question; h3: a title under a card's own heading (the design site's Type card). */
  as?: "h1" | "h2" | "h3"
  size?: "big"
  /** The line under the title; a list gives one paragraph each. */
  intro?: ReactNode | ReactNode[]
  /** The intro's id, for a dialog that names it with aria-describedby (the first-visit language card); on a list, the first paragraph's. */
  introId?: string
  /** `big`: 16px Ink, 12px apart and under the title (the landing page's welcome). */
  introSize?: "big"
  /** Takes focus without a ring though no ref is passed: a guided form moves the keyboard to its open question by selector. A ref makes it focusable too. */
  focusable?: boolean
  ref?: Ref<HTMLHeadingElement>
  className?: string
  children: ReactNode
}) {
  const title = (
    <Tag ref={ref} id={id} tabIndex={ref || focusable ? -1 : undefined} className={cn("kit-title", !intro && className)} data-size={size}>
      {children}
    </Tag>
  )
  if (!intro) return title
  return (
    <div className={cn("kit-title-w", className)} data-intro={introSize}>
      {title}
      {Array.isArray(intro) ? (
        intro.map((line, i) => (
          <p key={i} id={i === 0 ? introId : undefined} className="kit-title-intro">
            {line}
          </p>
        ))
      ) : (
        <p id={introId} className="kit-title-intro">
          {intro}
        </p>
      )}
    </div>
  )
}
