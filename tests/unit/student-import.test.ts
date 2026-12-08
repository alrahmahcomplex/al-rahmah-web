import { describe, expect, it } from "vitest"

import { readImportFile } from "@/lib/import"
import {
  STUDENT_IMPORT_COLUMNS,
  applyStudentVerdicts,
  confirmationOf,
  rowToDb,
  screenStudentRows,
  withChanges,
  type StudentVerdict,
} from "@/lib/student-import"

// The student import's file rules: reading workbook values as the database
// stores them, and the checks a file fails on its own. Invented data only.

const TODAY = "2026-11-09"
const HEADER = "Student name,Class,Enrollment year,Day or boarding,Parent/guardian name,Relationship,Parent phone,WhatsApp,Visit date,Discount code,Status"

function read(lines: string[]) {
  const file = readImportFile(new TextEncoder().encode([HEADER, ...lines].join("\r\n")), STUDENT_IMPORT_COLUMNS)
  if (!file.ok) throw new Error(JSON.stringify(file.error))
  return screenStudentRows(file.data.rows, TODAY)
}

describe("the file's own checks", () => {
  it("normalises a good row as the database stores it", () => {
    const [row] = read(["  Asha   Mfano ,PRE-FORM ONE,2027,boarding,Mama  Mfano,Aunt,0712 000 001,0712000001,05/09/2026,bjn-402,Contracted"])
    expect(row.problem).toBeNull()
    expect(rowToDb(row)).toEqual({
      sheet_row: 2,
      student_name: "Asha Mfano",
      class_name: "FORM 1",
      pre_form_one: true,
      enrollment_year: 2027,
      day_or_boarding: "Boarding",
      guardian_name: "Mama Mfano",
      relationship: "Other",
      relationship_description: "Aunt",
      phone: "+255712000001",
      whatsapp: null,
      visit_date: "2026-09-05",
      referral_code: "BJN-402",
      status: "Enrolled",
    })
  })

  it("refuses each kind of bad value with its reason, and flags Excel numbers", () => {
    const rows = read([
      ",STD 1,2027,,Mama,,0712000001,,01/11/2026,,",
      "Kid,GRADE 9,2027,,Mama,,0712000001,,01/11/2026,,",
      "Kid,STD 1,2020,,Mama,,0712000001,,01/11/2026,,",
      "Kid,STD 1,2027,weekly,Mama,,0712000001,,01/11/2026,,",
      "Kid,STD 1,2027,,Mama,,0712000001,,,,",
      "Kid,STD 1,2027,,Mama,,,,01/11/2026,,",
      "Kid,STD 1,2027,,Mama,,0712,,01/11/2026,,",
      "Kid,STD 1,2027,,Mama,,0712000001,abc,01/11/2026,,",
      "Kid,STD 1,2027,,Mama,,0712000001,,31/02/2026,,",
      "Kid,STD 1,2027,,Mama,,0712000001,,01/01/2027,,",
      "Kid,STD 1,2027,,Mama,,0712000001,,01/11/2026,bad€code,",
      "Kid,STD 1,2027,,Mama,,0712000001,,01/11/2026,,Paid",
      "Kid,STD 1,2027,,Mama,,712000012.0,,01/11/2026,,",
    ])
    expect(rows.map((row) => row.problem)).toEqual([
      { class: "refused", reason: "Missing student name" },
      { class: "refused", reason: "Unknown class" },
      { class: "refused", reason: "Enrollment year must be 2025 to 2028" },
      { class: "refused", reason: "Day or boarding not recognised" },
      { class: "refused", reason: "Missing visit date" },
      { class: "refused", reason: "Parent phone missing" },
      { class: "refused", reason: "Unreadable parent phone" },
      { class: "refused", reason: "Unreadable WhatsApp" },
      { class: "refused", reason: "Unreadable visit date" },
      { class: "refused", reason: "Visit date in the future" },
      { class: "refused", reason: "Unreadable discount code" },
      { class: "refused", reason: "Unknown status" },
      { class: "flagged", reason: "Looks like an Excel number" },
    ])
  })

  it("refuses a student named twice when the rows share any parent number, phone or WhatsApp", () => {
    const rows = read([
      // The same child with the two numbers swapped.
      "Asha Mfano,STD 1,2027,,Mama,,0712000001,0712000002,01/11/2026,,",
      "Asha Mfano,STD 1,2027,,Mama,,0712000002,0712000001,01/11/2026,,",
      // One row's WhatsApp is the other's phone.
      "Juma Mfano,STD 2,2027,,Baba,,0712000003,0712000004,01/11/2026,,",
      "Juma Mfano,STD 2,2027,,Baba,,0712000004,,01/11/2026,,",
      // A sibling on the same numbers is another child.
      "Baraka Mfano,STD 3,2027,,Mama,,0712000002,0712000001,01/11/2026,,",
      // The same name with no number in common is another family's child.
      "Asha Mfano,STD 1,2027,,Mama Mwingine,,0712000009,,01/11/2026,,",
    ])
    expect(rows.map((row) => row.problem?.reason ?? null)).toEqual([
      "Same student twice in the file (rows 2, 3)",
      "Same student twice in the file (rows 2, 3)",
      "Same student twice in the file (rows 4, 5)",
      "Same student twice in the file (rows 4, 5)",
      null,
      null,
    ])
  })

  // #284: rows sharing a parent phone share one contact, the first row's, so
  // each row's application is stored under its phone and the WhatsApp numbers
  // of the rows sharing that phone.
  it("refuses a student named twice under two numbers a sibling row links", () => {
    const rows = read([
      "Baraka Mfano,STD 3,2027,,Mama,,0712000001,0712000002,01/11/2026,,",
      "Asha Mfano,STD 1,2027,,Mama,,0712000001,,01/11/2026,,",
      "Asha Mfano,STD 1,2027,,Mama,,0712000002,,01/11/2026,,",
    ])
    expect(rows.map((row) => row.problem?.reason ?? null)).toEqual([
      null,
      "Same student twice in the file (rows 3, 4)",
      "Same student twice in the file (rows 3, 4)",
    ])
  })

  it("accepts a visit dated today, and refuses one dated tomorrow", () => {
    const rows = read(["Kid,STD 1,2027,,Mama,,0712000001,,09/11/2026,,", "Kid Two,STD 1,2027,,Mama,,0712000002,,10/11/2026,,"])
    expect(rows.map((row) => row.problem)).toEqual([null, { class: "refused", reason: "Visit date in the future" }])
  })
})

describe("the database's verdicts", () => {
  const rows = read([
    "Asha Mfano,STD 1,2027,,Mama,,0712000001,,01/11/2026,,Interviewed",
    "Baraka Mfano,STD 2,2027,,Mama,,0712000001,,01/11/2026,XYZ1,",
    "Chausiku Mfano,STD 3,2027,,Mama,,0712000002,,01/11/2026,,",
    "Dotto Mfano,STD 3,2027,,Mama,,0712000003,,01/11/2026,,",
    "Bad Mfano,GRADE 9,2027,,Mama,,0712000004,,01/11/2026,,",
  ])
  const verdicts = new Map<number, StudentVerdict>([
    [2, { verdict: "create", familyRow: null, family: null, unknownCode: false }],
    [3, { verdict: "create", familyRow: 2, family: null, unknownCode: true }],
    [4, { verdict: "joins_family", familyRow: null, family: { contactId: "c1", fullName: "Juma Mfano" }, unknownCode: false }],
    [5, { verdict: "present", lead: { id: "l1", admissionNumber: "ADMSN-90001", status: "Visited" } }],
  ])
  const classified = applyStudentVerdicts(rows, verdicts)

  it("sends only the rows the database checked, and reads changed verdicts back", () => {
    const confirmation = confirmationOf({ fileName: "mfano.csv", rows: classified })
    expect(confirmation.rowCount).toBe(5)
    expect(confirmation.rows.map((row) => row.sheetRow)).toEqual([2, 3, 4, 5])
    const changed = withChanges(classified, [{ sheetRow: 2, verdict: { verdict: "present", lead: { id: "l2", admissionNumber: "ADMSN-90002", status: "Applied" } } }])
    expect(changed.map((row) => [row.class, row.changed])).toEqual([
      ["present", true],
      ["create", false],
      ["joins-family", false],
      ["present", false],
      ["refused", false],
    ])
  })
})
