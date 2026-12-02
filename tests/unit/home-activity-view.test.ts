import { describe, expect, it } from "vitest"

import { activityView, listed, shortStaffName, whenSaid, type ActivityContext } from "@/app/staff/_home/activity"
import type { Permission } from "@/lib/permissions"
import type { ActivityRow } from "@/lib/services/home-activity"

// The Admissions Manager and Admissions Staff templates' permissions that the
// log's buttons read (CONTEXT.md, Permissions).
const OFFICER: Permission[] = ["leads.view", "leads.create", "leads.edit", "visits.record", "results.send", "follow_ups.record", "payments.view"]
const MANAGER: Permission[] = [...OFFICER, "discounts.approve", "agents.approve", "academic_years.manage"]
const ACCOUNTANT: Permission[] = ["leads.view", "payments.view", "payments.record", "interview_payments.record"]

const TODAY = "2026-11-15"
const as = (permissions: Permission[], day = TODAY): ActivityContext => ({ today: TODAY, day, permissions })
// 08:05 in Tanzania.
const AT = "2026-11-15T05:05:00Z"
const LEAD = { leadId: "l1", admissionNumber: "ADMSN-12345", studentName: "AMANI DAUDI PETRO", className: "KG 2" as const }
const TIMED = { id: "x1", at: AT, waiting: false }

const request = (extra: Partial<Extract<ActivityRow, { kind: "discount_request" }>> = {}): ActivityRow => ({
  kind: "discount_request",
  ...TIMED,
  id: "r1",
  ...LEAD,
  discount: "staff_child",
  note: "the custodian is on the teaching staff.",
  requestedBy: "Example Staff One",
  state: "pending",
  decided: null,
  siblingName: null,
  reminded: null,
  asked: null,
  ...extra,
})

const payment = (extra: Partial<Extract<ActivityRow, { kind: "fee_paid" }>> = {}): ActivityRow => ({
  kind: "fee_paid",
  ...TIMED,
  id: "p1",
  ...LEAD,
  className: "FORM 1",
  paymentType: "initial_deposit",
  amount: 600000,
  recordedBy: "Example Accountant",
  first: true,
  open: true,
  currentStudent: false,
  beforeAnnouncing: false,
  gender: "Girl",
  seat: "FORM 1 A",
  announced: null,
  ...extra,
})

describe("names and times", () => {
  it("names staff short and in capitals, and lists names with and", () => {
    expect(shortStaffName("Rehema Mussa")).toBe("REHEMA M.")
    expect(shortStaffName("Rehema")).toBe("REHEMA")
    expect(listed(["YUSUF"])).toBe("YUSUF")
    expect(listed(["A", "B", "C"])).toBe("A, B and C")
  })

  it("says when in Tanzania: today at a clock time, or on an earlier day", () => {
    expect(whenSaid(AT, TODAY)).toBe("today at 08:05")
    // 23:30 in Tanzania on 14 November is still the day before.
    expect(whenSaid("2026-11-14T20:30:00Z", TODAY)).toBe("on 14 Nov")
  })

  it("a row of the day shows its clock time; a waiting row its date; a dated row Today, or All day on an earlier day", () => {
    const sent: ActivityRow = { kind: "checked_in", ...TIMED, ...LEAD, registered: false, checkedInBy: "Rehema Mussa" }
    expect(activityView(sent, as(OFFICER)).time).toBe("08:05")
    // 00:10 in Tanzania on 15 November, though still the 14th in UTC.
    expect(activityView({ ...sent, at: "2026-11-14T21:10:00Z" }, as(OFFICER)).time).toBe("00:10")
    const callBack: ActivityRow = {
      kind: "call_back",
      ...TIMED,
      at: "2026-11-05T21:00:00Z",
      ...LEAD,
      dueOn: "2026-11-06",
      note: null,
      custodianName: "DAUDI PETRO AMANI",
      relationship: "Father",
      relationshipDescription: null,
      called: null,
    }
    expect(activityView({ ...callBack, waiting: true }, as(OFFICER))).toMatchObject({ time: "6 Nov", waiting: true })
    expect(activityView({ ...callBack, dueOn: TODAY }, as(OFFICER)).time).toBe("Today")
    expect(activityView(callBack, as(OFFICER, "2026-11-06")).time).toBe("All day")
    // A call back someone made stays on its day, with no Call button.
    expect(activityView({ ...callBack, called: { by: "Rehema Mussa", at: "2026-11-06T07:00:00Z" } }, as(OFFICER))).toMatchObject({
      details: "Due 6 November.",
      action: null,
      done: "Called by REHEMA M. on 6 Nov",
    })
  })
})

describe("a link shows only with the permission its step needs", () => {
  // Everyone here may view applicants; only the named permission differs.
  const VIEWER: Permission[] = ["leads.view", "payments.view"]
  const cases: { name: string; row: ActivityRow; needs: Permission }[] = [
    {
      name: "Call the family",
      row: { kind: "new_application", ...TIMED, ...LEAD, referralCode: null, status: "Applied", closure: null, called: null },
      needs: "follow_ups.record",
    },
    {
      name: "Review",
      row: { kind: "re_application", ...TIMED, ...LEAD, askedClass: "FORM 1", differingFields: ["class_name"], reviewed: null },
      needs: "leads.edit",
    },
    {
      name: "Call",
      row: {
        kind: "call_back",
        ...TIMED,
        ...LEAD,
        dueOn: TODAY,
        note: null,
        custodianName: "DAUDI PETRO AMANI",
        relationship: "Father",
        relationshipDescription: null,
        called: null,
      },
      needs: "follow_ups.record",
    },
    { name: "Check in", row: { kind: "expected", ...TIMED, sentOn: "2026-11-09", children: [LEAD] }, needs: "visits.record" },
    {
      name: "Release the result",
      row: { kind: "result_ready", ...TIMED, ...LEAD, interviewDate: TODAY, result: "Passed", score: 78, changedSinceSent: false },
      needs: "results.send",
    },
    { name: "Approve or refuse", row: request(), needs: "discounts.approve" },
  ]

  for (const { name, row, needs } of cases) {
    it(`${name}: with ${needs}, and not without it`, () => {
      expect(activityView(row, as([...VIEWER, needs])).action).toMatchObject({ type: "link", label: name })
      expect(activityView(row, as(VIEWER)).action).toBeNull()
    })
  }
})

describe("what each row says", () => {
  it("expected at the desk: all day, every waiting child, Check in opening check-in for those who may check in (#309)", () => {
    const row: ActivityRow = {
      kind: "expected",
      ...TIMED,
      sentOn: "2026-11-09",
      children: [LEAD, { ...LEAD, leadId: "l2", studentName: "MARIAM ALI", className: "STD 1" }],
    }
    expect(activityView(row, as(OFFICER))).toMatchObject({
      time: "All day",
      task: "Expected at the desk",
      who: "AMANI DAUDI PETRO and MARIAM ALI",
      about: "KG 2 and STD 1",
      details: "Sent the Admission form on 9 November. Check them in when they arrive.",
      action: { type: "link", label: "Check in", href: "/staff/check-in/l1" },
      recordedBy: "Admission form",
    })
    expect(activityView(row, as(ACCOUNTANT)).action).toBeNull()
  })

  it("new application: a Call button until someone calls, then who called", () => {
    const row: ActivityRow = { kind: "new_application", ...TIMED, ...LEAD, referralCode: null, status: "Applied", closure: null, called: null }
    expect(activityView(row, as(OFFICER))).toMatchObject({
      details: "Sent from the Admission form, no Discount code. Invite the family to the school.",
      action: { label: "Call the family", href: "/staff/applicants/l1?tab=follow-ups#lead-follow-ups" },
      done: null,
    })
    expect(activityView({ ...row, called: { by: "Rehema Mussa", at: "2026-11-16T07:00:00Z" } }, as(OFFICER))).toMatchObject({
      action: null,
      done: "Called by REHEMA M. on 16 Nov",
    })
    expect(activityView({ ...row, closure: "Archived" }, as(OFFICER)).action).toBeNull()
  })

  it("the desk, calls and seat calls say who did them", () => {
    const checked: ActivityRow = { kind: "checked_in", ...TIMED, ...LEAD, registered: false, checkedInBy: "Rehema Mussa" }
    expect(activityView(checked, as(OFFICER))).toMatchObject({ task: "Checked in at the desk", details: "Checked in by REHEMA M.", action: null })
    expect(activityView({ ...checked, checkedInBy: "Rehema" }, as(OFFICER)).details).toBe("Checked in by REHEMA.")
    expect(activityView({ ...checked, registered: true }, as(OFFICER)).details).toBe("Registered at the desk by REHEMA M.")

    const call: ActivityRow = {
      kind: "follow_up_logged",
      ...TIMED,
      ...LEAD,
      relationship: "Mother",
      relationshipDescription: null,
      method: "Phone call",
      comment: "Comes on Monday",
      contactedBy: "Rehema Mussa",
    }
    expect(activityView(call, as(OFFICER))).toMatchObject({ task: "Follow-up logged", details: "REHEMA M. called the mother. Comes on Monday." })

    const seat: ActivityRow = {
      kind: "seat_call",
      ...TIMED,
      ...LEAD,
      call: "orange",
      outcome: "pays_by_date",
      promisedOn: "2026-11-20",
      note: null,
      calledBy: "Rehema Mussa",
    }
    expect(activityView(seat, as(OFFICER))).toMatchObject({
      icon: "seats",
      task: "Follow-up logged",
      details: "Orange seat call: REHEMA M. called. Pays by 20 Nov.",
    })
    expect(activityView({ ...seat, call: "lost", outcome: "refund" }, as(OFFICER)).details).toBe("Lost seat call: REHEMA M. called. Wants the money back.")
  })

  it("a ready result asks for the release; a sent one says how it went", () => {
    const ready: ActivityRow = { kind: "result_ready", ...TIMED, ...LEAD, interviewDate: TODAY, result: "Passed", score: 78, changedSinceSent: false }
    expect(activityView(ready, as(OFFICER))).toMatchObject({
      details: "Passed with 78%. The family hasn’t been told yet.",
      action: { label: "Release the result", href: "/staff/applicants/l1?tab=interview#result-release" },
    })
    expect(activityView({ ...ready, score: 82.5, changedSinceSent: true }, as(OFFICER)).details).toBe(
      "Passed with 82.5%. The family has the earlier result. Send the corrected one.",
    )
    const sent: ActivityRow = {
      kind: "result_sent",
      ...TIMED,
      ...LEAD,
      relationship: "Father",
      relationshipDescription: null,
      result: "Passed",
      score: 78,
      channel: "sms",
      sentBy: "Rehema Mussa",
    }
    expect(activityView(sent, as(OFFICER))).toMatchObject({ details: "Passed with 78%. Sent by SMS to the father.", action: null, recordedBy: "Rehema Mussa" })
  })

  it("a re-application names a changed class, opens the review, and then says who reviewed it", () => {
    const row: ActivityRow = { kind: "re_application", ...TIMED, ...LEAD, className: "STD 7", askedClass: "FORM 1", differingFields: ["class_name"], reviewed: null }
    expect(activityView(row, as(OFFICER))).toMatchObject({
      details: "Sent the form again and asks for FORM 1 instead of STD 7.",
      action: { label: "Review", href: "/staff/re-applications/x1" },
    })
    expect(activityView({ ...row, reviewed: { by: "Rehema Mussa", at: AT } }, as(OFFICER))).toMatchObject({ action: null, done: "Reviewed by REHEMA M. on 15 Nov" })
  })

  it("a decided request, a refund and an instalment due", () => {
    const decided: ActivityRow = {
      kind: "discount_decided",
      ...TIMED,
      ...LEAD,
      discount: "qualified_orphan",
      state: "refused",
      decidedBy: "Example Manager",
      refusalReason: "No letter came.",
    }
    expect(activityView(decided, as(OFFICER))).toMatchObject({ task: "Discount refused", details: "Qualified orphan 100%, refused by EXAMPLE M.: No letter came." })
    expect(activityView({ ...decided, state: "granted" }, as(OFFICER))).toMatchObject({
      task: "Discount approved",
      details: "Qualified orphan 100%, approved by EXAMPLE M.",
    })

    const refund: ActivityRow = { kind: "refund", ...TIMED, ...LEAD, amount: 300000, note: "Family moved", recordedBy: "Example Accountant" }
    expect(activityView(refund, as(ACCOUNTANT))).toMatchObject({ task: "Refund recorded", details: "TZS 300,000 refunded. Family moved." })

    const due: ActivityRow = { kind: "instalment_due", ...TIMED, enrollmentYear: 2027, instalment: "second", students: 40, owing: 12 }
    expect(activityView(due, as(ACCOUNTANT))).toMatchObject({
      time: "All day",
      task: "Second instalment due",
      who: "12 students",
      about: "still owe it",
      details: "Due on the 2027 Fee schedule. 12 of 40 students haven’t paid it in full.",
      action: null,
    })
    expect(activityView({ ...due, students: 1, owing: 1 }, as(ACCOUNTANT))).toMatchObject({
      who: "1 student",
      about: "still owes it",
      details: "Due on the 2027 Fee schedule. 1 of 1 student hasn’t paid it in full.",
    })
  })
})

describe("discount requests (#431, #432)", () => {
  it("the Manager approves or refuses every kind, and reads who reminded them and when the parents were asked", () => {
    expect(activityView(request(), as(MANAGER))).toMatchObject({
      task: "Staff child discount request",
      details: "Staff child 25%: the custodian is on the teaching staff.",
      action: { type: "link", label: "Approve or refuse", href: "/staff/discounts" },
      more: null,
      note: { tone: "wait", text: "You can approve or refuse this request." },
    })
    const reminded = activityView(request({ reminded: { by: "Rehema Mussa", at: AT } }), as(MANAGER))
    expect(reminded.details).toBe("Staff child 25%: the custodian is on the teaching staff. REHEMA M. reminded you today at 08:05.")

    const sibling = activityView(
      request({ discount: "sibling", note: "fathers’ names don’t match", siblingName: "ALI DAUDI PETRO", asked: { by: "Rehema Mussa", at: "2026-11-13T07:00:00Z" } }),
      as(MANAGER),
    )
    expect(sibling).toMatchObject({
      task: "Sibling discount request",
      details: "Sibling 10%: fathers’ names don’t match. Sibling of ALI DAUDI PETRO. Parents asked for proof on 13 Nov.",
      action: { type: "link", label: "Approve or refuse" },
      more: { type: "proof", label: "Ask again", requestId: "r1" },
    })
  })

  it("an Officer reminds the Manager about a Staff child or Qualified orphan request once a day", () => {
    expect(activityView(request(), as(OFFICER))).toMatchObject({
      action: { type: "remind", label: "Remind the manager", requestId: "r1" },
      done: null,
      note: { text: "Only the Admissions Manager can approve this." },
    })
    expect(activityView(request({ discount: "qualified_orphan" }), as(OFFICER)).action).toMatchObject({ type: "remind" })
    expect(activityView(request({ reminded: { by: "Rehema Mussa", at: AT } }), as(OFFICER))).toMatchObject({ action: null, done: "Reminded today" })
    // A reminder from yesterday: remind again today.
    expect(activityView(request({ reminded: { by: "Rehema Mussa", at: "2026-11-14T07:00:00Z" } }), as(OFFICER)).action).toMatchObject({ type: "remind" })
    // Without leads.edit, nothing to press.
    expect(activityView(request(), as(ACCOUNTANT)).action).toBeNull()
  })

  it("an Officer asks the parents for proof of a Sibling request, then can ask again", () => {
    const sibling = request({ discount: "sibling", note: "brother in STD 5" })
    expect(activityView(sibling, as(OFFICER))).toMatchObject({
      action: { type: "proof", label: "Ask the parents for proof", requestId: "r1" },
      note: { text: "Only the Admissions Manager can approve this. Ask the family to bring proof that the children are siblings." },
    })
    expect(activityView(request({ discount: "sibling", asked: { by: "Rehema Mussa", at: AT } }), as(OFFICER))).toMatchObject({
      action: null,
      done: "Parents asked today",
      more: { type: "proof", label: "Ask again" },
    })
    expect(activityView(sibling, as(ACCOUNTANT)).action).toBeNull()
  })

  it("a decided or withdrawn request says so, with no step", () => {
    const decided = { by: "Example Manager", at: "2026-11-16T07:00:00Z" }
    expect(activityView(request({ state: "granted", decided }), as(OFFICER))).toMatchObject({ action: null, done: "Approved by EXAMPLE M. on 16 Nov", note: null })
    expect(activityView(request({ state: "refused", decided }), as(MANAGER))).toMatchObject({ action: null, done: "Refused by EXAMPLE M. on 16 Nov" })
    expect(activityView(request({ state: "withdrawn" }), as(MANAGER))).toMatchObject({ action: null, done: "Withdrawn" })
  })
})

describe("a paid school fee (#433)", () => {
  it("a first payment says where the child sits, and offers the announcement with the message, never the amount", () => {
    const view = activityView(payment(), as(OFFICER))
    expect(view).toMatchObject({
      task: "School fee paid",
      details: "TZS 600,000, initial deposit. Her first payment this year. She took a seat in FORM 1 A.",
      action: { type: "announce", label: "Announce in group", paymentId: "p1", templateId: "fee_announcement_v1" },
      note: { tone: "info" },
    })
    const action = view.action as Extract<typeof view.action, { type: "announce" }>
    expect(action.message).toContain("*AMANI DAUDI PETRO* (*FORM 1*)")
    expect(action.message).not.toMatch(/600|TZS/)
    expect(action.whatsappHref).toMatch(/^https:\/\/wa\.me\/\?text=/)
    expect(activityView(payment({ gender: "Boy", seat: null }), as(OFFICER)).details).toBe("TZS 600,000, initial deposit. His first payment this year.")
  })

  it("only staff with leads.edit and payments.view announce; a later payment, a closed application, a returning student or an announced child has no button", () => {
    expect(activityView(payment(), as(ACCOUNTANT)).action).toBeNull()
    expect(activityView(payment(), as(["leads.view", "leads.edit"])).action).toBeNull()
    expect(activityView(payment({ first: false }), as(OFFICER))).toMatchObject({ action: null, details: "TZS 600,000, initial deposit." })
    expect(activityView(payment({ open: false }), as(OFFICER)).action).toBeNull()
    expect(activityView(payment({ currentStudent: true }), as(OFFICER)).action).toBeNull()
    expect(activityView(payment({ beforeAnnouncing: true }), as(OFFICER)).action).toBeNull()
    expect(activityView(payment({ announced: { by: "Rehema Mussa", at: AT } }), as(OFFICER))).toMatchObject({ action: null, done: "Announced by REHEMA M." })
  })
})
