import { describe, expect, it } from "vitest"

import { accessNeeds, opensStudentPage, seesNoSchool } from "@/app/staff/no-access/needs"
import type { Permission } from "@/lib/permissions"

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

  it("asks for the student's school when the role sees only the other one", () => {
    expect(accessNeeds(viewer("leads.view", "school.primary"), { schools: ["secondary"] })).toEqual(["school.secondary"])
    expect(accessNeeds(viewer("leads.view", "school.primary"), { schools: ["primary", "secondary"] })).toEqual(["school.secondary"])
    expect(accessNeeds(viewer("school.secondary"), { schools: ["secondary"] })).toEqual(["leads.view"])
  })
})
