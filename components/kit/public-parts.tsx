"use client"

import { useEffect, useState, type HTMLAttributes, type InputHTMLAttributes, type ReactNode, type Ref } from "react"

import { ChangeLink, FieldInput, Hint, NoticeBox } from "@/components/guided-form"
import { Icon, type IconName } from "@/components/icons"
import { copyText } from "@/lib/clipboard"
import { cn } from "@/lib/utils"

import { Button } from "./button"
import { selectToCopy } from "./copy-with-toast"
import { Sheet } from "./sheet"
import { toast } from "./toast"

import "./kit.css"

// The parts the public pages share (#508 step 8): the sign-in pages, the
// Discount code pages and the Admission form drew each of these by hand.

/**
 * The title of a public step or result: Exo 800 italic Indigo, balanced,
 * 26px; it takes focus without a ring when a step changes. `size="big"`
 * (26–32px) is for the landing page, 404 and 500. `intro` is the 14px line
 * under it.
 */
export function TaskTitle({
  id,
  as: Tag = "h1",
  size,
  intro,
  introId,
  introSize,
  ref,
  className,
  children,
}: {
  id?: string
  /** h3: a title under a card's own heading (the design site's Type card). */
  as?: "h1" | "h2" | "h3"
  size?: "big"
  /** The line under the title; a list gives one paragraph each. */
  intro?: ReactNode | ReactNode[]
  /** The intro's id, for a dialog that names it with aria-describedby (the first-visit language card); on a list, the first paragraph's. */
  introId?: string
  /** `big`: 16px Ink, 12px apart and under the title (the landing page's welcome). */
  introSize?: "big"
  ref?: Ref<HTMLHeadingElement>
  className?: string
  children: ReactNode
}) {
  const title = (
    <Tag ref={ref} id={id} tabIndex={ref ? -1 : undefined} className={cn("kit-title", !intro && className)} data-size={size}>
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

/**
 * A person's own code shown large in a dashed outline ("AAN-132"): 40px
 * Exo, 32px under 330px. `size="small"` is the same outline at 15px for an
 * address ("agents.alrahmahcomplex.or.tz").
 */
export function CodeDisplay({ size, className, children, ...props }: { size?: "small"; className?: string; children: ReactNode } & Omit<HTMLAttributes<HTMLParagraphElement>, "children">) {
  return (
    <p {...props} className={cn("kit-codeshow", className)} data-size={size}>
      {children}
    </p>
  )
}

/**
 * One more optional box under the main one ("My WhatsApp number is
 * different"): the form's Change link with a plus that unfolds the box, and
 * folds it shut again (a down chevron while open). `id` is the unfolding part's.
 */
export function OptionalField({ id, label, open, onToggle, children }: { id: string; label: ReactNode; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="kit-optional">
      <ChangeLink aria-expanded={open} aria-controls={id} onClick={onToggle} data-icon-host="">
        <Icon name={open ? "down" : "plus"} size={16} />
        {label}
      </ChangeLink>
      <div id={id} className="kit-optional-rv" data-open={open ? "" : undefined} inert={!open || undefined}>
        <div>
          <div className="kit-optional-in">{children}</div>
        </div>
      </div>
    </div>
  )
}

/** A box with a button beside it ("Check Discount"); under 380px the button drops below the box. */
export function FieldWithButton({ children, button }: { children: ReactNode; button: ReactNode }) {
  return (
    <div className="kit-fieldbtn">
      <div className="kit-fieldbtn-box">{children}</div>
      {button}
    </div>
  )
}

export type StartOverWords = { title: string; close: string; body: ReactNode; warning: ReactNode; yes: string; no: string }

/**
 * Start over on a guided form with answers: it asks first, in the kit Sheet,
 * with the red "Yes, clear the form" (kit Bad) and "No, keep my answers"
 * (kit Ghost).
 * The Admission form, the Discount code and the brand menu open it.
 */
export function StartOverSheet({ words, open, onClose, onClear }: { words: StartOverWords; open: boolean; onClose: () => void; onClear: () => void }) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} placement="centre" title={words.title} closeLabel={words.close}>
      <div className="kit-startover">
        <Hint>{words.body}</Hint>
        <NoticeBox tone="bad">{words.warning}</NoticeBox>
        <Button variant="bad" size="wide" onClick={onClear}>
          {words.yes}
        </Button>
        <Button variant="ghost" size="wide" onClick={onClose}>
          {words.no}
        </Button>
      </div>
    </Sheet>
  )
}

export type FeeRow = { key: string; name: ReactNode; fee: ReactNode; was?: ReactNode; info?: ReactNode }

/**
 * The fee for each student (Offer and price): the name, the fee, and when a
 * code lowers it the standard fee struck through and an ⓘ; then the total on
 * Orange Tint, the saving in green and a hint.
 */
export function FeeSummary({ rows, totalLabel, total, saved, hint }: { rows: FeeRow[]; totalLabel: ReactNode; total: ReactNode; saved?: ReactNode; hint?: ReactNode }) {
  return (
    <div className="kit-fee">
      <ul className="kit-fee-rows">
        {rows.map((row) => (
          <li key={row.key}>
            <span className="kit-fee-name">{row.name}</span>
            <span className="kit-fee-amt">
              {row.was !== undefined && (
                <>
                  <s>{row.was}</s>
                  {row.info}
                </>
              )}
              {row.fee}
            </span>
          </li>
        ))}
      </ul>
      <div className="kit-fee-total">
        <span>{totalLabel}</span>
        <span>{total}</span>
      </div>
      {saved && <p className="kit-fee-saved">{saved}</p>}
      {hint && <p className="kit-fee-hint">{hint}</p>}
    </div>
  )
}

/** What a family saves, on the green tint: a line, then the amount large ("You save / TZS 20,000"). */
export function Saving({ label, amount }: { label: ReactNode; amount: ReactNode }) {
  return (
    <p className="kit-saving">
      {label}
      <b>{amount}</b>
    </p>
  )
}

/** Short lines, each after a featured icon (the offer sheet's reasons). */
export function IconList({ items }: { items: { key: string; icon: IconName; text: ReactNode }[] }) {
  return (
    <ul className="kit-iconlist">
      {items.map((item) => (
        <li key={item.key}>
          <Icon name={item.icon} featured />
          <span>{item.text}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * Copy beside a result ("Copy" an Admission Number): the form's Change link
 * with the copy icon that says "Copied" for 1.6s. A refused copy (an old in-app
 * browser) shows a red toast and selects the value in its row to copy by hand.
 * Use it as a `FinishedResult` action, whose row holds the value.
 */
export function CopyResult({ value, label, copied: copiedWord, ariaLabel, failed }: { value: string; label: string; copied: string; ariaLabel: string; failed: string }) {
  // When it copied last, so a second tap while it says Copied starts the 1.6s again.
  const [copiedAt, setCopiedAt] = useState(0)
  const copied = copiedAt > 0
  useEffect(() => {
    if (!copiedAt) return
    const timer = window.setTimeout(() => setCopiedAt(0), 1600)
    return () => window.clearTimeout(timer)
  }, [copiedAt])
  return (
    <ChangeLink
      aria-label={ariaLabel}
      data-icon-host=""
      onClick={async (event) => {
        const row = event.currentTarget.closest("li")
        if (await copyText(value)) return setCopiedAt(Date.now())
        selectToCopy(row?.querySelector("[data-result-value]"))
        toast(failed, { tone: "bad" })
      }}
    >
      <Icon name="copy" size={16} />
      <span aria-live="polite">{copied ? copiedWord : label}</span>
    </ChangeLink>
  )
}

/**
 * A password box on a guided form (the Discount code's Set password and its
 * self-confirm): the form's pill box with the lock, the label as the
 * placeholder and a visually hidden <label> that keeps its name. With
 * `toggle` it carries a 44px round eye at its right end; `shown` belongs to
 * the form, so both boxes show or hide together.
 */
export function GuidedPasswordField({
  id,
  label,
  shown = false,
  toggle,
  ...input
}: {
  id: string
  label: string
  shown?: boolean
  toggle?: { onToggle: () => void; show: string; hide: string }
} & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "type" | "placeholder">) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="relative">
        <FieldInput id={id} name={id} placeholder={label} type={shown ? "text" : "password"} alignStart icon={<Icon name="lock" />} {...input} />
        {toggle && (
          <button
            type="button"
            onClick={toggle.onToggle}
            aria-label={shown ? toggle.hide : toggle.show}
            aria-pressed={shown}
            data-icon-host=""
            className="absolute inset-y-0 right-1 my-auto grid size-11 place-items-center rounded-full text-gf-quiet transition-colors outline-none hover:bg-gf-whisper focus-visible:ring-3 focus-visible:ring-(color:--gf-focus-ring)"
          >
            <Icon name={shown ? "eye-off" : "eye"} />
          </button>
        )}
      </div>
    </div>
  )
}
