"use client"

import { useId, useState, useTransition } from "react"

import { Button, ButtonRow, InPlaceForm, Note, Switch, SwitchValue } from "@/components/kit"
import { orLost, SAVE_LOST } from "@/lib/save"
import { LEAD_CLASSES, type LeadClass } from "@/lib/services/leads"
import { PRIOR_SIBLING_NAME_MAX, type PriorSibling } from "@/lib/services/sibling-groups"

import { Select } from "./form-controls"
import { Field, Input } from "./lead-editors"
import { setPriorSiblingAction } from "./prior-sibling-actions"
import { PRIOR_SIBLING_HINT, PRIOR_SIBLING_LABEL, type PriorSiblingOutcome } from "./prior-sibling-outcome"


type Refusal = Extract<PriorSiblingOutcome, { status: "refused" }>

// The prior-sibling tick on the discount panel (#113). Ticking it opens the
// sibling's name and class; saving them gives the lead the Sibling discount.
// Unticking clears it at once. Staff without leads.edit, and everyone on a
// closed lead, see the tick and the sibling without changing them.
export function PriorSiblingTick({ leadId, sibling, canEdit }: { leadId: string; sibling: PriorSibling | null; canEdit: boolean }) {
  const switchId = useId()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState("")
  const [className, setClassName] = useState<LeadClass | "">("")
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const [pending, startTransition] = useTransition()

  function save(next: { name: string; className: string } | null) {
    setRefusal(null)
    startTransition(async () => {
      const outcome: PriorSiblingOutcome = await orLost(() => setPriorSiblingAction(leadId, next), { status: "refused", field: null, message: SAVE_LOST })
      if (outcome.status === "done") setEditing(false)
      else setRefusal(outcome)
    })
  }

  function edit() {
    setName(sibling?.name ?? "")
    setClassName(sibling?.className ?? "")
    setRefusal(null)
    setEditing(true)
  }

  function toggle(ticked: boolean) {
    if (ticked) edit()
    else if (editing && sibling === null) setEditing(false)
    else save(null)
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    save({ name, className })
  }

  if (!canEdit && sibling === null) return null

  return (
    <div className="kit-card-stack">
      <div className="flex items-start gap-2 text-sm">
        <div className="min-w-0 flex-1">
          <Switch
            id={switchId}
            checked={sibling !== null || editing}
            disabled={!canEdit || pending}
            onCheckedChange={toggle}
            label={PRIOR_SIBLING_LABEL}
            hint={sibling || editing ? undefined : PRIOR_SIBLING_HINT}
          />
          {/* The chosen sibling is a value, not a hint: its own line, under the label. */}
          {sibling && !editing && (
            <SwitchValue>
              {sibling.name}, {sibling.className}
            </SwitchValue>
          )}
        </div>
        {canEdit && sibling && !editing && (
          <Button variant="ghost" size="small" onClick={edit} aria-disabled={pending || undefined}>
            Edit
          </Button>
        )}
      </div>
      {refusal && !editing && (
        <Note tone="bad" role="alert">{refusal.message}</Note>
      )}
      {editing && (
        <InPlaceForm aria-label="Sibling already at Al-Rahmah" onSubmit={submit}>
          {refusal && (
            <Note tone="bad" role="alert">{refusal.message}</Note>
          )}
          <Field label="Sibling's name" invalid={refusal?.field === "name"}>
            {({ id, invalid }) => (
              <Input
                id={id}
                required
                placeholder="Sibling's name"
                value={name}
                maxLength={PRIOR_SIBLING_NAME_MAX}
                aria-invalid={invalid || undefined}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
          <Field label="Sibling's class" invalid={refusal?.field === "class"}>
            {({ id, invalid }) => (
              <Select
                id={id}
                required
                value={className}
                aria-invalid={invalid || undefined}
                onValueChange={(value) => setClassName(value as LeadClass)}
                placeholder="Sibling's class"
                options={LEAD_CLASSES.map((choice) => ({ value: choice, label: choice }))}
              />
            )}
          </Field>
          <ButtonRow>
            <Button type="submit" size="small" pending={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
            <Button variant="ghost" size="small" onClick={() => setEditing(false)} aria-disabled={pending || undefined}>
              Cancel
            </Button>
          </ButtonRow>
        </InPlaceForm>
      )}
    </div>
  )
}
