"use client"

import { Popover as BasePopover } from "@base-ui/react/popover"
import type { MouseEvent, ReactElement, ReactNode } from "react"

import type { IconName } from "@/components/icons"
import { cn } from "@/lib/utils"

import { Button, RoundButton } from "./button"
import "./kit.css"

export type PopoverProps = {
  /** The button that opens it, such as a 40px `RoundButton` or the person's pill. */
  trigger: ReactElement
  /** The heading, in the Card title style; it names the popover. */
  title: ReactNode
  /** A line under the heading. */
  description?: ReactNode
  /** `wide` 340px (the bell's list), `narrow` 230px (the account menu). */
  size?: "wide" | "narrow"
  /** Names a Close that only screen readers reach, so touch readers can leave it. Tab skips it; Escape closes. */
  closeLabel: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children?: ReactNode
  className?: string
}

/**
 * A menu or popover (DESIGN.md, Menus and popovers) on base-ui's Popover:
 * Paper, the Indigo Line, 22px corners, the Indigo lift, opening from its
 * button's corner. Tab stays inside; Escape and a click outside close it,
 * and focus returns to the button.
 */
export function Popover({ trigger, title, description, size = "wide", closeLabel, open, onOpenChange, children, className }: PopoverProps) {
  return (
    <BasePopover.Root open={open} onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined} modal="trap-focus">
      <BasePopover.Trigger render={trigger} />
      <BasePopover.Portal>
        <BasePopover.Positioner side="bottom" align="end" sideOffset={8} collisionPadding={16} className="kit-pop-pos">
          <BasePopover.Popup data-size={size} className={cn("kit-pop", className)}>
            <BasePopover.Title className="kit-card-title">{title}</BasePopover.Title>
            {description && <BasePopover.Description className="kit-pop-desc">{description}</BasePopover.Description>}
            {children}
            <BasePopover.Close className="sr-only" tabIndex={-1}>
              {closeLabel}
            </BasePopover.Close>
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  )
}

/** The words, tags and links under a popover's title, 8px apart and left-aligned, at 13.5px: a seat's popover on a stream page. */
export function PopoverBody({ children }: { children: ReactNode }) {
  return <div className="kit-pop-body">{children}</div>
}

/**
 * A popup drawn open in place, standing still in the page: the popover's
 * Paper, line, corners and lift at 288px by 330px, its parts in a column.
 * Only for a picture of a popup on the design site (the value list).
 */
export function StillPopup({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("kit-pop", className)} data-still="">
      {children}
    </div>
  )
}

/** Closes the popover it sits in; renders the given element, such as a kit `Button`. */
export function PopoverClose({ render }: { render: ReactElement }) {
  return <BasePopover.Close render={render} />
}

/**
 * A menu of actions (an applicant's or an agent's More, Roles' Move to…): the
 * narrow popover holding full-width small buttons, left-aligned, 6px apart,
 * each one closing it. A `ButtonLink` in it takes `size="small"` too.
 */
export function ActionMenu({
  trigger,
  title = "More actions",
  closeLabel = "Close",
  children,
}: {
  /** The More button. */
  trigger: ReactElement
  title?: ReactNode
  closeLabel?: string
  /** `ActionMenuItem`s, or a `ButtonLink` for an action that is a page. */
  children: ReactNode
}) {
  return (
    <Popover size="narrow" trigger={trigger} title={title} closeLabel={closeLabel}>
      <div className="kit-actmenu">{children}</div>
    </Popover>
  )
}

/** One action in an `ActionMenu`: a small Ghost button (Bad for one that removes) that closes the menu, then runs. */
export function ActionMenuItem({
  variant = "ghost",
  icon,
  onClick,
  children,
}: {
  variant?: "ghost" | "bad"
  icon?: IconName
  onClick: () => void
  children: ReactNode
}) {
  return (
    <BasePopover.Close
      render={
        <Button variant={variant} size="small" icon={icon} onClick={onClick}>
          {children}
        </Button>
      }
    />
  )
}

/**
 * A panel's filter: the 40px round Filter button, lit while a filter is on,
 * opening a popover of choice lists (and the calendar) that apply at once.
 */
export function FilterPopover({
  label,
  on,
  title,
  closeLabel = "Close",
  children,
}: {
  /** The button's name, such as "Filter Seats by class". */
  label: string
  /** A filter is on: the button shows its dot. */
  on: boolean
  title: ReactNode
  closeLabel?: string
  children: ReactNode
}) {
  return (
    <Popover trigger={<RoundButton icon="filter" label={label} on={on} size={40} />} title={title} closeLabel={closeLabel}>
      <div className="kit-filterpop">{children}</div>
    </Popover>
  )
}

/**
 * The rows of a popover's list (the bell's requests): it scrolls inside the
 * popover once it is taller than the window, and the page under it stays put.
 * `onClick` sees every click inside, so a click on a row's link can close the popover.
 */
export function PopoverRows({ onClick, children }: { onClick?: (event: MouseEvent<HTMLDivElement>) => void; children: ReactNode }) {
  return (
    <div className="kit-pop-rows" onClick={onClick}>
      {children}
    </div>
  )
}
