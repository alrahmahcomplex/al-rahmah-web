"use client"

import { Popover as BasePopover } from "@base-ui/react/popover"
import Form from "next/form"
import type { ButtonHTMLAttributes, ComponentProps, InputHTMLAttributes, ReactNode, Ref } from "react"

import { Icon, type IconName } from "@/components/icons"
import { cn } from "@/lib/utils"

import { RoundButton } from "../button"
import { KeyHint, type KeyHintKey } from "../key-hint"
import "../list-tools.css"
import { Popover } from "../popover"
import { EmptyState } from "../states"
import "./shell.css"

// The parts in the shell's top bar (DESIGN.md, Top bar parts). Each site
// fills them with its own data and words.

/** The orange count on a button's top-right corner (the bell's). Nothing when the count is 0. */
export function CountPip({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <i className="ns-pip" aria-hidden="true">
      {count}
    </i>
  )
}

/**
 * The bell: a 40px round button opening a wide popover, with the orange
 * pip while `count` is over 0. The site loads and lists what is new.
 */
export function BellFrame({
  label,
  title,
  closeLabel,
  count,
  open,
  onOpenChange,
  children,
}: {
  /** The button's name, with the count in it while there is one. */
  label: string
  title: ReactNode
  closeLabel: string
  count: number
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  return (
    <span className="ns-bellw">
      <Popover open={open} onOpenChange={onOpenChange} trigger={<RoundButton icon="bell" label={label} size={40} />} title={title} closeLabel={closeLabel}>
        {children}
      </Popover>
      <CountPip count={count} />
    </span>
  )
}

/** The bell's one quiet line, the EmptyState's line size: "Loading…", "Nothing is waiting." */
export function BellLine({ className, children, role }: { className?: string; children: ReactNode; role?: "status" }) {
  return <EmptyState size="line" title={children} role={role} className={cn("ns-pop-line", className)} />
}

export type PersonPillProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  /** The person's initials in the indigo disc, or `icon` in their place. */
  initials?: string
  icon?: IconName
  name: ReactNode
  /** The quiet line under the name: the role. */
  detail: ReactNode
  ref?: Ref<HTMLButtonElement>
}

/**
 * The signed-in person's pill at the top bar's end: a 30px indigo disc with
 * the initials, then the name over the role. On a phone only the disc shows.
 * It opens the account menu (a `Popover` with this pill as its trigger).
 */
export function PersonPill({ initials, icon, name, detail, className, type = "button", ref, ...props }: PersonPillProps) {
  return (
    <button ref={ref} type={type} className={cn("ns-me", className)} data-icon-host={icon ? "" : undefined} {...props}>
      <i aria-hidden="true" data-icon-host={icon ? "indigo" : undefined}>
        {icon ? <Icon name={icon} size={16} featured /> : initials}
      </i>
      <span>
        <b>{name}</b>
        <small>{detail}</small>
      </span>
    </button>
  )
}

/**
 * The account menu behind a 40px round Menu button (the agents app): a
 * menu popup 270px wide, its rows 6px apart. Fill it with a profile row,
 * `AccountMenuRule`, `AccountMenuLabel` and `AccountMenuSignOut`.
 */
export function AccountMenu({
  label,
  closeLabel,
  open,
  onOpenChange,
  children,
}: {
  /** The Menu button's name, and the menu's. */
  label: string
  closeLabel: string
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  return (
    <BasePopover.Root open={open} onOpenChange={onOpenChange} modal="trap-focus">
      <BasePopover.Trigger render={<RoundButton icon="menu" label={label} size={40} aria-haspopup="menu" aria-expanded={open} />} />
      <BasePopover.Portal>
        <BasePopover.Positioner side="bottom" align="end" sideOffset={8} collisionPadding={16} className="kit-pop-pos">
          <BasePopover.Popup role="menu" aria-label={label} className="kit-pop kit-acct-pop">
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

/** A Lavender Mist line between the account menu's parts. */
export function AccountMenuRule() {
  return <hr className="kit-acct-hr" />
}

/** A quiet name over a control in the account menu ("Language"). */
export function AccountMenuLabel({ children }: { children: ReactNode }) {
  return <p className="kit-acct-label">{children}</p>
}

/** The account menu's Sign out row: the `signout` icon and the words in Red, Red Tint on hover. */
export function AccountMenuSignOut({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" role="menuitem" className="kit-acct-out" data-icon-tone="inherit" onClick={onClick}>
      <Icon name="signout" size={18} />
      <span>{children}</span>
    </button>
  )
}

export type TopBarSearchFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className" | "value"> & {
  /** The words in the box: the key hint shows while it is empty, the Clear × while it is not. */
  value: string
  /** Names the search landmark. */
  areaLabel: string
  /** The keys that come to the box, as a key hint inside its end while it is empty and out of focus. */
  keys: readonly KeyHintKey[]
  /** Whether the box has focus: the key hint hides while it does. */
  focused: boolean
  /** Clears the words; the round Clear × shows while there are some. */
  onClear: () => void
  clearLabel: string
  /** What hangs off the box, such as its results in a portal. */
  children?: ReactNode
  ref?: Ref<HTMLInputElement>
  boxRef?: Ref<HTMLDivElement>
}

/**
 * The staff top bar's search box: 520px, the search icon, the key hint
 * inside its right end at rest and the round Clear × while typing. The site
 * runs the search; pass combobox props through to the input.
 */
export function TopBarSearchField({ areaLabel, keys, focused, onClear, clearLabel, children, ref, boxRef, value, ...props }: TopBarSearchFieldProps) {
  return (
    <div ref={boxRef} role="search" aria-label={areaLabel} className="ns-search">
      <Icon name="search" size={17} className="ns-search-ic" />
      <input ref={ref} type="search" value={value} data-size="search" data-align="start" className="kit-field" {...props} />
      {!focused && value === "" && <KeyHint keys={keys} className="ns-search-keys" />}
      {value !== "" && (
        <button type="button" className="kit-search-x ns-search-x" aria-label={clearLabel} data-icon-host="" onMouseDown={(event) => event.preventDefault()} onClick={onClear}>
          <Icon name="x" size={16} />
        </button>
      )}
      {children}
    </div>
  )
}

/**
 * The top bar's plain search form (the agents app, the design site): the
 * 40px search field in a `role="search"` form. With an `action` it is a
 * Next.js form that opens that page with the words.
 */
export function TopBarSearchForm({ action, className, children, ...props }: Omit<ComponentProps<"form">, "action"> & { action?: string }) {
  if (action)
    return (
      <Form action={action} role="search" className={cn("ns-search", className)} {...props}>
        {children}
      </Form>
    )
  return (
    <form role="search" className={cn("ns-search", className)} {...props}>
      {children}
    </form>
  )
}
