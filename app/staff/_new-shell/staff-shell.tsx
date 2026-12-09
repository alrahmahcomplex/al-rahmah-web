"use client"

import { usePathname } from "next/navigation"

import { Shell } from "@/components/kit"

import { NAV_GROUPS, currentNavHref } from "../navigation"
import type { ShellProps } from "../shell-types"
import { Bell, PersonMenu, TopBarSearch } from "./top-bar-parts"

/**
 * The staff side in the kit's shell: the staff groups, the row the page
 * belongs to, and the top bar's search, bell and person.
 */
export function StaffShell({ items, person, bell, folded, sidebarWidth, canSearch, children }: ShellProps) {
  const pathname = usePathname()
  return (
    <Shell
      site="staff"
      items={items}
      groups={NAV_GROUPS}
      current={currentNavHref(pathname, items.map((item) => item.href))}
      folded={folded}
      sidebarWidth={sidebarWidth}
      brandSubtitle="Admissions Portal"
      navLabel="Staff"
      topBarEnd={
        <>
          {canSearch && <TopBarSearch pages={items} />}
          <span className="ns-spacer" />
          {bell && <Bell pending={bell.pending} />}
          <PersonMenu person={person} />
        </>
      }
    >
      {children}
    </Shell>
  )
}
