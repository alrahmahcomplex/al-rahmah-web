import { sheetWidths, type TableSheet } from "./table-file"

// How long the browser keeps a saved file's address: long enough for a slow
// phone to start the save, on every screen.
const KEEP_MS = 60_000

// Saves a file the page already holds, through a link clicked in code. The
// address is freed a minute later.
export function saveFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), KEEP_MS)
}

// Saves a CSV built here in the browser; nothing is stored on the server. The
// byte-order mark lets Excel read the names' accents.
export function downloadCsv(fileName: string, text: string): void {
  saveFile(new Blob(["﻿", text], { type: "text/csv;charset=utf-8" }), fileName)
}

// Writes an Excel workbook in the browser and saves it; nothing is stored on
// the server. The writer loads only when it is needed.
export async function saveWorkbook(fileName: string, sheet: TableSheet): Promise<void> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser")
  await writeXlsxFile([sheet.columns.map((value) => ({ value, fontWeight: "bold" as const })), ...sheet.rows], {
    sheet: sheet.name,
    columns: sheetWidths(sheet).map((width) => ({ width })),
    stickyRowsCount: 1,
  }).toFile(fileName)
}
