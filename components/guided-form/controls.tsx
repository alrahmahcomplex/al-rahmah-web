"use client"

import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, Ref } from "react"

import { Icon as KitIcon } from "@/components/icons"
import { Change } from "@/components/kit/figures"
import { cn } from "@/lib/utils"

import { Icon, type IconName } from "./icons"
import "./guided-form.css"

/**
 * The change link on a folded row (`.btn-text`): indigo, underlined.
 * Default: two-word "Badilisha …", 44px tall, never wraps above 380px.
 * `small`: 13px regular weight on the top line of a `SummaryRow stacked`, with
 * an invisible hit area keeping a ~44px touch target.
 */
export function ChangeLink({
  className,
  children,
  type = "button",
  small = false,
  tone,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  small?: boolean
  /** `quiet`: slate words for a lesser action beside a heading, such as Remove on a student's card. */
  tone?: "quiet"
}) {
  return (
    <button
      type={type}
      className={cn(
        small
          ? "relative inline-flex flex-none cursor-pointer items-center gap-1 text-[13px] leading-[1.35] font-normal whitespace-nowrap text-blue-600 underline decoration-1 underline-offset-[3px] outline-none before:absolute before:-inset-x-1.5 before:-inset-y-3 before:content-[''] hover:decoration-2 focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-(color:--gf-focus-ring)"
          : "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[15px] font-semibold whitespace-nowrap text-blue-600 underline decoration-blue-600/35 underline-offset-4 transition-colors outline-none hover:bg-blue-50 focus-visible:ring-3 focus-visible:ring-(color:--gf-focus-ring) active:scale-[0.97] max-[380px]:whitespace-normal",
        tone === "quiet" && "text-gf-ink-soft",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

/**
 * The open question (`h2.q`): centred Exo extra-bold italic, 26px. It takes
 * focus (tabIndex -1) so a new question can be announced. Pass `htmlFor` to
 * make the title the field's label. `hint` puts the grey help line 8px under
 * it, the one way a hint sits under a question, over boxes or in a choice
 * question's legend alike; `hintId` names it for aria-describedby.
 */
export function QuestionTitle({
  id,
  htmlFor,
  children,
  ref,
  className,
  hint,
  hintId,
}: {
  id?: string
  htmlFor?: string
  children: ReactNode
  ref?: Ref<HTMLHeadingElement>
  className?: string
  hint?: ReactNode
  hintId?: string
}) {
  const title = (
    <h2
      ref={ref}
      id={id}
      tabIndex={-1}
      className={cn(
        "m-0 w-full text-center font-exo text-[26px] leading-[1.18] font-extrabold tracking-[-0.01em] text-balance text-blue-600 italic [overflow-wrap:anywhere] hyphens-auto outline-none",
        className,
      )}
    >
      {htmlFor ? (
        <label htmlFor={htmlFor} className="cursor-pointer">
          {children}
        </label>
      ) : (
        children
      )}
    </h2>
  )
  if (hint === undefined) return title
  return (
    <div className="gf-qhead">
      {title}
      <Hint id={hintId}>{hint}</Hint>
    </div>
  )
}

/**
 * Small grey help line under a question (`.hint`). `inset` sets it 20px in,
 * under a password box's words (the password rule), as FieldHint's does.
 */
export function Hint({ children, className, inset, ...props }: HTMLAttributes<HTMLParagraphElement> & { children: ReactNode; inset?: boolean }) {
  return (
    <p {...props} className={cn("m-0 text-sm text-gf-quiet", inset && "pl-5", className)}>
      {children}
    </p>
  )
}

export type FieldInputProps = InputHTMLAttributes<HTMLInputElement> & {
  ref?: Ref<HTMLInputElement>
  invalid?: boolean
  /** A line icon inside the pill on the left, e.g. "phone". */
  icon?: ReactNode
  /** Left-aligned text, for fields outside an open card. */
  alignStart?: boolean
}

/** The pill input (`.input`): 52px, 17px text, centred while its card is open. */
export function FieldInput({ ref, invalid, icon, alignStart, className, ...props }: FieldInputProps) {
  const input = (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        "h-13 w-full rounded-full border-[1.5px] border-blue-600/22 bg-gf-paper px-5 text-[17px] text-gf-ink caret-orange-500 transition-[border-color,box-shadow] outline-none placeholder:text-(--gf-placeholder) focus:border-blue-600 focus:shadow-(--gf-focus-glow)",
        "aria-invalid:border-gf-red aria-invalid:shadow-(--gf-bad-glow)",
        alignStart ? "text-left" : "text-center",
        icon && "pr-12 pl-12",
        className,
      )}
      {...props}
    />
  )
  if (!icon) return input
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-[18px] -translate-y-1/2 text-gf-quiet">{icon}</span>
      {input}
    </div>
  )
}

/** The red line under a field is the kit's: it folds open when `message` is set and is read out at once; link it with aria-describedby. */
export { FieldError } from "@/components/kit/field"

export type ChoiceOption = { value: string; label: ReactNode; description?: ReactNode; lang?: string }

export type ChoiceTilesProps = {
  name: string
  /** The question, usually a `QuestionTitle`; it becomes the fieldset's legend. */
  legend: ReactNode
  options: ChoiceOption[]
  value: string | null
  onChange: (value: string) => void
  /**
   * `rows`: big radio rows with the tick on the right (`.choice`), for Day or Boarding.
   * `two` / `three` / `four`: the segmented grid (`.seg`), for the year or the relationship.
   * `pair`: two big tiles, each with a line under its label (`.cpk`, #511), for the custodian: The father or Someone else.
   */
  layout?: "rows" | "two" | "three" | "four" | "pair"
  /** Segmented tiles only: 56px, the label in Exo 800 italic indigo, as the kit page shows a class choice. */
  big?: boolean
  describedBy?: string
  /** Native required: the form will not submit until one is chosen. */
  required?: boolean
  children?: ReactNode
}

/** Real radios drawn as pills. The fieldset keeps arrow-key movement and the legend. */
export function ChoiceTiles({ name, legend, options, value, onChange, layout = "rows", big, describedBy, required, children }: ChoiceTilesProps) {
  const radio = (o: ChoiceOption) => (
    <input type="radio" name={name} value={o.value} required={required} checked={value === o.value} onChange={() => onChange(o.value)} aria-describedby={describedBy} />
  )
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0">
      <legend className="w-full p-0">{legend}</legend>
      {layout === "rows" ? (
        options.map((o) => (
          <label key={o.value} className="gf-choice" lang={o.lang}>
            {radio(o)}
            <span className="gf-row">
              <span>
                <span className="gf-t">{o.label}</span>
                {o.description && <span className="gf-d">{o.description}</span>}
              </span>
              <span className="gf-tick">
                <Icon name="check" />
              </span>
            </span>
          </label>
        ))
      ) : (
        <div className={cn("gf-seg", layout === "pair" ? "gf-two gf-pair" : `gf-${layout}`, big && "gf-big")}>
          {options.map((o) => (
            <label key={o.value} lang={o.lang}>
              {radio(o)}
              {layout === "pair" ? (
                <span>
                  <b>{o.label}</b>
                  {o.description && <small>{o.description}</small>}
                </span>
              ) : (
                <span>{o.label}</span>
              )}
            </label>
          ))}
        </div>
      )}
      {children}
    </fieldset>
  )
}

/**
 * The one-tap answer tile (`.pop`): a big Exo label with an optional tagline
 * above it ("Wazazi wengi huchagua") and the tick on the right. One tap
 * answers, so it is a toggle button, not a radio.
 */
export function DefaultTile({ label, tagline, pressed, onClick, describedBy }: { label: ReactNode; tagline?: ReactNode; pressed: boolean; onClick: () => void; describedBy?: string }) {
  return (
    <button type="button" className="gf-pop" aria-pressed={pressed} onClick={onClick} aria-describedby={describedBy}>
      <span className="gf-pt">
        {tagline && <small>{tagline}</small>}
        <b>{label}</b>
      </span>
      <span className="gf-tick">
        <Icon name="check" />
      </span>
    </button>
  )
}

export type ContinuePillProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  children: ReactNode
  /** `go`: the orange next step, always ending with ›. `ghost`: the outlined alternative, e.g. "Ndiyo, ongeza mwanafunzi". */
  variant?: "go" | "ghost"
  /** A leading icon, for the ghost variant ("plus"). */
  icon?: IconName
  /** Shows a spinner and marks the button busy; clicks still reach `onClick`, so guard there. */
  pending?: boolean
  /** `inline`: the ghost pill at its own width and 52px high, beside a field, as Check code; full width under 381px. */
  size?: "inline"
  /** Fades to 60% while disabled, as Send again during its countdown. */
  dimDisabled?: boolean
  ref?: Ref<HTMLButtonElement>
}

/** The full-width pill that moves the form on (`.btn.btn-go.wide`, or `.btn-ghost`). Exo italic. */
export function ContinuePill({ variant = "go", icon, pending, size, dimDisabled, className, children, type = "button", ref, ...props }: ContinuePillProps) {
  const go = variant === "go"
  return (
    <button
      ref={ref}
      type={type}
      aria-disabled={pending || props["aria-disabled"] || undefined}
      aria-busy={pending || undefined}
      className={cn(
        "inline-flex w-full items-center justify-center gap-2 rounded-full px-6 font-exo text-lg font-semibold italic outline-none select-none focus-visible:ring-3 focus-visible:ring-(color:--gf-focus-ring)",
        go
          ? "gf-go min-h-13 bg-orange-500 text-white hover:bg-orange-600 active:bg-orange-600"
          : "gf-ghost min-h-16 rounded-[24px] border-[1.5px] border-blue-600/45 bg-transparent text-blue-600 transition-[background,transform] hover:bg-blue-50 active:scale-[0.96]",
        size === "inline" && "min-h-13 w-auto flex-none rounded-full px-[18px] text-base max-[380px]:w-full",
        dimDisabled && "disabled:opacity-60",
        className,
      )}
      {...props}
    >
      {pending ? <span className="gf-btn-spin" aria-hidden="true" /> : icon && <Icon name={icon} />}
      <span>{children}</span>
      {go && !pending && <Icon name="right" />}
    </button>
  )
}

const NOTICE_TONES = {
  good: "bg-(--gf-green-tint) text-(--gf-note-good-ink)",
  wait: "bg-gf-orange-tint text-(--gf-note-wait-ink)",
  bad: "bg-(--gf-red-tint) text-(--gf-note-bad-ink)",
  info: "bg-blue-50 text-blue-900",
} as const

/**
 * A tinted note (`.notice`): good, wait, bad or info, with a small icon.
 * Left-aligned. `pending` swaps the icon for the kit's 16px indigo spinner
 * while something is checked ("Checking the code…").
 */
export function NoticeBox({
  tone = "info",
  icon,
  pending,
  role,
  size,
  children,
  className,
}: {
  tone?: keyof typeof NOTICE_TONES
  icon?: IconName | ReactNode
  pending?: boolean
  role?: "alert" | "status" | "note"
  /** `large`: 15px words, for a note that is the screen's main message, as on the confirmation. */
  size?: "large"
  children: ReactNode
  className?: string
}) {
  const glyph = pending
    ? <span className="kit-note-spin" aria-hidden="true" />
    : typeof icon === "string" ? <Icon name={icon as IconName} small className="mt-px" /> : (icon ?? <Icon name={tone === "good" ? "check" : "alert"} small className="mt-px" />)
  return (
    <p role={role} className={cn("m-0 flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-left text-sm", NOTICE_TONES[tone], size === "large" && "text-[15px]", className)}>
      {glyph}
      <span>{children}</span>
    </p>
  )
}

/**
 * The limited-time note (`.offer`): clock icon, bold title, body, on the
 * orange tint. `pulse` plays the entrance and the clock's wiggle once.
 * `centred` stacks it for the success screen.
 */
export function OfferNote({ title, children, pulse, centred, className }: { title: ReactNode; children: ReactNode; pulse?: boolean; centred?: boolean; className?: string }) {
  return (
    <div
      role="note"
      className={cn(
        "gf-offer m-0 flex w-full gap-3 rounded-[20px] border-[1.5px] border-orange-500/35 bg-gf-orange-tint px-4 py-3.5 text-(--gf-note-wait-ink)",
        centred ? "flex-col items-center text-center" : "items-start text-left",
        pulse && "gf-pulse",
        className,
      )}
    >
      <Icon name="clock" className={cn("gf-clk flex-none text-orange-500", !centred && "mt-0.5")} />
      <div>
        <b className="mb-0.5 block text-[15px] text-(--gf-offer-ink)">{title}</b>
        <span className="text-sm leading-[1.45]">{children}</span>
      </div>
    </div>
  )
}

/** The outlined deep-orange "OFA YA MUDA MAALUM" pill (`.offerpill`). Opens the offer sheet. */
export function OfferPill({ children, onClick, className }: { children: ReactNode; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onClick}
      className={cn(
        "gf-offerpill inline-flex min-h-[30px] flex-none items-center gap-1.5 rounded-full border-[1.5px] border-orange-700 bg-gf-orange-tint px-3 py-1 text-[11px] font-bold tracking-[0.06em] text-orange-700 uppercase outline-none hover:bg-(--gf-orange-tint-hover) focus-visible:ring-3 focus-visible:ring-(color:--gf-focus-ring)",
        className,
      )}
    >
      <span className="size-1.5 rounded-full bg-orange-500" aria-hidden="true" />
      {children}
    </button>
  )
}

/** The small ⓘ button beside a discounted fee (`.ibtn`). 22px drawn, 44px to the finger. */
export function InfoButton({ label, onClick, className }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={label}
      onClick={onClick}
      className={cn("gf-ibtn mr-1.5 inline-grid size-[22px] place-items-center rounded-full border-0 bg-transparent p-0 align-[-5px] text-orange-700 outline-none focus-visible:ring-3 focus-visible:ring-(color:--gf-focus-ring)", className)}
    >
      <Icon name="info" className="size-[18px]" />
    </button>
  )
}

export type PriceAnchorProps = {
  /** "Bila code" */
  fullLabel: ReactNode
  /** "TZS 50,000" */
  fullAmount: ReactNode
  /** "Ukiwa na code" */
  codeLabel: ReactNode
  /** "Okoa TZS 10,000". Leave out until the live figure has arrived. */
  saving?: ReactNode
  /**
   * The line under the saving: the struck fee and the new one (the kit's
   * `Change strike`), e.g.
   * { from: "50,000", to: "40,000" }, or without `from` a plain line, e.g.
   * { to: "Pay 30,000–40,000" } under a range. Leave out until known.
   */
  was?: { from?: ReactNode; to: ReactNode }
}

/**
 * The price box on the Discount code step (`.anchor`): the full fee on faint
 * orange on the left, the saving on faint green on the right with the small
 * struck "50,000 → 40,000" line. One column under 380px.
 */
export function PriceAnchor({ fullLabel, fullAmount, codeLabel, saving, was }: PriceAnchorProps) {
  return (
    <div className="gf-anchor">
      <div className="gf-full">
        <small>{fullLabel}</small>
        <b>{fullAmount}</b>
      </div>
      <div className="gf-save">
        <small>{codeLabel}</small>
        {saving && <b>{saving}</b>}
        {was && (
          <span className="gf-was">
            {was.from === undefined ? was.to : <Change strike was={was.from} now={was.to} said="" />}
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * The application count (`.live-n.blk`): a centred white pill, Exo bold
 * italic, tabular figures. Change `bumpKey` when the number changes to play
 * the small rise.
 */
export function LiveCountPill({ children, bumpKey }: { children: ReactNode; bumpKey?: string | number }) {
  return (
    <b
      key={bumpKey}
      className={cn(
        "gf-live mx-auto my-2.5 table rounded-full border-[1.5px] border-orange-500/35 bg-gf-paper px-[18px] py-1 font-exo text-[22px] leading-[1.3] font-bold whitespace-nowrap text-orange-700 italic tabular-nums shadow-(--gf-count-glow)",
        bumpKey !== undefined && "gf-bump",
      )}
    >
      {children}
    </b>
  )
}

/**
 * The icon above a step's title (agent sign-up prototype v5, as the approved
 * v58 drew it): a 64px Lavender Whisper disc holding a 28px indigo line icon.
 * Decorative: the title names the step.
 */
export function StepIcon({ name, className }: { name: IconName; className?: string }) {
  return (
    <span className={cn("mx-auto -mb-1 grid size-16 flex-none place-items-center rounded-full bg-gf-whisper text-blue-600", className)} data-step-icon>
      <Icon name={name} />
    </span>
  )
}

/**
 * The office's number at the foot of a step (agent sign-up prototype v5): a
 * quiet line, then the number as a call link in Exo, for someone who gets stuck.
 * `small` is the sign-in pages' and the expired link's: a 13px Exo Slate 500
 * line, then "Call the office: 0…" as a 14px underlined Exo link with the
 * 16px phone, 8px under it.
 */
export function CallOffice({ label, phone, small, className }: { label: ReactNode; phone: string; small?: { call: ReactNode }; className?: string }) {
  if (small)
    return (
      <div className={cn("flex flex-col items-center gap-2 text-center", className)} data-call-office>
        <p className="font-exo text-[13px] text-gf-quiet">{label}</p>
        <a
          href={`tel:${phone.replace(/\s/g, "")}`}
          className="inline-flex items-center gap-2 font-exo text-[14px] font-bold italic text-blue-600 underline underline-offset-2"
        >
          <KitIcon name="phone" size={16} />
          {small.call}: {phone}
        </a>
      </div>
    )
  return (
    <div className={cn("flex flex-col items-center", className)} data-call-office>
      <p className="text-sm text-gf-ink-soft">{label}</p>
      <a
        href={`tel:${phone.replaceAll(" ", "")}`}
        className="mt-1 inline-flex min-h-11 items-center gap-2 rounded-full px-4 font-exo text-lg font-bold text-blue-600 italic outline-none hover:bg-blue-50 focus-visible:ring-3 focus-visible:ring-(color:--gf-focus-ring)"
      >
        <Icon name="phone" />
        {phone}
      </a>
    </div>
  )
}
