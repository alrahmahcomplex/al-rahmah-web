import { describe, expect, it } from "vitest"

import { cameFromNote, noteFor, pageBefore, type PageNoteInputs } from "@/components/kit/use-came-from-app"

// Whether a page was reached from another page of the app in this tab (#509):
// "Go back" on the not-found pages, and #514's round Back after it.

const ORIGIN = "https://portal.alrahmahcomplex.or.tz"
const FIRST_LOAD: PageNoteInputs = { before: null, stored: null, reloaded: false, popped: null, referrer: "", origin: ORIGIN, historyLength: 1 }

describe("the tab's note of the page before", () => {
  it("counts a page opened directly, with no referrer, as opened directly", () => {
    expect(noteFor("/staff/gone", FIRST_LOAD)).toEqual({ path: "/staff/gone", from: null })
  })

  it("counts a full load from this site only when the tab has a page before it", () => {
    const fromSite = { ...FIRST_LOAD, referrer: `${ORIGIN}/` }
    // The page before is the one the tab noted last; with no note it is unknown.
    const stored = { path: "/staff/applicants", from: "/staff" }
    expect(noteFor("/staff/gone", { ...fromSite, historyLength: 3, stored })).toEqual({ path: "/staff/gone", from: "/staff/applicants" })
    expect(noteFor("/staff/gone", { ...fromSite, historyLength: 3 })).toEqual({ path: "/staff/gone", from: "" })
    expect(noteFor("/staff/gone", { ...fromSite, historyLength: 3, stored: { path: "/staff/gone", from: null } })).toEqual({ path: "/staff/gone", from: "" })
    // An old link opened in a new tab: the referrer is ours, but nothing is before it.
    expect(noteFor("/staff/gone", fromSite)).toEqual({ path: "/staff/gone", from: null })
  })

  it("counts a full load from another site as opened directly", () => {
    expect(noteFor("/gone", { ...FIRST_LOAD, referrer: "https://alrahmahcomplex.or.tz/", historyLength: 4 })).toEqual({ path: "/gone", from: null })
    expect(noteFor("/gone", { ...FIRST_LOAD, referrer: "https://wa.me/", historyLength: 4 })).toEqual({ path: "/gone", from: null })
  })

  it("names the page before after a move inside the app", () => {
    const before = { path: "/staff/applicants", from: null }
    expect(noteFor("/staff/applicants/gone", { ...FIRST_LOAD, before })).toEqual({ path: "/staff/applicants/gone", from: "/staff/applicants" })
  })

  it("keeps the note while the page stays the same", () => {
    const before = { path: "/staff/gone", from: "/staff" }
    expect(noteFor("/staff/gone", { ...FIRST_LOAD, before })).toBe(before)
  })

  it("keeps the stored note on a reload of the same page, and only then", () => {
    const stored = { path: "/staff/gone", from: "/staff/applicants" }
    expect(noteFor("/staff/gone", { ...FIRST_LOAD, stored, reloaded: true })).toEqual(stored)
    // The same address typed again later in the tab is opened directly.
    expect(noteFor("/staff/gone", { ...FIRST_LOAD, stored })).toEqual({ path: "/staff/gone", from: null })
    expect(noteFor("/staff/other", { ...FIRST_LOAD, stored, reloaded: true })).toEqual({ path: "/staff/other", from: null })
  })
})

describe("whether a note came from the app", () => {
  it("is no for a page opened directly", () => {
    expect(cameFromNote({ path: "/gone", from: null })).toBe(false)
    expect(cameFromNote({ path: "/staff/gone", from: null }, "/staff")).toBe(false)
  })

  it("is yes for any page of the site, unless it must be under a path", () => {
    expect(cameFromNote({ path: "/gone", from: "/apply" })).toBe(true)
    expect(cameFromNote({ path: "/staff/gone", from: "/staff/applicants" }, "/staff")).toBe(true)
    expect(cameFromNote({ path: "/staff/gone", from: "/staff" }, "/staff")).toBe(true)
    // A staff 404 reached from the public site counts as opened directly (owner, v65).
    expect(cameFromNote({ path: "/staff/gone", from: "/apply" }, "/staff")).toBe(false)
    expect(cameFromNote({ path: "/staff/gone", from: "/staffing" }, "/staff")).toBe(false)
    expect(cameFromNote({ path: "/staff/gone", from: "/" }, "/staff")).toBe(false)
  })

  it("marks a page the browser's back or forward button reached, naming no page before it", () => {
    const before = { path: "/staff/applicants/b", from: "/staff/family" }
    expect(noteFor("/staff/family", { ...FIRST_LOAD, before, popped: "/staff/family" })).toEqual({ path: "/staff/family", from: null, back: true })
    expect(noteFor("/staff/family", { ...FIRST_LOAD, before, popped: null })).toEqual({ path: "/staff/family", from: "/staff/applicants/b" })
    expect(noteFor("/staff/family", { ...FIRST_LOAD, traversed: true, referrer: `${ORIGIN}/`, historyLength: 3 })).toEqual({ path: "/staff/family", from: null, back: true })
  })

  it("counts an unknown page of this site only when any page will do", () => {
    // On Previews the public site shares the staff portal's host, so an unknown page may be public.
    expect(cameFromNote({ path: "/gone", from: "" })).toBe(true)
    expect(cameFromNote({ path: "/staff/gone", from: "" }, "/staff")).toBe(false)
  })
})

describe("the page before, from the tab's entries (#514)", () => {
  const at = (path: string) => `${ORIGIN}${path}`
  const TAB = ["tab"]

  it("is the entry just before when it is another page", () => {
    expect(pageBefore([at("/staff/applicants"), at("/staff/applicants/a")], 1, TAB)).toEqual({ steps: 1, path: "/staff/applicants" })
  })

  it("passes the page's own entries, such as a record's tabs, to the page before them", () => {
    const tab = [at("/staff/applicants?filter=Visited"), at("/staff/applicants/a"), at("/staff/applicants/a?tab=interview"), at("/staff/applicants/a?tab=school-fee")]
    expect(pageBefore(tab, 3, TAB)).toEqual({ steps: 3, path: "/staff/applicants" })
    expect(pageBefore(tab, 2, TAB)).toEqual({ steps: 2, path: "/staff/applicants" })
    // The nearest page before, not the first one of the tab with another path.
    const deeper = [at("/staff"), at("/staff/applicants"), at("/staff/applicants/a"), at("/staff/applicants/a?tab=interview")]
    expect(pageBefore(deeper, 3, TAB)).toEqual({ steps: 2, path: "/staff/applicants" })
  })

  it("stops at the same path with another query, such as a list's year", () => {
    const years = [at("/home"), at("/students"), at("/students?year=2026")]
    expect(pageBefore(years, 2, TAB)).toEqual({ steps: 1, path: "/students" })
    expect(pageBefore([at("/staff/applicants/a?tab=interview&x=1"), at("/staff/applicants/a?tab=fee")], 1, TAB)).toEqual({ steps: 1, path: "/staff/applicants/a" })
  })

  it("with no page keys, is the entry just before", () => {
    expect(pageBefore([at("/staff/applicants/a"), at("/staff/applicants/a?tab=interview")], 1)).toEqual({ steps: 1, path: "/staff/applicants/a" })
  })

  it("knows a page reached by the browser's back button, so two pages never bounce", () => {
    // Record A, its Family, child B; then the browser's back to the Family.
    const tab = [at("/staff/applicants"), at("/staff/applicants/a"), at("/staff/family"), at("/staff/applicants/b")]
    expect(pageBefore(tab, 2, TAB)).toEqual({ steps: 1, path: "/staff/applicants/a" })
    expect(pageBefore(tab, 1, TAB)).toEqual({ steps: 1, path: "/staff/applicants" })
  })

  it("is none when nothing before is another page, and unknown when an entry can't be read", () => {
    expect(pageBefore([at("/staff/applicants/a"), at("/staff/applicants/a?tab=interview")], 1, TAB)).toBe("none")
    expect(pageBefore([at("/staff/applicants/a")], 0, TAB)).toBe("none")
    expect(pageBefore(["", at("/staff/applicants/a?tab=interview"), at("/staff/applicants/a")], 2, TAB)).toBe("unknown")
  })
})
