"use client"

import Link from "next/link"
import { useCallback, useId, useRef, useState, useTransition, type ReactNode } from "react"

import { Button, CodeText, focusNextFrame, focusSheetTitle, FoldingButton, KeyValueList, Note, Sheet, toast } from "@/components/kit"
import { spacedPhone } from "@/lib/format"
import { orLost } from "@/lib/save"
import type { AgentCheck, AgentConflict } from "@/lib/services/marketing-agents"

import { checkNewMarketingAgent, createMarketingAgent, type AgentDraftInput } from "./actions"
import { AgentFields } from "./agent-fields"
import { AGENT_LOST, agentRecordHref, codeTakenLine, phoneTakenLine, retiredCodeLine, type DraftRefusal } from "./outcome"
import { useRecreateForm, type RecreateParts } from "./recreate-agent"
import "./agents.css"

const EMPTY: AgentDraftInput = { fullName: "", phone: "", whatsapp: "", email: "", code: "" }

type Step =
  | { name: "form" }
  // `checked` is the input the check ran on, exactly what Create agent saves.
  | { name: "check"; check: Extract<AgentCheck, { kind: "ready" }>; checked: AgentDraftInput }
  | { name: "conflict"; conflict: AgentConflict }
  | { name: "recreate"; agentId: string; code: string }


// Add agent, for the Manager: type the details, check them as they will be
// saved, then create the agent, Approved. A phone or code already in use
// says whose it is; a retired record's code offers Recreate.
export function CreateAgent() {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<AgentDraftInput>(EMPTY)
  const [step, setStep] = useState<Step>({ name: "form" })
  const [refusal, setRefusal] = useState<DraftRefusal | null>(null)
  const [pending, startTransition] = useTransition()
  const [recreating, setRecreating] = useState(false)
  const busy = pending || recreating
  // Bumped on every edit, so a check answering after the details changed is
  // dropped instead of confirming values the form no longer holds.
  const edits = useRef(0)

  function edit(next: AgentDraftInput) {
    edits.current += 1
    setDraft(next)
  }

  function changeOpen(next: boolean) {
    if (busy) return
    setOpen(next)
    if (next) {
      edit(EMPTY)
      setStep({ name: "form" })
      setRefusal(null)
    }
  }

  const close = useCallback(() => setOpen(false), [])
  // Back to the form puts the keyboard on Check details, the button that opened the steps after it.
  const checkId = useId()
  const backToForm = useCallback(() => {
    setStep({ name: "form" })
    focusNextFrame(() => document.getElementById(checkId))
  }, [checkId])
  const formId = useId()
  const recreate = useRecreateForm({
    active: open && step.name === "recreate",
    agentId: step.name === "recreate" ? step.agentId : "",
    code: step.name === "recreate" ? step.code : "",
    initial: draft,
    onBusy: setRecreating,
    onDone: close,
    onBack: backToForm,
  })

  function check(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setRefusal(null)
    const form = event.currentTarget
    const checked = draft
    const version = edits.current
    startTransition(async () => {
      const answer = await orLost(() => checkNewMarketingAgent(checked), { status: "refused" as const, message: "The agent could not be checked just now. Nothing was saved. Try again in a moment." })
      if (edits.current !== version) return
      if (answer.status === "refused") return setRefusal(answer)
      setStep(answer.status === "ready" ? { name: "check", check: answer.check, checked } : { name: "conflict", conflict: answer.conflict })
      // The new step's title takes the keyboard; the form is still on the page until this renders.
      focusSheetTitle(form)
    })
  }

  function create(checked: AgentDraftInput, from: HTMLElement) {
    setRefusal(null)
    startTransition(async () => {
      const answer = await orLost(() => createMarketingAgent(checked), { status: "refused" as const, message: AGENT_LOST })
      if (answer.status === "refused") {
        setRefusal(answer)
        // A field to correct goes back to the form.
        if (answer.field) {
          setStep({ name: "form" })
          focusSheetTitle(from)
        }
        return
      }
      if (answer.status === "conflict") {
        setStep({ name: "conflict", conflict: answer.conflict })
        return focusSheetTitle(from)
      }
      toast(answer.message)
      setOpen(false)
    })
  }

  const parts: RecreateParts =
    step.name === "recreate"
      ? recreate
      : step.name === "form"
        ? {
            title: "Add agent",
            hint: "The agent starts Approved. You check the details before they are saved.",
            body: (
              <form id={formId} className="ag-stack" onSubmit={check} noValidate>
                <AgentFields fields={["full_name", "phone", "whatsapp", "email", "code"]} value={draft} onChange={edit} refused={refusal} disabled={busy} />
                {refusal && !refusal.field && (
                  <Note tone="bad" role="alert">
                    {refusal.message}
                  </Note>
                )}
              </form>
            ),
            foot: (
              <>
                <Button id={checkId} type="submit" form={formId} size="wide" pending={pending} disabled={recreating || draft.fullName.trim() === "" || draft.phone.trim() === ""}>
                  {pending ? "Checking…" : "Check details"}
                </Button>
                <Button variant="ghost" size="wide" onClick={() => changeOpen(false)} aria-disabled={busy}>
                  Cancel
                </Button>
              </>
            ),
          }
        : step.name === "check"
          ? {
              title: "Check before saving",
              hint: "This is how the agent will be saved.",
              body: (
                <>
                  <div role="group" aria-label="Agent to save">
                    <KeyValueList
                      items={[
                        { key: "Full name", value: step.check.fullName },
                        { key: "Mobile", value: spacedPhone(step.check.phone) },
                        { key: "WhatsApp", value: step.check.whatsapp ? spacedPhone(step.check.whatsapp) : "Same as mobile" },
                        { key: "Email", value: step.check.email ?? "None" },
                        {
                          key: "Code",
                          value: step.check.code ? (
                            <CodeText>{step.check.code}</CodeText>
                          ) : (
                            <>New, made on saving: {step.check.codePrefix}- and digits</>
                          ),
                        },
                      ]}
                    />
                  </div>
                  {refusal && (
                    <Note tone="bad" role="alert">
                      {refusal.message}
                    </Note>
                  )}
                </>
              ),
              foot: (
                <>
                  <Button size="wide" onClick={(event) => create(step.checked, event.currentTarget)} pending={pending} disabled={recreating}>
                    {pending ? "Saving…" : "Create agent"}
                  </Button>
                  <Button variant="ghost" size="wide" onClick={backToForm} aria-disabled={busy}>
                    Edit
                  </Button>
                </>
              ),
            }
          : conflictParts(step.conflict, {
              onOpenRecord: close,
              onBack: backToForm,
              onRecreate: (agentId, code, from) => {
                setStep({ name: "recreate", agentId, code })
                focusSheetTitle(from)
              },
            })

  return (
    <>
      {/* The page's main button: it folds into the round plus as the list scrolls (#669). */}
      <FoldingButton onClick={() => changeOpen(true)} label="Add agent" size="small" />
      <Sheet open={open} onOpenChange={changeOpen} title={parts.title} hint={parts.hint} closeLabel="Close" foot={parts.foot}>
        {parts.body}
      </Sheet>
    </>
  )
}

// Why nothing was saved: the phone or code belongs to someone, with a link to
// their record, or the code was a retired record's, with Recreate.
function conflictParts(
  conflict: AgentConflict,
  {
    onOpenRecord,
    onBack,
    onRecreate,
  }: {
    onOpenRecord: () => void
    onBack: () => void
    onRecreate: (agentId: string, code: string, from: HTMLElement) => void
  },
): RecreateParts {
  const retired = conflict.kind === "retired-code"
  const line =
    conflict.kind === "phone-taken"
      ? phoneTakenLine(conflict.agent)
      : conflict.kind === "code-taken"
        ? codeTakenLine(conflict.agent)
        : retiredCodeLine(conflict.agent, conflict.studentCount)
  const body: ReactNode = (
    <Note
      tone={retired ? "info" : "bad"}
      role="alert"
      action={
        <Link href={agentRecordHref(conflict.agent.code, retired)} onClick={onOpenRecord} className="ag-link">
          Open {conflict.agent.fullName}&apos;s record
        </Link>
      }
    >
      {line}
    </Note>
  )
  return {
    title: retired ? "Recreate this code?" : "Nothing was saved",
    hint: retired
      ? "A retired record's code comes back only through Recreate, for the same person."
      : "Each phone and each code belongs to one current agent.",
    body,
    foot: (
      <>
        {retired && (
          <Button size="wide" onClick={(event) => onRecreate(conflict.agent.id, conflict.agent.code, event.currentTarget)}>
            Recreate
          </Button>
        )}
        <Button variant="ghost" size="wide" onClick={onBack}>
          Edit
        </Button>
      </>
    ),
  }
}
