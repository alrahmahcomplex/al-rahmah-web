// @vitest-environment node
import { zipSync } from "fflate"
import { describe, expect, test, vi } from "vitest"
import writeXlsxFile from "write-excel-file/node"

vi.mock("server-only", () => ({}))

const { countWorksheets, readWorkbookFile } = await import("@/lib/import/excel")
const { importFileMessage } = await import("@/lib/import")
const {
  CURRENT_STUDENT_COLUMNS,
  CURRENT_STUDENT_FILE_LIMITS,
  fileRow,
} = await import("@/lib/current-student-import")

// Reading the file of the import of current students (#581, slice B2): an
// Excel workbook of one sheet or a CSV, within the limits, and the words and
// tables the screen builds from the check. Made-up students only.

const HEADERS = ["Class", "Stream", "First name", "Middle name", "Last name", "Boy or girl", "Day or boarding", "Parent’s name", "Parent’s phone"]

const workbook = async (...sheets: (string | number | null)[][][]) => {
  const buffer =
    sheets.length === 1
      ? await writeXlsxFile(sheets[0]).toBuffer()
      : await writeXlsxFile(sheets.map((data, index) => ({ data, sheet: `Sheet ${index + 1}` }))).toBuffer()
  return new Uint8Array(buffer)
}

const read = (bytes: Uint8Array) => readWorkbookFile(bytes, CURRENT_STUDENT_COLUMNS, CURRENT_STUDENT_FILE_LIMITS)

describe("reading the file", () => {
  test("an Excel file of one sheet: each row with its sheet row, a phone saved as a number read without its 0", async () => {
    const bytes = await workbook([
      HEADERS,
      ["STD 2", "A", "AMINA", "JUMA", "HASSAN", "Girl", null, "JUMA HASSAN", 712345678],
      [null, null, null, null, null, null, null, null, null],
      ["FORM 1", 1, "BARAKA", null, "ALI", "Boy", "Boarding", null, null],
    ])
    const answer = await read(bytes)
    expect(answer.ok && answer.data.rows.map(fileRow)).toEqual([
      { sheetRow: 2, className: "STD 2", stream: "A", firstName: "AMINA", middleName: "JUMA", lastName: "HASSAN", gender: "Girl", dayOrBoarding: null, parentName: "JUMA HASSAN", parentPhone: "712345678" },
      { sheetRow: 4, className: "FORM 1", stream: "1", firstName: "BARAKA", middleName: null, lastName: "ALI", gender: "Boy", dayOrBoarding: "Boarding", parentName: null, parentPhone: null },
    ])
  })

  test("a missing column, several sheets, a file that is not Excel and a file too large are refused with their reason", async () => {
    expect(await read(await workbook([HEADERS.slice(1), ["A"]]))).toEqual({ ok: false, error: { kind: "missing-columns", columns: ["Class"] } })
    expect(await read(await workbook([HEADERS, ["STD 2"]], [HEADERS, ["STD 3"]]))).toEqual({ ok: false, error: { kind: "several-sheets", sheets: 2 } })
    expect(await read(zipSync({ "hello.txt": new TextEncoder().encode("hello") }))).toEqual({ ok: false, error: { kind: "not-excel" } })
    expect(await read(new Uint8Array(CURRENT_STUDENT_FILE_LIMITS.maxBytes + 1))).toEqual({ ok: false, error: { kind: "too-large", maxBytes: CURRENT_STUDENT_FILE_LIMITS.maxBytes } })
    expect(importFileMessage({ kind: "several-sheets", sheets: 2 }).en).toBe("This Excel file has 2 sheets. Keep only the sheet with the students, then upload it again.")
  })

  test("a small file that unpacks to far more than any list of students is refused without being unpacked whole", async () => {
    // 64 MB of one letter packs into a few kilobytes.
    const bomb = zipSync({ "xl/worksheets/sheet1.xml": new Uint8Array(64 * 1024 * 1024).fill(65) }, { level: 9 })
    expect(bomb.byteLength).toBeLessThan(CURRENT_STUDENT_FILE_LIMITS.maxBytes)
    expect(countWorksheets(bomb, CURRENT_STUDENT_FILE_LIMITS)).toBeNull()
    expect(await read(bomb)).toEqual({ ok: false, error: { kind: "not-excel" } })
    // A bomb beside a real sheet, as read-excel-file would find it in the directory, is refused too.
    const beside = zipSync({ "xl/worksheets/sheet1.xml": new TextEncoder().encode("<x/>"), "xl/media/a.bin": new Uint8Array(32 * 1024 * 1024) }, { level: 9 })
    expect(countWorksheets(beside, CURRENT_STUDENT_FILE_LIMITS)).toBeNull()
    // Files another reader would read differently are refused (Gemini, round 2):
    const sheetAndBomb = () => zipSync({ "xl/worksheets/sheet1.xml": new TextEncoder().encode("<x/>"), "xl/media/b.bin": new Uint8Array(32 * 1024 * 1024) }, { level: 9 })
    const endOf = (zip: Uint8Array) => {
      const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
      for (let at = zip.length - 22; at >= 0; at--) if (view.getUint32(at, true) === 0x06054b50) return { view, at }
      throw new Error("no end record")
    }
    // the total count says 1 file while this disk holds 2;
    const miscounted = sheetAndBomb()
    const m = endOf(miscounted)
    m.view.setUint16(m.at + 10, 1, true)
    expect(countWorksheets(miscounted, CURRENT_STUDENT_FILE_LIMITS)).toBeNull()
    // a ZIP64 locator just before the end record;
    const plain = await workbook([HEADERS, ["STD 2", "A", "AMINA", "", "HASSAN", "Girl", "", "", ""]])
    expect(countWorksheets(plain, CURRENT_STUDENT_FILE_LIMITS)).toBe(1)
    const p = endOf(plain)
    const locator = new Uint8Array(20)
    new DataView(locator.buffer).setUint32(0, 0x07064b50, true)
    const zip64 = new Uint8Array([...plain.subarray(0, p.at), ...locator, ...plain.subarray(p.at)])
    expect(countWorksheets(zip64, CURRENT_STUDENT_FILE_LIMITS)).toBeNull()
    // small files whose directory claims 15 MB each, more than the cap together.
    const claims = zipSync(Object.fromEntries([["xl/worksheets/sheet1.xml", new TextEncoder().encode("<x/>")], ...Array.from({ length: 3 }, (_, i) => [`xl/media/c${i}.bin`, new Uint8Array(1)])]))
    const c = endOf(claims)
    let entry = c.view.getUint32(c.at + 16, true)
    for (let i = 0; i < 4; i++) {
      if (i > 0) c.view.setUint32(entry + 24, 15_000_000, true)
      entry += 46 + c.view.getUint16(entry + 28, true) + c.view.getUint16(entry + 30, true) + c.view.getUint16(entry + 32, true)
    }
    expect(countWorksheets(claims, CURRENT_STUDENT_FILE_LIMITS)).toBeNull()
    // Too many files inside is refused the same way.
    const many = zipSync(Object.fromEntries(Array.from({ length: CURRENT_STUDENT_FILE_LIMITS.maxEntries + 1 }, (_, i) => [`f${i}.xml`, new Uint8Array(1)])))
    expect(countWorksheets(many, CURRENT_STUDENT_FILE_LIMITS)).toBeNull()
  })
})
