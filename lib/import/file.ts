import type { Result } from "@/lib/services/result"

import { parseCsv, unescapeCell } from "./csv"

// Reading an uploaded import file: the limits, the header and the rows.

export const IMPORT_LIMITS = { maxBytes: 256 * 1024, maxRows: 1000 } as const

// One column the import reads. The header is what the template writes;
// aliases are other headers taken for the same column. An optional column
// may be left out of the file, and then reads as empty on every row.
export type ImportColumn<K extends string> = { key: K; header: string; aliases?: readonly string[]; optional?: boolean }

// A data row: its row number in the sheet (the header is row 1) and its
// cells by column, exactly as the file holds them.
export type ImportRecord<K extends string> = { sheetRow: number; cells: Record<K, string> }

export type ImportFileError =
  | { kind: "too-large"; maxBytes: number }
  | { kind: "too-many-rows"; maxRows: number; rows: number }
  | { kind: "not-utf8" }
  // No header, or a header and no rows.
  | { kind: "empty" }
  | { kind: "missing-columns"; columns: readonly string[] }
  // A quote left open.
  | { kind: "unreadable" }
  // An Excel workbook with more than one sheet: which one is meant is not ours to guess.
  | { kind: "several-sheets"; sheets: number }
  // Not an Excel workbook, or one that opens to far more than its size.
  | { kind: "not-excel" }

// Curly apostrophes, as Excel types them, read as straight ones.
const headerKey = (header: string) =>
  header
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[\s_]+/g, " ")

export function readImportFile<K extends string>(
  bytes: Uint8Array,
  columns: readonly ImportColumn<K>[],
  limits: { maxBytes: number; maxRows: number } = IMPORT_LIMITS,
): Result<{ rows: ImportRecord<K>[] }, ImportFileError> {
  if (bytes.byteLength > limits.maxBytes) return { ok: false, error: { kind: "too-large", maxBytes: limits.maxBytes } }

  let text: string
  try {
    // Drops a byte-order mark itself.
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes)
  } catch {
    return { ok: false, error: { kind: "not-utf8" } }
  }

  const records = parseCsv(text)
  if (records === null) return { ok: false, error: { kind: "unreadable" } }
  return importRecords(records.map((record) => record.map(unescapeCell)), columns, limits)
}

// The header and rows of a file already split into cells, from a CSV or an
// Excel sheet: the columns found by their headers, empty rows left out, the
// row numbers as the sheet shows them.
export function importRecords<K extends string>(
  records: readonly (readonly string[])[],
  columns: readonly ImportColumn<K>[],
  limits: { maxRows: number } = IMPORT_LIMITS,
): Result<{ rows: ImportRecord<K>[] }, ImportFileError> {
  const [header, ...body] = records
  if (!header || header.every((cell) => cell.trim() === "")) return { ok: false, error: { kind: "empty" } }

  const headers = header.map(headerKey)
  const positions = new Map<K, number>()
  const missing: string[] = []
  for (const column of columns) {
    const names = [column.header, ...(column.aliases ?? [])].map(headerKey)
    const position = headers.findIndex((h) => names.includes(h))
    if (position !== -1) positions.set(column.key, position)
    else if (!column.optional) missing.push(column.header)
  }
  if (missing.length > 0) return { ok: false, error: { kind: "missing-columns", columns: missing } }

  const rows: ImportRecord<K>[] = []
  body.forEach((record, index) => {
    if (record.every((cell) => cell.trim() === "")) return
    const cells = {} as Record<K, string>
    for (const column of columns) {
      const position = positions.get(column.key)
      cells[column.key] = position === undefined ? "" : (record[position] ?? "")
    }
    rows.push({ sheetRow: index + 2, cells })
  })
  if (rows.length === 0) return { ok: false, error: { kind: "empty" } }
  if (rows.length > limits.maxRows) return { ok: false, error: { kind: "too-many-rows", maxRows: limits.maxRows, rows: rows.length } }
  return { ok: true, data: { rows } }
}
