"use client"

import { useState, type ReactNode } from "react"

import { Button, ButtonLink, KeyValueList, Note, Popover, PopoverClose, Section, Sheet, Tag, TextLink } from "@/components/kit"
import type { AgentStatusAction } from "@/lib/services/marketing-agents"

import { DeleteRecordSheet } from "../_delete-records/delete-sheet"
import { agentRecordHref } from "./[id]/students-board"
import { SendInviteButton } from "./agent-invite"
import { AgentStatusSheet } from "./agent-status-actions"
import { ApproveAgentSheet } from "./approve-agent"
import { ACCOUNT_TAG, STATUS_TONE, type AccountKind, type AgentRow } from "./board"
import { ClaimAttempt } from "./claim-attempt"
import { tzs } from "./discount-outcome"
import { AgentDiscountChange, type DiscountAgent } from "./discount-sheet"
import { useEditAgent } from "./edit-agent"
import { displayPhone } from "./phone-shown"
import { RemoveSignInSheet } from "./remove-sign-in"
import "./agents.css"

const WHEN = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Dar_es_Salaam" })
const DAY = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Africa/Dar_es_Salaam" })
const when = (iso: string) => WHEN.format(new Date(iso))

// The accounts an invite can go to.
export const INVITABLE: readonly AccountKind[] = ["not_invited", "failed", "invited", "expired"]

export type AgentDialog = "approve" | "switch" | "retire" | "remove" | "delete" | "discount" | null

/** The Edit step: the agent, and a count that opens the boxes afresh each time Edit is pressed. */
export type EditStep = { id: string; edit: number }

/** Whether Send invite is the agent's next step: staff who approve, an agent switched on, an email, and an invite still to go or go again. */
export function invitable(row: AgentRow, canApprove: boolean): row is AgentRow & { email: string } {
  return canApprove && !row.switchedOff && row.email !== null && row.account !== null && INVITABLE.includes(row.account)
}

/** The Account section's line under the tag (prototype v8). */
export function accountLine(row: AgentRow): string {
  switch (row.account) {
    case "invited":
      return row.sentAt ? `Invite sent ${when(row.sentAt)}` : "Invite sent"
    case "expired":
      return row.sentAt ? `Link expired. Sent ${DAY.format(new Date(row.sentAt))}` : "Link expired"
    case "joined":
      return `Signs in with ${row.email ? "email" : "mobile"}`
    case "claim":
      return "Typed an email to check"
    case "no_email":
      return "No email for an invite"
    case "failed":
      return row.failedAt ? `Last invite failed ${when(row.failedAt)}` : "Last invite failed"
    case "not_invited":
      return "Invite not sent"
    default:
      return ""
  }
}

/**
 * The More button and its list (decision 15): Switch off or on, Retire,
 * Remove sign-in for a joined agent, then Delete for staff who delete
 * records. A retired agent's holds only Delete. `onEdit` puts Edit agent on
 * top, for a Pending agent in the sheet. Null when it would hold nothing.
 */
export function AgentMore({
  row,
  canApprove,
  canDelete,
  onPick,
  onEdit,
}: {
  row: AgentRow
  canApprove: boolean
  canDelete: boolean
  onPick: (dialog: Exclude<AgentDialog, null>) => void
  onEdit?: () => void
}) {
  const items: ReactNode[] = []
  const item = (key: string, label: string, run: () => void, bad = false) => (
    <PopoverClose
      key={key}
      render={
        <Button variant={bad ? "bad" : "ghost"} onClick={run}>
          {label}
        </Button>
      }
    />
  )
  if (canApprove && !row.retired) {
    if (onEdit) items.push(item("edit", "Edit agent", onEdit))
    items.push(item("switch", row.switchedOff ? "Switch on" : "Switch off", () => onPick("switch")))
    items.push(item("retire", "Retire", () => onPick("retire")))
    if (row.joined) items.push(item("remove", "Remove sign-in", () => onPick("remove"), true))
  }
  // Delete records needs agents.approve too (mayDelete).
  if (canDelete) items.push(item("delete", "Delete", () => onPick("delete"), true))
  if (items.length === 0) return null
  return (
    <Popover
      size="narrow"
      trigger={
        <Button variant="ghost" aria-label={`More for ${row.fullName}`}>
          More
        </Button>
      }
      title="More actions"
      closeLabel="Close"
    >
      <div className="flex flex-col gap-2">{items}</div>
    </Popover>
  )
}

/**
 * An agent's side sheet (#669, #670, spec #666 decisions 15 and 19,
 * prototype v8): the NAME and its Status tag in the head; the email claim,
 * details, account, discount and applicants in the body; the actions in a
 * foot pinned to the bottom, Open full record on top. Edit agent opens as a
 * step of the same sheet, with Back. Viewers get only Open full record; a
 * retired agent also a More holding Delete, for staff who delete records.
 *
 * `bare` is the record page's Details: no foot and no Applicants section,
 * since the page has both. The record page drives the Edit step and the
 * dialogs through `step` and `dialog`; the list leaves them to the sheet.
 */
export function AgentSheet({
  agent,
  open,
  onOpenChange,
  canApprove,
  canDelete,
  canManageDiscounts,
  standard,
  emailUnknown,
  claimsUnknown,
  bare = false,
  step: stepAsked,
  onStepChange,
  dialog: dialogAsked,
  onDialogChange,
  deleteAfter = null,
}: {
  agent: AgentRow | null
  open: boolean
  onOpenChange: (open: boolean) => void
  canApprove: boolean
  canDelete: boolean
  canManageDiscounts: boolean
  // Null when it couldn't be read: the amount shows without Change.
  standard: number | null
  // The emails couldn't be read: Approve and Edit agent are off, so no agent is
  // approved without their invite and no save sends an email it never read.
  emailUnknown: boolean
  // The waiting email claims couldn't be read.
  claimsUnknown: boolean
  bare?: boolean
  step?: EditStep | null
  onStepChange?: (step: EditStep | null) => void
  dialog?: AgentDialog
  onDialogChange?: (dialog: AgentDialog) => void
  // Where to go once the agent is deleted: the list, from the record page.
  deleteAfter?: string | null
}) {
  // The sheet keeps the last agent while it slides out.
  const [shown, setShown] = useState(agent)
  if (agent && agent !== shown) setShown(agent)
  const row = agent ?? shown
  const [ownStep, setOwnStep] = useState<EditStep | null>(null)
  const step = stepAsked === undefined ? ownStep : stepAsked
  const setStep = onStepChange ?? setOwnStep
  const editing = step !== null && row !== null && step.id === row.id
  const [ownDialog, setOwnDialog] = useState<AgentDialog>(null)
  const dialog = dialogAsked === undefined ? ownDialog : dialogAsked
  const setDialog = onDialogChange ?? setOwnDialog

  const edit = useEditAgent(
    row
      ? { ...row, signsInWithMobile: row.joined && !row.email }
      : { id: "", fullName: "", storedName: "", phone: null, whatsapp: null, email: null, code: "", leadCount: 0, joined: false, signsInWithMobile: false },
    step ? `${step.id}:${step.edit}` : "",
    () => setStep(null),
  )

  if (!row) return null
  const who = { id: row.id, fullName: row.fullName, code: row.code }
  const pending = row.status === "Pending" && !row.retired
  const startEdit = () => setStep({ id: row.id, edit: (step?.edit ?? 0) + 1 })
  const close = (next: boolean) => {
    if (next) return onOpenChange(true)
    if (edit.pending) return
    setStep(null)
    onOpenChange(false)
  }

  const more = (
    <AgentMore row={row} canApprove={canApprove} canDelete={canDelete} onPick={setDialog} onEdit={pending && !emailUnknown ? startEdit : undefined} />
  )
  const openRecord = (variant: "go" | "ghost") => (
    <ButtonLink href={agentRecordHref(row.id, null)} variant={variant} size={variant === "go" ? "wide" : undefined}>
      Open full record
    </ButtonLink>
  )

  // The foot (decision 15): one orange button at most, Open full record on top.
  const foot = editing ? (
    <>
      {edit.save}
      <Button variant="ghost" size="wide" onClick={() => setStep(null)} disabled={edit.pending}>
        Cancel
      </Button>
    </>
  ) : bare ? null : !canApprove || row.retired ? (
    <>
      {openRecord("go")}
      {row.retired && canDelete && <div className="ag-sheet-row">{more}</div>}
    </>
  ) : pending ? (
    <>
      <Button size="wide" icon="check" onClick={() => setDialog("approve")} disabled={emailUnknown}>
        Approve
      </Button>
      <div className="ag-sheet-row">
        {openRecord("ghost")}
        {more}
      </div>
    </>
  ) : (
    <>
      {openRecord("go")}
      <div className="ag-sheet-row">
        <Button variant="ghost" icon="pen" onClick={startEdit} disabled={emailUnknown}>
          Edit agent
        </Button>
        {more}
      </div>
    </>
  )

  const discountAgent: DiscountAgent = {
    id: row.id,
    fullName: row.fullName,
    code: row.code,
    phone: row.phone ? displayPhone(row.phone) : "No mobile",
    status: { label: row.tag, tone: row.tag === "Approved" ? "good" : row.tag === "Pending" ? "warn" : "bad" },
    studentCount: row.leadCount,
    interviewDiscount: row.ownDiscount,
    retired: row.retired,
  }
  const accountTag = row.account ? ACCOUNT_TAG[row.account] : null

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={close}
        placement="side"
        title={editing ? `Edit ${row.fullName}` : row.fullName}
        chips={editing ? undefined : <Tag tone={STATUS_TONE[row.tag]}>{row.tag}</Tag>}
        closeLabel="Close"
        onBack={editing ? () => setStep(null) : undefined}
        foot={foot || undefined}
        className="ag-sheet"
      >
        {editing ? (
          edit.body
        ) : (
          <>
            {claimsUnknown && row.account === "claim" && (
              <Section title="Email claim">
                <Note tone="bad" role="alert">
                  This agent&apos;s email claim could not be loaded. Reload the page in a moment.
                </Note>
              </Section>
            )}
            {row.claims.length > 0 && (
              <Section title="Email claim">
                {row.claims.length > 1 && <p className="ag-hint">{row.claims.length} attempts: confirming one rejects the rest.</p>}
                <div className="ag-stack">
                  {row.claims.map((claim) => (
                    <ClaimAttempt key={claim.id} agent={{ fullName: row.fullName, email: row.email, phone: row.phone }} claim={claim} canApprove={canApprove} />
                  ))}
                </div>
              </Section>
            )}
            <Section title="Agent">
              <KeyValueList
                items={[
                  { key: "Code", value: <span className="ag-mono">{row.code}</span> },
                  {
                    key: "Mobile",
                    value: row.phone ? (
                      <a href={`tel:${row.phone}`} className="ag-tel">
                        {displayPhone(row.phone)}
                      </a>
                    ) : (
                      <span className="ag-quiet">None</span>
                    ),
                  },
                  { key: "WhatsApp", value: row.whatsapp ? displayPhone(row.whatsapp) : <span className="ag-quiet">Same as mobile</span> },
                  { key: "Email", value: row.email ?? <span className="ag-quiet">None</span> },
                  { key: "Registered", value: when(row.registeredAt), reason: row.imported ? "By import" : undefined },
                  {
                    key: "Approved",
                    value: row.approvedAt ? (row.approvedBy ?? "Unknown") : <span className="ag-quiet">Not yet</span>,
                    reason: row.approvedAt ? when(row.approvedAt) : undefined,
                  },
                ]}
              />
              {row.notes.map((note) => (
                <p key={note} className="ag-hint">
                  {note}
                </p>
              ))}
            </Section>
            {accountTag && row.account !== "claim" && (
              <Section title="Account">
                <div className="ag-acct">
                  <Tag tone={accountTag.tone}>{accountTag.label}</Tag>
                  <small>{accountLine(row)}</small>
                </div>
                {invitable(row, canApprove) && <SendInviteButton agent={who} email={row.email} everSent={row.everSent} />}
              </Section>
            )}
            <Section title="Interview discount">
              <p className="ag-disc">
                <b className="ag-num">{tzs(row.discount)}</b>
                <span className="ag-quiet">{row.ownDiscount === null ? "Standard" : "Own amount"}</span>
                {canManageDiscounts && !row.retired && standard !== null && (
                  <TextLink onClick={() => setDialog("discount")} aria-label={`Change the interview discount for ${row.fullName}`}>
                    Change
                  </TextLink>
                )}
              </p>
            </Section>
            {!bare && (
              <Section title="Applicants">
                {row.leadCount > 0 ? (
                  <p className="ag-p">
                    {row.leadCount} {row.leadCount === 1 ? "applicant carries" : "applicants carry"} <span className="ag-mono">{row.code}</span>.
                  </p>
                ) : (
                  <p className="ag-p ag-quiet">
                    None carry <span className="ag-mono">{row.code}</span> yet.
                  </p>
                )}
              </Section>
            )}
          </>
        )}
      </Sheet>

      {canApprove && pending && (
        <ApproveAgentSheet
          key={`approve-${row.id}`}
          agent={who}
          email={row.email}
          mobile={row.joined && !row.email && row.phone ? displayPhone(row.phone) : null}
          open={dialog === "approve"}
          onOpenChange={(next) => setDialog(next ? "approve" : null)}
        />
      )}
      {canApprove && !row.retired && (
        <>
          <AgentStatusSheet
            key={`switch-${row.id}`}
            agent={who}
            action={(row.switchedOff ? "switch-on" : "switch-off") satisfies AgentStatusAction}
            open={dialog === "switch"}
            onOpenChange={(next) => setDialog(next ? "switch" : null)}
          />
          <AgentStatusSheet key={`retire-${row.id}`} agent={who} action="retire" open={dialog === "retire"} onOpenChange={(next) => setDialog(next ? "retire" : null)} />
          {row.joined && <RemoveSignInSheet key={`remove-${row.id}`} agent={who} open={dialog === "remove"} onOpenChange={(next) => setDialog(next ? "remove" : null)} />}
        </>
      )}
      {canDelete && (
        <DeleteRecordSheet
          key={`delete-${row.id}`}
          target={{ kind: "marketing_agent", id: row.id, name: row.fullName }}
          open={dialog === "delete"}
          onOpenChange={(next) => {
            setDialog(next ? "delete" : null)
          }}
          after={deleteAfter}
        />
      )}
      {standard !== null && canManageDiscounts && (
        <AgentDiscountChange
          key={`discount-${row.id}`}
          agent={discountAgent}
          standard={standard}
          canManage={canManageDiscounts}
          open={dialog === "discount"}
          onOpenChange={(next) => setDialog(next ? "discount" : null)}
        />
      )}
    </>
  )
}
