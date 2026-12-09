"use client"

import { useId, useRef, useState, useTransition } from "react"

import {
  Button,
  ButtonLink,
  ButtonRow,
  Card,
  CardHead,
  copyWithToast,
  DateChoice,
  EmptyState,
  focusSheetTitle,
  KeyValueList,
  LogList,
  LogRow,
  Note,
  Pagination,
  Sheet,
  StatusLine,
  toast,
  type KeyValueItem,
} from "@/components/kit"
import { openBlankTab, sendTab } from "@/lib/new-tab"
import { orLost } from "@/lib/save"
import { formatDate } from "@/lib/school-calendar"

import type { ActivityStep, ActivityView } from "./activity"
import {
  announceFee,
  askForSiblingProof,
  loadActivityPage,
  remindManager,
  siblingProofDraft,
  type ActivityPageOutcome,
  type ProofDraft,
} from "./activity-actions"
import type { ActivityScreenPage } from "./activity-data"
import "./activity.css"

const LOST_REQUEST = "The Activity log could not be loaded. Check your connection and try again."
const UNAVAILABLE = "The Activity log could not be loaded. Try again in a moment."
const STEP_LOST = "That didn’t go through. Check your connection and try again."
// How often one press goes back a page because the log shrank while it loaded.
const SHRINK_TRIES = 5

// The log's last page, when the answer is for a page past the end of a log that still has rows.
const lastPageInstead = (outcome: ActivityPageOutcome): number | null =>
  outcome.status === "ok" && outcome.page.total > 0 && outcome.page.page > outcome.page.pageCount ? outcome.page.pageCount : null

const whoLine = (row: ActivityView) => (row.about ? `${row.who} · ${row.about}` : row.who)

const WEEKDAY = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long" })
const DAY_MONTH = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long" })
/** "Wednesday 2 December". */
function dayInWords(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  return `${WEEKDAY.format(date)} ${DAY_MONTH.format(date)}`
}

// A clock time reads "Today 08:05" in the sheet on today, or with its date on another day.
function sheetTime(time: string, day: string, today: string): string {
  if (!/^\d\d:\d\d$/.test(time)) return time
  return day === today ? `Today ${time}` : `${formatDate(day)} ${time}`
}

type SheetView =
  | { mode: "details" }
  | { mode: "proof"; requestId: string; draft: ProofDraft | null; error: string | null; sms: { text: string; phone: string } | null }
  | { mode: "announce"; step: Extract<ActivityStep, { type: "announce" }> }
  // Recorded, but the browser blocked the WhatsApp tab: the link to open by hand.
  | { mode: "blocked"; title: string; link: string; then: string }

/**
 * Home's Activity log (prototype HVYEGfBB17CBXUgsa3Byps v2): what happened
 * with the students on one day, today unless another is picked, and on today
 * the tasks still open from earlier days. Ten rows a page. Pressing a row
 * opens its side sheet; the outlined button takes the next step for staff who
 * may, and once someone took it the row says who.
 */
export function ActivityList({ first, today }: { first: ActivityScreenPage; today: string }) {
  // The rows on screen, the first page they came from, the day picked and any
  // failure to read, kept together so one update decides them all.
  const [view, setView] = useState<{ from: ActivityScreenPage; shown: ActivityScreenPage; day: string; error: string | null }>({
    from: first,
    shown: first,
    day: first.day,
    error: null,
  })
  // The row in the side sheet, kept after it closes so the sheet slides away
  // with its words still in it.
  const [sheet, setSheet] = useState<{ row: ActivityView | null; open: boolean; view: SheetView }>({
    row: null,
    open: false,
    view: { mode: "details" },
  })
  const openSheet = (row: ActivityView, next: SheetView = { mode: "details" }) => setSheet({ row, open: true, view: next })
  const closeSheet = () => setSheet((now) => ({ ...now, open: false }))
  const open = sheet.row
  const [pending, startTransition] = useTransition()
  const [stepping, startStep] = useTransition()
  // One step at a time. The ref stops a second press that comes before
  // `stepping` has rendered; it clears when the step ends.
  const busy = useRef(false)
  function takeStep(work: () => Promise<void>) {
    startStep(async () => {
      try {
        await work()
      } finally {
        busy.current = false
      }
    })
  }
  // The newest page asked for. Only its answer may replace the rows.
  const asked = useRef(0)
  const headingId = useId()

  // Home read the log again (the page was refreshed): show the new first page, as a reload would.
  if (view.from !== first) {
    setView({ from: first, shown: first, day: first.day, error: null })
    closeSheet()
  }
  const { shown, error } = view

  function load(day: string, page: number) {
    const ticket = ++asked.current
    const from = view.from
    // An answer counts only while it is the newest one asked for and the rows
    // still come from the same first page; the check runs on the state as it
    // is when the answer is applied, so a fresh read always wins. A failed
    // read puts the day picker back on the day still shown.
    const apply = (next: { shown?: ActivityScreenPage; error: string | null }) =>
      setView((now) =>
        now.from === from && ticket === asked.current
          ? { ...now, shown: next.shown ?? now.shown, day: next.shown?.day ?? (next.error ? now.shown.day : now.day), error: next.error }
          : now,
      )
    setView((now) => ({ ...now, day, error: null }))
    startTransition(async () => {
      try {
        let outcome = await loadActivityPage(day, page)
        // The log shrank since this page was drawn: go to its new last page,
        // and again if it shrank once more while that page loaded (#464).
        for (let tries = 0; tries < SHRINK_TRIES && ticket === asked.current; tries++) {
          const last = lastPageInstead(outcome)
          if (last === null) break
          outcome = await loadActivityPage(day, last)
        }
        // Still past the end: keep the rows on screen and say so, never an empty page.
        if (lastPageInstead(outcome) !== null) apply({ error: UNAVAILABLE })
        else if (outcome.status === "ok") apply({ shown: outcome.page, error: null })
        else apply({ error: outcome.message })
      } catch {
        apply({ error: LOST_REQUEST })
      }
    })
  }

  const goTo = (page: number) => load(shown.day, page)
  const pickDay = (picked: string) => load(picked || today, 1)
  // After a step, the page as it is now, so the row says who took it.
  const reload = () => load(shown.day, shown.page)

  function finished(message: string) {
    toast(message, { tone: "good" })
    closeSheet()
    reload()
  }

  // A step recorded and sent to WhatsApp: the tab opened in the click goes to
  // the link. If the browser blocked it, the sheet stays open with the link to
  // open by hand, as the applicant record does, and its title takes the keyboard.
  function sentToWhatsApp(tab: Window | null, link: string, title: string, then: string, message: string, from: HTMLElement) {
    if (sendTab(tab, link)) return finished(message)
    setSheet((now) => ({ ...now, view: { mode: "blocked", title, link, then } }))
    focusSheetTitle(from)
    reload()
  }

  function remind(requestId: string) {
    if (busy.current) return
    busy.current = true
    takeStep(async () => {
      try {
        const outcome = await remindManager(requestId)
        if (outcome.status === "done") finished("The Manager will see your reminder on Home.")
        else toast(outcome.message, { tone: "bad" })
      } catch {
        toast(STEP_LOST, { tone: "bad" })
      }
    })
  }

  function openProof(row: ActivityView, requestId: string) {
    openSheet(row, { mode: "proof", requestId, draft: null, error: null, sms: null })
    // Not a step: the sheet says "Getting the message ready…" meanwhile, and
    // the send buttons only come once it is ready.
    void (async () => {
      const outcome = await orLost(() => siblingProofDraft(requestId), { status: "refused" as const, message: STEP_LOST })
      setSheet((now) =>
        now.view.mode === "proof" && now.view.requestId === requestId
          ? {
              ...now,
              view: { ...now.view, draft: outcome.status === "ok" ? outcome.draft : null, error: outcome.status === "ok" ? null : outcome.message },
            }
          : now,
      )
    })()
  }

  // Send through WhatsApp opens its tab inside the click, so no pop-up blocker
  // stops it; the tab goes to the family's chat once the ask is recorded, and
  // closes if it is refused (as Result release does).
  function sendProofByWhatsApp(requestId: string, from: HTMLElement) {
    if (busy.current) return
    busy.current = true
    const tab = openBlankTab()
    takeStep(async () => {
      try {
        const outcome = await askForSiblingProof(requestId, "whatsapp")
        if (outcome.status === "done" && outcome.link) {
          sentToWhatsApp(tab, outcome.link, "Ask the parents for proof", "press send there.", "Recorded. Send the message in WhatsApp.", from)
        } else {
          tab?.close()
          toast(outcome.status === "refused" ? outcome.message : STEP_LOST, { tone: "bad" })
        }
      } catch {
        tab?.close()
        toast(STEP_LOST, { tone: "bad" })
      }
    })
  }

  // Send SMS instead records the ask, then shows the text and the number to
  // copy and send from the office phone.
  function sendProofBySms(requestId: string) {
    if (busy.current) return
    busy.current = true
    takeStep(async () => {
      try {
        const outcome = await askForSiblingProof(requestId, "sms")
        if (outcome.status === "done" && outcome.sms) {
          const sms = outcome.sms
          setSheet((now) => (now.view.mode === "proof" && now.view.requestId === requestId ? { ...now, view: { ...now.view, sms } } : now))
          toast("Recorded. Copy the SMS and send it from the office phone.", { tone: "good" })
          reload()
        } else toast(outcome.status === "refused" ? outcome.message : STEP_LOST, { tone: "bad" })
      } catch {
        toast(STEP_LOST, { tone: "bad" })
      }
    })
  }

  // The message and the number on screen, selected when the browser refuses a copy.
  const messageRef = useRef<HTMLParagraphElement>(null)
  const numberRef = useRef<HTMLSpanElement>(null)
  async function copy(text: string, what: string, shown: HTMLElement | null) {
    return copyWithToast(text, `${what} copied.`, `The ${what.toLowerCase()} could not be copied. Select it and copy it by hand.`, shown)
  }

  // Announce in group opens WhatsApp inside the click to pick the parents'
  // group; Copy message copies it for pasting there. Either records the
  // announcement (#433).
  function announce(step: Extract<ActivityStep, { type: "announce" }>, channel: "whatsapp" | "copy", from: HTMLElement) {
    if (busy.current) return
    busy.current = true
    const tab = channel === "whatsapp" && step.whatsappHref ? openBlankTab() : null
    takeStep(async () => {
      if (channel === "copy" && !(await copy(step.message, "Message", messageRef.current))) return
      try {
        const outcome = await announceFee(step.paymentId, channel, step.templateId)
        if (outcome.status === "done") {
          if (channel === "whatsapp" && step.whatsappHref) {
            sentToWhatsApp(tab, step.whatsappHref, "Announce in group", "pick the parents’ group there.", "Recorded. Pick the parents’ group in WhatsApp.", from)
          } else finished("Recorded. Paste the message in the parents’ group.")
        } else {
          tab?.close()
          toast(outcome.message, { tone: "bad" })
        }
      } catch {
        tab?.close()
        toast(STEP_LOST, { tone: "bad" })
      }
    })
  }

  function take(row: ActivityView, step: ActivityStep) {
    if (step.type === "remind") remind(step.requestId)
    else if (step.type === "proof") openProof(row, step.requestId)
    else if (step.type === "announce") openSheet(row, { mode: "announce", step })
  }

  // The Next column's outlined button, or the sheet's wide one.
  function stepButton(row: ActivityView, step: ActivityStep, wide = false) {
    if (step.type === "link") {
      return (
        <ButtonLink href={step.href} variant={wide ? undefined : "ghost"} size={wide ? "wide" : "small"} wrap={!wide} chevron={wide} onClick={(event) => event.stopPropagation()}>
          {step.label}
        </ButtonLink>
      )
    }
    return (
      <Button
        variant={wide ? undefined : "ghost"}
        size={wide ? "wide" : "small"}
        wrap={!wide}
        pending={step.type === "remind" && stepping}
        onClick={(event) => {
          event.stopPropagation()
          take(row, step)
        }}
      >
        {step.label}
      </Button>
    )
  }

  const facts = (row: ActivityView): KeyValueItem[] => [
    { key: "Who", value: row.who },
    { key: "About", value: row.about ?? "-" },
    { key: "What happened", value: row.details },
    ...(row.recordedBy ? [{ key: "Recorded by", value: row.recordedBy }] : []),
    ...(row.done ? [{ key: "Done", value: row.done }] : []),
  ]

  const onToday = shown.day === today
  const firstWaiting = shown.rows.findIndex((row) => row.waiting)

  const sheetView = sheet.view
  let sheetTitle = open?.task ?? ""
  let sheetHint = open ? `${sheetTime(open.time, shown.day, today)} · ${whoLine(open)}` : undefined
  let sheetBody = open && (
    <>
      <KeyValueList items={facts(open)} />
      {open.note && (
        <Note tone={open.note.tone} icon={open.note.tone === "wait" ? "alert" : open.note.tone === "good" ? "check" : "info"} className="al-sheet-note">
          {open.note.text}
        </Note>
      )}
    </>
  )
  let sheetFoot = open && (
    <>
      {open.action && stepButton(open, open.action, true)}
      {open.more && (
        <Button variant="ghost" size="wide" onClick={() => open.more && take(open, open.more)}>
          {open.more.label}
        </Button>
      )}
      <Button variant="ghost" size="wide" onClick={closeSheet}>
        Close
      </Button>
    </>
  )
  const back = (
    <Button variant="ghost" size="wide" onClick={() => setSheet((now) => ({ ...now, view: { mode: "details" } }))}>
      Back
    </Button>
  )

  if (open && sheetView.mode === "proof") {
    const { draft, sms } = sheetView
    sheetTitle = "Ask the parents for proof"
    // Once the SMS is shown, its body names the whole direct number; the masked one would differ when WhatsApp is another number.
    sheetHint = draft ? `To ${draft.to}${!sms && draft.maskedPhone ? ` · ${draft.maskedPhone}` : ""}` : whoLine(open)
    sheetBody = sms ? (
      <div className="al-msg">
        <p className="al-msg-k">
          SMS to <span ref={numberRef}>{sms.phone}</span>
        </p>
        <p ref={messageRef} className="al-msg-t">
          {sms.text}
        </p>
        <ButtonRow>
          <Button variant="ghost" size="small" icon="copy" onClick={() => copy(sms.text, "SMS", messageRef.current)}>
            Copy the SMS
          </Button>
          <Button variant="ghost" size="small" icon="copy" onClick={() => copy(sms.phone, "Number", numberRef.current)}>
            Copy the number
          </Button>
        </ButtonRow>
      </div>
    ) : sheetView.error ? (
      <Note tone="bad" role="alert">
        {sheetView.error}
      </Note>
    ) : !draft ? (
      <p className="al-msg-k" role="status">
        Getting the message ready…
      </p>
    ) : (
      <div className="al-msg">
        <p className="al-msg-k">{draft.whatsapp ? "WhatsApp message" : "SMS"}</p>
        <p className="al-msg-t">{draft.whatsapp ? draft.whatsapp.text : draft.sms.text}</p>
        {!draft.whatsapp && <p className="al-msg-k">This family has no WhatsApp number on file, so it goes by SMS.</p>}
      </div>
    )
    sheetFoot = sms ? (
      <Button variant="ghost" size="wide" onClick={closeSheet}>
        Done
      </Button>
    ) : (
      <>
        {draft?.whatsapp && (
          <Button size="wide" pending={stepping} onClick={(event) => sendProofByWhatsApp(sheetView.requestId, event.currentTarget)}>
            Send through WhatsApp
          </Button>
        )}
        {draft && (
          <Button variant="ghost" size="wide" pending={stepping} onClick={() => sendProofBySms(sheetView.requestId)}>
            {draft.whatsapp ? "Send SMS instead" : "Send SMS"}
          </Button>
        )}
        {back}
      </>
    )
  } else if (open && sheetView.mode === "announce") {
    const { step } = sheetView
    sheetTitle = "Announce in group"
    sheetHint = whoLine(open)
    sheetBody = (
      <div className="al-msg">
        <p className="al-msg-k">Message for the parents’ WhatsApp group</p>
        <p ref={messageRef} className="al-msg-t">
          {step.message}
        </p>
        <Note tone="info" icon="info" className="al-sheet-note">
          Name and class only. Never the amount.
        </Note>
      </div>
    )
    sheetFoot = (
      <>
        {step.whatsappHref && (
          <Button size="wide" pending={stepping} onClick={(event) => announce(step, "whatsapp", event.currentTarget)}>
            Announce in group
          </Button>
        )}
        <Button variant="ghost" size="wide" icon="copy" pending={stepping} onClick={(event) => announce(step, "copy", event.currentTarget)}>
          Copy message
        </Button>
        {back}
      </>
    )
  } else if (open && sheetView.mode === "blocked") {
    sheetTitle = sheetView.title
    sheetHint = whoLine(open)
    sheetBody = (
      <StatusLine tone="good">
        Recorded. The browser blocked the WhatsApp tab:{" "}
        <a href={sheetView.link} target="_blank" rel="noopener noreferrer" className="kit-link">
          open WhatsApp
        </a>{" "}
        and {sheetView.then}
      </StatusLine>
    )
    sheetFoot = (
      <Button variant="ghost" size="wide" onClick={closeSheet}>
        Done
      </Button>
    )
  }

  return (
    <Card className="hm-al" aria-labelledby={headingId}>
      <CardHead
        titleId={headingId}
        title="Activity log"
        actions={
        <DateChoice
          label="Day shown"
          value={view.day === today ? "" : view.day}
          onChange={pickDay}
          formatDay={formatDate}
          today={today}
          anyLabel="Today"
          max={today}
          className="al-day"
        />
        }
      />
      {shown.total === 0 ? (
        <EmptyState
          illustration={onToday ? "done" : "inbox"}
          title={onToday ? "Nothing yet today" : "Nothing on this day"}
          hint={`No student activity on ${dayInWords(shown.day)}.`}
          className="al-empty"
        />
      ) : (
        <>
          <LogList busy={pending}>
            {shown.rows.map((row, index) => (
              <LogRow
                key={row.key}
                before={index === firstWaiting ? "Still waiting from earlier days" : undefined}
                time={row.time}
                icon={row.icon}
                title={row.task}
                caption={whoLine(row)}
                openLabel={`${row.task}, ${whoLine(row)}. Open the details`}
                details={row.details}
                end={row.action ? stepButton(row, row.action) : undefined}
                done={row.done}
                onOpen={() => openSheet(row)}
              />
            ))}
          </LogList>
          <Pagination
            label="Activity pages"
            page={shown.page}
            pageCount={shown.pageCount}
            onPage={goTo}
            previousLabel="Previous page"
            nextLabel="Next page"
            className="al-pg"
          />
        </>
      )}
      {error && (
        <Note tone="bad" role="alert">
          {error}
        </Note>
      )}
      <Sheet
        open={sheet.open}
        onOpenChange={(next) => {
          if (!next) closeSheet()
        }}
        placement="side"
        title={sheetTitle}
        hint={sheetHint}
        closeLabel="Close"
        foot={sheetFoot}
      >
        {sheetBody}
      </Sheet>
    </Card>
  )
}
