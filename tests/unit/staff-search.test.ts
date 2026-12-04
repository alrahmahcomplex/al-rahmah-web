import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { searchAreasFor, SEARCH_PAGE_HREFS } from "@/app/staff/_new-shell/search-areas"
import { orderGroups, pageGroup, searchViewGroups, type SearchViewGroup } from "@/app/staff/_new-shell/search-view"
import { isSearchShortcut } from "@/app/staff/_new-shell/top-bar-search"
import type { Permission } from "@/lib/permissions"
import { LEAD_CLASSES } from "@/lib/services/leads"
import { feeBandsAsked, studentFilters } from "@/lib/services/staff-search"
import { asksForFees, asksForWaiting, codeStart, namedClasses, searchWords, wordMarks, wordsStart } from "@/lib/staff-search"

// The top bar search (prototype KiK2z8WYtqW3ujuhKijF5u v5): who searches
// which areas, the shortcut, and the matching rules worked out in code.

// The seeded roles' permissions (supabase/seeds/00_base.sql).
const ADMISSIONS_STAFF: Permission[] = ["follow_ups.record", "group_links.manage", "interviews.record", "leads.close", "leads.create", "leads.decline", "leads.edit", "leads.view", "payments.view", "results.send", "visits.record", "school.primary", "school.secondary"]
const RECEPTIONIST: Permission[] = ["leads.view", "leads.create"]

describe("which areas a person's search reads", () => {
  it("reads only the areas the sidebar opens for them", () => {
    expect(searchAreasFor(ADMISSIONS_STAFF, false)).toEqual(["applicants", "interviews", "follow-ups", "agents", "promo-codes", "fees", "seats"])
    // Without payments.view: no Fee schedule and no Seats.
    expect(searchAreasFor(RECEPTIONIST, false)).toEqual(["applicants", "interviews", "follow-ups", "agents", "promo-codes"])
    // Staff and roles only for someone who manages staff.
    expect(searchAreasFor(RECEPTIONIST, true)).toEqual(["applicants", "interviews", "follow-ups", "agents", "promo-codes", "roles"])
    expect(searchAreasFor([], false)).toEqual([])
  })

  it("leaves the Fee schedule's amounts to staff who can view payments, though managing academic years opens the page", () => {
    expect(searchAreasFor(["academic_years.manage"], false)).toEqual([])
    expect(searchAreasFor(["payments.view", "school.secondary"], false)).toEqual(["fees", "seats"])
    // Seats lists students: no Seats without a school (#614).
    expect(searchAreasFor(["payments.view"], false)).toEqual(["fees"])
  })

  it("shows the box for anyone who may open one of the 8 pages", () => {
    expect(SEARCH_PAGE_HREFS).toEqual([
      "/staff/applicants",
      "/staff/interviews",
      "/staff/follow-ups",
      "/staff/agents",
      "/staff/promo-codes",
      "/staff/fees",
      "/staff/seats",
      "/staff/roles",
    ])
  })
})

describe("the Shift+S shortcut", () => {
  const press = (over: Partial<KeyboardEvent> = {}) => ({ key: "S", shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, ...over })
  const element = (html: string) => {
    document.body.innerHTML = html
    return document.body.firstElementChild
  }

  it("comes to the search from the page or a button", () => {
    expect(isSearchShortcut(press(), document.body)).toBe(true)
    expect(isSearchShortcut(press(), element("<button>Go</button>"))).toBe(true)
    expect(isSearchShortcut(press(), element('<input type="checkbox">'))).toBe(true)
  })

  it("types a capital S wherever text is typed", () => {
    for (const html of ['<input type="text">', '<input type="search">', "<input>", '<input type="email">', "<textarea></textarea>", "<select></select>"]) {
      expect(isSearchShortcut(press(), element(html)), html).toBe(false)
    }
    const editable = element('<div contenteditable="true"></div>') as HTMLElement
    // jsdom does not work out isContentEditable from the attribute.
    Object.defineProperty(editable, "isContentEditable", { value: true })
    expect(isSearchShortcut(press(), editable)).toBe(false)
  })

  it("needs Shift and no Ctrl, Meta or Alt", () => {
    expect(isSearchShortcut(press({ key: "s", shiftKey: false }), document.body)).toBe(false)
    expect(isSearchShortcut(press({ ctrlKey: true }), document.body)).toBe(false)
    expect(isSearchShortcut(press({ metaKey: true }), document.body)).toBe(false)
    expect(isSearchShortcut(press({ altKey: true }), document.body)).toBe(false)
    expect(isSearchShortcut(press({ key: "K" }), document.body)).toBe(false)
  })
})

describe("the student filters", () => {
  it("asks that every word start a part of the name", () => {
    expect(studentFilters("Amina  Juma")).toEqual(['student_name_key.imatch."(^| )amina"', 'student_name_key.imatch."(^| )juma"'])
  })

  it("reads digits as the start of the Admission Number's number, and letters with digits as part of it", () => {
    expect(studentFilters("135")).toEqual(['student_name_key.imatch."(^| )135",admission_number.imatch."^ADMSN-0*135"'])
    expect(studentFilters("00135")).toEqual(['student_name_key.imatch."(^| )00135",admission_number.imatch."^ADMSN-0*135"'])
    expect(studentFilters("admsn-00135")).toEqual(['student_name_key.imatch."(^| )admsn-00135",admission_number.imatch."admsn-00135"'])
  })

  it("keeps out every character that could act inside PostgREST's or=()", () => {
    // The comma parts words, as everywhere in the search; what is left of each is letters and dots.
    expect(studentFilters('a"),id.eq.(x')).toEqual(['student_name_key.imatch."(^| )a"', 'student_name_key.imatch."(^| )id[.]eq[.]x"'])
    expect(studentFilters("*(),")).toBeNull()
    expect(studentFilters("   ")).toBeNull()
  })
})

describe("the matching rules", () => {
  it("matches codes whatever their case, spaces or hyphens", () => {
    expect(codeStart("PTA-2027", "pta2027")).toBe(true)
    expect(codeStart("PTA-2027", "PTA 20")).toBe(true)
    expect(codeStart("AS-135", "as135")).toBe(true)
    expect(codeStart("AHM114", "ahm-114")).toBe(true)
    expect(codeStart("INSTA25", "insta")).toBe(true)
    expect(codeStart("INSTA25", "sta")).toBe(false)
    expect(codeStart("INSTA25", "  ")).toBe(false)
  })

  it("matches a name when every word typed starts one of its words, in any order", () => {
    expect(wordsStart("Amina Juma Said", searchWords("juma AMI"))).toBe(true)
    expect(wordsStart("Amina Juma Said", searchWords("mina"))).toBe(false)
    expect(wordsStart("Amina Juma Said", [])).toBe(false)
    expect(wordMarks("Amina Juma Said", searchWords("ju am"))).toEqual([
      [0, 2],
      [6, 8],
    ])
  })

  it("reads classes with or without their space", () => {
    expect(namedClasses(LEAD_CLASSES, ["form", "1"])).toEqual(["FORM 1"])
    expect(namedClasses(LEAD_CLASSES, ["form1"])).toEqual(["FORM 1"])
    expect(namedClasses(LEAD_CLASSES, ["form"])).toEqual(["FORM 1", "FORM 2", "FORM 3", "FORM 4"])
    expect(namedClasses(LEAD_CLASSES, ["amina"])).toEqual([])
  })

  it("asks for fees and for waiting children only from three letters", () => {
    expect(asksForFees(["dep"])).toBe(true)
    expect(asksForFees(["fee"])).toBe(true)
    expect(asksForFees(["de"])).toBe(false)
    expect(asksForWaiting(["wait"])).toBe(true)
    expect(asksForWaiting(["wa"])).toBe(false)
  })

  it("finds a year's fee bands by class, band, year or fee words", () => {
    expect(feeBandsAsked(2027, ["form", "1"])).toEqual(["secondary"])
    expect(feeBandsAsked(2027, ["primary"])).toEqual(["primary_lower", "primary_upper"])
    expect(feeBandsAsked(2027, ["kg"])).toEqual(["nursery"])
    expect(feeBandsAsked(2027, ["deposit"])).toEqual(["nursery", "primary_lower", "primary_upper", "secondary"])
    expect(feeBandsAsked(2028, ["2028"])).toEqual(["nursery", "primary_lower", "primary_upper", "secondary"])
    expect(feeBandsAsked(2027, ["2028"])).toEqual([])
    expect(feeBandsAsked(2027, ["form", "1", "2027"])).toEqual(["secondary"])
    expect(feeBandsAsked(2027, ["amina"])).toEqual([])
  })
})

describe("the results as the box draws them", () => {
  const student = { leadId: "1ead0000-0000-4000-8000-000000000001", admissionNumber: "ADMSN-00135", studentName: "Amina Juma Said", className: "STD 3" as const, enrollmentYear: 2027, status: "Interviewed" as const, closure: null }

  it("opens a student where they live: the record, the interview's side sheet, the Follow-ups tab", () => {
    const groups = searchViewGroups("amina", {
      applicants: { count: 1, rows: [student] },
      interviews: { count: 1, rows: [{ id: "a0000000-0000-4000-8000-000000000041", serialNumber: 41, year: 2027, result: "Passed", score: 78, student }] },
      "follow-ups": { count: 1, rows: [{ kind: "follow_up", dueOn: "2026-12-02", overdue: false, note: "Bring the report card", student }] },
    })
    expect(groups.map((group) => [group.area, group.rows[0].href])).toEqual([
      ["applicants", `/staff/applicants/${student.leadId}`],
      ["interviews", "/staff/interviews?year=2027&open=a0000000-0000-4000-8000-000000000041"],
      ["follow-ups", `/staff/applicants/${student.leadId}?tab=follow-ups#lead-follow-ups`],
    ])
    expect(groups[0].rows[0].title).toEqual({ text: "Amina Juma Said", marks: [[0, 5]] })
    expect(groups[1].rows[0].caption.map((part) => part.text)).toEqual(["S/N 41", "STD 3", "2027"])
    expect(groups[2].rows[0].caption.map((part) => part.text)).toEqual(["Due 2 Dec 2026", "Bring the report card"])
  })

  it("gives Applicants, Interviews and Marketing Agents an Open in link with the words typed", () => {
    const groups = searchViewGroups("ami 1", {
      applicants: { count: 1, rows: [student] },
      interviews: { count: 1, rows: [{ id: "a0000000-0000-4000-8000-000000000041", serialNumber: 41, year: 2027, result: null, score: null, student }] },
      agents: { count: 1, rows: [{ id: "a4a4a4a4-0000-4000-8000-000000000002", name: "Amina Hamisi", code: "AHM-114", phone: "+255713220418", status: "Approved", switchedOff: false, leadCount: 9 }] },
      "promo-codes": { count: 1, rows: [{ id: "p1", code: "AMI1", name: "Open day", amount: 20000, state: "active", studentCount: 3 }] },
    })
    expect(groups.map((group) => group.openIn?.href ?? null)).toEqual([
      "/staff/applicants?q=ami+1",
      "/staff/interviews?q=ami%201",
      "/staff/agents?q=ami+1",
      null,
    ])
    expect(groups[2].rows[0].href).toBe("/staff/agents?q=AHM-114&open=a4a4a4a4-0000-4000-8000-000000000002")
    expect(groups[3].rows[0].href).toBe("/staff/promo-codes?open=p1")
  })

  it("opens a fee band, a stream's class and a person or role at their place on the page", () => {
    const groups = searchViewGroups("form 1", {
      fees: { count: 1, rows: [{ year: 2027, band: "secondary", classes: ["FORM 1", "FORM 2", "FORM 3", "FORM 4"], amounts: { day: 2600000, boarding: 3900000 } }] },
      seats: { count: 1, rows: [{ year: 2027, className: "FORM 1", streamId: "s1", label: "A", takes: "Mixed", seats: 40, placed: 40, waiting: 2 }] },
      roles: {
        count: 2,
        rows: [
          { kind: "person", id: "a1a1a1a1-0000-4000-8000-000000000003", name: "Test Admissions", email: "admissions@example.test", roleId: "r1", roleName: "Admissions Staff", active: true },
          { kind: "role", id: "r1", name: "Admissions Staff", holders: 1, retired: false },
        ],
      },
    })
    expect(groups.flatMap((group) => group.rows.map((row) => row.href))).toEqual([
      "/staff/fees/2027#fee-secondary",
      "/staff/seats?year=2027#seats-form-1",
      "/staff/roles?role=r1#staff-a1a1a1a1-0000-4000-8000-000000000003",
      "/staff/roles?role=r1",
    ])
    expect(groups[0].rows[0].title.text).toBe("Secondary · FORM 1 to FORM 4")
    expect(groups[1].rows[0].caption.map((part) => part.text)).toEqual(["2027", "Mixed", "40 of 40 seats filled", "2 waiting for a stream"])
    expect(groups[1].rows[0].tags).toEqual([{ label: "Full", tone: "line" }])
  })

  it("offers the pages themselves, and puts the page you are on first", () => {
    const pages = [
      { href: "/staff/seats", label: "Seats", iconName: "seats" as const },
      { href: "/staff/audit", label: "Audit", iconName: "audit" as const },
    ]
    expect(pageGroup("seat", pages)?.rows.map((row) => row.href)).toEqual(["/staff/seats"])
    expect(pageGroup("aud", pages)?.rows.map((row) => row.href)).toEqual(["/staff/audit"])
    expect(pageGroup("zzq", pages)).toBeNull()

    const group = (area: SearchViewGroup["area"]): SearchViewGroup => ({ area, title: area, count: 1, rows: [] })
    const all = [group("applicants"), group("interviews"), group("seats"), group("pages")]
    expect(orderGroups(all, "/staff/seats").map((each) => each.area)).toEqual(["seats", "applicants", "interviews", "pages"])
    expect(orderGroups(all, "/staff").map((each) => each.area)).toEqual(["applicants", "interviews", "seats", "pages"])
  })
})
