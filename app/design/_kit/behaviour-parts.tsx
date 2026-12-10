"use client"

import Link from "next/link"
import { useRef, useState } from "react"
import { createPortal } from "react-dom"

import { useDesignBase } from "@/app/design/design-href"
import { LanguagePrompt } from "@/components/brand/language-prompt"
import { Icon } from "@/components/icons"
import { Button, Card, CodeText, copyWithToast, Field, FilterPills, NamedField, Sheet, TextArea, useLeaveGuard } from "@/components/kit"
import { downloadCsv } from "@/lib/download"
import { counted, firstLastInitials, formatCount, initials, spacedPhone, tzs, wholeTzs } from "@/lib/format"
import { pageAfter } from "@/lib/list-board"
import { tanzaniaClock, tanzaniaDay, tanzaniaDayMonth, tanzaniaTime } from "@/lib/school-calendar"
import { readTabItem, removeTabItem, tabStorage, writeTabItem } from "@/lib/tab-storage"
import { whatsAppShareHref } from "@/lib/whatsapp"

// The Behaviours group (#508 step 1, prototype Bt1bR1RH36eDL8ZqQtvqoj): what a
// screen does, not how it looks. Each card runs the shared helper itself, so
// the design site shows the real output. Fixture data only.

/** One helper's output: its call in mono on the left, what it gives on the right. */
function Out({ call, children }: { call: string; children: React.ReactNode }) {
  return (
    <div className="kit-out">
      <span>{call}</span>
      <output>{children}</output>
    </div>
  )
}

/** A helper that throws on odd input shows a dash, as a screen never would. */
function shown(make: () => string): string {
  try {
    return make()
  } catch {
    return "–"
  }
}

export function MoneyCard() {
  const [typed, setTyped] = useState("1284.6")
  const n = Number(typed.replaceAll(",", ""))
  const ok = typed.trim() !== "" && Number.isFinite(n)
  return (
    <Card stack id="money" title="Money and counts">
      <NamedField id="b-money" name="Type a number" icon="tag" size="compact" inputMode="decimal" value={typed} onChange={(e) => setTyped(e.target.value)} />
      <div className="kit-outs">
        <Out call="formatCount(n)">{ok ? formatCount(n) : "–"}</Out>
        <Out call="tzs(n)">{ok ? tzs(n) : "–"}</Out>
        <Out call="wholeTzs(n)">{ok ? wholeTzs(n) : "–"}</Out>
        <Out call={`counted(n, "family", "families")`}>{ok ? counted(n, "family", "families") : "–"}</Out>
      </div>
      <p className="kit-spec">
        From <code>lib/format.ts</code>. Commas every three digits; amounts start with TZS.
      </p>
    </Card>
  )
}

export function DatesCard() {
  const [typed, setTyped] = useState("2026-10-06T06:30:00Z")
  const ok = !Number.isNaN(new Date(typed).getTime())
  const at = (make: (at: string) => string) => (ok ? shown(() => make(typed)) : "–")
  return (
    <Card stack id="dates" title="Dates in Tanzania">
      <NamedField id="b-date" name="A moment (written in UTC)" icon="clock" size="compact" value={typed} onChange={(e) => setTyped(e.target.value)} />
      <div className="kit-outs">
        <Out call="tanzaniaTime(at)">{at(tanzaniaTime)}</Out>
        <Out call="tanzaniaDay(at)">{at(tanzaniaDay)}</Out>
        <Out call="tanzaniaDayMonth(at)">{at(tanzaniaDayMonth)}</Out>
        <Out call="tanzaniaClock(at)">{at(tanzaniaClock)}</Out>
      </div>
      <p className="kit-spec">
        From <code>lib/school-calendar.ts</code>. 06:30 UTC is 09:30 in Tanzania, whatever this computer&apos;s zone.
      </p>
    </Card>
  )
}

export function PhonesCard() {
  const [phone, setPhone] = useState("+255700000401")
  const [name, setName] = useState("ZAINABU ALI MSHAMU")
  return (
    <Card stack id="phones" title="Phones and initials">
      <NamedField id="b-phone" name="A stored phone" icon="phone" size="compact" words value={phone} onChange={(e) => setPhone(e.target.value)} />
      <NamedField id="b-name" name="A name" icon="user" size="compact" words value={name} onChange={(e) => setName(e.target.value)} />
      <div className="kit-outs">
        <Out call="spacedPhone(p)">{shown(() => spacedPhone(phone)) || "–"}</Out>
        <Out call="initials(name)">{shown(() => initials(name)) || "–"}</Out>
        <Out call="firstLastInitials(name)">{shown(() => firstLastInitials(name)) || "–"}</Out>
      </div>
      <p className="kit-spec">
        From <code>lib/format.ts</code>. Any number that isn&apos;t +255 and nine digits stays as stored.
      </p>
    </Card>
  )
}

export function CopyCard() {
  return (
    <Card stack id="copy" title="Copy">
      <div className="kp-rowx">
        <CodeText>AAN-132</CodeText>
        <Button variant="ghost" size="small" icon="copy" onClick={() => void copyWithToast("AAN-132", "Code copied", "Could not copy")}>
          Copy code
        </Button>
      </div>
      <p className="kit-spec">
        <code>copyWithToast(text, copied, failed)</code>: the toast says <b>Code copied</b>, or <b>Could not copy</b> when the browser refuses.
      </p>
    </Card>
  )
}

export function WhatsAppCard() {
  const [text, setText] = useState("Apply at Al-Rahmah with my code AAN-132: https://alrahmahcomplex.or.tz/apply?ref=AAN-132")
  const [steps, setSteps] = useState(false)
  return (
    <Card stack id="whatsapp" title="WhatsApp hand-off">
      <TextArea aria-label="The message" placeholder="The message" rows={2} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="kit-outs">
        <Out call="whatsAppShareHref(text)">{whatsAppShareHref(text)}</Out>
      </div>
      <div className="kp-rowx">
        <Button size="small" icon="chat" onClick={() => setSteps(true)}>
          Send on WhatsApp
        </Button>
        <span className="kit-spec" role="status">
          {steps ? "1. A blank tab opens in the click. 2. The server answers. 3. The tab goes to the wa.me link. (Not opened here.)" : ""}
        </span>
      </div>
      <p className="kit-spec">
        The tab opens inside the click (<code>openBlankTab</code>), so no pop-up blocker stops it; <code>sendTab</code> points it at the link when the
        server answers. Both from <code>lib/new-tab.ts</code>. Here nothing opens.
      </p>
    </Card>
  )
}

const CSV = "Admission Number,Student,Class\nAR-27-0142,AMINA HAMISI JUMA,FORM 1\nAR-27-0143,SALIM HAMISI JUMA,FORM 3\nAR-27-0120,ZAINAB OMARI SAID,STD 5\n"

export function DownloadsCard() {
  const [done, setDone] = useState("")
  return (
    <Card stack id="downloads" title="Downloads">
      <div className="kp-rowx">
        <Button
          variant="ghost"
          size="small"
          icon="download"
          onClick={() => {
            try {
              downloadCsv("applicants.csv", CSV)
              setDone("Saved applicants.csv: 3 rows.")
            } catch {
              setDone("This browser blocked the download.")
            }
          }}
        >
          Download applicants.csv
        </Button>
        <span className="kit-spec" role="status">
          {done}
        </span>
      </div>
      <p className="kit-spec">
        <code>downloadCsv(fileName, text)</code> from <code>lib/download.ts</code> adds the byte-order mark, so Excel shows names with accents. Three
        fixture rows.
      </p>
    </Card>
  )
}

const DRAFT_KEY = "design-behaviours-draft"

export function DraftsCard() {
  const [text, setText] = useState("")
  const [state, setState] = useState("")
  return (
    <Card stack id="drafts" title="Drafts">
      <TextArea
        aria-label="Note (typed text is kept as a draft)"
        placeholder="Note: type, then press Reload"
        rows={2}
        value={text}
        onChange={(e) => {
          const next = e.target.value
          setText(next)
          writeTabItem(DRAFT_KEY, () => (next === "" ? null : next))
          setState(tabStorage() ? (next ? "Draft kept in this tab." : "") : "This browser blocks storage: no draft, and nothing breaks.")
        }}
      />
      <div className="kp-rowx">
        <Button
          variant="ghost"
          size="small"
          icon="reset"
          onClick={() => {
            const kept = readTabItem(DRAFT_KEY, (raw) => raw)
            setText(kept ?? "")
            setState(kept ? "Reloaded: the draft came back from this tab's storage." : "No draft kept.")
          }}
        >
          Reload
        </Button>
        <Button
          variant="ghost"
          size="small"
          icon="trash"
          onClick={() => {
            removeTabItem(DRAFT_KEY)
            setText("")
            setState("Draft cleared.")
          }}
        >
          Clear the draft
        </Button>
      </div>
      <span className="kit-spec" role="status">
        {state}
      </span>
      <p className="kit-spec">
        Kept in this tab&apos;s storage (<code>writeTabItem</code> from <code>lib/tab-storage.ts</code>). Close the tab and it&apos;s gone. With storage blocked,
        the form works without a draft.
      </p>
    </Card>
  )
}

export function LeaveGuardCard() {
  const [name, setName] = useState("")
  const dirty = name !== ""
  const { leaving, leave, keepEditing } = useLeaveGuard(dirty)
  const base = useDesignBase()
  return (
    <Card stack id="leave-guard" title="Leave guard">
      <Field id="b-leave" aria-label="Family name" placeholder="Family name: type something, then leave" size="compact" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="kp-rowx">
        <Link href={`${base}/parts/list-address`} className="kit-link">
          Go to List state in the address
        </Link>
        <span className="kit-spec" role="status">
          {dirty ? "Unsaved changes" : ""}
        </span>
      </div>
      <p className="kit-spec">
        <code>useLeaveGuard(dirty)</code> from the kit. With unsaved changes, a link, the sidebar or Back asks first; closing the tab gets the browser&apos;s
        own question. Saved or untouched forms leave at once.
      </p>
      <Sheet
        open={leaving !== null && dirty}
        onOpenChange={(open) => !open && keepEditing()}
        placement="centre"
        title="Leave without saving?"
        hint="What you typed on this page will be lost."
        closeLabel="Close"
        foot={
          <>
            <Button
              variant="bad"
              size="wide"
              onClick={() => {
                if (leaving === null) return
                setName("")
                leave(leaving)
              }}
            >
              Leave
            </Button>
            <Button variant="ghost" size="wide" onClick={keepEditing}>
              Stay on this page
            </Button>
          </>
        }
      >
        {null}
      </Sheet>
    </Card>
  )
}

const STATUSES = [
  { value: "all", label: "All" },
  { value: "interviewed", label: "Interviewed" },
  { value: "paid", label: "Paid" },
] as const

type Status = (typeof STATUSES)[number]["value"]

export function ListAddressCard() {
  const [list, setList] = useState<{ status: Status; q: string; page: number }>({ status: "all", q: "", page: 1 })
  const change = (changes: { status?: Status; q?: string; page?: number }) =>
    setList((now) => ({ status: changes.status ?? now.status, q: changes.q ?? now.q, page: pageAfter(changes, now.page) }))
  const params = new URLSearchParams()
  if (list.status !== "all") params.set("status", list.status)
  // The box keeps what was typed; the address holds it trimmed.
  if (list.q.trim()) params.set("q", list.q.trim())
  if (list.page > 1) params.set("page", String(list.page))
  const query = params.toString()
  return (
    <Card stack id="list-address" title="List state in the address">
      <div className="kit-addr" aria-label="Address">
        <Icon name="lock" />
        <span>
          portal.alrahmahcomplex.or.tz/staff/applicants{query && <b>?{query}</b>}
        </span>
      </div>
      <FilterPills label="Status" options={[...STATUSES]} value={list.status} onChange={(status) => change({ status: status as Status })} />
      <Field id="b-list-q" size="search" icon="search" aria-label="Search a name" placeholder="Search a name" value={list.q} onChange={(e) => change({ q: e.target.value })} />
      <div className="kp-rowx">
        <Button variant="ghost" size="small" onClick={() => change({ page: list.page + 1 })}>
          Next page
        </Button>
      </div>
      <p className="kit-spec">
        Each change is written with <code>replaceState</code>: no new history entry, and a shared address opens the same list. A new search or filter
        starts at page 1 (<code>pageAfter</code> from <code>lib/list-board.ts</code>). Here the address above changes, not this page&apos;s.
      </p>
    </Card>
  )
}

export function LanguageCardCard() {
  const button = useRef<HTMLButtonElement>(null)
  const [opened, setOpened] = useState(0)
  return (
    <Card stack id="language-card" title="Language card">
      <p className="kit-spec">
        Opens over the whole page on a family&apos;s first visit. Only a pick closes it. In this demo a pick closes the card and <b>sets no cookie</b>, so
        the real form still asks.
      </p>
      <div className="kp-rowx">
        <Button ref={button} variant="ghost" size="small" icon="globe" onClick={() => setOpened((n) => n + 1)}>
          Show the language card
        </Button>
      </div>
      {/* Over the whole page, as on a form: out of the card, whose rise makes its own layer. */}
      {opened > 0 && createPortal(<LanguagePrompt key={opened} show demo language="sw" menuButtonRef={button} />, document.body)}
    </Card>
  )
}
