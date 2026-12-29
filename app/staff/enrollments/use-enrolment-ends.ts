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
 * changed. `recheck` asks once more as Save is pressed, and says whether the
 * table now shows a blocked cell. One that can't be read is left to the save,
 * which refuses it in the database.
 */
export function useEnrolmentEnds(rows: readonly BoardRow[]): {
  ends: EnrolmentEnds
  /** Asks about the changes of this store as they are made. Give it to an effect. */
  watch: (store: DraftStore) => () => void
  recheck: (edited: readonly EditedRow<BoardRow>[]) => Promise<boolean>
} {
  const [ends, setEnds] = useState<EnrolmentEnds>(NONE)
  const shown = useRef<DraftStore | null>(null)

  const read = useCallback(async (asks: readonly EnrolmentAsk[]): Promise<EnrolmentEnds> => {
    const answers = asks.length ? await orLost(() => readEnrolmentEnds([...asks]), null) : null
    const got: EnrolmentEnds = new Map(asks.flatMap((ask, i) => (answers?.[i] ? [[askKey(ask), answers[i]] as const] : [])))
    if (got.size) setEnds((now) => new Map([...now, ...got]))
    return got
  }, [])

  const watch = useCallback(
    (store: DraftStore) => {
      shown.current = store
      const asked = new Set<string>()
      const ask = () => {
        const drafts = store.get()
        const asks = rows.flatMap((row) => enrolmentAsk(row, drafts[row.id]) ?? []).filter((each) => !asked.has(askKey(each)))
        for (const each of asks) asked.add(askKey(each))
        if (asks.length === 0) return
        void read(asks).then((got) => {
          for (const each of asks) if (!got.has(askKey(each))) asked.delete(askKey(each))
        })
      }
      ask()
      return store.subscribe(ask)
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
