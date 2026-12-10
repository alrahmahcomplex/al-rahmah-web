import { Children, type HTMLAttributes, type ReactNode } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

export type BentoProps = HTMLAttributes<HTMLDivElement> & {
  /** The most columns the grid takes when it is wide enough: 3 from 880px of its own width, 2 from 580px. */
  columns?: 2 | 3
}

/**
 * Cards side by side in the bento rule (prototype v40, Design system): each
 * card in a row is as tall as the tallest, and a short last row fills the
 * width. Give a card `data-bento="full"` to span the row; put full cards
 * first or last, or start a new Bento after one. Props go on the grid.
 */
export function Bento({ columns = 3, className, children, ...props }: BentoProps) {
  return (
    <div className="kit-bento-w">
      <div data-columns={columns} className={cn("kit-bento", className)} {...props}>
        {children}
      </div>
    </div>
  )
}

/**
 * Stat cards beside a chart (Home's two, #520): one under another in a
 * Columns `fixedSide stretch` side, 14px apart, sharing the chart's height.
 * When the side runs the page's width (Columns collapsed, under the chart)
 * they sit side by side, and on a phone one under another again. With no
 * card to show it draws nothing, so the chart takes the whole row.
 */
export function StatColumn({ children }: { children: ReactNode }) {
  if (Children.toArray(children).length === 0) return null
  return (
    <div className="kit-statcol-w">
      <div className="kit-statcol">{children}</div>
    </div>
  )
}
