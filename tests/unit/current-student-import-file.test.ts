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
  moveRows,
  numbersSheet,
  refusalReason,
  refusedNote,
  refusedSheet,
  TEMPLATE_HEADERS,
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

  test("the three outlined columns may be left out, and a straight apostrophe names the same column", async () => {
    const left = await read(await workbook([HEADERS.slice(0, 6), ["STD 2", "A", "AMINA", "", "HASSAN", "Girl"]]))
    expect(left.ok && left.data.rows[0].cells).toMatchObject({ dayOrBoarding: "", parentName: "", parentPhone: "" })
    const straight = await read(await workbook([[...HEADERS.slice(0, 7), "Parent's name", "Parent's phone"], ["STD 2", "A", "AMINA", "", "HASSAN", "Girl", "", "JUMA", "0712345678"]]))
    expect(straight.ok && straight.data.rows[0].cells).toMatchObject({ parentName: "JUMA", parentPhone: "0712345678" })
  })

  test("a missing column, several sheets, a file that is not Excel and a file too large are refused with their reason", async () => {
    expect(await read(await workbook([HEADERS.slice(1), ["A"]]))).toEqual({ ok: false, error: { kind: "missing-columns", columns: ["Class"] } })
    expect(await read(await workbook([HEADERS, ["STD 2"]], [HEADERS, ["STD 3"]]))).toEqual({ ok: false, error: { kind: "several-sheets", sheets: 2 } })
    expect(await read(zipSync({ "hello.txt": new TextEncoder().encode("hello") }))).toEqual({ ok: false, error: { kind: "not-excel" } })
    expect(await read(new Uint8Array(CURRENT_STUDENT_FILE_LIMITS.maxBytes + 1))).toEqual({ ok: false, error: { kind: "too-large", maxBytes: CURRENT_STUDENT_FILE_LIMITS.maxBytes } })
    expect(importFileMessage({ kind: "several-sheets", sheets: 2 }).en).toBe("This Excel file has 2 sheets. Keep only the sheet with the students, then upload it again.")
  })

  test("a workbook written as Excel writes it, sizes after each file (bit 3) and none in its local headers, is read", async () => {
    const bytes = await workbook([HEADERS, ["STD 2", "A", "AMINA", "", "HASSAN", "Girl", "", "", ""]])
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    // Every local header: flag bit 3, and CRC and sizes zeroed, as Excel leaves them for the data descriptor.
    let headers = 0
    for (let at = 0; at + 30 <= bytes.length; at++) {
      if (view.getUint32(at, true) !== 0x04034b50) continue
      view.setUint16(at + 6, view.getUint16(at + 6, true) | 0x8, true)
      view.setUint32(at + 14, 0, true)
      view.setUint32(at + 18, 0, true)
      view.setUint32(at + 22, 0, true)
      headers += 1
      at += 29
    }
    expect(headers).toBeGreaterThan(3)
    const answer = await read(bytes)
    expect(answer.ok && answer.data.rows.map(fileRow)[0]).toMatchObject({ className: "STD 2", firstName: "AMINA", gender: "Girl" })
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

  test("a CSV is read as the other imports read one", async () => {
    const csv = new TextEncoder().encode(`${HEADERS.join(",")}\nSTD 2,A,AMINA,,HASSAN,Girl,,,\n`)
    const answer = await read(csv)
    expect(answer.ok && answer.data.rows.map(fileRow)[0]).toMatchObject({ sheetRow: 2, className: "STD 2", middleName: null, parentPhone: null })
  })
})

describe("what the screen builds from the check", () => {
  const row = fileRow({ sheetRow: 5, cells: { className: "STD 2", stream: "A", firstName: "AMINA", middleName: "", lastName: "HASSAN", gender: "", dayOrBoarding: "", parentName: "JUMA", parentPhone: "07" } })

  test("a refused row says which column and whether it is empty, as the prototype words it", () => {
    expect(refusalReason("gender", row)).toBe("“Boy or girl” is empty")
    expect(refusalReason("parent_phone", row)).toBe("“Parent’s phone” is not right")
    expect(refusalReason("duplicate", row)).toBe("The same student is on another row")
    expect(refusedNote([{ reason: "“Boy or girl” is empty" }, { reason: "“Boy or girl” is empty" }, { reason: "“Parent’s phone” is not right" }])).toBe(
      "3 rows cannot be imported: “Boy or girl” is empty; “Parent’s phone” is not right. Download them, correct them and upload that file.",
    )
    expect(refusedSheet([{ row, reason: "“Boy or girl” is empty" }])).toEqual([
      [...TEMPLATE_HEADERS, "Reason", "Sheet row"],
      ["STD 2", "A", "AMINA", "", "HASSAN", "", "", "JUMA", "07", "“Boy or girl” is empty", "5"],
    ])
  })

  test("the table: each class in the file, the class it moves up to, desks only where the class has streams, FORM 4 leaving last", () => {
    expect(
      moveRows(
        [
          { className: "FORM 1", students: 41, hasStreams: true, seated: 38, waiting: 3 },
          { className: "STD 1", students: 30, hasStreams: false, seated: 0, waiting: 0 },
        ],
        39,
      ),
    ).toEqual([
      { from: "KG 2", to: "STD 1", students: 30, seated: null, waiting: null },
      { from: "STD 7", to: "FORM 1", students: 41, seated: 38, waiting: 3 },
      { from: "FORM 4", to: null, students: 39, seated: null, waiting: null },
    ])
  })

  test("the numbers list: by the class in the file, then name, withdrawn students left out", () => {
    const one = { leadId: "1", fromClass: "STD 7" as const, fromLabel: "B", className: "FORM 1" as const, streamLabel: "B", seated: true, studentName: "ZUHURA ALI", admissionNumber: "ADMSN-00002", status: "Interviewed" as const, withdrawn: false }
    expect(
      numbersSheet([
        one,
        { ...one, leadId: "2", fromClass: "STD 2", fromLabel: null, className: "STD 3", streamLabel: null, studentName: "BARAKA ALI", admissionNumber: "ADMSN-00001" },
        { ...one, leadId: "3", studentName: "AMINA ALI", withdrawn: true },
      ]),
    ).toEqual([
      ["Class in the file", "Student", "Admission Number", "Class", "Stream"],
      ["STD 2", "BARAKA ALI", "ADMSN-00001", "STD 3", ""],
      ["STD 7 B", "ZUHURA ALI", "ADMSN-00002", "FORM 1", "B"],
    ])
  })
})
