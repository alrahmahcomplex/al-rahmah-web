"use client"

import { useCallback, useRef, useState } from "react"

import type { DraftStore } from "@/components/kit"
import { orLost } from "@/lib/save"

import type { EditedRow } from "../_table/table-edits"
import type { BoardRow } from "./board"
import { readEnrolmentEnds } from "./edit-actions"
import { askKey, enrolmentAsk, type EnrolmentAsk, type EnrolmentEnds } from "./enrolment-end"

const NONE: EnrolmentEnds = new Map()

/**
 * Which changes waiting in the table would end an enrolment (#827). Each
 * changed Class or Day or boarding of an Enrolled student is asked about as it
 * is picked, and again once the rows are read again, since a payment may have
 * changed. For the same reason an answer is forgotten once no row asks for it,
 * so a value picked again is asked about again. `recheck` asks once more as
 * Save is pressed, and says whether the table now shows a blocked cell. One
 * that can't be read is left to the save, which refuses it in the database.
 */
export function useEnrolmentEnds(rows: readonly BoardRow[]): {
  ends: EnrolmentEnds
  /** Asks about the changes of this store as they are made. Give it to an effect. */
  watch: (store: DraftStore) => () => void
  recheck: (edited: readonly EditedRow<BoardRow>[]) => Promise<boolean>
} {
  const [ends, setEnds] = useState<EnrolmentEnds>(NONE)
  const shown = useRef<DraftStore | null>(null)
  // The newest question about each key, waiting or answered: only its answer counts, so a late older one changes nothing.
  const newest = useRef(new Map<string, number>())
  const questions = useRef(0)

  const read = useCallback(async (asks: readonly EnrolmentAsk[]): Promise<EnrolmentEnds> => {
    if (asks.length === 0) return NONE
    const question = ++questions.current
    for (const ask of asks) newest.current.set(askKey(ask), question)
    const answers = await orLost(() => readEnrolmentEnds([...asks]), null)
    const got = new Map<string, readonly ("class" | "boarding")[]>()
    asks.forEach((ask, i) => {
      const key = askKey(ask)
      if (newest.current.get(key) !== question) return
      const answer = answers?.[i]
      if (answer) got.set(key, answer)
      // Not read: asked again at the next change.
      else newest.current.delete(key)
    })
    if (got.size) setEnds((now) => new Map([...now, ...got]))
    return got
  }, [])

  const watch = useCallback(
    (store: DraftStore) => {
      shown.current = store
      const ask = (all: boolean) => {
        const drafts = store.get()
        const asks = rows.flatMap((row) => enrolmentAsk(row, drafts[row.id]) ?? [])
        const wanted = new Set(asks.map(askKey))
        for (const key of [...newest.current.keys()]) if (!wanted.has(key)) newest.current.delete(key)
        setEnds((now) => ([...now.keys()].every((key) => wanted.has(key)) ? now : new Map([...now].filter(([key]) => wanted.has(key)))))
        void read(all ? asks : asks.filter((each) => !newest.current.has(askKey(each))))
      }
      ask(true)
      return store.subscribe(() => ask(false))
    },
    [rows, read],
  )

  const recheck = useCallback(
    async (edited: readonly EditedRow<BoardRow>[]) => {
      const got = await read(edited.flatMap(({ row, changes }) => enrolmentAsk(row, changes) ?? []))
      // Judged as the table shows the row, a cell the last save refused included, so what stops Save is red there.
      return edited.some(({ row }) => {
        const ask = enrolmentAsk(row, shown.current?.row(row.id))
        return ask !== null && !!got.get(askKey(ask))?.length
      })
    },
    [read],
  )

  return { ends, watch, recheck }
}
