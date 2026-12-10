import type { ReactNode, Ref } from "react"

import { Icon, type IconName } from "@/components/icons"
import { cn } from "@/lib/utils"

import "./kit.css"

export type StatusTone = "bad" | "good" | "wait"

const STATUS_ICON: Record<StatusTone, IconName> = { bad: "alert", good: "check", wait: "alert" }
const STATUS_ROLE: Record<StatusTone, "alert" | "status" | undefined> = { bad: "alert", good: "status", wait: undefined }

/**
 * One line that says how something went (DESIGN.md, Notes → Status line):
 * an error (`bad`, red), a saved or sent message (`good`, green) or a
 * warning (`wait`, orange). 14px, weight 500, a 16px icon. It stays where it
 * is until the person leaves or changes something; it is not a toast.
 *
 * An error is `role="alert"` and a saved line `role="status"` unless `role`
 * says otherwise (`false` for none). With no words it draws nothing but keeps
 * its live region, so a saved line can stay mounted and speak when it fills.
 * `centred` for a centred card, as on the public sign-in pages.
 */
export function StatusLine({
  tone = "bad",
  centred,
  role,
  id,
  ref,
  tabIndex,
  className,
  children,
}: {
  tone?: StatusTone
  centred?: boolean
  role?: "alert" | "status" | "note" | false
  id?: string
  /** For a line that takes focus when it appears, with `tabIndex={-1}` (the robot check). */
  ref?: Ref<HTMLParagraphElement>
  tabIndex?: number
  className?: string
  children?: ReactNode
}) {
  const empty = children === undefined || children === null || children === false || children === ""
  return (
    <p
      id={id}
      ref={ref}
      tabIndex={tabIndex}
      role={role === false ? undefined : (role ?? STATUS_ROLE[tone])}
      className={cn("kit-status", className)}
      data-tone={tone}
      data-align={centred ? "center" : undefined}
    >
      {!empty && (
        <>
          <Icon name={STATUS_ICON[tone]} size={16} />
          <span>{children}</span>
        </>
      )}
    </p>
  )
}

/**
 * A centred status line with the quiet links that answer it, 4px under it,
 * for a centred card: the sign-in card's wrong password with "Forgot your
 * password?". `links` are QuietLinks; with none it is the line alone.
 */
export function StatusWithLinks({ tone, links, children }: { tone?: StatusTone; links?: ReactNode; children: ReactNode }) {
  return (
    <div className="kit-statusw">
      <StatusLine tone={tone} centred>
        {children}
      </StatusLine>
      {links}
    </div>
  )
}
