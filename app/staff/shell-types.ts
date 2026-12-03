import type { ReactNode } from "react"

import type { IconName } from "@/components/icons"

// What app/staff/layout.tsx hands the shell.

// One destination: an entry the staff member may see, with its icon by name.
// No count: the bell is the only one (The One Pip Rule). `group` is one of
// the staff groups (StaffNavGroup), or of the groups another site passes.
export type ShellItem = { href: string; label: string; group: string; iconName: IconName }

// A page's sections, listed under its row in the sidebar (design site,
// prototype v6): groups that open one at a time, each section a link to the
// card or block with that id on the page. A section with an href is a
// page of its own (the design docs): the link opens that page.
export type ShellSectionGroup = { name: string; sections: { id: string; label: string; badge?: string; href?: string }[] }
// `current` is the id of the section whose page is on screen, when sections are pages.
export type ShellSections = { href: string; groups: ShellSectionGroup[]; current?: string }

// `canResetDemo`: the menu offers Reset demo (the demo deployment only, to
// staff whose role holds lifecycle.intervene).
export type ShellPerson = { name: string; roleName: string; canResetDemo?: boolean }

// The bell: shown only to staff who may decide a Discount or a Reopening
// request, with how many such requests are Pending. Null hides it.
export type ShellBell = { pending: number } | null

export type ShellProps = {
  items: ShellItem[]
  person: ShellPerson
  bell: ShellBell
  /** The sidebar folded to its icons when the document loads, from the rail cookie. */
  folded: boolean
  /** The sidebar's open width when the document loads, from its cookie, clamped on the server; null for the narrowest. */
  sidebarWidth: number | null
  /** Whether the top bar shows its search: the person may open one of the pages it searches. */
  canSearch: boolean
  children: ReactNode
}
