"use client"

import dynamic from "next/dynamic"
import { useCallback, useState, type ReactNode } from "react"

import type { NamedStudent } from "./name-host"

// Loaded as the first name is pressed.
const NameHost = dynamic(() => import("./name-host"), { ssr: false })

/**
 * The student name sheet of a table's Student cell (#797, #799), which saves
 * at once, never as a draft. `open` is the column's editor and keeps its
 * identity; `sheet` goes anywhere on the page. The column's key is "student".
 */
export function useNameSheet(): { open: (student: NamedStudent) => void; sheet: ReactNode } {
  const [student, setStudent] = useState<NamedStudent | null>(null)
  const open = useCallback(({ rowId, leadId, studentName }: NamedStudent) => setStudent({ rowId, leadId, studentName }), [])
  const close = useCallback(() => setStudent(null), [])
  return { open, sheet: student && <NameHost key={student.rowId} {...student} onClose={close} /> }
}
