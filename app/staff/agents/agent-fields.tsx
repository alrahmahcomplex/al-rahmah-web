"use client"

import { useId } from "react"

import type { IconName } from "@/components/icons"
import { formatAgentCode } from "@/components/guided-form/typing"
import { Field, FieldHint } from "@/components/kit"
import type { AgentDraftField } from "@/lib/services/marketing-agents"

import type { AgentDraftInput } from "./actions"
import { FIELD_LABELS } from "./outcome"
import "./agents.css"

const KEYS: Record<AgentDraftField, keyof AgentDraftInput> = {
  full_name: "fullName",
  phone: "phone",
  whatsapp: "whatsapp",
  email: "email",
  code: "code",
}

// The label's words, inside the box (owner, 2 Dec 2026: no label above a box).
const PLACEHOLDERS: Record<AgentDraftField, string> = {
  full_name: FIELD_LABELS.full_name,
  phone: FIELD_LABELS.phone,
  whatsapp: `${FIELD_LABELS.whatsapp} (optional)`,
  email: `${FIELD_LABELS.email} (optional)`,
  code: `${FIELD_LABELS.code} (optional)`,
}

const ICONS: Partial<Record<AgentDraftField, IconName>> = { phone: "phone", whatsapp: "chat", email: "mail" }

const HINTS: Partial<Record<AgentDraftField, string>> = {
  whatsapp: "Optional. Leave empty if it is the mobile.",
  email: "Optional. Saved as confirmed by you.",
  code: "Optional. The code the agent already uses; leave empty to make a new one.",
}

// The agent's details, for the Add agent and Recreate dialogs. A field the
// database refused is marked, with the reason under it. `disabled` locks the
// fields while their values are being checked or saved.
export function AgentFields({
  fields,
  value,
  onChange,
  refused,
  disabled = false,
}: {
  fields: AgentDraftField[]
  value: AgentDraftInput
  onChange: (next: AgentDraftInput) => void
  refused?: { field?: AgentDraftField; message: string } | null
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="ag-stack">
      {fields.map((field) => {
        const key = KEYS[field]
        const invalid = refused?.field === field
        const hint = HINTS[field]
        return (
          <div key={field} className="ag-field">
            <Field
              size="compact"
              alignStart
              icon={ICONS[field]}
              id={`${id}-${field}`}
              placeholder={PLACEHOLDERS[field]}
              aria-label={FIELD_LABELS[field]}
              value={value[key]}
              type={field === "email" ? "email" : field === "phone" || field === "whatsapp" ? "tel" : "text"}
              inputMode={field === "phone" || field === "whatsapp" ? "tel" : undefined}
              autoComplete="off"
              spellCheck={false}
              required={field === "full_name" || field === "phone"}
              disabled={disabled}
              code={field === "code"}
              // On a short phone the keyboard can cover the field; keep it in view.
              onFocus={(event) => event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" })}
              // A code is ABC-123, with the hyphen added by itself.
              onChange={(event) =>
                onChange({ ...value, [key]: field === "code" ? formatAgentCode(event.target.value, value.code) : event.target.value })
              }
              invalid={invalid}
              aria-describedby={invalid ? `${id}-${field}-error` : hint ? `${id}-${field}-hint` : undefined}
            />
            {invalid ? (
              field === "code" ? (
                // A code box's refusal stays in line with its hint, 20px in, as on Promo codes.
                <FieldHint id={`${id}-${field}-error`} inset tone="bad">
                  {refused?.message}
                </FieldHint>
              ) : (
                <p id={`${id}-${field}-error`} className="ag-error">
                  {refused?.message}
                </p>
              )
            ) : (
              hint && (
                <FieldHint id={`${id}-${field}-hint`} inset={field === "code"}>
                  {hint}
                </FieldHint>
              )
            )}
          </div>
        )
      })}
    </div>
  )
}
