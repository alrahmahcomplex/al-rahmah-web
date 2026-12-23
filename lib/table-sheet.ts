import "server-only"

import writeXlsxFile from "write-excel-file/node"

import { toCsv } from "@/lib/import"

import { sheetWidths, type TableSheet } from "./table-file"

// A standard table as an Excel workbook or a CSV (#811).

/** One sheet, its header bold and frozen, each column as wide as its longest value. */
export async function sheetXlsx(sheet: TableSheet): Promise<Uint8Array<ArrayBuffer>> {
  const file = await writeXlsxFile([sheet.columns.map((value) => ({ value, fontWeight: "bold" as const })), ...sheet.rows], {
    sheet: sheet.name,
    columns: sheetWidths(sheet).map((width) => ({ width })),
    stickyRowsCount: 1,
  }).toBuffer()
  return new Uint8Array(file)
}

/** The byte-order mark lets Excel read the names' accents; cells that start like a formula are guarded. */
export function sheetCsv(sheet: TableSheet): string {
  return `\ufeff${toCsv([sheet.columns, ...sheet.rows.map((row) => row.map((cell) => (cell === null ? "" : String(cell))))])}`
}
