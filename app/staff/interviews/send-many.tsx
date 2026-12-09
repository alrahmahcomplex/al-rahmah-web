"use client"

import { useRouter } from "next/navigation"
import { useRef, useState, type ReactNode } from "react"

import { Icon } from "@/components/icons"
import { Button, FilterLine, focusNextFrame, Note, SelectionBar, Sheet, Tag, type TablePick } from "@/components/kit"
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
// What this page did with a row, for the result, score and last sent date it
// showed then.
type Mark = { outcome: Outcome; result: BoardRow["result"]; score: BoardRow["score"]; sentOn: BoardRow["sentOn"] }
type Run = { done: number; total: number; sent: number; notSent: number; cannot: number; refused: number; over: number }
// The result and score a row showed when it was ticked.
type Seen = Pick<BoardRow, "result" | "score">

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const mark = (row: BoardRow, outcome: Outcome) => [row.id, { outcome, result: row.result, score: row.score, sentOn: row.sentOn }] as const

export function useSendMany(rows: readonly BoardRow[]) {
  const router = useRouter()
  const [picked, setPicked] = useState<ReadonlyMap<string, Seen>>(() => new Map())
  const [marks, setMarks] = useState<ReadonlyMap<string, Mark>>(() => new Map())
  const [step, setStep] = useState<Step>("pick")
  const [budget, setBudget] = useState<ResultSmsBudget | null>(null)
  const [run, setRun] = useState<Run | null>(null)

  // A mark holds only while the row shows the result and score it was made
  // for: a result corrected since is a new one to send. Didn't go and Waiting
  // also give way once the row has a new sent date (sent from its record
  // meanwhile), so the date shows, never an old Didn't go. Sent now stays,
  // as the list read after this page's own send shows today's date.
  const outcomeOf = (row: BoardRow): Outcome | undefined => {
    const made = marks.get(row.id)
    if (!made || made.result !== row.result || made.score !== row.score) return undefined
    if (made.outcome !== "sent" && made.sentOn !== row.sentOn) return undefined
    return made.outcome
  }
  const canTick = (row: BoardRow) => row.readyToSend && outcomeOf(row) !== "sent"
  // Only rows still on the list, still ready, and showing the result and score
  // they were ticked with count: one corrected since (the list read again)
  // unticks, so nothing goes that staff didn't see when they ticked it.
  const ticked = rows.filter((row) => {
    const seen = picked.get(row.id)
    return seen !== undefined && seen.result === row.result && seen.score === row.score && canTick(row)
  })
  const fits = budget ? Math.min(ticked.length, Math.floor(budget.leftToday / SMS_EACH)) : ticked.length
  const busy = step === "sending"
  // Send closes the sheet and its button goes, so the keyboard goes to the
  // bar while it sends, then to the note that says how it went.
  const barRef = useRef<HTMLDivElement>(null)
  const noteRef = useRef<HTMLDivElement>(null)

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
    const queue = ticked
    // The first `fits` go; one refused before Beem uses no SMS, so the next
    // ticked one takes its place. The database still stops at the budget.
    const tally: Run = { done: 0, total: fits, sent: 0, notSent: 0, cannot: 0, refused: 0, over: 0 }
    setStep("sending")
    setRun({ ...tally })
    focusNextFrame(barRef)
    setMarks((now) => new Map([...now, ...queue.slice(0, fits).map((row) => mark(row, "waiting"))]))
    const left = new Map(picked)
    for (const row of queue) {
      if (tally.done >= tally.total) break
      let answer: ListSendOutcome
      try {
        answer =
          row.result === null || row.score === null
            ? { status: "refused", reason: "moved" }
            : await sendResultFromList(row.leadId, row.id, { result: row.result, score: row.score })
      } catch {
        answer = { status: "not_sent" }
      }
      // Today's SMS ran out: this one and the rest stay ticked for tomorrow.
      if (answer.status === "limit") break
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
      const refused = answer.status === "refused"
      const moved = answer.status === "refused" && answer.reason === "moved"
      const sent = answer.status === "sent"
      const next = refused ? queue[tally.total] : undefined
      if (next) tally.total += 1
      setMarks((now) => {
        const updated = new Map(now)
        if (moved) updated.delete(row.id)
        else updated.set(...mark(row, sent ? "sent" : "failed"))
        if (next) updated.set(...mark(next, "waiting"))
        return updated
      })
      setPicked(new Map(left))
      setRun({ ...tally })
    }
    // What wasn't tried stays ticked for tomorrow, and waits no longer.
    tally.over = queue.length - tally.done
    const untried = new Set(queue.slice(tally.done).map((row) => row.id))
    setMarks((now) => new Map([...now].filter(([id, made]) => !(made.outcome === "waiting" && untried.has(id)))))
    setRun({ ...tally })
    setStep("done")
    focusNextFrame(noteRef)
    // The Result sent column and the ready rows, read again.
    router.refresh()
  }

  const clear = () => {
    setPicked(new Map())
    if (step === "done") setStep("pick")
  }

  const tickedIds = new Set(ticked.map((row) => row.id))
  const pick: TablePick<BoardRow> = {
    // Only what still counts, so a row no longer ready never holds one of the 50 places.
    picked: tickedIds,
    onChange: (next) => {
      // A row ticked now takes the result and score it shows now; one already
      // ticked keeps what it was ticked with.
      const kept = new Map<string, Seen>()
      for (const id of next) {
        const row = rows.find((each) => each.id === id)
        const seen = tickedIds.has(id) ? picked.get(id) : row && { result: row.result, score: row.score }
        if (seen) kept.set(id, seen)
      }
      setPicked(kept)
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
      <SelectionBar ref={barRef} progress={{ done: run.done, total: run.total }}>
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
        <Note ref={noteRef} tone={failed > 0 ? "bad" : "good"} role={failed > 0 ? "alert" : "status"}>
          {lines.join(" ")}
        </Note>
        {n > 0 && ask(`Try again for ${n}`, "reset")}
      </>
    )
  } else if (n > 0) {
    bar = ask(`Send ${plural(n, "result", "results")} by SMS`, "smscode")
  } else if (rows.some(canTick)) {
    bar = <FilterLine>Tick results that are ready to send them by SMS together.</FilterLine>
  }

  const counts = (result: string) => ticked.filter((row) => row.result === result).length
  const sheet = (
    <Sheet
      open={step === "confirm"}
      onOpenChange={(open) => !open && setStep(run ? "done" : "pick")}
      // Send closes it with its opener gone: the keyboard goes to what took its place.
      finalFocus={step === "sending" ? barRef : step === "done" ? noteRef : undefined}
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
    const outcome = outcomeOf(row)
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
