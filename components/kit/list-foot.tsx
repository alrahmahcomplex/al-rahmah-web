import type { ReactNode } from "react"

import "./list-tools.css"
import { Pagination, type PaginationProps } from "./pagination"

/**
 * Under a long list: how many it shows, then the kit's page numbers. No
 * client code, so a server page can pass its page links (`href`) as a function.
 */
export function ListFoot({ summary, pagination }: { summary: ReactNode; pagination?: PaginationProps }) {
  return (
    <div className="kit-lfoot">
      <p className="kit-lfoot-t">{summary}</p>
      {pagination && <Pagination {...pagination} />}
    </div>
  )
}
