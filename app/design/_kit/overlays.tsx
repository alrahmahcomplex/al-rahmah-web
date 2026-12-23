"use client"

import { useEffect, useId, useRef, useState, type FormEvent } from "react"

import {
  ActionMenu,
  ActionMenuItem,
  AssigneePicker,
  BellFrame,
  Button,
  ButtonRow,
  Card,
  ChangePreview,
  ChangePreviewList,
  ChangePreviewNone,
  ChangePreviewRow,
  Checkbox,
  ChipButtons,
  ChoiceTiles,
  ConfirmSheet,
  EmptyState,
  Field,
  FieldError,
  FieldHint,
  FieldStack,
  FilterChoices,
  FinishMark,
  InlineEditor,
  InPlaceForm,
  KeyValueList,
  ListRow,
  LockCard,
  LockedFields,
  Note,
  PasswordField,
  PersonPill,
  Popover,
  PopoverClose,
  PopoverRows,
  rainConfetti,
  ReadWithEdit,
  Section,
  Sheet,
  SheetDeleteSection,
  SheetFootCount,
  SheetSteps,
  StatusChip,
  Table,
  Tag,
  TextLink,
  toast,
} from "@/components/kit"
import { Confetti } from "@/components/guided-form"
import { wholeTzs } from "@/lib/format"

import {
  DISCOUNT_REQUESTS,
  FEE_CHOICES,
  FEE_REASONS,
  feeFor,
  NEW_REQUESTS,
  NO_SCHOOL_ASKED,
  PAYMENT_KINDS,
  REGIONS,
  SHEET_APPLICANTS,
  type SheetApplicant,
} from "./fixtures"

// The overlays on the kit page (#320): each card opens one, filled with the
// prototype's own screens and words (version 13). Nothing here is saved.

const firstName = (name: string) => name.trim().split(/\s+/)[0]
const feeOf = (a: SheetApplicant) => feeFor(a.cls) * (1 - (a.share ?? 0))
const fatherOf = (a: SheetApplicant) => a.father ?? a.name.split(" ").slice(1).join(" ")

/** What a fee edit changes for the student and each sibling (prototype, `feeImpact`). */
function feeImpact(apps: SheetApplicant[], a: SheetApplicant, choice: string) {
  const current = a.share ?? 0
  const next = choice === "Full fee" ? 0 : choice === "Sibling 10%" ? 0.1 : (a.auto ?? current)
  const siblings = apps.filter((x) => x !== a && a.group && x.group === a.group)
  const open = siblings.filter((x) => x.status !== "Enrolled" && x.share).sort((p, q) => feeFor(q.cls) - feeFor(p.cls))
  // A full payer set to 10% by hand gives up the full-fee place to the dearest sibling not yet Enrolled.
  const heir = a.full && next && !siblings.some((x) => x.status === "Enrolled" && !x.share) ? (open[0] ?? null) : null
  // One row a child, as the real fee editor's "Before you save" lists them.
  const rows = [
    { app: a, here: true, before: feeOf(a), after: next === current ? null : feeFor(a.cls) * (1 - next), why: next ? "Sibling 10%" : "Full fee" },
    ...siblings.map((x) => ({ app: x, here: false, before: feeOf(x), after: x === heir ? feeFor(x.cls) : null, why: "Full fee" })),
  ]
  return { next, current, heir, rows }
}

/** The centre sheet: the Admissions Manager reviews a discount request. */
function DiscountReviews() {
  const [decided, setDecided] = useState<Record<string, "Granted" | "Refused">>({})
  const [review, setReview] = useState({ index: 0, open: false })
  const [step, setStep] = useState<"closed" | "details" | "edit">("closed")
  const request = DISCOUNT_REQUESTS[review.index]

  function decide(result: "Granted" | "Refused") {
    setDecided((d) => ({ ...d, [request.name]: result }))
    setReview((r) => ({ ...r, open: false }))
    toast(`${result} for ${request.name}. The desk can see it now.`)
  }

  return (
    <Card stack id="sheet" title="Sheet" data-bento="full">
      {DISCOUNT_REQUESTS.map((d, i) => {
        const result = decided[d.name]
        return (
          <ListRow
            key={d.name}
            icon="discounts"
            title={`${d.name} · ${d.kind}`}
            caption={`${d.why} · ${d.by}`}
            trailing={
              <>
                <Tag tone={result === "Granted" ? "ok" : result === "Refused" ? "bad" : "wait"}>{result ?? "Waiting"}</Tag>
                {!result && (
                  <Button variant="ghost" size="small" onClick={() => setReview({ index: i, open: true })}>
                    Review
                  </Button>
                )}
              </>
            }
          />
        )
      })}
      <Sheet
        open={review.open}
        onOpenChange={(open) => setReview((r) => ({ ...r, open }))}
        title={request.kind}
        hint={request.name}
        closeLabel="Close"
        foot={
          <>
            <Button size="wide" chevron onClick={() => decide("Granted")}>
              Grant the discount
            </Button>
            <Button variant="ghost" size="wide" onClick={() => decide("Refused")}>
              Refuse
            </Button>
          </>
        }
      >
        <Note tone="wait" title={`${request.why}.`}>
          {request.detail}
        </Note>
        <Note>Proof noted at the desk: {request.proof}</Note>
      </Sheet>
      <p className="kit-spec">
        A step inside a sheet, such as Edit agent from an agent&apos;s sheet: the round Back before the title takes the Close button&apos;s place and returns to the
        step before. Escape and the backdrop still close the sheet.
      </p>
      <div className="kp-rowx">
        <Button variant="ghost" size="small" onClick={() => setStep("details")}>
          Open a sheet with a step
        </Button>
      </div>
      <Sheet
        open={step !== "closed"}
        onOpenChange={(open) => setStep(open ? "details" : "closed")}
        placement="side"
        title={step === "edit" ? "Edit SALUM HAMISI OMARY" : "SALUM HAMISI OMARY"}
        closeLabel="Close"
        onBack={step === "edit" ? () => setStep("details") : undefined}
        foot={
          step === "edit" ? (
            <Button variant="ghost" size="wide" onClick={() => setStep("details")}>
              Cancel
            </Button>
          ) : (
            <Button variant="ghost" size="wide" icon="pen" onClick={() => setStep("edit")}>
              Edit agent
            </Button>
          )
        }
      >
        <Note>{step === "edit" ? "The Edit form goes here." : "The agent's details go here."}</Note>
      </Sheet>
      <SavingSheets />
      <OneScreenParts />
    </Card>
  )
}

/** Sheet parts one screen uses today, kept here so the next screen that needs one takes it from the kit. */
function OneScreenParts() {
  const [step, setStep] = useState(0)
  return (
    <>
      <p className="kit-spec">
        <code>SheetSteps</code>: the steps a sheet goes through, in its chips row. The current step and the ones done are indigo. Used on one screen: Import applicants.
      </p>
      <div className="kp-rowx">
        <SheetSteps steps={["Upload", "Review", "Done"]} current={step} />
        <Button variant="ghost" size="small" onClick={() => setStep((n) => (n + 1) % 3)}>
          Next step
        </Button>
      </div>
    </>
  )
}

/** A read-only view with Edit that swaps to a form in place. */
function ReadWithEditDemo() {
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  return (
    <>
      <p className="kit-spec">
        <code>ReadWithEdit</code>: a read-only view with its Edit button on top and the saved line beside it once a save lands; the screen swaps it for its form
        while editing. Used on one screen: Fee schedule.
      </p>
      {editing ? (
        <ButtonRow>
          <Button
            size="small"
            onClick={() => {
              setEditing(false)
              setSaved("Start saved.")
            }}
          >
            Save
          </Button>
          <Button variant="ghost" size="small" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </ButtonRow>
      ) : (
        <ReadWithEdit
          editLabel="Edit start"
          saved={saved}
          onEdit={() => {
            setSaved(null)
            setEditing(true)
          }}
        >
          <KeyValueList items={[{ key: "Year starts", value: "13 January 2027" }]} />
        </ReadWithEdit>
      )}
    </>
  )
}

/** A sheet that saves: `busy` keeps it open, `LockedFields` locks its fields; and a question with no body. */
function SavingSheets() {
  const [open, setOpen] = useState<"board" | "ask" | "wait" | null>(null)
  const [checked, setChecked] = useState(false)
  const [pending, setPending] = useState(false)
  const [board, setBoard] = useState("Day")
  const id = useId()
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  function save(done: string) {
    setPending(true)
    timer.current = window.setTimeout(() => {
      setPending(false)
      setOpen(null)
      toast(done)
    }, 1500)
  }

  return (
    <>
      <p className="kit-spec">
        While a save runs, <code>busy</code> keeps the sheet open: Escape, the backdrop and Close do nothing. <code>LockedFields</code> locks the fields
        until the save ends; <code>dim</code> fades a form switched off as a whole once to 0.7, its buttons with it (Staff and roles&apos; Invite
        someone, while the role can&apos;t take an invite). The foot&apos;s Cancel (here Stay) takes <code>aria-disabled</code>: it looks dimmed and does nothing, the keyboard can still land on
        it, and a screen reader says it is unavailable. A question with only a title, a hint and a foot has no body. <code>onClosed</code> runs once the sheet has closed and its close motion has ended: Check in&apos;s Choose a class moves the form on only then, so focus never lands while the sheet still fades. A decision is <code>ConfirmSheet</code>: the
        question, what follows, then its Go, Bad or Warn button with its saving words, and Cancel; it keeps itself open and its Cancel dimmed while it saves.
        With <code>ready</code> false its button stays off until what it acts on has loaded or the person has given what it needs: Marketing Agents&apos;
        Switch off (a reason) and Remove this sign-in (the sign-in, read first).
      </p>
      <div className="kp-rowx">
        <Button variant="ghost" size="small" onClick={() => setOpen("board")}>
          Open a sheet that saves
        </Button>
        <Button variant="ghost" size="small" onClick={() => setOpen("ask")}>
          Open a question with no body
        </Button>
        <Button
          variant="ghost"
          size="small"
          onClick={() => {
            setChecked(false)
            setOpen("wait")
          }}
        >
          Open a question that waits
        </Button>
      </div>
      <Sheet
        open={open === "board"}
        onOpenChange={(next) => !next && setOpen(null)}
        busy={pending}
        title="Day or boarding?"
        hint="ASHA JUMA SALIM"
        closeLabel="Close"
      >
        <LockedFields locked={pending}>
          <ChoiceTiles
            name={`${id}-board`}
            layout="two"
            big
            legend={<span className="sr-only">Day or boarding</span>}
            options={["Day", "Boarding"].map((value) => ({ value, label: value }))}
            value={board}
            onChange={(value) => {
              setBoard(value)
              save(`${value} saved.`)
            }}
          />
        </LockedFields>
      </Sheet>
      <ConfirmSheet
        open={open === "ask"}
        onOpenChange={(next) => !next && setOpen(null)}
        title="Sign out of this device?"
        hint="You need your password to sign in again."
        confirm="Sign out"
        confirming="Signing out…"
        tone="bad"
        pending={pending}
        onConfirm={() => save("Signed out.")}
        cancel="Stay"
      />
      <ConfirmSheet
        open={open === "wait"}
        onOpenChange={(next) => !next && setOpen(null)}
        title="Remove this sign-in?"
        hint="ASHA JUMA SALIM (ABC-123)"
        confirm="Remove this sign-in"
        confirming="Removing…"
        tone="bad"
        pending={pending}
        ready={checked}
        onConfirm={() => save("Sign-in removed.")}
      >
        <Checkbox label="I checked this with the agent on the phone" checked={checked} onCheckedChange={setChecked} disabled={pending} />
      </ConfirmSheet>
    </>
  )
}

function FatherEditor({ value, onSave, onCancel }: { value: string; onSave: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(value)
  const [error, setError] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const errorId = useId()
  return (
    <InlineEditor
      saveLabel="Save"
      cancelLabel="Cancel"
      onCancel={onCancel}
      onSave={() => {
        const v = name.trim().replace(/\s+/g, " ")
        if (v.split(" ").length < 2) {
          setError("Type the full name, at least two names.")
          input.current?.focus()
          return
        }
        onSave(v)
      }}
    >
      <Field
        ref={input}
        size="compact"
        autoFocus
        autoComplete="off"
        placeholder="Father’s full name"
        aria-label="Father’s full name"
        value={name}
        invalid={!!error}
        aria-describedby={errorId}
        onChange={(e) => {
          setName(e.target.value)
          setError(undefined)
        }}
      />
      <FieldError id={errorId} message={error} />
    </InlineEditor>
  )
}

function SchoolEditor({ onSave, onCancel }: { onSave: (school: string) => void; onCancel: () => void }) {
  const [name, setName] = useState("")
  const [type, setType] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [region, setRegion] = useState<string | null>(null)
  const [error, setError] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const errorId = useId()

  const q = query.trim().toLowerCase()
  const found = (q ? REGIONS.filter((r) => r.toLowerCase().includes(q)) : REGIONS).slice(0, 6)
  if (region && !found.includes(region)) found.unshift(region)

  return (
    <InlineEditor
      saveLabel="Save"
      cancelLabel="Cancel"
      onCancel={onCancel}
      onSave={() => {
        const v = name.trim().replace(/\s+/g, " ")
        if (v.length < 3) {
          setError("Type the school’s name.")
          input.current?.focus()
          return
        }
        if (!type || !region) return setError("Choose private or public, and the region.")
        onSave(`${v} · ${type} · ${region}`)
      }}
    >
      <Field
        ref={input}
        size="compact"
        autoFocus
        autoComplete="off"
        placeholder="School name"
        aria-label="School name"
        value={name}
        invalid={!!error}
        aria-describedby={errorId}
        onChange={(e) => {
          setName(e.target.value)
          setError(undefined)
        }}
      />
      <ChoiceTiles
        name="kp-school-type"
        layout="two"
        legend={null}
        options={["Private", "Public"].map((t) => ({ value: t, label: t }))}
        value={type}
        onChange={(t) => {
          setType(t)
          setError(undefined)
        }}
      />
      <Field
        size="compact"
        autoComplete="off"
        placeholder="Type to find a region"
        aria-label="Find a region"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setError(undefined)
        }}
      />
      {found.length ? (
        <ChipButtons
          label="Find a region"
          options={found.map((r) => ({ value: r, label: r }))}
          value={region}
          onChange={(r) => {
            setRegion(r)
            setError(undefined)
          }}
        />
      ) : (
        <EmptyState size="line" title="No region by that name." />
      )}
      <FieldError id={errorId} message={error} />
    </InlineEditor>
  )
}

function FeeEditor({ apps, a, onSave, onCancel }: { apps: SheetApplicant[]; a: SheetApplicant; onSave: (choice: string, reason: string, note: string) => void; onCancel: () => void }) {
  const [choice, setChoice] = useState<string | null>(null)
  const [reason, setReason] = useState<string | null>(null)
  const [note, setNote] = useState("")
  const [error, setError] = useState<string>()
  const errorId = useId()
  const impact = choice ? feeImpact(apps, a, choice) : null

  return (
    <InlineEditor
      saveLabel="Save the fee"
      cancelLabel="Cancel"
      onCancel={onCancel}
      onSave={() => {
        if (!choice || !impact) return setError("Choose the fee.")
        if (impact.next === impact.current && !impact.heir && !(choice === "Back to automatic" && a.edited)) return setError("Nothing would change.")
        if (!reason) return setError("Choose the reason.")
        onSave(choice, reason, note.trim().replace(/\s+/g, " "))
      }}
    >
      <ChoiceTiles
        name="kp-fee"
        layout="three"
        legend={null}
        options={FEE_CHOICES.map((c) => ({ value: c, label: c }))}
        value={choice}
        onChange={(c) => {
          setChoice(c)
          setError(undefined)
        }}
      />
      {impact && (
        <ChangePreview title="Before you save">
          <ChangePreviewList>
            {impact.rows.map((r) => {
              const note = (
                <>
                  {r.app.status}
                  {r.here ? " · this student" : ""}
                </>
              )
              return r.after === null ? (
                <ChangePreviewRow key={r.app.number} here={r.here} name={firstName(r.app.name)} note={note} value="No change" dim>
                  <small>{wholeTzs(r.before)}</small>
                </ChangePreviewRow>
              ) : (
                <ChangePreviewRow key={r.app.number} here={r.here} name={firstName(r.app.name)} note={note} value={wholeTzs(r.after)}>
                  <small>{r.why}</small>
                  <small>was {wholeTzs(r.before)}</small>
                </ChangePreviewRow>
              )
            })}
          </ChangePreviewList>
          {!impact.heir && <ChangePreviewNone>No sibling’s fee changes.</ChangePreviewNone>}
        </ChangePreview>
      )}
      <FieldHint>Reason for the change</FieldHint>
      <ChipButtons
        label="Reason for the change"
        options={FEE_REASONS.map((r) => ({ value: r, label: r }))}
        value={reason}
        onChange={(r) => {
          setReason(r)
          setError(undefined)
        }}
      />
      <Field size="compact" autoComplete="off" placeholder="Note (optional)" aria-label="Note, optional" value={note} onChange={(e) => setNote(e.target.value)} />
      <FieldError id={errorId} message={error} />
    </InlineEditor>
  )
}

type Editing = "father" | "school" | "fee" | null

/** The centre sheet with a field: recording a payment, then reviewing it. */
function PaymentSheet({ a, open, onOpenChange, onConfirm }: { a: SheetApplicant; open: boolean; onOpenChange: (open: boolean) => void; onConfirm: (kind: string, amount: number) => void }) {
  const [step, setStep] = useState<"form" | "review">("form")
  const [kind, setKind] = useState<string | null>(null)
  const [amount, setAmount] = useState("")
  const [error, setError] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const formId = useId()
  const errorId = useId()

  const value = Number(amount.replace(/[,\s]/g, ""))
  const fee = feeOf(a)
  const paidAfter = (a.paid ?? 0) + value

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!kind) return setError("Choose the kind of payment.")
    if (!(value > 0) || value % 1) {
      setError("Type the amount in whole shillings, for example 600,000.")
      input.current?.focus()
      return
    }
    setStep("review")
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Record a payment"
      hint={`${a.name} · ${a.cls}`}
      closeLabel="Close"
      foot={
        step === "form" ? (
          <Button type="submit" form={formId} size="wide" chevron>
            Review payment
          </Button>
        ) : (
          <>
            <Button size="wide" chevron onClick={() => kind && onConfirm(kind, value)}>
              Confirm payment
            </Button>
            <Button variant="ghost" size="wide" onClick={() => setStep("form")}>
              Change
            </Button>
          </>
        )
      }
    >
      {step === "form" ? (
          <FieldStack as="form" id={formId} noValidate onSubmit={submit}>
            <FieldHint>What kind of payment is it?</FieldHint>
            <ChipButtons
              label="What kind of payment is it?"
              options={PAYMENT_KINDS.map((k) => ({ value: k, label: k }))}
              value={kind}
              onChange={(k) => {
                setKind(k)
                setError(undefined)
              }}
            />
            <Field
              ref={input}
              inputMode="numeric"
              autoComplete="off"
              placeholder="Amount in TZS"
              aria-label="Amount in shillings"
              value={amount}
              invalid={!!error && !!kind}
              aria-describedby={errorId}
              onChange={(e) => {
                setAmount(e.target.value)
                setError(undefined)
              }}
            />
            <FieldHint>Paid today, 11 November 2026.</FieldHint>
            <FieldError id={errorId} message={error} />
          </FieldStack>
        ) : (
          <>
            <KeyValueList
              items={[
                {
                  key: "Payment",
                  value: (
                    <>
                      {kind}, <span className="kit-num">{wholeTzs(value)}</span>
                    </>
                  ),
                  reason: "Paid 11 November 2026",
                },
                { key: "School fee", value: wholeTzs(fee), reason: a.reason ?? "Full fee", numeric: true },
                { key: "Total paid after", value: wholeTzs(paidAfter), numeric: true },
                { key: "Balance after", value: wholeTzs(Math.max(0, fee - paidAfter)), numeric: true },
                { key: "Status after", value: <StatusChip status="Enrolled" /> },
              ]}
            />
            <p className="kit-text kit-strong">Check this payment before you confirm it. Once recorded, it can’t be changed.</p>
          </>
        )}
    </Sheet>
  )
}

/** The side sheet: a row's record, with the inline editors and Record payment. */
function ApplicantSheets() {
  const [apps, setApps] = useState(SHEET_APPLICANTS)
  const [sheet, setSheet] = useState({ number: SHEET_APPLICANTS[0].number, open: false })
  const [editing, setEditing] = useState<Editing>(null)
  // Each payment starts afresh: a new round remounts the payment sheet.
  const [pay, setPay] = useState({ open: false, round: 0 })
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const a = apps.find((x) => x.number === sheet.number) ?? apps[0]
  const update = (changes: Partial<SheetApplicant>, others: Record<string, Partial<SheetApplicant>> = {}) =>
    setApps((list) => list.map((x) => (x.number === a.number ? { ...x, ...changes } : others[x.number] ? { ...x, ...others[x.number] } : x)))
  const close = () => setSheet((s) => ({ ...s, open: false }))

  const schoolValue = NO_SCHOOL_ASKED.includes(a.cls) ? (
    "Not asked below STD 2"
  ) : a.school === "not-known" ? (
    <>
      <Tag tone="wait">Not known yet</Tag> <TextLink onClick={() => setEditing("school")}>Add</TextLink>
    </>
  ) : (
    (a.school ?? "Not recorded yet")
  )

  return (
    <Card stack id="side-sheet" title="Side sheet" data-bento="full">
      <Table
        label="Applicants"
        rows={apps}
        rowKey={(x) => x.number}
        rowLabel={(x) => x.name}
        onOpen={(x) => {
          setEditing(null)
          setSheet({ number: x.number, open: true })
        }}
        columns={[
          {
            header: "Student",
            cell: (x) => (
              <>
                <b>{x.name}</b>
                <small>{x.number}</small>
              </>
            ),
          },
          { header: "Class", cell: (x) => x.cls },
          { header: "Custodian", cell: (x) => x.custodian },
          { header: "Status", cell: (x) => <StatusChip status={x.status} /> },
          { header: "Next step", cell: (x) => x.next },
        ]}
      />
      <Sheet
        open={sheet.open}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
        placement="side"
        title={a.name}
        chips={<StatusChip status={a.status} />}
        closeLabel="Close"
        foot={
          <>
            {a.fromForm && (
              <Button size="wide" chevron onClick={close}>
                Check in this family
              </Button>
            )}
            <Button variant="ghost" size="wide">
              Open full record
            </Button>
          </>
        }
      >
        <Section title="Student">
          <KeyValueList
            items={[
              { key: "Admission Number", value: a.number, numeric: true },
              { key: "Class", value: a.cls },
              {
                key: "Father’s full name",
                value: (
                  <>
                    {fatherOf(a)} <TextLink onClick={() => setEditing("father")}>Edit</TextLink>
                  </>
                ),
              },
              { key: "Previous school", value: schoolValue },
            ]}
          />
          {editing === "father" && (
            <FatherEditor
              key={a.number}
              value={fatherOf(a)}
              onCancel={() => setEditing(null)}
              onSave={(father) => {
                update({ father })
                setEditing(null)
                toast("Father’s name saved. The sibling check runs again.")
              }}
            />
          )}
          {editing === "school" && (
            <SchoolEditor
              key={a.number}
              onCancel={() => setEditing(null)}
              onSave={(school) => {
                update({ school })
                setEditing(null)
                toast("Previous school saved.")
              }}
            />
          )}
        </Section>
        <Section title="Custodian">
          <KeyValueList
            items={[
              { key: "Name", value: a.custodian },
              { key: "Relationship", value: a.relationship ?? "Not recorded yet" },
              { key: "Brought by", value: a.broughtBy ?? "Not recorded yet" },
            ]}
          />
        </Section>
        <Section title="Sibling group">
          <p>{a.sibling ?? "Not checked yet. The Admission form doesn’t ask for the father’s name."}</p>
        </Section>
        {!a.fromForm && a.status !== "Declined" && (
          <Section title="School fee">
            <KeyValueList
              items={[
                { key: "Fee this year", value: wholeTzs(feeOf(a)), reason: `${a.reason ?? "Full fee"}${a.edited ? ` · ${a.edited}` : ""}`, numeric: true },
                { key: "Paid so far", value: wholeTzs(a.paid ?? 0), numeric: true },
              ]}
            />
            <ButtonRow>
              <Button
                variant="ghost"
                size="small"
                onClick={() => {
                  close()
                  timer.current = window.setTimeout(() => setPay((p) => ({ open: true, round: p.round + 1 })), 200)
                }}
              >
                Record payment
              </Button>
              <TextLink onClick={() => setEditing("fee")}>Edit fee</TextLink>
            </ButtonRow>
            {editing === "fee" && (
              <FeeEditor
                key={a.number}
                apps={apps}
                a={a}
                onCancel={() => setEditing(null)}
                onSave={(choice, reason, note) => {
                  const impact = feeImpact(apps, a, choice)
                  const back = choice === "Back to automatic"
                  const others: Record<string, Partial<SheetApplicant>> = impact.heir ? { [impact.heir.number]: { share: 0, reason: "Full fee", full: true } } : {}
                  update(
                    {
                      share: impact.next,
                      reason: impact.next ? "Sibling 10%" : "Full fee",
                      auto: back ? undefined : (a.auto ?? impact.current),
                      edited: back ? undefined : `edited by the Accountant on 11 Nov · ${reason}${note ? ` · ${note}` : ""}`,
                      full: impact.heir ? false : a.full,
                    },
                    others,
                  )
                  setEditing(null)
                  toast("Fee saved. The change and its reason are in the audit log.")
                }}
              />
            )}
          </Section>
        )}
        {a.fromForm ? (
          <Note tone="wait" icon="info">
            Sent from the Admission form. Check-in fills in the missing answers.
          </Note>
        ) : (
          <Note>Next step: {a.next}.</Note>
        )}
      </Sheet>
      <PaymentSheet
        key={pay.round}
        a={a}
        open={pay.open}
        onOpenChange={(open) => setPay((p) => ({ ...p, open }))}
        onConfirm={(kind, amount) => {
          const enrols = a.status !== "Enrolled"
          update({ paid: (a.paid ?? 0) + amount, ...(enrols ? { status: "Enrolled", next: "Nothing to do" } : {}) })
          setPay((p) => ({ ...p, open: false }))
          toast(enrols ? `${kind} recorded. ${firstName(a.name)} is now Enrolled.` : `${kind} recorded.`)
        }}
      />
      <ReadWithEditDemo />
      <ConfirmInPlaceDemo />
    </Card>
  )
}

/** Promo codes' End: the kit's confirm in place, red for good, Saving… while it saves. */
function ConfirmInPlaceDemo() {
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [reason, setReason] = useState("The school trip ended.")
  return (
    <div>
      <InPlaceForm as="section">
        <div>
          <Button variant="ghost" size="small" aria-expanded={open} onClick={() => setOpen(true)}>
            End code
          </Button>
        </div>
        {open && (
          <InlineEditor
            tone="bad"
            pending={saving}
            saveLabel="End code"
            cancelLabel="Keep as is"
            onCancel={() => setOpen(false)}
            onSave={() => {
              setSaving(true)
              window.setTimeout(() => {
                setSaving(false)
                setOpen(false)
                toast("TRIP26 ended.")
              }, 1200)
            }}
          >
            <p className="kit-text">
              <span className="kit-strong">End TRIP26?</span>{" "}
              <span className="kit-quiet">Ended for good. The code stays in history and on its students, gives nothing off, and can never be reused.</span>
            </p>
            <Field size="compact" alignStart placeholder="Reason" aria-label="Reason" value={reason} onChange={(event) => setReason(event.target.value)} />
          </InlineEditor>
        )}
      </InPlaceForm>
      <p className="kit-spec">
        Confirm in place (<code>InlineEditor tone=&quot;bad&quot;</code>, Promo codes&apos; Pause, Resume and End): centred under a
        dashed line, the confirm first, outlined red for good or dark orange (<code>warn</code>) when it can be undone; Saving… and
        a dimmed Cancel while it saves (<code>pending</code>). Promo codes&apos; buttons sit in an <code>InPlaceForm as=&quot;section&quot;</code>{" "}
        under its dashed line, and the confirm opens 14px below them. <code>InlineFields</code> is the same centred block with no buttons of its own, for fields
        the sheet&apos;s foot saves (Seats&apos; stream sheet: a new stream&apos;s label and seats).
      </p>
    </div>
  )
}

/** The bell's list and the person's account menu, as the new top bar will hold them. */
function Popovers() {
  const [unread, setUnread] = useState<number>(NEW_REQUESTS.length)
  const [bellOpen, setBellOpen] = useState(false)
  return (
    <Card stack id="popover" title="Popover">
      <div className="kp-rowx kp-topbar">
        <BellFrame
          label="New requests"
          title="New requests"
          closeLabel="Close"
          count={unread}
          open={bellOpen}
          onOpenChange={(open) => {
            setBellOpen(open)
            if (open) setUnread(0)
          }}
        >
          <PopoverRows>
            {NEW_REQUESTS.map((r) => (
              <ListRow key={r.title} icon={r.icon} title={r.title} caption={r.caption} onClick={() => setBellOpen(false)} />
            ))}
          </PopoverRows>
        </BellFrame>
        <Popover
          size="narrow"
          trigger={<PersonPill initials="RM" name="Rehema M." detail="Admissions Manager" />}
          title="Rehema M."
          description="Admissions Manager"
          closeLabel="Close"
        >
          <PopoverClose render={<Button variant="ghost">Sign out</Button>} />
        </Popover>
      </div>
      <p className="kit-spec">
        A More menu (<code>ActionMenu</code>): 34px buttons, left-aligned, 8px apart and 16px from the card&apos;s edges, each closing it before its sheet opens. No
        title, unless the menu asks something (Move to…). Bad for the one that removes. A page with a table opens it from the round More button (<code>MoreMenu</code>).
      </p>
      <div className="kp-rowx">
        <ActionMenu
          trigger={
            <Button variant="ghost" size="small" aria-label="More actions">
              More
            </Button>
          }
        >
          <ActionMenuItem onClick={() => toast("Mark inactive opens its sheet.")}>Mark inactive</ActionMenuItem>
          <ActionMenuItem onClick={() => toast("Decline opens its sheet.")}>Decline</ActionMenuItem>
          <ActionMenuItem variant="bad" icon="trash" onClick={() => toast("Delete opens its sheet.")}>
            Delete
          </ActionMenuItem>
        </ActionMenu>
      </div>
      <p className="kit-spec">
        The bell&apos;s rows sit in <code>PopoverRows</code>, which scrolls inside the popover once the list is taller than the window, without scrolling the page
        under it.
      </p>
    </Card>
  )
}

/** Export applicants' count line above the foot's button, the one SheetFootCount (#508, a part used once gets its own card). */
export function SheetFootCountCard() {
  return (
    <Card stack id="sheet-foot-summary" title="Sheet foot count">
      <p className="kit-spec">
        <code>SheetFootCount</code>: a quiet line above the foot’s button saying what it acts on, read out when it changes. Used on one screen: Export applicants.
      </p>
      <SheetFootCount>120 rows, 14 columns</SheetFootCount>
    </Card>
  )
}

/** The design site's lock screen, the one LockCard (#508, a part used once gets its own card). */
export function LockCardCard() {
  return (
    <Card stack id="lock-card" title="Lock screen card">
      <p className="kit-spec">
        <code>LockCard</code>: a page shut behind a password. The lock, the title over its hint 8px apart, the form 300px wide with its parts 14px apart, then
        a 12.5px Slate Quiet line saying who to ask, all centred 20px apart in a task card 400px at most. Used on one screen: the design site&apos;s lock screen.
      </p>
      <LockCard
        icon="lock"
        title="Design system"
        hint="Enter the password to see our colours, parts and code."
        foot="Ask the school office for the password."
        onSubmit={(event) => event.preventDefault()}
      >
        <PasswordField name="kp-lock" aria-label="Password" placeholder="Password" autoComplete="off" showLabel="Show password" hideLabel="Hide password" />
        <Button type="submit" size="wide">
          Open
        </Button>
      </LockCard>
    </Card>
  )
}

/** Applicants' side sheet's Assignee, the one AssigneePicker (#508, a part used once gets its own card). */
export function AssigneePickerCard() {
  const [current, setCurrent] = useState("")
  const [open, setOpen] = useState(false)
  const name = ASSIGNEES.find((each) => each.value === current)?.label
  return (
    <Card stack id="assignee-picker" title="Assignee picker">
      <p className="kit-spec">
        <code>AssigneePicker</code>: the name in 600, or Not assigned in quiet words, with Assign or Change at its right. Under it, while open, an outlined box with
        its quiet line over the staff to pick from. A pick saves at once. Used on one screen: Applicants&apos; side sheet.
      </p>
      <AssigneePicker
        name={name}
        empty="Not assigned"
        action={
          <Button variant="ghost" size="small" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
            {name ? "Change" : "Assign"}
          </Button>
        }
        open={open}
        listTitle="Staff you manage"
      >
        <FilterChoices
          label="Assign to"
          allLabel="Not assigned"
          options={ASSIGNEES}
          value={current}
          onChange={(value) => {
            setCurrent(value)
            setOpen(false)
          }}
        />
      </AssigneePicker>
    </Card>
  )
}

const ASSIGNEES = [
  { value: "rm", label: "REHEMA MUSA" },
  { value: "ak", label: "ALI KHAMIS" },
]

/** A stream's delete section on Seats, the one SheetDeleteSection (#508, a part used once gets its own card). */
export function SheetDeleteSectionCard() {
  return (
    <Card stack id="danger-section" title="Delete section in a sheet">
      <p className="kit-spec">
        <code>SheetDeleteSection</code>: a sheet’s last part, under a line, with the button that deletes, or a note saying why it can’t. Used on one screen: a stream’s
        pencil sheet on Seats.
      </p>
      <SheetDeleteSection>
        <Button variant="bad" size="small">
          Delete this stream
        </Button>
      </SheetDeleteSection>
      <SheetDeleteSection note="Only an empty stream can be deleted. 3 children are placed in Form 1 A." />
    </Card>
  )
}

export { ApplicantSheets as SideSheetCard, DiscountReviews as SheetCard, Popovers as PopoverCard }

export function ToastCard() {
  return (
    <>
      <Card stack id="toast" title="Toast">
        <div className="kp-rowx">
          <Button variant="ghost" size="small" onClick={() => toast("Approved. Invite sent to asha@example.com.")}>
            News
          </Button>
          <Button variant="ghost" size="small" onClick={() => toast("Saved. Amina’s interview is on 18 November at 09:00.", { tone: "good" })}>
            Saved
          </Button>
          <Button variant="ghost" size="small" onClick={() => toast("Approved. Add their email to send the invite.", { tone: "wait" })}>
            Warning
          </Button>
          <Button
            variant="ghost"
            size="small"
            onClick={() => toast("The batch stopped early because something went wrong. Its report shows how far it got.", { tone: "bad" })}
          >
            Error
          </Button>
        </div>
        <p className="kit-spec">One sentence at the bottom, in the middle of the page area however wide the sidebar is, after a save or a failure, on a faint tint with a thin line in its own colour. It leaves by itself.</p>
      </Card>
    </>
  )
}

/** The finish mark, drawn again with its confetti each time Play it is pressed. */
export function FinishCard() {
  const [round, setRound] = useState(0)
  const [burst, setBurst] = useState(0)
  const mark = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (round > 0) rainConfetti(mark.current)
  }, [round])

  return (
    <Card stack id="finish" title="Finish">
      <p className="kit-spec">
        When a form is done, the green circle draws itself, then the tick, left to right, as on the live Admission form. Then confetti bursts out of the tick in
        orange, indigo and green, and flutters down: 60 pieces on a phone, 85 wider.
      </p>
      <FinishMark key={round} ref={mark} />
      <Button variant="ghost" size="small" style={{ alignSelf: "flex-start" }} onClick={() => setRound((n) => n + 1)}>
        Play it
      </Button>
      <p className="kit-spec">
        The Admission form keeps its own burst, the guided form’s <code>Confetti</code>: 70 pieces in orange and indigo from the tick, 820 ms after the finish screen opens,
        falling for 2.6 s. Here it plays at once.
      </p>
      <Button variant="ghost" size="small" style={{ alignSelf: "flex-start" }} onClick={() => setBurst((n) => n + 1)}>
        Play the Admission form’s burst
      </Button>
      {burst > 0 && <Confetti key={burst} originRef={mark} delay={0} />}
    </Card>
  )
}
