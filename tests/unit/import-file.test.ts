import { describe, expect, test } from "vitest"

import { IMPORT_LIMITS, readImportFile, toCsv, type ImportColumn } from "@/lib/import"

// The reusable import module (#190): reading a CSV file within the limits,
// matching its columns, finding duplicates and writing a CSV back. It knows
// nothing about agents; the student import reuses it.

const COLUMNS: ImportColumn<"code" | "name" | "phone">[] = [
  { key: "code", header: "Code" },
  { key: "name", header: "Full name", aliases: ["name"] },
  { key: "phone", header: "Mobile", aliases: ["phone"] },
]

const encode = (text: string) => new TextEncoder().encode(text)
const read = (text: string | Uint8Array) => readImportFile(typeof text === "string" ? encode(text) : text, COLUMNS)

describe("reading a file", () => {
  test("undoes the formula escape the refused-rows file adds, so a fixed file reads back the same", () => {
    const csv = toCsv([["Code", "Full name", "Mobile"], ["AB-1", "=Asha", "+255712345678"]])
    expect(read(csv)).toEqual({ ok: true, data: { rows: [{ sheetRow: 2, cells: { code: "AB-1", name: "=Asha", phone: "+255712345678" } }] } })
  })
})

describe("the file limits", () => {
  test(`refuses a file over ${IMPORT_LIMITS.maxBytes} bytes (256 KB)`, () => {
    const header = "Code,Full name,Mobile\n"
    const exact = header + "x".repeat(IMPORT_LIMITS.maxBytes - header.length)
    expect(read(exact)).not.toMatchObject({ ok: false, error: { kind: "too-large" } })
    expect(read(exact + "x")).toEqual({ ok: false, error: { kind: "too-large", maxBytes: 262_144 } })
  })

  test("refuses more than 1,000 rows, counting rows that hold anything", () => {
    const rows = (n: number) => "Code,Full name,Mobile\n" + Array.from({ length: n }, (_, i) => `C-${i},Name ${i},07${i}\n`).join("")
    expect(read(rows(1000))).toMatchObject({ ok: true })
    expect(read(rows(1001))).toEqual({ ok: false, error: { kind: "too-many-rows", maxRows: 1000, rows: 1001 } })
    expect(read(rows(1000) + "\n\n,,\n")).toMatchObject({ ok: true })
  })
})

describe("writing a CSV", () => {
  test("escapes a cell a spreadsheet would read as a formula", () => {
    const csv = toCsv([["=1+1", "+255712345678", "-5", "@SUM(A1)", "\tx", "\rx", "safe=1"]])
    expect(csv).toBe(`'=1+1,'+255712345678,'-5,'@SUM(A1),'\tx,"'\rx",safe=1\r\n`)
  })
})
