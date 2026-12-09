import type { ReactNode } from "react"

import type { ShellItem } from "@/components/kit/shell/types"

// What app/staff/layout.tsx hands the staff shell (_new-shell/staff-shell.tsx).
// The kit shell's own types are in components/kit/shell/types.ts.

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
