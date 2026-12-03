import { describe, expect, it } from "vitest"

import { leavesSight, levelsSeen, movedMessage, noLongerAssigned } from "@/app/staff/no-access/class-move"
import { CLASS_LEVELS } from "@/app/staff/check-in/new/model"

// A class change into a school the viewer can't see (school split part 6b,
// #621; prototype v6): which classes leave sight, which the Move sheet keeps,
// and what the toast says.

describe("class moves by school", () => {
  it("a class leaves sight only when its school is not one the viewer sees", () => {
    expect(leavesSight("FORM 1", ["primary"])).toBe(true)
    expect(leavesSight("STD 7", ["primary"])).toBe(false)
    expect(leavesSight("DAY CARE", ["secondary"])).toBe(true)
    expect(leavesSight("FORM 1", ["primary", "secondary"])).toBe(false)
  })

  it("the Move sheet keeps only the levels with classes the viewer sees", () => {
    expect(levelsSeen(CLASS_LEVELS, ["secondary"]).flatMap((l) => l.classes)).toEqual(["FORM 1", "FORM 2", "FORM 3", "FORM 4"])
    expect(levelsSeen(CLASS_LEVELS, ["primary", "secondary"])).toEqual(CLASS_LEVELS)
  })

  it("says who is no longer assigned whenever the save removed someone", () => {
    expect(movedMessage("HALIMA JUMA", "FORM 1", "IDRISA MOHAMED")).toBe("HALIMA JUMA moved to FORM 1. IDRISA MOHAMED is no longer assigned.")
    expect(movedMessage("HALIMA JUMA", "FORM 1", null)).toBe("HALIMA JUMA moved to FORM 1.")
    expect(`Student details saved.${noLongerAssigned("IDRISA MOHAMED")}`).toBe("Student details saved. IDRISA MOHAMED is no longer assigned.")
    expect(noLongerAssigned(undefined)).toBe("")
  })
})
