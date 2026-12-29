import { tanzaniaClock, tanzaniaDayMonth, tanzaniaToday } from "@/lib/school-calendar"

// Why a table's save refused a cell a colleague changed first (prototype v10;
// shared by every table page since #822). Pure, so it is tested alone.

/** "ASHA M.": a staff member's first name and the first letter of their last, in capitals (prototype v10). */
export function shortStaffName(fullName: string): string {
  const words = fullName.trim().toUpperCase().split(/\s+/).filter(Boolean)
  if (words.length <= 1) return words[0] ?? ""
  return `${words[0]} ${words[words.length - 1][0]}.`
}

/** When a cell was changed: "at 10:42" today, "on 21 Dec at 10:42" another day, in Tanzania. */
export function changedWhen(at: string, today: string = tanzaniaToday()): string {
  const day = tanzaniaToday(new Date(at))
  return day === today ? `at ${tanzaniaClock(at)}` : `on ${tanzaniaDayMonth(at)} at ${tanzaniaClock(at)}`
}

/** Who changed a cell, when that can be read. */
export type ChangedBy = { staffName: string | null; changedAt: string }

/** "ASHA M. changed this at 09:08. It now says STD 3." `now` is the value in words, or null when the person may not see it. */
export function staleText({ changedBy, now }: { changedBy?: ChangedBy | null; now: string | null }, today?: string): string {
  const says = now === null ? "" : ` It now says ${now}.`
  if (!changedBy) return `Someone else changed this.${says}`
  const when = changedWhen(changedBy.changedAt, today)
  return changedBy.staffName ? `${shortStaffName(changedBy.staffName)} changed this ${when}.${says}` : `This changed ${when}.${says}`
}
