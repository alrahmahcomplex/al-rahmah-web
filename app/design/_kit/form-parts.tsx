"use client"

import { useId, useRef, useState } from "react"

import {
  Button,
  ButtonRow,
  Calendar,
  Card,
  Checkbox,
  DateField,
  DateTimeField,
  Disclosure,
  Field,
  FieldPair,
  FieldGroup,
  FieldLegend,
  FieldStack,
  FilePicker,
  FieldHint,
  FilterPopover,
  InPlaceForm,
  NamedField,
  RoundButton,
  Select,
  Sheet,
  SubHeading,
  Switch,
  SwitchValue,
  Tabs,
  TextArea,
  TextLines,
  toast,
} from "@/components/kit"
import { addDays, mondayOf } from "@/components/kit/dates"

// The prototype's Design system card "Form parts on the student's record"
// and its "See them in a sheet" button (version 18, #358), with its words and
// example data. The card is one plain form: every part in it is uncontrolled,
// so the browser tests can read what it would post. Nothing is saved.

const TABS = [
  ["Overview", ""],
  ["Interview", "interview"],
  ["School fee", "school-fee"],
  ["Follow-ups", "follow-ups"],
  ["Discounts", "discounts"],
] as const

const PAYMENT_TYPES = ["Full payment", "Initial deposit", "First instalment", "Second instalment", "Third instalment"].map((t) => ({ value: t, label: t }))
const WHY_NOT = [
  "Enrolled elsewhere",
  "Family changed plans",
  "Fees or cost",
  "Fee payment not completed",
  "No seat available",
  "Did not pass interview",
  "Unreachable after follow-up",
  "School decision",
  "Other",
].map((t) => ({ value: t, label: t }))
// The Reports panel filter's own words and choices (app/staff/reports/_dashboard/panel-filter.tsx).
const PERIODS = [
  { value: "all", label: "All time" },
  { value: "date", label: "Date" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
]
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const DEMO_MONTHS = MONTH_NAMES.map((label, i) => ({ value: String(i + 1).padStart(2, "0"), label }))
const DEMO_YEARS = ["2025", "2026", "2027"].map((value) => ({ value, label: value }))

// The Audit filter's "Who" (app/staff/audit/page.tsx): "" is a real choice, "Anyone".
const WHO = [
  { value: "", label: "Anyone" },
  { value: "system", label: "System" },
  { value: "public_form", label: "Admission form" },
  { value: "workbook_import", label: "Workbook import" },
]

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const short = (day: string) => `${+day.slice(8)} ${MONTHS[+day.slice(5, 7) - 1]}`
const WHY_HINT = "Optional. Anything the reason alone doesn’t say."

// The tabs link to this page, wherever it is served (design. or /design).
const tabHref = (page: string, key: string) => (key ? `${page}?tab=${key}` : page)

// No label above a box (owner, 2 Dec 2026): the box carries its own words or
// name; a hint stays under it.
function Hinted({ hint, hintId, children }: { hint?: string; hintId?: string; children: React.ReactNode }) {
  return (
    <FieldGroup>
      {children}
      {hint && <FieldHint id={hintId}>{hint}</FieldHint>}
    </FieldGroup>
  )
}

/** The prototype's "See them in a sheet": the Decline sheet with a choice list and long text. */
function DeclineSheet() {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [note, setNote] = useState("")
  const [missing, setMissing] = useState(false)
  const reasonRef = useRef<HTMLButtonElement>(null)
  const ids = { reason: useId(), note: useId(), hint: useId() }

  const go = () => {
    if (!reason) {
      setMissing(true)
      reasonRef.current?.focus()
      return
    }
    setOpen(false)
    toast("Prototype: the next step asks you to confirm, as it does today.")
  }

  return (
    <>
      <Button
        variant="ghost"
        size="small"
        style={{ alignSelf: "flex-start" }}
        onClick={() => {
          setReason("")
          setNote("")
          setMissing(false)
          setOpen(true)
        }}
      >
        See them in a sheet
      </Button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Decline Yusuf Ali Hassan"
        hint="DMSN-90005 · Applied. Say why the family or the school won’t go ahead."
        closeLabel="Close"
        foot={
          <>
            <Button size="wide" onClick={go}>
              Continue
            </Button>
            <Button variant="ghost" size="wide" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </>
        }
      >
        <Hinted>
          <Select
            ref={reasonRef}
            id={ids.reason}
            placeholder="Reason"
            aria-label="Reason"
            options={WHY_NOT}
            value={reason}
            onValueChange={(next) => {
              setReason(next)
              setMissing(false)
            }}
            // As the prototype: no sentence, the pill turns invalid and takes focus.
            invalid={missing}
          />
        </Hinted>
        <Hinted hint={reason === "Other" ? "Required for Other." : WHY_HINT} hintId={ids.hint}>
          <TextArea id={ids.note} placeholder="Explanation" aria-label="Explanation" value={note} onChange={(event) => setNote(event.target.value)} aria-describedby={ids.hint} />
        </Hinted>
      </Sheet>
    </>
  )
}

/** The calendar sitting open with a week chosen, and the sentence under it. */
function WeekPart({ today }: { today: string }) {
  const [day, setDay] = useState(today)
  const monday = mondayOf(day)
  const sunday = addDays(monday, 6)
  return (
    <FieldGroup>
      <FieldLegend id="kp-week-l">Week</FieldLegend>
      <Calendar mode="week" label="Week" value={day} onPick={setDay} />
      <p className="kit-spec" aria-live="polite" data-week={monday}>
        {`Chosen: ${short(monday)} to ${short(sunday)} ${sunday.slice(0, 4)}`}
      </p>
    </FieldGroup>
  )
}

/**
 * `today` is Tanzania's date, read in the browser once the page is live (the
 * page itself is static), `page` the page's own address and `tab` its ?tab=.
 */
export function FormPartsCard({ page, tab, today }: { page: string; tab: string; today: string }) {
  const [filters, setFilters] = useState([false, true])
  const current = TABS.find(([, key]) => key === tab) ?? TABS[0]
  const ids = { pay: useId(), paid: useId(), paidHint: useId(), at: useId(), why: useId(), whyHint: useId(), ends: useId() }

  return (
    <Card stack id="form-parts" title="Form parts on the student’s record" data-bento="full">
      <p className="kit-spec">
        Ten parts the student’s record and the other screens need. Each one borrows a look already on this page. Lists and the calendar open in our own popups,
        never the browser’s grey ones.
      </p>
      <form className="kp-fpg" data-kit-form="form-parts" onSubmit={(event) => event.preventDefault()}>
        <FieldStack className="kp-fpc">
          <SubHeading>Tabs</SubHeading>
          <Tabs label="Student record sections" scroll={false} tabs={TABS.map(([label, key]) => ({ label, href: tabHref(page, key) }))} current={tabHref(page, current[1])} />
          <p className="kit-spec">Showing: {current[0]}</p>
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading>Choice list</SubHeading>
          <Hinted>
            <Select id={ids.pay} name="payment_type" required placeholder="Payment type" aria-label="Payment type" options={PAYMENT_TYPES} />
          </Hinted>
          <p className="kit-spec">Hover is Lavender Mist. The chosen item is Lavender Whisper with indigo words and an indigo tick.</p>
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading>Date</SubHeading>
          <Hinted hint="The day the family paid: today or earlier." hintId={ids.paidHint}>
            <DateField id={ids.paid} label="Paid on" name="paid_on" required max={today} aria-describedby={ids.paidHint} />
          </Hinted>
          <Hinted>
            <DateTimeField id={ids.at} label="When" icon="clock" name="contacted_at" defaultValue={`${today}T14:30`} max={`${today}T23:59`} />
          </Hinted>
          <p className="kit-spec">Type the date, or pick it from the calendar. Days that are not allowed are greyed out. A time is typed on the 24-hour clock.</p>
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading>Long text</SubHeading>
          <Hinted hint={WHY_HINT} hintId={ids.whyHint}>
            <TextArea id={ids.why} name="explanation" placeholder="Explanation" aria-label="Explanation" aria-describedby={ids.whyHint} />
          </Hinted>
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading>Checkbox</SubHeading>
          <div>
            <Checkbox
              name="pre_form_one"
              label="Pre-Form One programme"
              hint="Select when the family takes up the programme before Form 1. Its fee is charged on its own."
            />
            <Checkbox name="has_sibling" label="Has a sibling already at Al-Rahmah" defaultChecked />
          </div>
          <p className="kit-spec">A checkbox is saved with its form.</p>
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading>Switch</SubHeading>
          <div>
            <Switch label="Example switch, off" />
            <Switch label="Example switch, on" defaultChecked />
            <SwitchValue>AMINA HAMISI JUMA, STD 3</SwitchValue>
          </div>
          <p className="kit-spec">
            A switch takes effect at once, with no Save button. A value chosen with it goes under its words (<code>SwitchValue</code>): 14.5px Ink, lined up with
            the words. Used on one screen: the applicant record&apos;s prior sibling.
          </p>
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading>Week</SubHeading>
          <WeekPart today={today} />
          <p className="kit-spec">Inside a filter the calendar sits open. Any day chooses its week, Monday to Sunday.</p>
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading>Fold-open section</SubHeading>
          <Disclosure label="History">
            <p className="kit-spec">No changes yet.</p>
          </Disclosure>
          <Disclosure variant="boxed" label="More options">
            <Hinted>
              <DateField id={ids.ends} label="Ends on" name="ends_on" />
            </Hinted>
          </Disclosure>
          <p className="kit-spec">The chevron turns and the content folds open under it.</p>
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading>File</SubHeading>
          <FilePicker
            name="file"
            accept=".csv,text/csv"
            title="Drop the CSV here or choose a file"
            hint="Up to 1,000 rows. Nothing is saved until you confirm."
            chooseLabel="Choose file"
            inputLabel="CSV file"
          />
          <p className="kit-spec">Once a file is chosen, its name shows in place of the first line.</p>
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading>Filter button</SubHeading>
          <div className="kp-rowx">
            {filters.map((on, i) => (
              <RoundButton
                key={i}
                icon="filter"
                label="Filter Visited applicants"
                size={40}
                on={on}
                onClick={() => setFilters(filters.map((f, j) => (j === i ? !f : f)))}
              />
            ))}
          </div>
          <p className="kit-spec">One colour at rest. Two colours on a lavender circle while a filter is on.</p>
        </FieldStack>
      </form>
      <DeclineSheet />
    </Card>
  )
}

// The agents' Home example: fixed years, so the page never reads the clock.
const YEARS = [
  { value: "2027", label: "2027", hint: "now · 14 students" },
  { value: "2026", label: "2026", hint: "9 students" },
]

/**
 * The year chip (`Select size="chip"`): the choice list as a line chip at a
 * card's top right, as the agents' "Where your families are" card holds the
 * admission year (28 Nov 2026).
 */
export function YearChipCard() {
  const [year, setYear] = useState("2027")
  return (
    <Card stack id="year-chip" title="Year chip">
      <div className="kp-rowx kp-year-head">
        <b className="kit-card-title">Where your families are</b>
        <Select size="chip" aria-label="Admission year" placeholder="Admission year" options={YEARS} value={year} onValueChange={setYear} />
      </div>
      <p className="kit-spec" aria-live="polite" data-year={year}>
        Showing {year}.
      </p>
    </Card>
  )
}

/**
 * The choice list inside a kit FilterPopover, as the Reports panel filters hold it
 * (#331), with the Reports panel's words; then the Audit filter's "Who",
 * whose "Anyone" posts the empty string, in a plain form.
 */
export function ListInPopoverCard() {
  const [period, setPeriod] = useState("all")
  const [month, setMonth] = useState("09")
  const [year, setYear] = useState("2026")
  const id = useId()
  const whoId = useId()
  const fromId = useId()
  return (
    <Card stack id="popover-list" title="Choice list in a popover">
      <div className="kp-rowx">
        <FilterPopover label="Filter Visited applicants" on={period !== "all"} title="Visited applicants">
          <div>
            <Select id={id} prefix="Period" aria-label="Period" options={PERIODS} value={period} onValueChange={setPeriod} />
          </div>
          {/* Month or Year picked: the two choice lists share a row (FieldPair), as on Reports. */}
          {(period === "month" || period === "year") && (
            <FieldPair>
              {period === "month" && <Select aria-label="Month" options={DEMO_MONTHS} value={month} onValueChange={setMonth} />}
              <Select aria-label="Year" options={DEMO_YEARS} value={year} onValueChange={setYear} />
            </FieldPair>
          )}
        </FilterPopover>
      </div>
      {/* As the Audit filter: a plain GET form, sent by the browser with no handler of ours. */}
      <FieldStack as="form" method="get" className="kp-fpc" data-kit-form="who" aria-label="Filter the audit">
        <FieldGroup>
          <DateField id={fromId} label="From" name="from" />
        </FieldGroup>
        <FieldGroup>
          <Select id={whoId} prefix="Who" aria-label="Who" name="actor" defaultValue="" options={WHO} />
        </FieldGroup>
        <Button type="submit" size="small" style={{ alignSelf: "flex-start" }}>
          Apply
        </Button>
      </FieldStack>
    </Card>
  )
}

/** A form's fields 12px apart (`FieldStack`), and short lines read as one block (`TextLines`). */
export function FieldStackCard() {
  const id = useId()
  return (
    <Card stack id="field-stack" title="Fields in a form">
      <FieldStack as="form" narrow aria-label="Record visit" onSubmit={(event) => event.preventDefault()}>
        <DateField id={`${id}-date`} label="Visit date" />
        <FieldGroup>
          <TextArea aria-label="Notes" placeholder="Notes" rows={2} aria-describedby={`${id}-notes-hint`} />
          <FieldHint id={`${id}-notes-hint`}>What the family said at the door.</FieldHint>
        </FieldGroup>
        <ButtonRow>
          <Button type="submit" size="small">
            Save
          </Button>
        </ButtonRow>
      </FieldStack>
      <p className="kit-spec">
        <code>FieldStack</code>: a form&rsquo;s fields, 12px apart; <code>as=&quot;form&quot;</code> makes the stack the form. <code>narrow</code>{" "}
        keeps it at most 36rem on a card and the sheet&rsquo;s width in a sheet, as the applicant record&rsquo;s forms. <code>start</code> keeps its
        words at the start inside a centred card. A sheet&rsquo;s other parts
        stack in the sheet, and a card&rsquo;s parts in its <code>CardStack</code>, both 14px apart; <code>CardStack narrow</code> keeps a card&rsquo;s parts at most 36rem (the School fee card, Group links);{" "}
        <code>narrow=&quot;centre&quot;</code> also centres it, for a page of one small card (the agents&apos; app&apos;s waiting, welcome and switched-off cards).
      </p>
      <p className="kit-spec">
        <code>FieldGroup</code>: one field and the lines under it, its hint, its error or its save&rsquo;s status line, 6px apart.{" "}
        <code>as=&quot;form&quot;</code> when the field is the whole form (the sibling proof note).
      </p>
      <FieldPair collapse>
        <Field size="compact" alignStart aria-label="Full name" placeholder="Full name" />
        <Field size="compact" alignStart icon="mail" type="email" aria-label="Email" placeholder="Email" />
      </FieldPair>
      <p className="kit-spec">
        <code>FieldPair</code>: two boxes sharing a row, 8px apart. <code>collapse</code> puts them one under another under 640px, 12px apart, as
        a form&rsquo;s fields (Staff and roles&rsquo; Invite someone).
      </p>
      <TextLines>
        <p className="kit-text">
          <span className="kit-strong">applicants.xlsx</span> <span className="kit-small">· 24 rows checked</span>
        </p>
        <p className="kit-small">Only new rows are saved.</p>
      </TextLines>
      <p className="kit-spec">
        <code>TextLines</code>: short lines that read as one block, 2px apart (Import applicants&rsquo; review).
      </p>
    </Card>
  )
}

/**
 * The form that opens in place on a record's card (`InPlaceForm`, #508 step 7):
 * the record's Edit fee, Record visit and Record payment all take this look.
 */
export function InPlaceFormCard() {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <Card stack id="in-place-form" title="Form in place">
      <div>
        <Button variant="ghost" size="small" aria-expanded={open} onClick={() => setOpen(true)}>
          Edit fee
        </Button>
        {open && (
          <InPlaceForm
            aria-label="Edit fee"
            onSubmit={(event) => {
              event.preventDefault()
              setOpen(false)
              toast("Fee saved.")
            }}
          >
            <NamedField id={`${id}-fee`} name="Fee" icon="fees" unit="TZS" inputMode="numeric" defaultValue="1,200,000" aria-describedby={`${id}-fee-hint`} />
            <FieldHint id={`${id}-fee-hint`}>The fee for the whole year.</FieldHint>
            <TextArea aria-label="Reason" placeholder="Reason" rows={2} />
            <ButtonRow>
              <Button type="submit" size="small">
                Save
              </Button>
              <Button variant="ghost" size="small" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </ButtonRow>
          </InPlaceForm>
        )}
      </div>
      <p className="kit-spec">
        <code>InPlaceForm</code>: under a dashed line, 14px below it, its parts 14px apart, at most 36rem wide (a sheet&apos;s full
        width inside a sheet). Save and Cancel sit 8px apart on the left (<code>ButtonRow</code>). A short confirm in place stays
        the centred <code>InlineEditor</code>; under a row of buttons in an <code>InPlaceForm as=&quot;section&quot;</code> it opens 14px below them
        (Promo codes).
      </p>
    </Card>
  )
}
