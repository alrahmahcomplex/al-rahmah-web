"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useId, useState, useTransition } from "react"

import { Button, ChoiceTiles, Field as KitField, Note, TextLink, toast, type FieldProps } from "@/components/kit"
import type { School } from "@/lib/services/no-access"
import {
  DAY_OR_BOARDING,
  LEAD_CLASSES,
  RELATIONSHIPS,
  type ContactChild,
  type DayOrBoarding,
  type InvalidField,
  type Lead,
  type LeadContact,
  type LeadClass,
  type Relationship,
} from "@/lib/services/leads"

import { ClassMoveQuestion, leavesSight, movedMessage, noLongerAssigned } from "../../no-access/class-move"
import { correctContact, correctStudent, correctVisit } from "./actions"
import type { CorrectionOutcome } from "./correction-outcome"
import { DateField, Select } from "./form-controls"
import { CardHeading } from "./lead-card"

// A field in a lead form: the kit's compact pill, left-aligned.
export function Input(props: FieldProps) {
  return <KitField size="compact" alignStart {...props} />
}

const LOST_REQUEST: CorrectionOutcome = {
  status: "refused",
  field: null,
  message: "The change could not be confirmed. Check your connection, reload the page and see whether it was saved.",
}

type Unsaved = Exclude<CorrectionOutcome, { status: "saved" }>

// Saves through a Server Action, keeping the refusal to show in the form.
// A saved change closes the form and says so.
export function useCorrection(onSaved: (outcome: Extract<CorrectionOutcome, { status: "saved" }>) => void) {
  const [refusal, setRefusal] = useState<Unsaved | null>(null)
  const [pending, startTransition] = useTransition()

  function save(action: () => Promise<CorrectionOutcome>) {
    setRefusal(null)
    startTransition(async () => {
      let outcome: CorrectionOutcome
      try {
        outcome = await action()
      } catch {
        outcome = LOST_REQUEST
      }
      if (outcome.status === "saved") onSaved(outcome)
      else setRefusal(outcome)
    })
  }

  return { refusal, pending, save }
}

export function Saved({ message }: { message: string | null }) {
  return (
    <p role="status" className="lr-saved">
      {message}
    </p>
  )
}

export function Refusal({ refusal }: { refusal: Unsaved | null }) {
  if (!refusal) return null
  if (refusal.status === "duplicate") {
    return (
      <Note tone="bad" role="alert">
        This change would make the student a duplicate of{" "}
        <Link href={refusal.href} className="lr-num font-semibold underline">
          {refusal.admissionNumber}
        </Link>
        , which is already on file. Nothing was changed.
      </Note>
    )
  }
  return (
    <Note tone="bad" role="alert">
      {refusal.message}
    </Note>
  )
}

// A box in a lead form, then its hint. No label above the box
// (design/components/inputs.md): `label` names it through a visually hidden
// label, and the control shows its words as the placeholder. A named box
// (`named`: a date or number with its name inside) carries its own label, so
// this one draws none. The control takes the ids from `children`.
export function Field({
  label,
  hint,
  invalid,
  named,
  children,
}: {
  label: string
  hint?: string
  invalid?: boolean
  named?: boolean
  children: (ids: { id: string; labelId: string; describedBy: string | undefined; invalid: boolean }) => React.ReactNode
}) {
  const id = useId()
  const hintId = `${id}-hint`
  return (
    <div className="lr-field">
      {!named && (
        <label id={`${id}-label`} htmlFor={id} className="sr-only">
          {label}
        </label>
      )}
      {children({ id, labelId: `${id}-label`, describedBy: hint ? hintId : undefined, invalid: Boolean(invalid) })}
      {hint && (
        <p id={hintId} className="lr-hint">
          {hint}
        </p>
      )}
    </div>
  )
}

// Save and Cancel under a form that opens in place in a card.
export function FormButtons({ pending, onCancel }: { pending: boolean; onCancel: () => void }) {
  return (
    <div className="lr-acts">
      <Button type="submit" size="small" pending={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
      <Button variant="ghost" size="small" onClick={onCancel} aria-disabled={pending || undefined}>
        Cancel
      </Button>
    </div>
  )
}

// The Student card: its details, and in their place the form to correct
// them or the Visit date, for staff whose role may.
export function StudentEditor({
  lead,
  years,
  today,
  canEditDetails,
  canCorrectVisit,
  sees,
  children,
}: {
  lead: Lead
  years: number[]
  today: string
  canEditDetails: boolean
  canCorrectVisit: boolean
  // The schools the viewer sees: a class outside them asks first.
  sees: readonly School[]
  children: React.ReactNode
}) {
  const [editing, setEditing] = useState<"details" | "visit" | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  function open(form: "details" | "visit") {
    setSaved(null)
    setEditing(form)
  }

  function done(message: string | null) {
    setEditing(null)
    setSaved(message)
  }

  return (
    <section aria-labelledby="lead-student" className="lr-card">
      <CardHeading
        id="lead-student"
        title="Student"
        action={editing === null && canEditDetails && <EditButton label="Edit student" onClick={() => open("details")} />}
      />
      {editing === "details" ? (
        <StudentDetailsForm lead={lead} years={years} sees={sees} onDone={done} />
      ) : editing === "visit" ? (
        <VisitDateForm lead={lead} today={today} onDone={done} />
      ) : (
        <>
          {children}
          {canCorrectVisit && (
            <div>
              <Button variant="ghost" size="small" onClick={() => open("visit")}>
                Correct Visit date
              </Button>
            </div>
          )}
          <Saved message={saved} />
        </>
      )}
    </section>
  )
}

// The one Edit in a card's heading. `label` names what it edits for screen
// readers and tests; the button shows "Edit".
export function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <TextLink aria-label={label} onClick={onClick}>
      Edit
    </TextLink>
  )
}

function StudentDetailsForm({
  lead,
  years,
  sees,
  onDone,
}: {
  lead: Lead
  years: number[]
  sees: readonly School[]
  onDone: (saved: string | null) => void
}) {
  const router = useRouter()
  const [studentName, setStudentName] = useState(lead.studentName)
  const [className, setClassName] = useState<LeadClass>(lead.className)
  const [enrollmentYear, setEnrollmentYear] = useState(String(lead.enrollmentYear))
  const [dayOrBoarding, setDayOrBoarding] = useState<DayOrBoarding>(lead.dayOrBoarding)
  // A class in a school the viewer can't see asks first (#614 decision 4).
  const [asking, setAsking] = useState(false)
  const leaving = className !== lead.className && leavesSight(className, sees)
  const { refusal, pending, save } = useCorrection((outcome) => {
    // A move within the viewer's schools can still remove an assignee (one made inactive, say).
    if (!leaving) return onDone(`Student details saved.${noLongerAssigned(outcome.assigneeCleared)}`)
    // The record now shows No access: back to Applicants, saying what happened.
    toast(movedMessage(studentName.trim() || lead.studentName, className, outcome.assigneeCleared))
    router.push("/staff/applicants")
  })
  function send() {
    save(() =>
      correctStudent(lead.id, {
        fullName: studentName,
        className,
        enrollmentYear: Number(enrollmentYear),
        dayOrBoarding,
      }),
    )
  }
  const invalid = (field: InvalidField) => refusal?.status === "refused" && refusal.field === field
  // The year on the lead stays choosable, even once it has passed.
  const yearChoices = Array.from(new Set([lead.enrollmentYear, ...years])).sort((a, b) => a - b)

  return (
    <form
      aria-label="Edit student"
      className="lr-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (leaving) setAsking(true)
        else send()
      }}
    >
      <Refusal refusal={refusal} />
      <Field label="Student's full name" invalid={invalid("student_name")}>
        {({ id, invalid }) => (
          <Input
            id={id}
            required
            autoComplete="off"
            placeholder="Student's full name"
            value={studentName}
            onChange={(event) => setStudentName(event.target.value)}
            aria-invalid={invalid || undefined}
          />
        )}
      </Field>
      <Field label="Class" invalid={invalid("class_name")}>
        {({ id, invalid }) => (
          <Select
            id={id}
            value={className}
            placeholder="Class"
            onValueChange={(value) => {
              setAsking(false)
              setClassName(value as LeadClass)
            }}
            aria-invalid={invalid || undefined}
            options={LEAD_CLASSES.map((choice) => ({ value: choice, label: choice }))}
          />
        )}
      </Field>
      <Field label="Enrollment year" invalid={invalid("enrollment_year")}>
        {({ id, invalid }) => (
          <Select
            id={id}
            prefix="Year"
            placeholder="Enrollment year"
            value={enrollmentYear}
            onValueChange={setEnrollmentYear}
            aria-invalid={invalid || undefined}
            options={yearChoices.map((year) => ({ value: String(year), label: String(year) }))}
          />
        )}
      </Field>
      <ChoiceTiles
        name="day-or-boarding"
        legend={<span className="lr-label">Day or boarding</span>}
        layout="two"
        options={DAY_OR_BOARDING.map((choice) => ({ value: choice, label: choice }))}
        value={dayOrBoarding}
        onChange={(choice) => setDayOrBoarding(choice as DayOrBoarding)}
      />
      {asking && leaving ? (
        <ClassMoveQuestion
          studentName={studentName.trim() || lead.studentName}
          to={className}
          from={lead.className}
          pending={pending}
          onMove={send}
          onKeep={() => {
            setAsking(false)
            setClassName(lead.className)
          }}
        />
      ) : (
        <FormButtons pending={pending} onCancel={() => onDone(null)} />
      )}
    </form>
  )
}

function VisitDateForm({ lead, today, onDone }: { lead: Lead; today: string; onDone: (saved: string | null) => void }) {
  const [visitDate, setVisitDate] = useState(lead.visitDate ?? today)
  const { refusal, pending, save } = useCorrection(() => onDone("Visit date saved."))

  return (
    <form
      aria-label="Correct Visit date"
      className="lr-form"
      onSubmit={(event) => {
        event.preventDefault()
        save(() => correctVisit(lead.id, visitDate))
      }}
    >
      <Refusal refusal={refusal} />
      <Field label="Visit date" hint="The day the family came to campus: today or earlier." named>
        {({ id, describedBy }) => (
          <DateField
            id={id}
            label="Visited"
            required
            max={today}
            value={visitDate}
            onChange={setVisitDate}
            aria-describedby={describedBy}
            aria-invalid={refusal?.status === "refused" && refusal.field === "visit_date" ? true : undefined}
          />
        )}
      </Field>
      <FormButtons pending={pending} onCancel={() => onDone(null)} />
    </form>
  )
}

// The Parent or guardian section: its details, and in their place the form
// to correct them, for staff whose role may. A contact shared with siblings
// names them before the change is saved, because it reaches them all, a
// closed sibling's lead included.
export function ContactEditor({
  lead,
  siblings,
  canEdit,
  children,
}: {
  lead: Lead
  // The other children on this contact.
  siblings: ContactChild[]
  canEdit: boolean
  children: React.ReactNode
}) {
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)

  return (
    <section aria-labelledby="lead-parent" className="lr-card">
      <CardHeading
        id="lead-parent"
        title="Parent or guardian"
        action={
          !editing &&
          canEdit && (
            <EditButton
              label="Edit parent or guardian"
              onClick={() => {
                setSaved(null)
                setEditing(true)
              }}
            />
          )
        }
      />
      {editing && lead.contact?.relationship ? (
        <ContactForm
          leadId={lead.id}
          contact={lead.contact}
          siblings={siblings}
          onDone={(message) => {
            setEditing(false)
            setSaved(message)
          }}
        />
      ) : (
        <>
          {children}
          <Saved message={saved} />
        </>
      )}
    </section>
  )
}

export function ContactForm({
  leadId,
  contact,
  siblings,
  onDone,
}: {
  leadId: string
  // A current student's parent may have no relationship yet (#581): the
  // form then opens with none chosen, and saving without one keeps it so.
  contact: LeadContact
  siblings: ContactChild[]
  onDone: (saved: string | null) => void
}) {
  const [fullName, setFullName] = useState(contact.fullName)
  const [relationship, setRelationship] = useState<Relationship | "">(contact.relationship ?? "")
  const [relationshipDescription, setRelationshipDescription] = useState(contact.relationshipDescription ?? "")
  const [phone, setPhone] = useState(contact.phone)
  const [whatsapp, setWhatsapp] = useState(contact.whatsapp ?? "")
  const shared = siblings.length > 0
  const { refusal, pending, save } = useCorrection(() =>
    onDone(shared ? "Parent or guardian saved for every child on this contact." : "Parent or guardian saved."),
  )
  const invalid = (field: InvalidField) => refusal?.status === "refused" && refusal.field === field

  return (
    <form
      aria-label="Edit parent or guardian"
      className="lr-form"
      onSubmit={(event) => {
        event.preventDefault()
        save(() =>
          correctContact(
            contact.id,
            {
              fullName,
              // Left out while none is chosen: the database keeps the relationship as it is.
              relationship: relationship === "" ? undefined : relationship,
              relationshipDescription: relationship === "Other" ? relationshipDescription : null,
              phone,
              whatsapp: whatsapp.trim() === "" ? null : whatsapp,
            },
            [leadId, ...siblings.map((child) => child.id)],
            leadId,
          ),
        )
      }}
    >
      <Refusal refusal={refusal} />
      <Field label="Full name" invalid={invalid("contact_name")}>
        {({ id, invalid }) => (
          <Input
            id={id}
            required
            autoComplete="off"
            placeholder="Full name"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            aria-invalid={invalid || undefined}
          />
        )}
      </Field>
      <Field label="Relationship to the student" invalid={invalid("relationship")}>
        {({ id }) => (
          <Select
            id={id}
            value={relationship}
            placeholder="Relationship to the student"
            onValueChange={(value) => setRelationship(value as Relationship)}
            options={RELATIONSHIPS.map((choice) => ({ value: choice, label: choice }))}
          />
        )}
      </Field>
      {relationship === "Other" && (
        <Field
          label="Describe the relationship"
          hint="For example: aunt, neighbour, sponsor."
          invalid={invalid("relationship_description")}
        >
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              required
              autoComplete="off"
              placeholder="Describe the relationship"
              value={relationshipDescription}
              onChange={(event) => setRelationshipDescription(event.target.value)}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
            />
          )}
        </Field>
      )}
      <Field label="Phone" hint="The number they answer. For example 0712 345 678." invalid={invalid("phone")}>
        {({ id, describedBy, invalid }) => (
          <Input
            id={id}
            type="tel"
            icon="phone"
            required
            autoComplete="off"
            placeholder="Phone"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
          />
        )}
      </Field>
      <Field
        label="WhatsApp number (optional)"
        hint="Only if it differs from the phone. Leave it empty if it is the same."
        invalid={invalid("whatsapp")}
      >
        {({ id, describedBy, invalid }) => (
          <Input
            id={id}
            type="tel"
            icon="chat"
            autoComplete="off"
            placeholder="WhatsApp (optional)"
            value={whatsapp}
            onChange={(event) => setWhatsapp(event.target.value)}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
          />
        )}
      </Field>
      {shared && (
        <Note role="alert">
          <p className="m-0">
            This parent or guardian is shared with {siblings.length === 1 ? "another child" : `${siblings.length} other children`}.
            Saving changes their details too:
          </p>
          <ul className="lr-bullets">
            {siblings.map((child) => (
              <li key={child.id}>
                {child.studentName} <span className="lr-num">{child.admissionNumber}</span>
              </li>
            ))}
          </ul>
        </Note>
      )}
      <FormButtons pending={pending} onCancel={() => onDone(null)} />
    </form>
  )
}
