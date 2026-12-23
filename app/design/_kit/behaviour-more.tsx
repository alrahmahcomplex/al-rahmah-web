"use client"

import { useRef, useState } from "react"

import {
  Button,
  Card,
  Checkbox,
  ChipButtons,
  DateField,
  Field,
  LiveAnnouncer,
  NamedField,
  Note,
  selectToCopy,
  Sheet,
  TextArea,
  TextLinkTo,
  toast,
  useAnnouncer,
  useCountdown,
  useFreshOpen,
  useFreshState,
  useLatestAnswer,
  useLatestPick,
  useOpenWithToday,
} from "@/components/kit"
import { formatSeconds, localMobile } from "@/lib/format"
import { orLost, SAVE_LOST } from "@/lib/save"
import { formatDate, formatDateIn, tanzaniaToday } from "@/lib/school-calendar"

// The Behaviours added in #508 step 4 (prototype 3BuSHY7LVKGheNjpUWHJ3h):
// helpers that came into the kit or lib/, and parts used on one screen, so
// the next screen that needs one finds it. A card runs its helper where the
// design site can; the rest say what it does and where. Fixture data only.

/** One helper's output: its call in mono on the left, what it gives on the right. */
function Out({ call, children }: { call: string; children: React.ReactNode }) {
  return (
    <div className="kit-out">
      <span>{call}</span>
      <output>{children}</output>
    </div>
  )
}

const wait = (ms: number) => new Promise((done) => window.setTimeout(done, ms))

// ---------- Formatting ----------

export function LocalFormatsCard() {
  const [phone, setPhone] = useState("+255712345678")
  const [day, setDay] = useState("2026-08-06")
  const [seconds, setSeconds] = useState("42")
  const date = /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null
  const left = Number(seconds)
  return (
    <Card stack id="local-formats" title="Local mobile, days and seconds">
      <NamedField id="b-local-phone" name="Mobile" icon="phone" size="compact" words value={phone} onChange={(e) => setPhone(e.target.value)} />
      <NamedField id="b-local-day" name="Day" icon="calendar" size="compact" words value={day} onChange={(e) => setDay(e.target.value)} />
      <NamedField id="b-local-seconds" name="Seconds" icon="clock" size="compact" words inputMode="numeric" value={seconds} onChange={(e) => setSeconds(e.target.value)} />
      <div className="kit-outs">
        <Out call="localMobile(p)">{localMobile(phone) || "–"}</Out>
        <Out call="formatDate(d)">{date ? formatDate(date) : "–"}</Out>
        <Out call={`formatDateIn(d, "sw")`}>{date ? formatDateIn(date, "sw") : "–"}</Out>
        <Out call="formatSeconds(s)">{Number.isInteger(left) && left >= 0 ? formatSeconds(left) : "–"}</Out>
      </div>
      <p className="kit-spec">
        <code>localMobile</code> and <code>formatSeconds</code> from <code>lib/format.ts</code>; <code>formatDate</code> and <code>formatDateIn</code> from{" "}
        <code>lib/school-calendar.ts</code>. A mobile as people here write it, a date-only day in English or Kiswahili (the agents app), and a
        countdown&apos;s seconds.
      </p>
    </Card>
  )
}

// ---------- Saving and lookups ----------

type Saved = { status: "saved" } | { status: "refused"; message: string }

export function LostSaveCard() {
  const [lose, setLose] = useState(false)
  const [saving, setSaving] = useState(false)
  const [answer, setAnswer] = useState<Saved | null>(null)
  async function save() {
    setSaving(true)
    setAnswer(null)
    const outcome = await orLost<Saved>(
      async () => {
        await wait(500)
        if (lose) throw new TypeError("Failed to fetch")
        return { status: "saved" }
      },
      { status: "refused", message: SAVE_LOST },
    )
    setAnswer(outcome)
    setSaving(false)
  }
  return (
    <Card stack id="lost-save" title="A save that can be lost">
      <Checkbox id="b-lose" checked={lose} onCheckedChange={setLose} label="Lose the connection on the way" />
      <div className="kp-rowx">
        <Button size="small" pending={saving} onClick={() => void save()}>
          Save
        </Button>
      </div>
      {answer && (
        <Note tone={answer.status === "saved" ? "good" : "bad"} role="status">
          {answer.status === "saved" ? "Saved." : answer.message}
        </Note>
      )}
      <p className="kit-spec">
        <code>orLost(action, lost)</code> from <code>lib/save.ts</code>: a request that throws gives the save&apos;s own refusal. A lost save never says it
        failed; it says to check, because it may have gone through. Nothing is sent here.
      </p>
    </Card>
  )
}

const TAKEN = ["AAN-132", "ZRM-401", "PROMO27"]

export function LatestAnswerCard() {
  const [code, setCode] = useState("")
  const key = code.trim().toUpperCase()
  const answer = useLatestAnswer(
    key,
    key !== "",
    async () => {
      await wait(200 + Math.random() * 1300)
      return TAKEN.includes(key) ? `${key} is taken.` : `${key} is free.`
    },
    "Could not check just now.",
    300,
  )
  return (
    <Card stack id="latest-answer" title="A lookup that keeps the latest answer">
      <Field id="b-latest" size="compact" aria-label="Promo code" placeholder="Promo code" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
      <p className="kit-spec" role="status">
        {key === "" ? "Type a code. AAN-132 is taken." : (answer ?? "Checking…")}
      </p>
      <p className="kit-spec">
        <code>useLatestAnswer(key, ask, load, lost, 300)</code> from the kit asks 0.3 s after the typing stops. Answers here take 0.2 to 1.5 s, at random; one
        for older letters that arrives late is dropped.
      </p>
    </Card>
  )
}

export function LatestRequestCard() {
  return (
    <Card stack id="latest-request" title="Latest request wins">
      <p className="kit-spec">
        A pattern, not one helper. Each ask takes the next number from a ref; when an answer comes, it is used only if its number is still the latest, so a
        slow answer to an older search never replaces a newer one. A check whose details changed while it ran drops its answer the same way.
      </p>
      <p className="kit-spec">
        Used by, among others, Home&apos;s family search, the top bar search, Check-in&apos;s Discount code check and Add agent&apos;s check, each shaped to its screen.{" "}
        <code>useLatestAnswer</code> does the same for a new lookup as the person types.
      </p>
    </Card>
  )
}

const PERIODS = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
]

export function LatestPickCard() {
  // The page's value, as a loaded page would bring it. Each pick's page takes 0.3 to 1.5 s, at random, and the pages
  // arrive in the order picked, as the router brings them.
  const [arrived, setArrived] = useState("week")
  const [shown, pick] = useLatestPick(arrived, (value) => value)
  const lastArrival = useRef(0)
  return (
    <Card stack id="latest-pick" title="A filter that keeps the latest pick">
      <ChipButtons
        label="Period"
        align="start"
        options={PERIODS}
        value={shown}
        onChange={(next) => {
          if (!pick(next)) return
          const at = Math.max(Date.now() + 300 + Math.random() * 1200, lastArrival.current + 100)
          lastArrival.current = at
          window.setTimeout(() => setArrived(next), at - Date.now())
        }}
      />
      <p className="kit-spec" role="status">
        Page shown: {PERIODS.find((p) => p.value === arrived)?.label}
      </p>
      <p className="kit-spec">
        <code>useLatestPick(arrivedValue, keyOf)</code> from the kit: a pick shows at once, before its page arrives, so a second pick builds on the first. The
        page for an earlier pick, arriving while a later pick still loads, is passed over. Used on one screen: Reports&apos; panel filters and its Seats year.
      </p>
    </Card>
  )
}

export function OptimisticSaveCard() {
  return (
    <Card stack id="optimistic-save" title="Change at once, put back if refused">
      <p className="kit-spec">
        React&apos;s <code>useOptimistic</code>: the row changes the moment the button is pressed and goes back if the save is refused. Used on one screen:
        Promo codes (Pause and Resume).
      </p>
    </Card>
  )
}

export function TurnstileCard() {
  return (
    <Card stack id="turnstile" title="Security check">
      <p className="kit-spec">
        <code>TurnstileWidget</code> from <code>components/kit/turnstile-widget.tsx</code> (its own path) draws Cloudflare&apos;s check and stays hidden
        until it needs a click. Before sending, a form checks for <code>cf-turnstile-response</code> and calls <code>reveal()</code> when it is
        missing. Used by /apply, sign-in, Forgot password and the agent sign-up. In a form&apos;s <code>FieldStack</code> it takes{" "}
        <code>stack</code>, so the stack&apos;s 12px over it shows only while the check does. Not drawn here: it needs the site&apos;s key.
      </p>
    </Card>
  )
}

// ---------- Copy, share, download and drafts ----------

const FAMILY_MESSAGE = "Assalaam alaikum. AMINA HAMISI JUMA has a place in FORM 1 for 2027. Please pay the school fee by 15 January 2027. Al-Rahmah Complex, 0700 000 401."
const SHARE_LINK = "https://wa.me/?text=Apply%20with%20my%20code%20AAN-132"

export function BrowserSaysNoCard() {
  const box = useRef<HTMLTextAreaElement>(null)
  const [blocked, setBlocked] = useState(false)
  return (
    <Card stack id="browser-says-no" title="When the browser says no">
      <TextArea ref={box} aria-label="Message for the family" rows={3} readOnly value={FAMILY_MESSAGE} />
      <div className="kp-rowx">
        <Button
          variant="ghost"
          size="small"
          icon="copy"
          onClick={() => {
            selectToCopy(box.current)
            toast("Could not copy. The message is selected: copy it by hand.", { tone: "bad" })
          }}
        >
          Copy, as if refused
        </Button>
        <Button variant="ghost" size="small" icon="chat" onClick={() => setBlocked(true)}>
          Send, as if the tab is blocked
        </Button>
      </div>
      {blocked && (
        <Note tone="good" role="status">
          Sent.{" "}
          <TextLinkTo href={SHARE_LINK} external>
            Open WhatsApp
          </TextLinkTo>
        </Note>
      )}
      <p className="kit-spec">
        A refused copy: a red toast, and the text on screen selected (<code>copyWithToast(text, copied, failed, shown)</code>, or <code>copyText</code>{" "}
        then <code>selectToCopy</code>). A blocked tab: <code>sendTab</code> gives false, the step is still recorded, and the green line keeps an open
        WhatsApp link.
      </p>
    </Card>
  )
}

export function SaveFileCard() {
  return (
    <Card stack id="save-file" title="Saving a file">
      <p className="kit-spec">
        <code>saveFile(blob, fileName)</code> from <code>lib/download.ts</code> saves any file that isn&apos;t a CSV built in the browser (that is{" "}
        <code>downloadCsv</code>, used by the two imports). The browser lets go of the file a minute later, on every screen. Used by the Applicants
        export and Seats&apos; class picture. Not shown here: this card saves nothing.
      </p>
    </Card>
  )
}

export function BellSeenCard() {
  return (
    <Card stack id="bell-seen" title="What the bell has shown">
      <p className="kit-spec">
        <code>components/kit/shell/bell-seen.ts</code> keeps one time on the device, in localStorage: the last change the bell showed. Only a change newer
        than that counts as unread (<code>countUnreadRecent</code>, <code>openedAtFor</code>, <code>writeLastOpenedAt</code>). Used on one screen: the agents
        app. The staff bell forgets on reload.
      </p>
    </Card>
  )
}

// ---------- Lists and pages ----------

export function StepInAddressCard() {
  return (
    <Card stack id="step-in-address" title="A question in the address">
      <p className="kit-spec">
        A pattern, not one helper. The Admission form names its open question in the address (<code>?q=</code>): each new question adds a history
        entry, so a phone&apos;s Back goes to the question before, and a reload opens the same one. The Discount code from the latest Referral link is
        kept in a cookie (<code>discountCodeCookie</code> and <code>rememberedDiscountCode</code> from <code>lib/referral-link.ts</code>). Used on one
        screen: the Admission form.
      </p>
    </Card>
  )
}

export function ShellMemoryCard() {
  return (
    <Card stack id="shell-memory" title="The shell remembers">
      <p className="kit-spec">
        Cookies keep the sidebar folded or open and its open width, so a reload paints it as it was (<code>components/kit/shell/cookies.ts</code>,{" "}
        <code>sidebar-width.ts</code>). The stage keeps where it was scrolled for each history entry, so Back returns to the same place (
        <code>scroll-memory.ts</code>). Part of the kit shell: the staff and agents apps keep all of it; this site keeps only the scroll.
      </p>
    </Card>
  )
}

export function RememberedRowsCard() {
  return (
    <Card stack id="remembered-rows" title="Rows per page, remembered">
      <p className="kit-spec">
        <code>useRememberedRows(savedRows)</code> from the kit gives the rows per page this computer last picked in a Rows chip, kept in a cookie. The page
        reads the cookie for the first paint; <code>remember(next, show)</code> stores the pick, moves the list, then updates every list on the page. Not run
        here, so the staff lists keep your own pick.
      </p>
    </Card>
  )
}

export function ScrollToAnchorCard() {
  return (
    <Card stack id="scroll-to-anchor" title="A link to a place on a page">
      <p className="kit-spec">
        <code>&lt;ScrollToAnchor /&gt;</code> from the kit brings the element the address&apos;s <code>#anchor</code> names into view once the page is
        drawn. The top bar search opens a band, a class or a person this way.
      </p>
    </Card>
  )
}

export function CardScrollTopCard() {
  return (
    <Card stack id="card-scroll-top" title="Back to the top of a card">
      <p className="kit-spec">
        <code>scrollCardToTop(from)</code> from the kit takes a card whose body scrolls on its own back to its top, so a save&apos;s result shows.{" "}
        <code>from</code> is anything inside the card&apos;s body. Used on one screen: Staff and roles. A list that turns a page uses{" "}
        <code>scrollStageToTop()</code>.
      </p>
    </Card>
  )
}

// ---------- Sheets, focus and timing ----------

export function OpenWithTodayCard() {
  const form = useOpenWithToday(async () => {
    await wait(700)
    return tanzaniaToday()
  })
  return (
    <Card stack id="open-with-today" title="Open a form dated today">
      {form.today === null ? (
        <div className="kp-rowx">
          <Button size="small" pending={form.opening} onClick={form.open}>
            {form.opening ? "Opening…" : "Record a payment"}
          </Button>
        </div>
      ) : (
        <>
          <DateField id="b-today" label="Payment date" defaultValue={form.today} />
          <div className="kp-rowx">
            <Button variant="ghost" size="small" onClick={form.close}>
              Cancel
            </Button>
          </div>
        </>
      )}
      <p className="kit-spec">
        <code>useOpenWithToday(loadToday)</code> from the kit opens the form in place of its button, dated today in Tanzania as the server sees it. The
        button reads Opening… while it asks; here the ask takes 0.7 s.
      </p>
    </Card>
  )
}

export function FreshOpenCard() {
  const [open, setOpen] = useState(false)
  const fresh = useFreshOpen()
  const [note, setNote] = useFreshState(fresh.opening, "")
  return (
    <Card stack id="fresh-open" title="A sheet that starts afresh">
      <div className="kp-rowx">
        <Button
          variant="ghost"
          size="small"
          onClick={() => {
            fresh.start()
            setOpen(true)
          }}
        >
          Add a note
        </Button>
        <span className="kit-spec">Opened {fresh.opening} {fresh.opening === 1 ? "time" : "times"}</span>
      </div>
      <Sheet open={open} onOpenChange={setOpen} placement="centre" title="Add a note" closeLabel="Close">
        <TextArea aria-label="Note" placeholder="Type, close, then open it again" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </Sheet>
      <p className="kit-spec">
        <code>useFreshOpen()</code> counts the openings; <code>useFreshState(opening, initial)</code> starts again from <code>initial</code> on each one,
        while the sheet stays mounted. A form can also be a child keyed by <code>opening</code>. <code>useFreshState</code> is used by Request discount,
        the stream sheets and Recreate; <code>useFreshOpen</code> also by Adjust payment, the follow-up dialogs and Promo codes.
      </p>
    </Card>
  )
}

export function CountdownCard() {
  const [sentAt, setSentAt] = useState<number | null>(null)
  const left = useCountdown(sentAt ?? 0, sentAt === null ? 0 : 45)
  const waiting = sentAt !== null && left > 0
  return (
    <Card stack id="countdown" title="Send again, counting down">
      <div className="kp-rowx">
        <Button size="small" disabled={waiting} onClick={() => setSentAt(Date.now())}>
          {sentAt === null ? "Send the code" : waiting ? `Send again in ${formatSeconds(left)}` : "Send again"}
        </Button>
      </div>
      <p className="kit-spec">
        <code>useCountdown(sentAt, 45)</code> from the kit and <code>formatSeconds</code> from <code>lib/format.ts</code>. The agent sign-up&apos;s SMS
        step and Forgot password. Nothing is sent here.
      </p>
    </Card>
  )
}

export function LastShownCard() {
  return (
    <Card stack id="last-shown" title="Keeps its row while closing">
      <p className="kit-spec">
        <code>useLastShown(value)</code> from the kit gives the value, or the last one shown while it is null, so a side sheet keeps its title, words and
        buttons while it slides away.
      </p>
    </Card>
  )
}

export function KeyboardLandsCard() {
  return (
    <Card stack id="keyboard-lands" title="Where the keyboard lands">
      <p className="kit-spec">
        A new step or a result puts the keyboard on the sheet&apos;s title (<code>focusSheetTitle(from)</code>); Back puts it on the button that opened the
        step (<code>focusNextFrame(ref)</code>; <code>focusNextFrameInPlace</code> leaves the page where it is, as the Admission form&apos;s problems do). Pressing the chosen answer again moves on (<code>answerAgain(saved, onPick)</code>), and a part that folds
        open takes the keyboard after <code>afterFold()</code>. A field half under a sheet body&apos;s edge, or pushed down by a list arriving above it,
        scrolls just into sight with <code>keepShowing(field)</code> (Marketing Agents&apos; sheets). Two named waits: <code>START_OVER_WAIT</code> (0.46 s)
        before a cleared form starts again, and <code>FINISH_WAIT</code> (0.95 s) before a guided task&apos;s Finished screen (Register students). All from
        the kit.
      </p>
    </Card>
  )
}

export function SearchShortcutCard() {
  return (
    <Card stack id="search-shortcut" title="Shift+S to search">
      <p className="kit-spec">
        <code>useSearchShortcut(inputRef)</code> from the kit puts the keyboard in a search box on Shift+S, from anywhere the person isn&apos;t typing. Give
        the box <code>aria-keyshortcuts=&quot;Shift+S&quot;</code>. Used on one screen: the staff top bar search.
      </p>
    </Card>
  )
}

export function AnnouncerCard() {
  const { announcement, announce } = useAnnouncer()
  const [count, setCount] = useState(0)
  return (
    <Card stack id="announcer" title="Read out a change">
      <div className="kp-rowx">
        <Button
          variant="ghost"
          size="small"
          onClick={() => {
            const next = count + 1
            setCount(next)
            announce(next === 1 ? "1 sibling added." : `${next} siblings added.`)
          }}
        >
          Add a sibling
        </Button>
        <span className="kit-spec">A screen reader hears: {announcement || "nothing yet"}</span>
      </div>
      <LiveAnnouncer text={announcement} />
      <p className="kit-spec">
        <code>useAnnouncer()</code> gives <code>announce(text)</code> for a change the page makes by itself, and <code>&lt;LiveAnnouncer /&gt;</code> is the
        hidden region it fills. The region empties first, so the same words are read again. Used on the Admission form and Re-applications.
      </p>
    </Card>
  )
}

export function MotionProviderCard() {
  return (
    <Card stack id="motion-provider" title="Motion switched on">
      <p className="kit-spec">
        <code>MotionProvider</code> from <code>components/kit/motion-provider.tsx</code> (its own path) is the one place the <code>motion</code> library is
        switched on, with the person&apos;s reduced motion setting. Used by the staff and design layouts.
      </p>
    </Card>
  )
}
