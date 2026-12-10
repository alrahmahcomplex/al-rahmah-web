"use client"

import { Dialog } from "@base-ui/react/dialog"
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type HTMLAttributes, type ReactNode, type RefObject } from "react"

import { cn } from "@/lib/utils"

import { Button, RoundButton } from "./button"
import { ButtonLine } from "./page-layout"
import { SkeletonBlock } from "./states"
import { StatusLine } from "./status-line"
import { useScrolls } from "./use-scrolls"
import "./kit.css"

export type SheetPlacement = "bottom" | "centre" | "side"

export type SheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /**
   * `centre` (a review or a confirmation) and `side` (a row's record) from
   * 720px; below that every sheet rises from the bottom. `bottom` always
   * rises from the bottom.
   */
  placement?: SheetPlacement
  /** The sheet's name, in the Question style. Focus moves here on open. */
  title: ReactNode
  /** A Slate Quiet line under the title; it also describes the dialog. */
  hint?: ReactNode
  /** The hint's id, so a field inside can name it with aria-describedby. */
  hintId?: string
  /** Chips under the title, such as the record's status. */
  chips?: ReactNode
  /** The 36px Close button's name. */
  closeLabel: string
  /**
   * A step inside the sheet, such as Edit agent opened from an agent's sheet
   * (#669): the round Back before the title takes the Close button's place
   * and returns to the step before. Escape and the backdrop still close it.
   */
  onBack?: () => void
  /** The Back button's name, "Back" by default. */
  backLabel?: string
  /** The fixed foot: the Go button, then the Ghost button, both `size="wide"`. */
  foot?: ReactNode
  /**
   * While its save runs: Escape, the backdrop and Close leave it open. Give
   * the foot's Cancel `aria-disabled` for as long: it looks dimmed and does
   * nothing, and stays in the tab order, read as unavailable (#508 step 2).
   */
  busy?: boolean
  /**
   * Where the keyboard goes when the sheet closes, when its opener is gone
   * by then: the part that took the opener's place. The opener by default.
   */
  finalFocus?: RefObject<HTMLElement | null>
  /**
   * Runs once the sheet has closed and its close motion has ended, for a
   * step that moves on after a pick inside it (Check in's Choose a class),
   * so focus moves only after the sheet has gone.
   */
  onClosed?: () => void
  /** The details: the only part that scrolls. A question with only a title, a hint and a foot has none. */
  children?: ReactNode
  className?: string
}

/** How far the on-screen keyboard covers the bottom of the window, and the height left above it. */
function useKeyboardInset(active: boolean) {
  const [inset, setInset] = useState<{ cover: number; height: number } | null>(null)
  useEffect(() => {
    const view = window.visualViewport
    if (!active || !view) return
    const update = () => setInset({ cover: Math.max(0, window.innerHeight - view.height - view.offsetTop), height: view.height })
    update()
    view.addEventListener("resize", update)
    view.addEventListener("scroll", update)
    return () => {
      view.removeEventListener("resize", update)
      view.removeEventListener("scroll", update)
      setInset(null)
    }
  }, [active])
  return inset
}

/**
 * A sheet (DESIGN.md, Sheets and dialogs) on base-ui's Dialog: a fixed head
 * (title, hint, chips, Close), a body that alone scrolls, and a fixed foot.
 * Escape and the backdrop close it; focus moves to the title, stays inside,
 * and returns to the opener. On a phone the foot stays above the keyboard.
 */
/** A kit sheet open and not closing, such as one a sheet mounting now replaces. */
function sheetOnScreen(): boolean {
  return typeof document !== "undefined" && document.querySelector(".kit-sheet:not([data-ending-style])") !== null
}

export function Sheet({ open, onOpenChange, placement = "centre", title, hint, hintId, chips, closeLabel, onBack, backLabel = "Back", foot, busy = false, finalFocus, onClosed, children, className }: SheetProps) {
  const titleRef = useRef<HTMLHeadingElement>(null)
  const [body, setBody] = useState<HTMLDivElement | null>(null)
  const scrolls = useScrolls(body)
  const inset = useKeyboardInset(open)
  const style = inset ? ({ "--kit-kb": `${inset.cover}px`, "--kit-vvh": `${inset.height}px` } as CSSProperties) : undefined
  // Base UI animates only a change to open, so a sheet mounted already open
  // (a fresh form keyed by its opening) stays closed for one frame and then
  // opens with the same motion as any other sheet. While another sheet is on
  // screen (one it replaces, as Promo's delete view does, or one beneath it)
  // it opens at once, as before.
  const [mounted, setMounted] = useState(() => !open || sheetOnScreen())
  useEffect(() => {
    if (mounted) return
    const frame = requestAnimationFrame(() => setMounted(true))
    return () => cancelAnimationFrame(frame)
  }, [mounted])

  return (
    <Dialog.Root
      open={open && mounted}
      onOpenChange={(next, details) => {
        // A portaled TypeAheadField list inside the sheet holds focus outside Dialog.Popup;
        // don't let focus moving into it or Escape inside it dismiss the sheet behind it.
        const focusTarget = details.event instanceof FocusEvent ? details.event.relatedTarget : null
        const movingIntoTypeAhead =
          (focusTarget instanceof Element && Boolean(focusTarget.closest(".gf-ta-panel"))) ||
          Boolean(document.activeElement?.closest(".gf-ta-panel"))
        if (
          !next &&
          ((details.reason === "focus-out" && movingIntoTypeAhead) ||
            (details.reason === "escape-key" && Boolean(document.querySelector(".gf-ta-panel"))))
        ) {
          details.cancel()
          return
        }
        if (busy) return
        onOpenChange(next)
      }}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen) onClosed?.()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="kit-sheet-back" />
        <Dialog.Popup initialFocus={titleRef} finalFocus={finalFocus} data-placement={placement} className={cn("kit-sheet", className)} style={style}>
          <div className="kit-sheet-head" data-back={onBack ? "" : undefined}>
            {onBack ? (
              <div className="kit-sheet-backrow">
                <RoundButton icon="back" label={backLabel} size={36} onClick={onBack} />
                <Dialog.Title ref={titleRef} tabIndex={-1} className="kit-sheet-title">
                  {title}
                </Dialog.Title>
              </div>
            ) : (
              <Dialog.Title ref={titleRef} tabIndex={-1} className="kit-sheet-title">
                {title}
              </Dialog.Title>
            )}
            {hint && (
              <Dialog.Description id={hintId} className="kit-sheet-hint">
                {hint}
              </Dialog.Description>
            )}
            {chips && <div>{chips}</div>}
            {onBack ? (
              <Dialog.Close className="sr-only" tabIndex={-1}>
                {closeLabel}
              </Dialog.Close>
            ) : (
              <Dialog.Close render={<RoundButton icon="x" label={closeLabel} size={36} className="kit-sheet-x" />} />
            )}
          </div>
          <div ref={setBody} className="kit-sheet-body" tabIndex={scrolls ? 0 : undefined}>
            {children}
          </div>
          {foot && <div className="kit-sheet-foot">{foot}</div>}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/**
 * A sheet's fields, all locked while its save runs: a fieldset with no frame,
 * margin or padding of its own, so nothing can change mid-save. `dim` fades
 * the locked fields once to 0.7, as a form switched off as a whole (Staff and
 * roles' Invite someone); `aria-describedby` names the line saying why.
 */
export function LockedFields({
  locked,
  dim,
  className,
  children,
  ...props
}: { locked: boolean; dim?: boolean; className?: string; children: ReactNode; "aria-describedby"?: string }) {
  return (
    <fieldset {...props} disabled={locked} className={cn("kit-lock", dim && "kit-dim", className)}>
      {children}
    </fieldset>
  )
}

/**
 * A small edit or confirm inside an open sheet's body (a fee, a name, a
 * previous school, Promo codes' Pause and End), below a dashed line, centred,
 * with a small Save and Cancel, the Save first. Not a second sheet. `tone`
 * makes the Save outlined red (`bad`, for good) or dark orange (`warn`, can be
 * undone). While `pending` the Save says Saving… and the Cancel is dimmed.
 * When it closes, focus goes back to whatever opened it. It is a form of its
 * own, so it never sits inside another form.
 */
export function InlineEditor({
  onSave,
  onCancel,
  saveLabel,
  cancelLabel,
  tone = "go",
  pending = false,
  children,
  className,
}: {
  onSave: () => void
  onCancel: () => void
  saveLabel: string
  cancelLabel: string
  tone?: "go" | "bad" | "warn"
  pending?: boolean
  children: ReactNode
  className?: string
}) {
  const formRef = useRef<HTMLFormElement>(null)
  // The element that opened the editor, read while it still has focus.
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)))

  useEffect(() => {
    const form = formRef.current
    return () => {
      // Still in the page: React's development re-run of effects, not a real close.
      if (form?.isConnected) return
      const lost = !document.activeElement || document.activeElement === document.body || form?.contains(document.activeElement)
      if (lost && opener?.isConnected) opener.focus()
    }
  }, [opener])

  return (
    <form
      ref={formRef}
      noValidate
      className={cn("kit-inline", className)}
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        if (!pending) onSave()
      }}
    >
      {children}
      <div className="kit-inline-act">
        <Button type="submit" variant={tone} size="small" pending={pending}>
          {pending ? "Saving…" : saveLabel}
        </Button>
        <Button variant="ghost" size="small" aria-disabled={pending} onClick={() => !pending && onCancel()}>
          {cancelLabel}
        </Button>
      </div>
    </form>
  )
}

/**
 * Fields that open in place inside a sheet's form, below a dashed line and
 * centred, as InlineEditor draws them, but with no buttons of their own: the
 * sheet's foot saves them. Used on one screen: Seats' stream sheet (a new
 * stream's label and seats, more seats for a stream).
 */
export function InlineFields({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={cn("kit-inline", className)} />
}

/** A quiet line in a sheet's foot, above its button, that says what the button acts on ("120 rows, 14 columns"); read out when it changes. */
export function SheetFootCount({ children }: { children: ReactNode }) {
  return (
    <p className="kit-footcount" aria-live="polite">
      {children}
    </p>
  )
}

/**
 * The steps a sheet goes through, as a row of words, 6px apart: the current
 * one and the ones done in indigo, the rest quiet. No line between them.
 */
export function SheetSteps({ steps, current }: { steps: readonly string[]; current: number }) {
  return (
    <ol aria-label="Steps" className="kit-sheetsteps">
      {steps.map((label, index) => (
        <li key={label} aria-current={index === current ? "step" : undefined} data-past={index < current || undefined}>
          {label}
        </li>
      ))}
    </ol>
  )
}

/** A sheet's last part, under a line, for the button that deletes what the sheet edits, or the `note` that says why it can't. */
export function SheetDeleteSection({ note, children }: { note?: ReactNode; children?: ReactNode }) {
  return (
    <div className="kit-delsec">
      {children}
      {note && <p className="kit-delsec-note">{note}</p>}
    </div>
  )
}

/**
 * A read-only view with its Edit button on top, and the saved line beside it
 * once a save lands (Fee schedule: Edit amounts, Edit start). The screen swaps
 * this for its form while editing.
 */
export function ReadWithEdit({ editLabel, onEdit, saved, children }: { editLabel: string; onEdit: () => void; saved: string | null; children?: ReactNode }) {
  return (
    <div className="kit-rwe">
      <ButtonLine>
        <Button type="button" variant="ghost" size="small" onClick={onEdit}>
          {editLabel}
        </Button>
        <StatusLine tone="good">{saved}</StatusLine>
      </ButtonLine>
      {children}
    </div>
  )
}

/**
 * ReadWithEdit while its page loads: the Edit button's block (`edit`, its
 * width) on top, then the read-only view's blocks, 18px apart as ReadWithEdit
 * stands them. Fee schedule's amounts.
 */
export function SkeletonReadWithEdit({ edit, children }: { edit: CSSProperties["width"]; children?: ReactNode }) {
  return (
    <div className="kit-rwe">
      <ButtonLine>
        <SkeletonBlock width={edit} height={36} shape="pill" />
      </ButtonLine>
      {children}
    </div>
  )
}

export type ConfirmSheetProps = Omit<SheetProps, "foot" | "busy" | "closeLabel"> & {
  /** The decision on the Go button, such as "Grant discount". */
  confirm: ReactNode
  /** Its words while the decision saves, such as "Granting…". */
  confirming: ReactNode
  /** `go` (the default), `bad` to refuse, take away or clear, `warn` to withdraw. */
  tone?: "go" | "bad" | "warn"
  /** The decision is saving: the sheet stays open and Cancel is dimmed until it ends. */
  pending: boolean
  /**
   * The decision's button stays off until this is true, such as while what
   * it acts on still loads or a reason is still missing (Switch off an agent,
   * Remove this sign-in). True by default.
   */
  ready?: boolean
  /** The form inside the sheet the Go button sends; without one, `onConfirm` runs on the press. */
  form?: string
  onConfirm?: () => void
  /** The Ghost button's words: "Cancel" by default, or "Keep it". */
  cancel?: ReactNode
  /** The Close button's name: "Close" by default. */
  closeLabel?: string
}

/**
 * A decision as a sheet (#508): the question as its title, what follows as its
 * hint, any reason or choice in its body, then the decision's button and
 * Cancel. While the decision saves, the button says so and the sheet stays
 * open, Cancel dimmed (`busy`). Cancel closes it as Close does.
 */
export function ConfirmSheet({ confirm, confirming, tone = "go", pending, ready = true, form, onConfirm, cancel = "Cancel", closeLabel = "Close", onOpenChange, ...sheet }: ConfirmSheetProps) {
  return (
    <Sheet
      {...sheet}
      onOpenChange={onOpenChange}
      busy={pending}
      closeLabel={closeLabel}
      foot={
        <>
          <Button type={form ? "submit" : "button"} form={form} variant={tone} size="wide" pending={pending} disabled={!ready} onClick={form ? undefined : onConfirm}>
            {pending ? confirming : confirm}
          </Button>
          <Button variant="ghost" size="wide" aria-disabled={pending || undefined} onClick={() => onOpenChange(false)}>
            {cancel}
          </Button>
        </>
      }
    />
  )
}

