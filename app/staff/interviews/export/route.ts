import type { NextRequest } from "next/server"

import { tanzaniaToday } from "@/lib/school-calendar"
import { tablePdf } from "@/lib/table-pdf"
import { sheetCsv, sheetXlsx } from "@/lib/table-sheet"

import { schoolsSeen } from "../../no-access/needs"
import { requireStaff } from "../../session"
import { interviewsPaper, interviewsSheet } from "../table-out"
import { isOutput, readAsk, REFUSED, takeOut } from "./take-out"

// The Interviews table's download (#811): the Export sheet posts here and
// gets an Excel workbook, a CSV or a PDF, never cached. A refusal is a short
// line of plain text with its status, shown in the sheet.
export const dynamic = "force-dynamic"
export const maxDuration = 60

const TYPES = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv; charset=utf-8",
  pdf: "application/pdf",
}

const refuse = (why: keyof typeof REFUSED) =>
  new Response(REFUSED[why].text, { status: REFUSED[why].status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } })

export async function POST(request: NextRequest) {
  const staff = await requireStaff()
  const asked = new URLSearchParams(await request.text())
  const output = asked.get("output") ?? ""
  const out = readAsk({ year: asked.get("year") ?? "", scope: asked.get("scope") ?? "", list: asked.get("list") ?? "", columns: asked.getAll("col") })
  if (!out || !isOutput(output)) return refuse("invalid")

  const taken = await takeOut(staff, out, output)
  if (!taken.ok) return refuse(taken.error)
  const { rows, count } = taken.data
  const file =
    output === "pdf"
      ? await tablePdf(interviewsPaper(out, { rows, sees: schoolsSeen(staff), by: staff.name, verb: "Exported", today: tanzaniaToday() }))
      : output === "xlsx"
        ? await sheetXlsx(interviewsSheet(out, rows))
        : sheetCsv(interviewsSheet(out, rows))
  return new Response(file, {
    headers: {
      "Content-Type": TYPES[output],
      "Content-Disposition": `attachment; filename="interviews-${out.year}.${output}"`,
      "Cache-Control": "no-store",
      "X-Row-Count": String(count),
    },
  })
}
