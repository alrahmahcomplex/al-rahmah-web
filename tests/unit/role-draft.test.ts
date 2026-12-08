import { describe, expect, it } from "vitest"

import {
  draftChanges,
  EMPTY_DRAFT,
  selectPermission,
  shownPermissions,
} from "@/app/staff/roles/draft"
import type { Permission } from "@/lib/permissions"

// The Roles page's unsaved changes (owner request of 2026-11-27): selecting
// a box changes only the draft; Save changes sends what differs from what's
// saved.

const ORDER: Permission[] = ["leads.view", "leads.decline", "results.send", "payments.view", "visits.record", "reports.view"]
const changes = (saved: Permission[], draft = EMPTY_DRAFT, savedManaged: string[] = [], managedOrder: string[] = []) =>
  draftChanges(saved, ORDER, savedManaged, managedOrder, draft)

describe("the Roles draft", () => {

  it("keeps a pair together when someone else's save changes what's saved underneath", () => {
    // Reports selected while applicant access was saved; then another Super
    // Admin's save takes applicant access away. The boxes and Save both keep
    // the pair, as the database would.
    const draft = selectPermission(["leads.view"], EMPTY_DRAFT, "reports.view", true)
    expect(shownPermissions([], draft)).toEqual(["reports.view", "leads.view"])
    expect(changes([], draft).addPermissions).toEqual(["leads.view", "reports.view"])

    // Applicant access cleared here; meanwhile their save added Reports. Clearing
    // what Reports needs clears Reports too, on screen and in what's sent.
    const cleared = selectPermission(["leads.view"], EMPTY_DRAFT, "leads.view", false)
    expect(shownPermissions(["leads.view", "reports.view"], cleared)).toEqual([])
    expect(changes(["leads.view", "reports.view"], cleared).removePermissions).toEqual(["leads.view", "reports.view"])
  })
})
