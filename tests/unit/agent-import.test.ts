import { describe, expect, test } from "vitest"

import {
  AGENT_IMPORT_COLUMNS,
  applyAgentVerdicts,
  confirmationOf,
  refusedAgentRowsCsv,
  screenAgentRows,
  type AgentVerdict,
} from "@/lib/agent-import"
import { readImportFile } from "@/lib/import"

// The agent import's own rules on top of the import module (#190): the
// template's columns, normalising each value, the checks a file can fail on
// its own, and how the database's verdict on each remaining row reads.

const HEADER = "Code,Full name,Mobile,WhatsApp,Email\n"

function screen(body: string) {
  const file = readImportFile(new TextEncoder().encode(HEADER + body), AGENT_IMPORT_COLUMNS)
  if (!file.ok) throw new Error(JSON.stringify(file.error))
  return screenAgentRows(file.data.rows)
}

const reasonOf = (rows: ReturnType<typeof screen>, sheetRow: number) => rows.find((row) => row.sheetRow === sheetRow)?.problem

describe("codes Excel has turned into numbers", () => {
  test("a code that is all digits with a decimal point or an exponent is flagged; any other code goes on to the code check", () => {
    const rows = screen(
      [
        "123.0,Asha Juma Ali,0712000002,,", // 2 flagged
        "0.5,Asha Juma Ali,0712000003,,", // 3 flagged
        "1.2E+05,Asha Juma Ali,0712000004,,", // 4 flagged
        "12e3,Asha Juma Ali,0712000005,,", // 5 flagged
        "AJM.12,Asha Juma Ali,0712000006,,", // 6 bad code
        "A.1.2,Asha Juma Ali,0712000007,,", // 7 bad code
        "1.2.3,Asha Juma Ali,0712000008,,", // 8 bad code
        "12345,Asha Juma Ali,0712000009,,", // 9 bad code
        "AJM-12E3,Asha Juma Ali,0712000010,,", // 10 bad code
      ].join("\n"),
    )
    for (const sheetRow of [2, 3, 4, 5]) {
      expect(reasonOf(rows, sheetRow)).toEqual({ class: "flagged", reason: "Looks like an Excel number" })
    }
    for (const sheetRow of [6, 7, 8, 9, 10]) expect(reasonOf(rows, sheetRow)).toEqual({ class: "refused", reason: "Bad code" })
  })
})

describe("only three names and an ABC-123 code are needed (#463)", () => {
  test("two rows with no mobile are not duplicates of each other", () => {
    const rows = screen(["RAJ-407,Rehema Ali Juma,,,", "RAJ-408,Rashidi Ali Juma,,,"].join("\n"))
    expect(rows.map((row) => row.problem)).toEqual([null, null])
  })
})

describe("what a file can be refused for on its own", () => {
  test("each reason, worded as the ticket gives it", () => {
    const rows = screen(
      [
        "AJM-001,,0712000001,,", // 2 missing name
        "AJM_1,Asha Juma Ali,0712000002,,", // 3 bad code
        ",Asha Juma Ali,0712000003,,", // 4 bad code (none)
        "AJM-004,Asha Juma,,,", // 5 two names
        "AJM-005,Asha Juma Ali,0712,,", // 6 unreadable mobile
        "DUP-001,Asha Juma Ali,0712000007,,", // 7 duplicate code
        "dup-001 ,Baraka Ali Musa,0712000008,,", // 8 duplicate code
        "AJM-009,Asha Juma Ali,0712000009,,", // 9 duplicate mobile
        "AJM-010,Asha Juma Ali,+255 712 000 009,,", // 10 duplicate mobile
        "AJM-011,Asha Juma Ali,7.12E+08,,", // 11 flagged
        "AJM-012,Asha Juma Ali,712000012.0,,", // 12 flagged
        "1.2E+05,Asha Juma Ali,0712000013,,", // 13 flagged
        "AJM-014,Asha Juma Ali,0712000014,0712,", // 14 unreadable WhatsApp
        "AJM-015,Asha Juma Ali,0712000015,,not-an-email", // 15 unreadable email
        "AJM-016,Asha Juma Ali,0712000016,,same@example.test", // 16 duplicate email
        "AJM-017,Asha Juma Ali,0712000017,,SAME@example.test", // 17 duplicate email
        `AJM-018,${"A".repeat(101)},0712000018,,`, // 18 name too long
        "AJM-019,Asha Juma Ali,0712000019,,", // 19 fine
        "DUP-001,Chausiku Ali Musa,0712000020,,", // 20 duplicate code
      ].join("\n"),
    )
    expect(reasonOf(rows, 2)).toEqual({ class: "refused", reason: "Missing name" })
    expect(reasonOf(rows, 3)).toEqual({ class: "refused", reason: "Bad code" })
    expect(reasonOf(rows, 4)).toEqual({ class: "refused", reason: "Bad code" })
    expect(reasonOf(rows, 5)).toEqual({ class: "refused", reason: "Needs three names" })
    expect(reasonOf(rows, 6)).toEqual({ class: "refused", reason: "Unreadable mobile" })
    expect(reasonOf(rows, 7)).toEqual({ class: "refused", reason: "Duplicate code in file (rows 7, 8, 20)" })
    expect(reasonOf(rows, 8)).toEqual({ class: "refused", reason: "Duplicate code in file (rows 7, 8, 20)" })
    expect(reasonOf(rows, 20)).toEqual({ class: "refused", reason: "Duplicate code in file (rows 7, 8, 20)" })
    expect(reasonOf(rows, 9)).toEqual({ class: "refused", reason: "Duplicate mobile in file" })
    expect(reasonOf(rows, 10)).toEqual({ class: "refused", reason: "Duplicate mobile in file" })
    expect(reasonOf(rows, 11)).toEqual({ class: "flagged", reason: "Looks like an Excel number" })
    expect(reasonOf(rows, 12)).toEqual({ class: "flagged", reason: "Looks like an Excel number" })
    expect(reasonOf(rows, 13)).toEqual({ class: "flagged", reason: "Looks like an Excel number" })
    expect(reasonOf(rows, 14)).toEqual({ class: "refused", reason: "Unreadable WhatsApp" })
    expect(reasonOf(rows, 15)).toEqual({ class: "refused", reason: "Unreadable email" })
    expect(reasonOf(rows, 16)).toEqual({ class: "refused", reason: "Duplicate email in file" })
    expect(reasonOf(rows, 17)).toEqual({ class: "refused", reason: "Duplicate email in file" })
    expect(reasonOf(rows, 18)).toEqual({ class: "refused", reason: "Name too long" })
    expect(reasonOf(rows, 19)).toBeNull()
  })
})

const AGENT = { id: "agent-1", fullName: "Asha Juma", code: "AJM-001", phone: "+255712000001", email: null }

function checked(verdicts: Record<number, AgentVerdict>) {
  const rows = screen(
    [
      "AJM-001,Asha Juma Ali,0712000001,,", // 2
      "AJM-002,Baraka Ali Musa,0712000002,,", // 3
      "AJM-003,Chausiku Ali Musa,0712000003,,", // 4
      "AJM-004,Dotto Ali Musa,0712000004,,", // 5
      "AJM-005,Eliya Ali Musa,0712000005,,", // 6
      "AJM-006,Fatma Ali Musa,0712000006,,", // 7
      "AJM-007,Gift Ali Musa,0712000007,,", // 8
      "AJM-008,Halima Ali Musa,0712000008,,", // 9
      "AJM-009,Idd Ali Musa,0712000009,,", // 10
      ",Bad Code Here,0712000010,,", // 11
    ].join("\n"),
  )
  return applyAgentVerdicts(rows, new Map(Object.entries(verdicts).map(([row, verdict]) => [Number(row), verdict])))
}

describe("the refused-rows file", () => {
  test("holds the refused and flagged rows as uploaded, with each reason and sheet row, guarded against formulas", () => {
    const rows = screen(["AJM-001,=HYPERLINK(1) Ali Juma,0712000001,,", "AJM-002,Baraka Ali Musa,7.12E+08,,", "AJM-003,Chausiku Ali Musa,0712000003,,"].join("\n"))
    const all = applyAgentVerdicts(rows, new Map([[2, { verdict: "create" } as const], [4, { verdict: "retired_code" } as const]]))
    expect(refusedAgentRowsCsv(all)).toBe(
      "Code,Full name,Mobile,WhatsApp,Email,Reason,Sheet row\r\n" +
        "AJM-002,Baraka Ali Musa,7.12E+08,,,Looks like an Excel number,3\r\n" +
        "AJM-003,Chausiku Ali Musa,0712000003,,,Code belongs to a retired record (use Recreate),4\r\n",
    )
    const injected = applyAgentVerdicts(rows, new Map([[2, { verdict: "retired_code" } as const], [4, { verdict: "create" } as const]]))
    expect(refusedAgentRowsCsv(injected)).toContain("AJM-001,'=HYPERLINK(1) Ali Juma,0712000001,,,Code belongs to a retired record (use Recreate),2\r\n")
  })
})

describe("confirming and coming back changed", () => {
  const rest = Object.fromEntries([5, 6, 7, 8, 9, 10].map((n) => [n, { verdict: "create" } as const]))
  const rows = checked({ 2: { verdict: "create" }, 3: { verdict: "email_to_add", agent: AGENT }, 4: { verdict: "present", agent: AGENT }, ...rest })
    .filter((row) => row.sheetRow <= 4 || row.sheetRow === 11)

  test("confirm sends the file's row count and each checked row's saved values and verdict, never the uploaded ones", () => {
    expect(confirmationOf({ fileName: "agents.csv", rows })).toEqual({
      fileName: "agents.csv",
      rowCount: 4,
      rows: [
        { sheetRow: 2, normalized: expect.objectContaining({ code: "AJM-001", mobile: "+255712000001" }), verdict: { verdict: "create" } },
        { sheetRow: 3, normalized: expect.objectContaining({ code: "AJM-002" }), verdict: { verdict: "email_to_add", agent: AGENT } },
        { sheetRow: 4, normalized: expect.objectContaining({ code: "AJM-003" }), verdict: { verdict: "present", agent: AGENT } },
      ],
    })
  })
})
