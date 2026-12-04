"use client"

import { useId, useState, useTransition, type ReactNode } from "react"

import { Button, FieldError, NamedField, Note, toast } from "@/components/kit"
import { formatAgentCode } from "@/components/guided-form/typing"
import type { AgentEditField } from "@/lib/services/agent-edit"

import { editMarketingAgent, type EditAnswer } from "./actions"
import { codeLine, codeOpen, draftChanged, openDraft, typeCode, typeName, type EditAgent, type EditDraft } from "./edit-draft"
import { codeCarriedLine, EMAIL_LOCKED, type EditRefusal } from "./outcome"

const LOST: EditRefusal = { message: "The change could not be confirmed. Check your connection, reload the page and see whether it was saved." }

// The box each of the database's field names belongs to.
const BOX: Record<AgentEditField, keyof EditDraft> = { full_name: "fullName", phone: "phone", whatsapp: "whatsapp", email: "email", code: "code" }

export type EditableAgent = EditAgent & {
  id: string
  // The name as the record spells it; the boxes show it in capitals, and an unchanged name goes back as it was.
  storedName: string
  // They joined: their email is their sign-in, and only they change it (decision 6).
  joined: boolean
  // They sign in with their mobile: a new mobile moves their sign-in (decision 5).
  signsInWithMobile: boolean
}

/**
 * The Edit agent step of the agent's sheet (#669, spec #666 decisions 1–6,
 * prototype v8): Full name, Mobile, WhatsApp, Email and Code, each a named
 * field for words. Save stays off until a box changes; the code follows a
 * corrected name until the Code box is typed in; a code applicants carry and
 * a joined agent's email are locked with the reason under them. The
 * database's refusals show under their box on Save.
 */
export function useEditAgent(
  agent: EditableAgent,
  // A new value opens the boxes afresh from the record: another agent, or Edit pressed again.
  opening: string,
  onSaved: () => void,
): { body: ReactNode; save: ReactNode; pending: boolean } {
  const ids = useId()
  const [draft, setDraft] = useState(() => openDraft(agent))
  const [refusal, setRefusal] = useState<EditRefusal | null>(null)
  const [opened, setOpened] = useState(opening)
  const [pending, startTransition] = useTransition()
  if (opened !== opening) {
    setOpened(opening)
    setDraft(openDraft(agent))
    setRefusal(null)
  }
  const changed = draftChanged(draft, agent)
  const formId = `${ids}-form`
  const idOf = (box: keyof EditDraft) => `${ids}-${box}`
  const errorOf = (box: keyof EditDraft) => (refusal?.field && BOX[refusal.field] === box ? refusal.message : undefined)
  const edit = (next: EditDraft) => {
    setDraft(next)
    setRefusal(null)
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !changed) return
    setRefusal(null)
    startTransition(async () => {
      let answer: EditAnswer
      try {
        const fullName = draft.fullName.trim().replace(/\s+/g, " ")
        answer = await editMarketingAgent(agent.id, {
          fullName: fullName === agent.fullName ? agent.storedName : fullName,
          phone: draft.phone,
          whatsapp: draft.whatsapp,
          email: draft.email,
          code: draft.code.trim(),
        })
      } catch {
        answer = { status: "refused", ...LOST }
      }
      if (answer.status === "refused") {
        setRefusal(answer)
        if (answer.field) document.getElementById(idOf(BOX[answer.field]))?.focus()
        return
      }
      toast(answer.message)
      onSaved()
    })
  }

  const field = (
    box: keyof EditDraft,
    props: { name: string; icon: Parameters<typeof NamedField>[0]["icon"]; type?: string; placeholder?: string; locked?: string | null; hint?: string | null; className?: string },
    onChange: (value: string) => EditDraft,
  ) => {
    const error = errorOf(box)
    const hintId = `${idOf(box)}-hint`
    const errorId = `${idOf(box)}-error`
    return (
      <div className="ag-field">
        <NamedField
          id={idOf(box)}
          name={props.name}
          icon={props.icon}
          words
          type={props.type}
          inputMode={props.type === "tel" ? "tel" : props.type === "email" ? "email" : undefined}
          placeholder={props.locked ? "None" : props.placeholder}
          value={draft[box] as string}
          onChange={(event) => edit(onChange(event.target.value))}
          locked={props.locked ?? undefined}
          invalid={Boolean(error)}
          aria-describedby={[props.hint && !error ? hintId : null, errorId].filter(Boolean).join(" ")}
          autoComplete="off"
          spellCheck={false}
          className={props.className}
        />
        {props.hint && !error && (
          <p id={hintId} className="ag-hint">
            {props.hint}
          </p>
        )}
        <FieldError id={errorId} message={error} alignStart />
      </div>
    )
  }

  const body = (
    <form id={formId} onSubmit={submit} noValidate className="ag-stack">
      {field("fullName", { name: "Full name", icon: "user" }, (value) => typeName(draft, agent, value))}
      {field(
        "phone",
        { name: "Mobile", icon: "phone", type: "tel", hint: agent.signsInWithMobile ? "They sign in with this number. After saving, they use the new one." : null },
        (value) => ({ ...draft, phone: value }),
      )}
      {field("whatsapp", { name: "WhatsApp", icon: "chat", type: "tel", placeholder: "Optional" }, (value) => ({ ...draft, whatsapp: value }))}
      {field("email", { name: "Email", icon: "mail", type: "email", placeholder: "Optional", locked: agent.joined ? EMAIL_LOCKED : null }, (value) => ({
        ...draft,
        email: value,
      }))}
      {field(
        "code",
        { name: "Code", icon: "tag", locked: codeOpen(agent) ? null : codeCarriedLine(agent.leadCount), hint: codeLine(draft, agent), className: "ag-mono" },
        (value) => typeCode(draft, formatAgentCode(value, draft.code)),
      )}
      {refusal && !refusal.field && (
        <Note tone="bad" role="alert">
          {refusal.message}
        </Note>
      )}
    </form>
  )

  const save = (
    <Button type="submit" form={formId} size="wide" disabled={!changed} pending={pending}>
      {pending ? "Saving…" : "Save"}
    </Button>
  )
  return { body, save, pending }
}
