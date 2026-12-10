"use client"

import Link from "next/link"
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from "react"

import { Icon, type IconName } from "@/components/icons"
import { cn } from "@/lib/utils"

import "./kit.css"

export type ButtonVariant = "go" | "ghost" | "bad" | "warn"
export type ButtonSize = "default" | "small" | "wide" | "slim"

const VARIANT_CLASS: Record<ButtonVariant, string> = { go: "kit-go", ghost: "kit-ghost", bad: "kit-bad", warn: "kit-warn" }

type Look = {
  /**
   * `go`: the one orange next step on a screen, the only filled button.
   * `ghost`: the other way forward. `bad`: outlined red, for a step that
   * removes, declines or clears. `warn`: outlined dark orange, for a step
   * back that can be undone, such as withdrawing a request.
   */
  variant?: ButtonVariant
  /**
   * `default` 44px, `small` 36px for actions inside a card or header, `wide` full width at the foot of a task card or sheet,
   * `slim` the full-width 52px pill at 16px for plain actions stacked in a card (Share, Copy).
   */
  size?: ButtonSize
  /** A leading icon, such as "plus". */
  icon?: IconName
  /** Ends the label with the `right` chevron. A Continue button always has it. */
  chevron?: boolean
  /** A long label wraps to a second line, centred, instead of staying on one. */
  wrap?: boolean
}

function lookClass({ variant = "go", size = "default", wrap }: Look, className?: string) {
  return cn("kit-btn", VARIANT_CLASS[variant], size === "small" && "kit-sm", size === "wide" && "kit-wide", size === "slim" && "kit-slim", wrap && "kit-wrap", className)
}

function Inside({ icon, chevron, children }: { icon?: IconName; chevron?: boolean; children: ReactNode }) {
  return (
    <>
      {icon && <Icon name={icon} />}
      <span>{children}</span>
      {chevron && <Icon name="right" />}
    </>
  )
}

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> &
  Look & {
    children: ReactNode
    /**
     * The action is running. Pass the label that says so ("Saving…") as
     * `children` in the same render. The button stays focusable and in the
     * tab order, refuses clicks and form submits, and is announced busy.
     */
    pending?: boolean
    ref?: Ref<HTMLButtonElement>
  }

/** The kit's one button (DESIGN.md, Buttons): Go, Ghost, Bad and Warn; Small, Wide and Slim. Exo 600 italic in a full pill. */
export function Button({ variant, size, icon, chevron, wrap, pending, className, children, type = "button", onClick, ref, ...props }: ButtonProps) {
  const refuse = pending || props["aria-disabled"] === true || props["aria-disabled"] === "true"
  return (
    <button
      ref={ref}
      type={type}
      {...props}
      aria-busy={pending || undefined}
      aria-disabled={refuse || undefined}
      className={lookClass({ variant, size, wrap }, className)}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        if (refuse) {
          event.preventDefault()
          return
        }
        onClick?.(event)
      }}
    >
      <Inside icon={icon} chevron={chevron && !pending}>
        {children}
      </Inside>
    </button>
  )
}

export type ButtonLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "children" | "href"> &
  Look & {
    href: string
    children: ReactNode
    /** As next/link's: false keeps the scroll position, for a link that only shows more of the same page. */
    scroll?: boolean
    /** An outside address that opens in a new tab, such as a WhatsApp message (wa.me). */
    newTab?: boolean
  }

/**
 * A link drawn as a kit button, for a next step that is a page ("Open
 * Applicants"). With `newTab` it opens an outside address in a new tab.
 */
export function ButtonLink({ variant, size, icon, chevron, wrap, className, children, href, scroll, newTab, ...props }: ButtonLinkProps) {
  if (newTab)
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" {...props} className={lookClass({ variant, size, wrap }, className)}>
        <Inside icon={icon} chevron={chevron}>
          {children}
        </Inside>
      </a>
    )
  return (
    <Link href={href} scroll={scroll} {...props} className={lookClass({ variant, size, wrap }, className)}>
      <Inside icon={icon} chevron={chevron}>
        {children}
      </Inside>
    </Link>
  )
}

export type RoundButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> & {
  icon: IconName
  /** The button's name; the icon itself is hidden. */
  label: string
  /** 44px outlined in a guided form, 40px outlined in the top bar, 36px borderless to close a sheet. */
  size?: 44 | 40 | 36
  /**
   * Something it controls is on, such as a filter: its icon keeps its two
   * colours on a Lavender Whisper circle with the stronger line. The name
   * stays the same; say what is on elsewhere on the screen.
   */
  on?: boolean
  /** No outline or fill at rest, Lavender Whisper while `aria-pressed` (the shell's sidebar toggle). */
  quiet?: boolean
  ref?: Ref<HTMLButtonElement>
}

/** A round icon button (Back, Start over, Menu, the bell, Close). Its icon turns active on hover. */
export function RoundButton({ icon, label, size = 44, on, quiet, className, type = "button", ref, ...props }: RoundButtonProps) {
  return (
    <button ref={ref} type={type} aria-label={label} title={label} data-size={size} data-on={on ? "" : undefined} data-look={quiet ? "quiet" : undefined} data-icon-host="" className={cn("kit-round", className)} {...props}>
      <Icon name={icon} />
    </button>
  )
}

/**
 * A ghost button with its icon and words on a computer, the same action as a
 * 40px round icon button on a phone (under 720px), named by its words. Both
 * are drawn and CSS shows one. Used on one screen: Details on a Marketing
 * Agent's record page.
 */
export function WideOrRoundButton({
  icon,
  children,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className" | "aria-label" | "id"> & { icon: IconName; children: string }) {
  return (
    <>
      <Button {...props} variant="ghost" icon={icon} className="kit-wor-wide">
        {children}
      </Button>
      <RoundButton {...props} icon={icon} label={children} size={40} className="kit-wor-round" />
    </>
  )
}

export type RoundButtonLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "children" | "href" | "aria-label"> & {
  href: string
  icon: IconName
  /** The link's name; the icon itself is hidden. */
  label: string
  size?: 44 | 40 | 36
}

/** The Round button as a link to a page, such as Back beside a page title. */
export function RoundButtonLink({ href, icon, label, size = 44, className, ...props }: RoundButtonLinkProps) {
  return (
    <Link href={href} aria-label={label} title={label} data-size={size} data-icon-host="" className={cn("kit-round", className)} {...props}>
      <Icon name={icon} />
    </Link>
  )
}

export type TextLinkProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  children: ReactNode
  /** On its own line (Not known yet under a question): a 44px tall tap target with 14px at each side. */
  tap?: boolean
  /** The action is running, as on Button: pass the label that says so ("Sending…"). It stays focusable, refuses clicks and is announced busy. */
  pending?: boolean
  ref?: Ref<HTMLButtonElement>
}

/** The underlined indigo text button ("Edit", "Add", "Clear"). For a link to a page, TextLinkTo. */
export function TextLink({ className, type = "button", tap, pending, ref, children, onClick, ...props }: TextLinkProps) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn("kit-link", className)}
      data-tap={tap ? "" : undefined}
      {...props}
      aria-busy={pending || undefined}
      aria-disabled={pending || props["aria-disabled"] || undefined}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        if (pending) {
          event.preventDefault()
          return
        }
        onClick?.(event)
      }}
    >
      {children}
    </button>
  )
}

/**
 * The underlined indigo text link to a page, inside a line of text ("Already
 * set a password? Sign in", "Go to sign-in"). The same look as TextLink;
 * `tap` makes it a 44px tall tap target on its own line. `inText` takes the
 * size and line height of the line or cell it sits in, as the staff record's
 * links do (Open Family, an Admission Number in a table). `external` opens
 * another site in a new tab (a WhatsApp link). `scroll={false}` keeps the
 * page where it is (Show all under a list). `ink` keeps the line's own
 * colour, for a link inside an error line (a re-application's "already on
 * file" Admission Number). `heading` is a card title that
 * opens its page (a class on Seats): the title's own font and colour,
 * underlined only under the mouse.
 */
export function TextLinkTo({
  href,
  tap,
  inText,
  ink,
  heading,
  external,
  scroll,
  className,
  children,
  ...props
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "target" | "rel"> & {
  href: string
  tap?: boolean
  inText?: boolean
  ink?: boolean
  heading?: boolean
  external?: boolean
  scroll?: boolean
  children: ReactNode
}) {
  const look = {
    className: cn("kit-link", className),
    "data-tap": tap ? "" : undefined,
    "data-intext": inText ? "" : undefined,
    "data-ink": ink ? "" : undefined,
    "data-heading": heading ? "" : undefined,
  }
  if (external) {
    return (
      <a {...props} {...look} href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    )
  }
  return (
    <Link {...props} {...look} href={href} scroll={scroll}>
      {children}
    </Link>
  )
}

/**
 * A quiet text link on its own line under a centred card's line ("Forgot
 * your password?"): 14px Slate Quiet, no underline until hover, when it
 * turns indigo; a 44px tall tap target. `plain` draws a plain `<a>` with no
 * prefetch, for an address another host may answer (Staff sign-in, #497).
 */
export function QuietLink({ href, plain, className, children }: { href: string; plain?: boolean; className?: string; children: ReactNode }) {
  if (plain)
    return (
      <a href={href} className={cn("kit-link", className)} data-quiet="">
        {children}
      </a>
    )
  return (
    <Link href={href} className={cn("kit-link", className)} data-quiet="">
      {children}
    </Link>
  )
}

/** The outlined pill above a sub-page that goes back to a fixed page ("‹ Home"), on white. */
export function BackPill({ href, children }: { href: string; children: ReactNode }) {
  return (
    <ButtonLink href={href} variant="ghost" size="small" icon="back" className="kit-backpill">
      {children}
    </ButtonLink>
  )
}
