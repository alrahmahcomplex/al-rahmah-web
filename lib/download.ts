// Saves a file the page already holds, through a link clicked in code. The
// address is freed `revokeAfterMs` later; each caller keeps the wait it had.
export function saveFile(blob: Blob, fileName: string, revokeAfterMs: number): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), revokeAfterMs)
}

// Saves a CSV built here in the browser; nothing is stored on the server. The
// byte-order mark lets Excel read the names' accents.
export function downloadCsv(fileName: string, text: string): void {
  saveFile(new Blob(["﻿", text], { type: "text/csv;charset=utf-8" }), fileName, 0)
}
