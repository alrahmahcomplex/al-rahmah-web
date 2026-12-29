"use client"

import { useEffect, useState } from "react"

import { toast } from "@/components/kit"
import { orLost } from "@/lib/save"

import { NameSheet } from "../student-name/name-sheet"
import { readNameDetails, type NameDetails } from "./read-actions"

export type NamedStudent = { rowId: string; leadId: string; studentName: string }

/**
 * The Student cell's name sheet (#797): the father's name and last-name
 * choice are read as it opens, for this student only. It saves at once,
 * never as a draft; focus goes back to the cell when it closes.
 */
export default function NameHost({ rowId, leadId, studentName, onClose }: NamedStudent & { onClose: () => void }) {
  const [details, setDetails] = useState<Extract<NameDetails, { ok: true }> | null>(null)
  const [open, setOpen] = useState(true)
  useEffect(() => {
    let live = true
    void orLost(() => readNameDetails(leadId), { ok: false, message: "The name could not be loaded. Check your connection and try again." } as NameDetails).then((read) => {
      if (!live) return
      if (read.ok) setDetails(read)
      else {
        toast(read.message, { tone: "bad" })
        onClose()
      }
    })
    return () => {
      live = false
    }
  }, [leadId, onClose])

  if (!details) return null
  return (
    <NameSheet
      leadId={leadId}
      studentName={studentName}
      father={details.father}
      lastNameFrom={details.lastNameFrom}
      open={open}
      onOpenChange={(next) => {
        if (next) return
        setOpen(false)
        onClose()
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`tr[data-row="${CSS.escape(rowId)}"] [data-cell="student"]`)?.focus())
      }}
    />
  )
}
