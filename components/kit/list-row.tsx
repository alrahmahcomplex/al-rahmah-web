"use client"

import Link from "next/link"
import type { ReactNode } from "react"

import { Icon, type IconName } from "@/components/icons"
import { cn } from "@/lib/utils"

import "./kit.css"

export type ListRowProps = {
  /** Shown in a 36px Lavender Whisper disc, featured (active). */
  icon?: IconName
  /** Something before the text instead of the disc, such as a Line tag with a time. */
  leading?: ReactNode
  title: ReactNode
  caption?: ReactNode
  /** A chip, a small button or a number at the end. A link row with nothing here gets the chevron. */
  trailing?: ReactNode
  /** A count at the end, in Exo 800 italic 20px Indigo, when there is no `trailing`. */
  count?: ReactNode
  /** The row opens this page. */
  href?: string
  /** The row is a button. Leave `href` and `onClick` out for a plain row. */
  onClick?: () => void
  /** Marks the row picked in a list beside a detail. */
  current?: boolean
  /** Pads the row 8px inside and bleeds its hover tint out to the card edge (for link-row lists). */
  inset?: boolean
  /** Under 600px the end goes under the caption, 48px in after a disc: for a long button such as Register for interview. */
  wrap?: boolean
  className?: string
}

/** A row in a card (DESIGN.md, Lists): disc, title over caption, something at the end; a Lavender Mist line between rows. */
export function ListRow({ icon, leading, title, caption, trailing, count, href, onClick, current, inset, wrap, className }: ListRowProps) {
  const inside = (
    <>
      {leading}
      {icon && (
        <span className="kit-row-disc">
          <Icon name={icon} size={18} featured />
        </span>
      )}
      <span className="kit-row-text">
        <b className="kit-row-title">{title}</b>
        {caption && <small className="kit-row-cap">{caption}</small>}
      </span>
      {trailing ??
        (count !== undefined ? <b className="kit-row-n kit-num">{count}</b> : href && <Icon name="right" size={16} className="kit-row-chev" />)}
    </>
  )
  const rowClass = cn("kit-row", className)
  const insetAttr = inset ? "" : undefined
  const wrapAttr = wrap ? "" : undefined
  if (href)
    return (
      <Link href={href} className={rowClass} data-inset={insetAttr} data-wrap={wrapAttr} aria-current={current ? "page" : undefined}>
        {inside}
      </Link>
    )
  if (onClick)
    return (
      <button type="button" className={rowClass} data-inset={insetAttr} data-wrap={wrapAttr} onClick={onClick} aria-current={current || undefined}>
        {inside}
      </button>
    )
  return (
    <div className={rowClass} data-inset={insetAttr} data-wrap={wrapAttr}>
      {inside}
    </div>
  )
}

/**
 * A row's caption on one line: the first words cut short with an ellipsis,
 * the rest kept whole after them, or on the next line when there is no room.
 */
export function CaptionCut({ text, after }: { text: ReactNode; after: ReactNode }) {
  return (
    <span className="kit-cut">
      <span className="kit-cut-text">{text}</span>
      <span className="kit-cut-after">{after}</span>
    </span>
  )
}

/** Several things at the end of a ListRow, such as tags and a button, 8px apart. */
export function RowEnd({ children }: { children: ReactNode }) {
  return <span className="kit-row-end">{children}</span>
}

export type CallRowProps = {
  icon: IconName
  /** The name, a link that covers the whole row. */
  name: ReactNode
  href: string
  /** The number after the name, in quiet tabular figures. */
  number?: ReactNode
  /** A status chip after the number. */
  chip?: ReactNode
  /** The caption's first line. */
  line: ReactNode
  /** When: words before the date, the date in semibold ink, and a tag after it. */
  when: { before?: ReactNode; date: string; dateText: ReactNode; tag?: ReactNode }
  /** Kept as written, in ink. */
  note?: ReactNode
  /** The caption's last line. */
  last?: ReactNode
  /** Who to call, at the end: the name over the number as a tel: link above the row's own link. */
  person?: { name: ReactNode; phone: string; phoneText: ReactNode }
}

/**
 * A row to call about (Follow-ups): the whole row opens the record through
 * the name's link, and tints Chrome on hover; the number to call sits above
 * that link, so a tap on it calls. On a phone the person goes under the caption.
 */
export function CallRow({ icon, name, href, number, chip, line, when, note, last, person }: CallRowProps) {
  return (
    <li className="kit-callrow">
      <ListRow
        icon={icon}
        title={
          <span className="kit-callrow-title">
            <Link href={href} className="kit-callrow-open">
              {name}
            </Link>
            {number && <span className="kit-callrow-number">{number}</span>}
            {chip}
          </span>
        }
        caption={
          <>
            <span className="kit-callrow-line">{line}</span>
            <span className="kit-callrow-line kit-callrow-when">
              {when.before && <span>{when.before}</span>}
              <time dateTime={when.date} className="kit-callrow-date">
                {when.dateText}
              </time>
              {when.tag}
            </span>
            {note && <span className="kit-callrow-line kit-callrow-note">{note}</span>}
            {last && <span className="kit-callrow-line">{last}</span>}
          </>
        }
        trailing={
          person && (
            <span className="kit-callrow-who">
              <span className="kit-callrow-person">{person.name}</span>
              <a href={`tel:${person.phone}`} className="kit-callrow-phone">
                {person.phoneText}
              </a>
            </span>
          )
        }
      />
    </li>
  )
}

/** The list that holds the rows to call about: one of the kit's row lists (EntryList), a Lavender Mist line between rows. */
export function CallList({ label, labelledBy, children }: { label?: string; labelledBy?: string; children: ReactNode }) {
  return (
    <ul aria-label={label} aria-labelledby={labelledBy} className="kit-entries">
      {children}
    </ul>
  )
}

/** Call rows under a Section title, such as Today and Later; a Lavender Mist line between groups. */
export function CallGroup({ title, titleId, children }: { title: ReactNode; titleId: string; children: ReactNode }) {
  return (
    <div className="kit-call-group">
      <h3 id={titleId} className="kit-sec-title">
        {title}
      </h3>
      {children}
    </div>
  )
}

/** How many a card holds, after its title, in quiet 12.5px tabular figures: "Orange seats 3". */
export function CardCount({ children }: { children: ReactNode }) {
  return <span className="kit-callrow-number">{children}</span>
}

export type SeatRowProps = {
  /** The name. With `href` it is a link that underlines in Rahmah Indigo on hover. */
  name: ReactNode
  href?: string
  /** The number after the name, in quiet tabular figures. */
  number: ReactNode
  caption: ReactNode
  /** The latest call's chip, at the end. */
  chip?: ReactNode
  /** A button at the end, after the chip. */
  action?: ReactNode
}

/**
 * A seat to call about (Follow-ups' Orange seats and Lost seats): a plain row,
 * the name and its number over a caption, the chip and a button at the end;
 * on a phone they go under the caption.
 */
export function SeatRow({ name, href, number, caption, chip, action }: SeatRowProps) {
  return (
    <li className="kit-seatrow">
      <ListRow
        title={
          <span className="kit-callrow-title">
            {href ? (
              <Link href={href} className="kit-seatrow-name">
                {name}
              </Link>
            ) : (
              name
            )}
            <span className="kit-callrow-number">{number}</span>
          </span>
        }
        caption={caption}
        trailing={
          <span className="kit-seatrow-end">
            {chip}
            {action}
          </span>
        }
      />
    </li>
  )
}
