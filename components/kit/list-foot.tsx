import type { ReactNode } from "react"

import "./list-tools.css"
import { Pagination, type PaginationProps } from "./pagination"

/**
 * Under a long list: how many it shows, then the kit's page numbers. No
 * client code, so a server page can pass its page links (`href`) as a function.
 * `action` sets one link or ghost button at the foot's end in place of the page
 * numbers, such as the agents' Students "See all" and Show more.
 */
export function ListFoot({ summary, pagination, action }: { summary?: ReactNode; pagination?: PaginationProps; action?: ReactNode }) {
  return (
    <div className="kit-lfoot">
      {summary && <p className="kit-lfoot-t">{summary}</p>}
      {pagination && <Pagination {...pagination} />}
      {action && <div className="kit-lfoot-a">{action}</div>}
    </div>
  )
}
