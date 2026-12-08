import { describe, expect, it } from "vitest"

import { quickActions } from "@/app/staff/_home/quick-action-list"
import type { Permission } from "@/lib/permissions"

describe("Quick actions", () => {
  const all: Permission[] = ["leads.view", "academic_years.manage", "payments.view", "discounts.approve"]

  it("shows each row only to staff who can open its page, with a caption only when there is something to say", () => {
    expect(quickActions({ permissions: all, overdue: 2, seatsCaption: "STD 6 needs a new stream", waitingDiscounts: 3 })).toEqual([
      { href: "/staff/follow-ups", icon: "followups", title: "Call a family back", caption: "2 overdue" },
      { href: "/staff/seats", icon: "seats", title: "Seats", caption: "STD 6 needs a new stream" },
      { href: "/staff/discounts", icon: "discounts", title: "Request a discount", caption: "3 waiting for a decision" },
    ])
    expect(quickActions({ permissions: all, overdue: 0, seatsCaption: null, waitingDiscounts: 0 }).map((action) => action.caption)).toEqual([
      undefined,
      undefined,
      undefined,
    ])
    expect(quickActions({ permissions: ["leads.view"], overdue: 1, seatsCaption: null, waitingDiscounts: null }).map((action) => action.title)).toEqual([
      "Call a family back",
    ])
    // Seats goes to everyone who may view payments (#449), whether or not they manage academic years.
    expect(quickActions({ permissions: ["payments.view"], overdue: null, seatsCaption: "STD 6 needs a new stream", waitingDiscounts: null })).toEqual([
      { href: "/staff/seats", icon: "seats", title: "Seats", caption: "STD 6 needs a new stream" },
    ])
    expect(quickActions({ permissions: ["academic_years.manage"], overdue: null, seatsCaption: "STD 6 needs a new stream", waitingDiscounts: null })).toEqual([])
  })
})
