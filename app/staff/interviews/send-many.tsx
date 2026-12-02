"use client"

import { useRouter } from "next/navigation"
import { useState, type ReactNode } from "react"

import { Icon } from "@/components/icons"
import { Button, Note, SelectionBar, Sheet, Tag, type TablePick } from "@/components/kit"
import type { ResultSmsBudget } from "@/lib/services/result-sms"

import type { BoardRow } from "./board"
import { readResultSmsBudget, sendResultFromList, type ListSendOutcome } from "./send-results-actions"

// Sending many results by SMS from the Interviews list (prototype
// KA76QVeYBjdbNQn6RD63t9, screen 5, approved 2026-12-02): staff tick the
// results that are ready, check the counts, and the page sends them one at a
// time, saying how far it has got. One that didn't go stays ticked to try
// again; so do those past what is left of today's SMS.

// The most ticked at once, so one run stays short enough to keep the page open for.
export const MOST_AT_ONCE = 50
// A result's SMS is written to take two SMS; the counts here say "about".
const SMS_EACH = 2

type Step = "pick" | "confirm" | "sending" | "done"
type Outcome = "sent" | "failed" | "waiting"
type Run = { done: number; total: number; sent: number; notSent: number; cannot: number; refused: number; over: number }

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function useSendMany(rows: readonly BoardRow[]) {
  const router = useRouter()
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, Outcome>>(() => new Map())
  const [step, setStep] = useState<Step>("pick")
  const [budget, setBudget] = useState<ResultSmsBudget | null>(null)
  const [run, setRun] = useState<Run | null>(null)

  const sentNow = (id: string) => outcomes.get(id) === "sent"
  const canTick = (row: BoardRow) => row.readyToSend && !sentNow(row.id)
  // Only rows still on the list and still ready count, whatever was ticked before.
  const ticked = rows.filter((row) => picked.has(row.id) && canTick(row))
  const fits = budget ? Math.min(ticked.length, Math.floor(budget.leftToday / SMS_EACH)) : ticked.length
  const busy = step === "sending"

  async function confirm() {
    let read: ResultSmsBudget | null = null
    try {
      read = await readResultSmsBudget()
    } catch {
      // The sends still stop at the budget; the confirmation just can't say what's left.
    }
    setBudget(read)
    setStep("confirm")
  }

  async function send() {
    const queue = ticked.slice(0, fits)
    const tally: Run = { done: 0, total: queue.length, sent: 0, notSent: 0, cannot: 0, refused: 0, over: ticked.length - queue.length }
    setStep("sending")
    setRun({ ...tally })
    setOutcomes((now) => new Map([...now, ...queue.map((row) => [row.id, "waiting"] as const)]))
    const left = new Set(picked)
    for (const row of queue) {
      let answer: ListSendOutcome
      try {
        answer =
          row.result === null || row.score === null
            ? { status: "refused", reason: "moved" }
            : await sendResultFromList(row.leadId, row.id, { result: row.result, score: row.score })
      } catch {
        answer = { status: "not_sent" }
      }
      if (answer.status === "limit") {
        // Today's SMS ran out: this one and the rest stay ticked for tomorrow.
        tally.over += tally.total - tally.done
        setOutcomes((now) => new Map([...now].filter(([id, was]) => !(was === "waiting" && queue.some((q) => q.id === id)))))
        break
      }
      tally.done += 1
      if (answer.status === "sent") {
        tally.sent += 1
        left.delete(row.id)
      } else if (answer.status === "not_sent") tally.notSent += 1
      else if (answer.reason === "cannot") {
        // No Tanzanian mobile on the record, or names too long: trying again
        // won't help, so it unticks and says Didn't go; staff send it from the record.
        tally.cannot += 1
        left.delete(row.id)
      } else {
        // Sent meanwhile, corrected, or no longer ready. Its row shows what is
        // true once the list is read again.
        tally.refused += 1
        left.delete(row.id)
      }
      const moved = answer.status === "refused" && answer.reason === "moved"
      const sent = answer.status === "sent"
      setOutcomes((now) => {
        const next = new Map(now)
        if (moved) next.delete(row.id)
        else next.set(row.id, sent ? "sent" : "failed")
        return next
      })
      setPicked(new Set(left))
      setRun({ ...tally })
    }
    setRun({ ...tally })
    setStep("done")
    // The Result sent column and the ready rows, read again.
    router.refresh()
  }

  const clear = () => {
    setPicked(new Set())
    if (step === "done") setStep("pick")
  }

  const pick: TablePick<BoardRow> = {
    // Only what still counts, so a row no longer ready never holds one of the 50 places.
    picked: new Set(ticked.map((row) => row.id)),
    onChange: (next) => {
      setPicked(next)
      if (step === "done" && next.size === 0) setStep("pick")
    },
    can: canTick,
    label: (row) => `Select ${row.studentName}`,
    allLabel: "Select every result on this page that is ready to send",
    most: MOST_AT_ONCE,
    disabled: busy,
  }

  const n = ticked.length
  const ask = (label: string, icon: "smscode" | "reset") => (
    <SelectionBar
      actions={
        <>
          <Button size="small" icon={icon} onClick={confirm}>
            {label}
          </Button>
          <Button variant="ghost" size="small" onClick={clear}>
            Clear
          </Button>
        </>
      }
    >
      <b>{n} selected</b> · about {n * SMS_EACH} SMS
    </SelectionBar>
  )

  let bar: ReactNode = null
  if (step === "sending" && run) {
    bar = (
      <SelectionBar progress={{ done: run.done, total: run.total }}>
        <b>
          Sending {run.done} of {run.total}…
        </b>{" "}
        Keep this page open until it finishes.
      </SelectionBar>
    )
  } else if (step === "done" && run) {
    const failed = run.notSent + run.cannot + run.refused
    const lines = [`${run.sent} sent by SMS.`]
    if (run.notSent > 0) {
      lines.push(`${run.notSent} didn't go and ${run.notSent === 1 ? "stays" : "stay"} ticked to try again.`)
    }
    if (run.cannot > 0) {
      lines.push(
        `${run.cannot} can't go by SMS: the phone on the record isn't a Tanzanian mobile, or the names make the SMS too long. Send ${run.cannot === 1 ? "it" : "them"} from the student's record.`,
      )
    }
    if (run.refused > 0) {
      lines.push(`${run.refused} didn't go: ${run.refused === 1 ? "its result was" : "their results were"} changed or sent meanwhile.`)
    }
    if (run.over > 0) lines.push(`${run.over} didn't fit in today's limit and ${run.over === 1 ? "stays" : "stay"} ticked for tomorrow.`)
    bar = (
      <>
        <Note tone={failed > 0 ? "bad" : "good"} role={failed > 0 ? "alert" : "status"}>
          {lines.join(" ")}
        </Note>
        {n > 0 && ask(`Try again for ${n}`, "reset")}
      </>
    )
  } else if (n > 0) {
    bar = ask(`Send ${plural(n, "result", "results")} by SMS`, "smscode")
  } else if (rows.some(canTick)) {
    bar = <p className="iv-fline">Tick results that are ready to send them by SMS together.</p>
  }

  const counts = (result: string) => ticked.filter((row) => row.result === result).length
  const sheet = (
    <Sheet
      open={step === "confirm"}
      onOpenChange={(open) => !open && setStep(run ? "done" : "pick")}
      title={`Send ${plural(n, "result", "results")} by SMS?`}
      closeLabel="Close"
      foot={
        <>
          {fits > 0 && (
            <Button size="wide" icon="smscode" onClick={send}>
              Send {plural(fits, "result", "results")}
            </Button>
          )}
          <Button variant="ghost" size="wide" onClick={() => setStep(run ? "done" : "pick")}>
            Cancel
          </Button>
        </>
      }
    >
      <ul className="iv-send-list">
        <li>
          {counts("Passed")} Passed, {counts("Conditional")} Conditional, {counts("Failed")} Failed
        </li>
        <li>Each goes to the parent&apos;s phone on the record, with that result&apos;s message.</li>
        <li>
          About {n * SMS_EACH} SMS.
          {budget && ` ${budget.leftToday} of today's ${budget.dailyBudget} are left.`}
        </li>
      </ul>
      {budget && fits === 0 && (
        <Note tone="wait">
          Today&apos;s {budget.dailyBudget} SMS are used up, so the app can&apos;t send these. It sends again from midnight.
        </Note>
      )}
      {fits > 0 && fits < n && (
        <Note tone="wait">
          Only {fits} fit in what&apos;s left today. The first {fits} go now; the other {n - fits} stay ticked for tomorrow.
        </Note>
      )}
    </Sheet>
  )

  // What the Result sent column shows for a row this page sent, or is sending.
  const sentCell = (row: BoardRow): ReactNode => {
    const outcome = outcomes.get(row.id)
    if (outcome === "sent")
      return (
        <Tag tone="ok">
          <Icon name="check" size={16} />
          Sent now
        </Tag>
      )
    if (outcome === "failed")
      return (
        <Tag tone="bad">
          <Icon name="alert" size={16} />
          Didn&apos;t go
        </Tag>
      )
    if (outcome === "waiting") return <Tag tone="line">Waiting</Tag>
    return null
  }

  return { pick, bar, sheet, sentCell }
}
