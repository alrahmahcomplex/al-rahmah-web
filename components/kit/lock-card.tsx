import type { FormHTMLAttributes, ReactNode } from "react"

import { Hint, QuestionTitle } from "@/components/guided-form"
import type { IconName } from "@/components/icons"

import { TaskCard } from "./card"
import { IconDisc } from "./states"
import "./kit.css"

/**
 * A page shut behind a password (#508): the task card, 400px at most, with
 * its icon, the title over its hint 8px apart, the form 300px wide (its
 * parts 14px apart), then a 12.5px Slate Quiet line, all centred 20px apart.
 * `heading` is the page's h1 for screen readers, where the card is the page. Used on one screen: the
 * design site's lock screen.
 */
export function LockCard({
  heading,
  icon,
  title,
  hint,
  foot,
  onSubmit,
  children,
}: {
  heading?: ReactNode
  icon: IconName
  title: ReactNode
  hint: ReactNode
  foot: ReactNode
  onSubmit: FormHTMLAttributes<HTMLFormElement>["onSubmit"]
  children: ReactNode
}) {
  return (
    <TaskCard className="kit-lockcard">
      {heading && <h1 className="sr-only">{heading}</h1>}
      <IconDisc name={icon} step />
      <div className="kit-lockcard-head">
        <QuestionTitle>{title}</QuestionTitle>
        <Hint className="text-center">{hint}</Hint>
      </div>
      <form className="kit-lockcard-form" onSubmit={onSubmit} noValidate>
        {children}
      </form>
      <p className="kit-lockcard-foot">{foot}</p>
    </TaskCard>
  )
}
