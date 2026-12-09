import Link from "next/link"
import type { HTMLAttributes, ReactNode } from "react"

import { Icon, type IconName } from "@/components/icons"
import { cn } from "@/lib/utils"

import "./tiles.css"

/**
 * A link tile (Home's Quick actions, #323): Paper, 22px corners, a soft line,
 * the featured icon in a 40px Lavender Whisper disc, the title over a quiet
 * caption, and a chevron. Hover strengthens the line, lifts it 2px and gives
 * it the Card shadow (no lift under reduced motion). Lay tiles out in a Bento.
 */
export function LinkTile({ href, icon, title, caption }: { href: string; icon: IconName; title: ReactNode; caption?: ReactNode }) {
  return (
    <Link href={href} className="kit-ltile">
      <span className="kit-ltile-disc">
        <Icon name={icon} featured />
      </span>
      <span className="kit-ltile-text">
        <b>{title}</b>
        {caption && <small>{caption}</small>}
      </span>
      <Icon name="right" className="kit-ltile-chev" />
    </Link>
  )
}

/** Small linked number tiles, four across, two up to 860px (the agents' Home). */
export function StatTiles({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("kit-stiles", className)}>{children}</div>
}

/**
 * A small linked number tile in `StatTiles`: a 13px label over an Exo 800
 * italic 32px number, on Lavender Chrome; hover is Lavender Whisper with a
 * stronger line and a 1px rise (none under reduced motion). `tone` turns the
 * number green (good) or red (bad).
 */
export function StatTile({ href, label, value, tone }: { href: string; label: ReactNode; value: ReactNode; tone?: "good" | "bad" }) {
  return (
    <Link href={href} className="kit-stile" data-tone={tone}>
      <small>{label}</small>
      <b>{value}</b>
    </Link>
  )
}

/**
 * A count in a dashboard card (Reports): the number in Geist 600 30px tabular
 * figures over a quiet line saying how it is counted. The card's head and
 * its filter come before it.
 */
export function CountFigure({ value, caption, className, ...props }: Omit<HTMLAttributes<HTMLParagraphElement>, "children"> & { value: ReactNode; caption: ReactNode }) {
  return (
    <div>
      <p className={cn("kit-count", className)} {...props}>
        {value}
      </p>
      <p className="kit-count-cap">{caption}</p>
    </div>
  )
}

/**
 * Count cards beside a tall table (Reports): one column, two from 640px
 * with a lone last tile spanning both, three from 1024px with the table in
 * the third column, three tile rows tall, so it ends level with the last
 * tile. Give each count card `kit-cgrid-tile`, the table `kit-cgrid-side`,
 * and a card that takes the width under them `kit-cgrid-wide`.
 */
export function TileGrid({ children }: { children: ReactNode }) {
  return <div className="kit-cgrid">{children}</div>
}
