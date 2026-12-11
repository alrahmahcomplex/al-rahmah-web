import { useId, type HTMLAttributes, type ReactNode, type Ref } from "react"

import { Icon, type IconName } from "@/components/icons"
import { cn } from "@/lib/utils"

import "./kit.css"

export type KeyValueItem = {
  key: ReactNode
  /** 12.5px lines under the key, each on its own line: the fee band under Annual fee, the day a priority was reached. */
  keyReason?: ReactNode | readonly ReactNode[]
  value: ReactNode
  /** 12.5px Slate Quiet lines under the value, each on its own line: why a fee is what it is, "now TZS …". */
  reason?: ReactNode | readonly ReactNode[]
  /** Tabular figures for an Admission Number, money or a date. */
  numeric?: boolean
  /** A TextLink at the end of the row, such as Change. Any row with one rules the list: a line between rows, the action in its own column. */
  action?: ReactNode
}

/** Each of a key's or a value's reason lines as its own small, leaving out the empty ones. */
function Reasons({ lines }: { lines: ReactNode | readonly ReactNode[] }) {
  const all = Array.isArray(lines) ? (lines as readonly ReactNode[]) : [lines]
  return all.map((line, i) => (line || line === 0 ? <small key={i}>{line}</small> : null))
}

/**
 * A value that isn't there yet, as a quiet line in a key-value row: 400
 * Slate Quiet, "Not recorded yet" unless `children` says otherwise ("Not
 * asked below STD 2"). A state such as Missing or Not known yet stays a Tag.
 */
export function EmptyValue({ children = "Not recorded yet" }: { children?: ReactNode }) {
  return <span className="kit-kv-empty">{children}</span>
}

/**
 * Facts about one record (DESIGN.md, Lists): the key in Slate Quiet, the value in 600.
 * `valuesEnd` puts every value at the right, for a list of money and dates (a Fee schedule).
 */
export function KeyValueList({ items, valuesEnd, className }: { items: KeyValueItem[]; valuesEnd?: boolean; className?: string }) {
  const end = valuesEnd ? "" : undefined
  if (items.some((item) => item.action !== undefined)) {
    return (
      <dl className={cn("kit-kv-ruled", className)} data-end={end}>
        {items.map((item, i) => (
          <div key={i} className="kit-kv-row">
            <dt>
              {item.key}
              {item.keyReason !== undefined && <Reasons lines={item.keyReason} />}
            </dt>
            <dd className={item.numeric ? "kit-num" : undefined}>
              {item.value}
              {item.reason !== undefined && <Reasons lines={item.reason} />}
            </dd>
            {/* A dl row may hold only dt and dd, so the action is a second dd; a row without one draws no cell. */}
            {item.action ? <dd className="kit-kv-act">{item.action}</dd> : null}
          </div>
        ))}
      </dl>
    )
  }
  return (
    <dl className={cn("kit-kv", className)} data-end={end}>
      {items.map((item, i) => (
        <div key={i} className="contents">
          <dt>
            {item.key}
            {item.keyReason !== undefined && <Reasons lines={item.keyReason} />}
          </dt>
          <dd className={item.numeric ? "kit-num" : undefined}>
            {item.value}
            {item.reason !== undefined && <Reasons lines={item.reason} />}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * Rows that carry on a key-value list, each its own part with an editor
 * (Father's full name, Previous school under Student): 8px apart, as the
 * list's own rows, their lists without a sheet's 14px around them. `join`
 * pulls it 6px up in a 14px stack, so it sits 8px under the part above it:
 * the list, or a note under the list. A list between notes in a sheet
 * sits in it too, so only the sheet's 14px spaces it (a discount request's
 * review).
 */
export function KeyValueRows({ join, className, ...props }: HTMLAttributes<HTMLDivElement> & { join?: boolean }) {
  return <div {...props} data-join={join ? "" : undefined} className={cn("kit-kvrows", className)} />
}

/**
 * A Section title on its own: Exo 800 italic 15px Indigo, 8px above what
 * follows. An h3 by default; `as="h2"` for a page's own heading over its
 * cards (Reports), `as="legend"` for a fieldset's own legend. `flush` drops
 * the 8px, for a title in a column that spaces its parts itself. `rule` runs
 * a dashed Indigo Line from the title to the end of its row, 10px after it:
 * the "Father's name" over its boxes on the Admission form.
 */
export function SectionTitle({
  as: Tag = "h3",
  flush,
  rule,
  className,
  ...props
}: HTMLAttributes<HTMLElement> & { as?: "h2" | "h3" | "legend" | "p"; flush?: boolean; rule?: boolean }) {
  return <Tag {...props} className={cn("kit-sec-title", className)} data-flush={flush ? "" : undefined} data-rule={rule ? "" : undefined} />
}

type SectionProps = Omit<HTMLAttributes<HTMLElement>, "title"> & {
  title: ReactNode
  /** The title's id, for a part named by it. */
  titleId?: string
  /**
   * A quiet 12.5px line under the title, 8px above what follows, that says
   * what the section does ("Their access requests come to this role.").
   * The section's `aria-describedby` names it; `noteId` sets its id.
   */
  note?: ReactNode
  noteId?: string
  children: ReactNode
} & (
    | {
        legend?: false
        /**
         * A link or button at the title's right, on a 32px row, the title's own 8px gone (the Sibling group in a
         * sheet). `null` keeps the row with nothing in it, so the title stays put when the link isn't there.
         */
        actions?: ReactNode
        /** `section`, a region named by its title; `form`, a section that is one form (Staff and roles' Invite someone). */
        as?: "div" | "section" | "form"
      }
    | {
        /** A fieldset with the title as its legend: a group of choices under a Section title (Staff and roles). */
        legend: true
        actions?: never
        as?: never
      }
  )

/** A part of a card or sheet under a Section title ("Student", "Custodian"); a Lavender Mist line between sections. */
export function Section({ title, titleId, note, noteId, legend, actions, as = "div", className, children, ...props }: SectionProps) {
  const madeId = useId()
  const hasNote = !none(note)
  const noteIdUsed = noteId ?? madeId
  if (hasNote) props["aria-describedby"] = props["aria-describedby"] ?? noteIdUsed
  const noteLine = hasNote && (
    <p id={noteIdUsed} className="kit-sec-note">
      {note}
    </p>
  )
  if (legend) {
    return (
      <fieldset {...props} className={cn("kit-sec", className)}>
        <legend id={titleId} className="kit-sec-title">
          {title}
        </legend>
        {noteLine}
        {children}
      </fieldset>
    )
  }
  const Tag = as
  const heading = (
    <h3 id={titleId} className="kit-sec-title">
      {title}
    </h3>
  )
  return (
    <Tag {...props} className={cn("kit-sec", className)}>
      {actions !== undefined ? (
        <div className="kit-sec-head">
          {heading}
          {actions}
        </div>
      ) : (
        heading
      )}
      {noteLine}
      {children}
    </Tag>
  )
}

export type NoteTone = "info" | "good" | "wait" | "bad"

const NOTE_ICON: Record<NoteTone, IconName> = { info: "info", good: "check", wait: "alert", bad: "alert" }

/**
 * A note (DESIGN.md, Notes): one thing and what to do about it, on a tint.
 * Give it a role when it reports something: `status` for news that can wait,
 * `alert` for a failure the person must see now. `title` is the bold first
 * sentence ("Sibling request waiting."); the rest runs on after it.
 * `action` is a button or link under the words, 10px down (#508 step 2).
 * Lines that each start on their own go in a `NoteLines`. `pending` swaps
 * the icon for a 16px indigo spinner while something is being checked
 * ("Checking the code…"); give it `role="status"`.
 */
export function Note({
  tone = "info",
  icon,
  pending,
  role,
  title,
  action,
  className,
  children,
  ref,
}: {
  tone?: NoteTone
  icon?: IconName
  /** A check is running: a spinner in place of the icon. */
  pending?: boolean
  role?: "status" | "alert" | "note"
  /** For a step's result that takes the keyboard (focusNextFrame); the note then takes focus without a ring, as a sheet's title does. */
  ref?: Ref<HTMLDivElement>
  /** The bold first sentence, on the same line as `children`. */
  title?: ReactNode
  /** A button or link under the words, keeping its own colour. */
  action?: ReactNode
  className?: string
  children?: ReactNode
}) {
  const rest = none(children) ? null : children
  const words = none(title) ? (
    rest
  ) : (
    <>
      <b>{title}</b>
      {rest !== null && <> {rest}</>}
    </>
  )
  return (
    <div ref={ref} tabIndex={ref ? -1 : undefined} role={role} className={cn("kit-note", className)} data-tone={tone === "info" ? undefined : tone}>
      {pending ? <span className="kit-note-spin" aria-hidden="true" /> : <Icon name={icon ?? NOTE_ICON[tone]} />}
      {none(action) ? (
        <span>{words}</span>
      ) : (
        <span className="kit-note-in">
          <span>{words}</span>
          <span className="kit-note-act">{action}</span>
        </span>
      )}
    </div>
  )
}

const none = (n: ReactNode) => n === undefined || n === null || n === false || n === ""

/**
 * A note's lines (#508 step 2): the bold title, then each child on its own
 * line, 4px apart. `list` makes the lines a list for a screen reader; give
 * each child `role="listitem"`. `steps` numbers them as steps to follow, an
 * `ol` of `li`s 20px in (Import agents' In Google Sheets).
 */
export function NoteLines({ title, titleId, list, steps, children }: { title?: ReactNode; titleId?: string; list?: boolean; steps?: boolean; children?: ReactNode }) {
  return (
    <span className="kit-note-lines">
      {!none(title) && <b id={titleId}>{title}</b>}
      {steps ? (
        <ol className="kit-note-steps">{children}</ol>
      ) : list ? (
        <span role="list" className="kit-note-lines">
          {children}
        </span>
      ) : (
        children
      )}
    </span>
  )
}
