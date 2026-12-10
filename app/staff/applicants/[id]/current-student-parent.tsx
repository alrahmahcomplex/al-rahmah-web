"use client"

import { useState } from "react"

import { Button, ButtonRow, CardHead, CardStack, EmptyState, FieldStack, KeyValueList } from "@/components/kit"
import { spacedPhone } from "@/lib/format"
import type { ContactChild, Lead } from "@/lib/services/leads"

import { addParent } from "./current-student-actions"
import { ContactForm, Field, FormButtons, Input, Refusal, Saved, useCorrection } from "./lead-editors"

// The Parent or guardian card of a current student (#581, prototype Class
// Seat Map v24): the parent the file named, with Change, or "No parent on
// file." with Add a parent. Both for staff who may edit leads, on a student
// not removed.
export function CurrentStudentParent({
  lead,
  siblings,
  canEdit,
}: {
  lead: Lead
  // The other children on this parent, whom a change reaches too.
  siblings: ContactChild[]
  canEdit: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  const { contact } = lead
  const done = (message: string | null) => {
    setEditing(false)
    setSaved(message)
  }

  let body: React.ReactNode
  if (editing && contact) body = <ContactForm leadId={lead.id} contact={contact} siblings={siblings} onDone={done} />
  else if (editing) body = <AddParentForm leadId={lead.id} onDone={done} />
  else
    body = (
      <>
        {contact ? (
          <KeyValueList
            items={[
              { key: "Name", value: contact.fullName.toUpperCase() },
              ...(contact.relationship
                ? [{ key: "Relationship", value: contact.relationship === "Other" && contact.relationshipDescription ? `Other: ${contact.relationshipDescription}` : contact.relationship }]
                : []),
              { key: "Phone", value: spacedPhone(contact.phone), numeric: true },
              ...(contact.whatsapp ? [{ key: "WhatsApp", value: spacedPhone(contact.whatsapp), numeric: true }] : []),
            ]}
          />
        ) : (
          <EmptyState size="line" title="No parent on file." />
        )}
        {canEdit && (
          <ButtonRow>
            <Button
              variant="ghost"
              size="small"
              onClick={() => {
                setSaved(null)
                setEditing(true)
              }}
            >
              {contact ? "Change" : "Add a parent"}
            </Button>
          </ButtonRow>
        )}
        <Saved message={saved} />
      </>
    )

  return (
    <CardStack as="section" aria-labelledby="lead-parent">
      <CardHead titleId="lead-parent" title="Parent or guardian" />
      {body}
    </CardStack>
  )
}

function AddParentForm({ leadId, onDone }: { leadId: string; onDone: (saved: string | null) => void }) {
  const [fullName, setFullName] = useState("")
  const [phone, setPhone] = useState("")
  const { refusal, pending, save } = useCorrection(() => onDone("Parent or guardian saved."))
  const invalid = (field: "contact_name" | "phone") => refusal?.status === "refused" && refusal.field === field
  return (
    <FieldStack
      as="form"
      narrow
      aria-label="Add a parent"
      onSubmit={(event) => {
        event.preventDefault()
        save(() => addParent(leadId, fullName, phone))
      }}
    >
      <Refusal refusal={refusal} />
      <Field label="Full name" invalid={invalid("contact_name")}>
        {({ id, invalid }) => (
          <Input id={id} required autoComplete="off" placeholder="Full name" value={fullName} onChange={(event) => setFullName(event.target.value)} aria-invalid={invalid || undefined} />
        )}
      </Field>
      <Field label="Phone" hint="For example 0712 345 678." invalid={invalid("phone")}>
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
      <FormButtons pending={pending} onCancel={() => onDone(null)} />
    </FieldStack>
  )
}
