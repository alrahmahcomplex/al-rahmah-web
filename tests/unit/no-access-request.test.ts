import { describe, expect, it } from "vitest"

import { accessNeeds, opensStudentPage, seesNoSchool } from "@/app/staff/no-access/needs"
import { namesOf, requestState } from "@/app/staff/no-access/request-state"
import type { Permission } from "@/lib/permissions"
import type { MyAccessRequest } from "@/lib/services/access-requests"

// The No access state (school split #614, prototype v6): who opens a page of
// students, what the request asks for, and where a request stands.

const viewer = (...permissions: Permission[]) => ({ permissions })

describe("who opens a page of students", () => {
  it("needs the page's permission and a school", () => {
    expect(opensStudentPage(viewer("leads.view", "school.primary"))).toBe(true)
    expect(opensStudentPage(viewer("leads.view", "school.secondary"))).toBe(true)
    expect(opensStudentPage(viewer("leads.view"))).toBe(false)
    expect(opensStudentPage(viewer("school.primary", "school.secondary"))).toBe(false)
    expect(opensStudentPage(viewer("payments.view", "school.primary"), "payments.view")).toBe(true)
    expect(seesNoSchool(viewer("leads.view"))).toBe(true)
    expect(seesNoSchool(viewer("school.secondary"))).toBe(false)
  })
})

describe("what a request asks for", () => {
  it("asks for the page's permission and both schools when the role has neither", () => {
    expect(accessNeeds(viewer())).toEqual(["leads.view", "school.primary", "school.secondary"])
    expect(accessNeeds(viewer("leads.view"))).toEqual(["school.primary", "school.secondary"])
    expect(accessNeeds(viewer("school.primary"))).toEqual(["leads.view"])
    expect(accessNeeds(viewer("leads.view", "school.primary"))).toEqual([])
  })

  it("asks for the student's school when the role sees only the other one", () => {
    expect(accessNeeds(viewer("leads.view", "school.primary"), { schools: ["secondary"] })).toEqual(["school.secondary"])
    expect(accessNeeds(viewer("leads.view", "school.primary"), { schools: ["primary", "secondary"] })).toEqual(["school.secondary"])
    expect(accessNeeds(viewer("school.secondary"), { schools: ["secondary"] })).toEqual(["leads.view"])
  })

  it("asks for another page's permission", () => {
    expect(accessNeeds(viewer("leads.view", "school.primary"), { permission: "payments.view" })).toEqual(["payments.view"])
  })
})

const request = (over: Partial<MyAccessRequest>): MyAccessRequest => ({
  id: "r1",
  state: "waiting",
  page: "applicants",
  needs: ["leads.view"],
  askedAt: "2026-12-01T08:00:00Z",
  decidedAt: null,
  decidedBy: null,
  sentTo: ["IDRISA MOHAMED"],
  ...over,
})

describe("where a request stands", () => {
  it("asks the people a new request would go to", () => {
    expect(requestState(null, ["IDRISA MOHAMED"])).toEqual({ state: "ask", to: "IDRISA MOHAMED" })
    expect(requestState(null, ["AMINA ALI", "IDRISA MOHAMED"])).toEqual({ state: "ask", to: "AMINA ALI and IDRISA MOHAMED" })
    expect(namesOf(["A", "B", "C"])).toBe("A, B and C")
  })

  it("shows a waiting request as sent to the people it went to", () => {
    expect(requestState(request({ sentTo: ["AMINA ALI"] }), ["IDRISA MOHAMED"])).toEqual({ state: "sent", to: "AMINA ALI" })
  })

  it("shows who declined and the day, in Tanzania time", () => {
    // 21:30 UTC on 1 Dec is 00:30 on 2 Dec in Dar es Salaam.
    const declined = request({ state: "declined", decidedBy: "IDRISA MOHAMED", decidedAt: "2026-12-01T21:30:00Z" })
    expect(requestState(declined, ["IDRISA MOHAMED"])).toEqual({ state: "declined", by: "IDRISA MOHAMED", on: "2 Dec" })
  })

  it("asks afresh after a request was added", () => {
    const added = request({ state: "added", decidedBy: "IDRISA MOHAMED", decidedAt: "2026-12-02T08:00:00Z" })
    expect(requestState(added, ["IDRISA MOHAMED"])).toEqual({ state: "ask", to: "IDRISA MOHAMED" })
  })
})
