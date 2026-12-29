"use client"

import { useCallback, useRef, useState } from "react"

import type { DraftStore, TableEditing } from "@/components/kit"
import { orLost } from "@/lib/save"

import type { EditedRow } from "../_table/table-edits"
import type { BoardRow } from "./board"
import { readEnrolmentEnds } from "./edit-actions"
import { askKey, changesToSend, enrolmentAsk, type EnrolmentAsk, type EnrolmentEnds } from "./enrolment-end"

const NONE: EnrolmentEnds = new Map()

type RefusedCells = TableEditing<BoardRow>["refused"]

/**
 * Which changes waiting in the table would end an enrolment (#827), judged as
 * a save would send them: a cell the last save refused counts as the saved
 * value until it is changed again. Each changed Class or Day or boarding of an
 * Enrolled student is asked about as it is picked. An answer is forgotten once
 * the row no longer asks for it, or the rows are read again, since a payment
 * may have been recorded: the same value picked again is asked about again.
 * `recheck` asks once more as Save is pressed, and says whether a cell is
 * blocked. One that can't be read is left to the save, which refuses it in the
 * database.
 */
export function useEnrolmentEnds(rows: readonly BoardRow[]): {
  ends: EnrolmentEnds
  /** Asks about the changes of this store as they are made. Give it to an effect. */
  watch: (store: DraftStore, refused: RefusedCells) => () => void
  recheck: (edited: readonly EditedRow<BoardRow>[]) => Promise<boolean>
} {
  const [ends, setEnds] = useState<EnrolmentEnds>(NONE)
  // The newest question about each student, waiting or answered: only its answer counts, so a late older one changes nothing.
  const newest = useRef(new Map<string, { key: string; question: number }>())
  const questions = useRef(0)
  const askedOf = useRef<readonly BoardRow[]>(rows)

  const read = useCallback(async (asks: readonly EnrolmentAsk[]): Promise<EnrolmentEnds> => {
    if (asks.length === 0) return NONE
    const question = ++questions.current
    for (const ask of asks) newest.current.set(ask.leadId, { key: askKey(ask), question })
    const answers = await orLost(() => readEnrolmentEnds([...asks]), null)
    const got = new Map<string, readonly ("class" | "boarding")[]>()
    asks.forEach(({ leadId }, i) => {
      if (newest.current.get(leadId)?.question !== question) return
      const answer = answers?.[i]
      if (answer) got.set(leadId, answer)
      // Not read: asked again at the next change.
      else newest.current.delete(leadId)
    })
    if (got.size) setEnds((now) => new Map([...now, ...got]))
    return got
  }, [])

  const watch = useCallback(
    (store: DraftStore, refused: RefusedCells) => {
      const ask = () => {
        const drafts = store.get()
        const asks = rows.flatMap((row) => enrolmentAsk(row, changesToSend(drafts[row.id], refused?.[row.id])) ?? [])
        const wanted = new Map(asks.map((each) => [each.leadId, askKey(each)]))
        const old = [...newest.current].filter(([leadId, { key }]) => wanted.get(leadId) !== key).map(([leadId]) => leadId)
        for (const leadId of old) newest.current.delete(leadId)
        if (old.length) setEnds((now) => new Map([...now].filter(([leadId]) => !old.includes(leadId))))
        void read(asks.filter((each) => !newest.current.has(each.leadId)))
      }
      if (askedOf.current !== rows) {
        askedOf.current = rows
        newest.current.clear()
        setEnds(NONE)
      }
      ask()
      return store.subscribe(ask)
    },
    [rows, read],
  )

  const recheck = useCallback(
    async (edited: readonly EditedRow<BoardRow>[]) => {
      const got = await read(edited.flatMap(({ row, changes }) => enrolmentAsk(row, changes) ?? []))
      return [...got.values()].some((cells) => cells.length > 0)
    },
    [read],
  )

  return { ends, watch, recheck }
}
