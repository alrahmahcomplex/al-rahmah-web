import "server-only"

import { inflateRawSync } from "node:zlib"

import readXlsxFile from "read-excel-file/universal"

import type { Result } from "@/lib/services/result"

import { importRecords, readImportFile, type ImportColumn, type ImportFileError, type ImportRecord } from "./file"

// Reading an uploaded Excel workbook (.xlsx) or CSV for an import. An .xlsx
// is a zip. Before any reading, its central directory (the list of files a
// reader such as read-excel-file goes by) is walked and every file in it
// unpacked with a hard cap on what all of them may unpack to, so a small
// file that would unpack to far more than any list of students could (a zip
// bomb) is refused once the cap is reached, never held whole.

export type WorkbookLimits = {
  maxBytes: number
  maxRows: number
  // What the zip may unpack to, all its files together.
  maxUnpackedBytes: number
  maxEntries: number
}

// Every .xlsx starts as a zip does.
const isZip = (bytes: Uint8Array) => bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04

const END_OF_DIRECTORY = 0x06054b50
const DIRECTORY_ENTRY = 0x02014b50
const LOCAL_HEADER = 0x04034b50

// The sheets a workbook holds, counted from its central directory while
// every file is unpacked within the limits; null when it is not a zip that
// unpacks within them (ZIP64, an encrypted or unknown method, a file that
// points outside the zip, too many files or too many bytes).
export function countWorksheets(bytes: Uint8Array, limits: Pick<WorkbookLimits, "maxUnpackedBytes" | "maxEntries">): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (at: number) => view.getUint16(at, true)
  const u32 = (at: number) => view.getUint32(at, true)

  // The end-of-directory record sits in the last 22 bytes, or before a comment of at most 64 KB.
  let end = -1
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--) {
    if (u32(at) === END_OF_DIRECTORY) {
      end = at
      break
    }
  }
  if (end < 0) return null
  const entries = u16(end + 10)
  const directorySize = u32(end + 12)
  const directoryStart = u32(end + 16)
  // ZIP64 marks its fields as all ones; no workbook of a school list needs it.
  if (entries === 0xffff || directorySize === 0xffffffff || directoryStart === 0xffffffff) return null
  if (entries > limits.maxEntries || directoryStart + directorySize > end) return null

  let unpacked = 0
  let sheets = 0
  let at = directoryStart
  for (let n = 0; n < entries; n++) {
    if (at + 46 > end || u32(at) !== DIRECTORY_ENTRY) return null
    const flags = u16(at + 8)
    const method = u16(at + 10)
    const packedSize = u32(at + 20)
    const size = u32(at + 24)
    const nameLength = u16(at + 28)
    const next = at + 46 + nameLength + u16(at + 30) + u16(at + 32)
    const localStart = u32(at + 42)
    if (next > end || flags & 0x1) return null
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength))
    if (/^xl\/worksheets\/[^/]+\.xml$/i.test(name)) sheets += 1

    if (localStart + 30 > bytes.length || u32(localStart) !== LOCAL_HEADER) return null
    const dataStart = localStart + 30 + u16(localStart + 26) + u16(localStart + 28)
    if (dataStart + packedSize > bytes.length) return null
    const data = bytes.subarray(dataStart, dataStart + packedSize)
    const left = limits.maxUnpackedBytes - unpacked
    if (method === 0) {
      if (packedSize > left) return null
      unpacked += packedSize
    } else if (method === 8) {
      // The directory's size is only a claim: the cap is on what really comes out.
      if (size > left) return null
      try {
        unpacked += inflateRawSync(data, { maxOutputLength: Math.max(left, 1) }).length
      } catch {
        return null
      }
      if (unpacked > limits.maxUnpackedBytes) return null
    } else {
      return null
    }
    at = next
  }
  return sheets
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
    if (workbook.length === 0) return { ok: false, error: { kind: "not-excel" } }
    if (workbook.length > 1) return { ok: false, error: { kind: "several-sheets", sheets: workbook.length } }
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
