import type { ReactNode } from "react"

import { Icon } from "@/components/icons"

import { Tag } from "./chips"
import "./kit.css"

/**
 * One person to reach (the Family page's Custodians card): the user icon,
 * the name and "· relationship", an action such as Change at the end, a
 * quiet line, then the phone icon and the numbers. A Mist line comes
 * between blocks, never straight under the card's title.
 */
export function ContactBlock({
  name,
  relation,
  action,
  caption,
  phones,
  children,
}: {
  name: ReactNode
  /** Shown after the name as "· …". */
  relation?: ReactNode
  /** A TextLink at the end of the name's line. */
  action?: ReactNode
  /** The quiet line under the name. */
  caption?: ReactNode
  /** The numbers, in tabular figures after the phone icon. */
  phones?: ReactNode
  /** Anything the block holds besides, such as the sheet its action opens. */
  children?: ReactNode
}) {
  return (
    <div className="kit-contact">
      <div className="kit-contact-t">
        <Icon name="user" size={16} />
        <b>{name}</b>
        {relation && <span>· {relation}</span>}
        {action}
      </div>
      {caption && <small>{caption}</small>}
      {phones && (
        <div className="kit-contact-p kit-num">
          <Icon name="phone" size={16} />
          <span>{phones}</span>
        </div>
      )}
      {children}
    </div>
  )
}

/** A quiet label over names, in the ContactBlock list: "Brought on the visit by". */
export function ContactPeople({ label, names }: { label: ReactNode; names: readonly string[] }) {
  return (
    <div className="kit-contact">
      <small>{label}</small>
      {names.map((name) => (
        <b key={name}>{name}</b>
      ))}
    </div>
  )
}

/** A total on the Chip Peach band, with 18px corners: the label left, the amount right at 17px. */
export function TotalBand({ label, amount }: { label: ReactNode; amount: ReactNode }) {
  return (
    <div className="kit-totalband">
      <span>{label}</span>
      <b className="kit-num">{amount}</b>
    </div>
  )
}

/**
 * A request waiting for a Manager, on the record: the Waiting tag beside
 * its first line, who asked and when in quiet words, the note as it was
 * written, then the buttons to decide or withdraw.
 */
export function WaitingRequest({
  label,
  tag,
  title,
  strong = false,
  hint,
  note,
  children,
}: {
  /** The group's name for a screen reader: "Pending discount request". */
  label: string
  /** The words on the Waiting tag. */
  tag: ReactNode
  /** The line beside the tag. */
  title: ReactNode
  /** The line beside the tag in semibold: the request's name. */
  strong?: boolean
  hint: ReactNode
  /** Kept as written, its line breaks too. */
  note: ReactNode
  /** The actions under the note. */
  children?: ReactNode
}) {
  return (
    <div role="group" className="kit-waiting" aria-label={label}>
      <div className="kit-waiting-head">
        <Tag tone="wait">{tag}</Tag>
        <p className="kit-waiting-title" data-strong={strong ? "" : undefined}>
          {title}
        </p>
      </div>
      <p className="kit-waiting-hint">{hint}</p>
      <p className="kit-waiting-title kit-waiting-note">{note}</p>
      {children}
    </div>
  )
}

/**
 * One payment or refund in the record's list: its name with tags, a quiet
 * line, and the amount at the end with an action under it; a struck-out
 * quiet amount once it no longer counts. `trail` holds the original entry
 * and its changes, under a Mist line on the left.
 */
export function MoneyRow({
  title,
  tags,
  caption,
  amount,
  voided = false,
  action,
  trail,
  trailLabel,
}: {
  title: ReactNode
  /** Tags after the name, such as Void or Adjusted. */
  tags?: ReactNode
  caption: ReactNode
  amount: ReactNode
  /** The amount no longer counts: quiet and struck out. */
  voided?: boolean
  /** Under the amount, such as Adjust. */
  action?: ReactNode
  /** The trail's rows (<li>), oldest first. */
  trail?: ReactNode
  /** The trail's name for a screen reader. */
  trailLabel?: string
}) {
  return (
    <li className="kit-money">
      <div className="kit-money-row">
        <div className="kit-money-text">
          <p className="kit-money-title">
            {title}
            {tags}
          </p>
          <p className="kit-money-cap">{caption}</p>
        </div>
        <div className="kit-money-end">
          <p className="kit-money-amount kit-num" data-void={voided ? "" : undefined}>
            {amount}
          </p>
          {action}
        </div>
      </div>
      {trail && (
        <Trail label={trailLabel} ordered>
          {trail}
        </Trail>
      )}
    </li>
  )
}

/** A record's small history under a row: quiet 12.5px lines after a Mist line on the left. */
export function Trail({ label, ordered = false, children }: { label?: string; ordered?: boolean; children: ReactNode }) {
  const List = ordered ? "ol" : "ul"
  return (
    <List aria-label={label} className="kit-trail">
      {children}
    </List>
  )
}
