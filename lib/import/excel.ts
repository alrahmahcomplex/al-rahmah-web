import "server-only"

import { Unzip, UnzipInflate } from "fflate"
import readXlsxFile from "read-excel-file/universal"

import type { Result } from "@/lib/services/result"

import { importRecords, readImportFile, type ImportColumn, type ImportFileError, type ImportRecord } from "./file"

// Reading an uploaded Excel workbook (.xlsx) or CSV for an import. An .xlsx
// is a zip: before any reading, it is opened once in pieces to count what it
// really holds, so a small file that unpacks to far more than any list of
// students could (a zip bomb) is refused without ever being held whole.

export type WorkbookLimits = {
  maxBytes: number
  maxRows: number
  // What the zip may unpack to, all its files together.
  maxUnpackedBytes: number
  maxEntries: number
}

// Every .xlsx starts as a zip does.
const isZip = (bytes: Uint8Array) => bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04

// The sheets a workbook holds, counted while it is unpacked in pieces; null
// when it is not a zip that unpacks within the limits.
export function countWorksheets(bytes: Uint8Array, limits: Pick<WorkbookLimits, "maxUnpackedBytes" | "maxEntries">): number | null {
  let unpacked = 0
  let entries = 0
  let sheets = 0
  let refused = false
  const unzip = new Unzip((file) => {
    entries += 1
    if (refused || entries > limits.maxEntries) {
      refused = true
      return
    }
    if (/^xl\/worksheets\/[^/]+\.xml$/i.test(file.name)) sheets += 1
    file.ondata = (error, chunk) => {
      if (refused) return
      if (error) {
        refused = true
        return
      }
      unpacked += chunk.length
      if (unpacked > limits.maxUnpackedBytes) {
        refused = true
        file.terminate()
      }
    }
    file.start()
  })
  unzip.register(UnzipInflate)
  try {
    unzip.push(bytes, true)
  } catch {
    return null
  }
  return refused ? null : sheets
}

// A cell as the import reads it: text as typed, a number without Excel's
// formatting (0712 345 678 saved as a number reads 712345678, which the
// database still takes as a phone), a date as yyyy-mm-dd.
function cellText(value: unknown): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "string") return value
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : ""
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE"
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10)
  return String(value)
}

export async function readWorkbookFile<K extends string>(
  bytes: Uint8Array,
  columns: readonly ImportColumn<K>[],
  limits: WorkbookLimits,
): Promise<Result<{ rows: ImportRecord<K>[] }, ImportFileError>> {
  if (bytes.byteLength > limits.maxBytes) return { ok: false, error: { kind: "too-large", maxBytes: limits.maxBytes } }
  if (!isZip(bytes)) return readImportFile(bytes, columns, limits)

  const sheets = countWorksheets(bytes, limits)
  if (sheets === null || sheets === 0) return { ok: false, error: { kind: "not-excel" } }
  if (sheets > 1) return { ok: false, error: { kind: "several-sheets", sheets } }

  let data: unknown[][]
  try {
    const workbook = await readXlsxFile(bytes)
    if (workbook.length !== 1) return { ok: false, error: { kind: "several-sheets", sheets: workbook.length } }
    data = workbook[0].data
  } catch {
    return { ok: false, error: { kind: "not-excel" } }
  }
  return importRecords(
    data.map((row) => row.map(cellText)),
    columns,
    limits,
  )
}
