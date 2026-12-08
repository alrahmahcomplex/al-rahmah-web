"use client"

import { useState } from "react"

import { Button, CopyButton, KeyFacts, Note, PageHeader, RoundButton, Tag, type KeyFact, type RowsPerPage } from "@/components/kit"

import { SendInviteButton } from "../agent-invite"
import { AgentMore, AgentSheet, invitable, type AgentDialog, type EditStep } from "../agent-sheet"
import { ACCOUNT_TAG, STATUS_TONE, type AgentRow } from "../board"
import { tzs } from "../discount-outcome"
import { displayPhone } from "../phone-shown"
import { AgentStudents } from "./agent-students"
import { RECORD_STEPS, type StudentRow } from "./students-board"

/**
 * An agent's record page (#670, spec #666 decisions 16–21, prototype
 * B1nQxzuAU68nMuy94osFze v8). The title: round Back to the list, the NAME,
 * the year's students (none at all: no count) and the Status tag. On the
 * right Details, which opens the list's side sheet without its foot, then
 * Approve for a Pending agent, Edit agent and More for staff who approve
 * agents. Under it the key facts, and then the agent's students.
 */
export function AgentRecord({
  agent,
  year,
  years,
  rows,
  anyStudents,
  hidden,
  today,
  savedRows,
  referralLink,
  canApprove,
  canDelete,
  canManageDiscounts,
  standard,
  emailUnknown,
  claimsUnknown,
}: {
  agent: AgentRow
  year: number
  years: { year: number; count: number }[]
  rows: StudentRow[]
  anyStudents: boolean
  hidden: number
  today: string
  savedRows: RowsPerPage
  // The code's referral link to copy; null for a retired agent, or when the address can't be told.
  referralLink: string | null
  canApprove: boolean
  canDelete: boolean
  canManageDiscounts: boolean
  standard: number | null
  emailUnknown: boolean
  claimsUnknown: boolean
}) {
  const [sheetOpen, setSheetOpen] = useState(false)
  const [step, setStep] = useState<EditStep | null>(null)
  // Edit agent pressed on the page: leaving the Edit step closes the sheet rather than showing the details.
  const [editOnly, setEditOnly] = useState(false)
  const [dialog, setDialog] = useState<AgentDialog>(null)

  const acts = canApprove && !agent.retired
  const pending = agent.status === "Pending" && !agent.retired
  const openDetails = () => {
    setStep(null)
    setEditOnly(false)
    setSheetOpen(true)
  }
  const openEdit = () => {
    setStep({ id: agent.id, edit: (step?.edit ?? 0) + 1 })
    setEditOnly(true)
    setSheetOpen(true)
  }
  const changeStep = (next: EditStep | null) => {
    setStep(next)
    if (next === null && editOnly) {
      setEditOnly(false)
      setSheetOpen(false)
    }
  }

  const accountTag = agent.account ? ACCOUNT_TAG[agent.account] : null
  const facts: KeyFact[] = [
    {
      name: "Code",
      code: true,
      value: agent.code,
      action: referralLink && (
        <CopyButton value={referralLink} label="Copy the referral link" copiedMessage="Link copied" copyFailedMessage="Couldn’t copy the link" />
      ),
    },
    agent.phone ? { name: "Mobile", value: displayPhone(agent.phone), href: `tel:${agent.phone}` } : { name: "Mobile", value: "None", quiet: true },
    { name: "Interview discount", value: tzs(agent.discount), note: agent.ownDiscount === null ? "Standard" : undefined },
    accountTag
      ? {
          name: "Account",
          value: <Tag tone={accountTag.tone}>{accountTag.label}</Tag>,
          action: invitable(agent, canApprove) && <SendInviteButton agent={agent} email={agent.email} everSent={agent.everSent} link />,
        }
      : // With the emails unread, an agent's account is unknown, not waiting for approval.
        { name: "Account", value: agent.retired ? "Removed" : emailUnknown ? "Not loaded" : "After approval", quiet: true },
  ]

  const yearCount = years.find((each) => each.year === year)?.count ?? 0

  return (
    <>
      <PageHeader
        title={agent.fullName}
        back={{ fallback: "/staff/agents", label: "Back to Marketing Agents", within: "/staff", pageParams: RECORD_STEPS }}
        count={anyStudents ? yearCount : undefined}
        countLabel={`${yearCount} ${yearCount === 1 ? "student" : "students"} for ${year}`}
        tags={<Tag tone={STATUS_TONE[agent.tag]}>{agent.tag}</Tag>}
        className="ag-rec-head"
        actions={
          <>
            <Button variant="ghost" icon="info" aria-haspopup="dialog" onClick={openDetails} className="ag-rec-wide">
              Details
            </Button>
            <RoundButton icon="info" label="Details" size={40} aria-haspopup="dialog" onClick={openDetails} className="ag-rec-narrow" />
            {acts && pending && (
              <Button size="small" icon="check" onClick={() => setDialog("approve")} disabled={emailUnknown}>
                Approve
              </Button>
            )}
            {acts && (
              <Button variant="ghost" icon="pen" onClick={openEdit} disabled={emailUnknown}>
                Edit agent
              </Button>
            )}
            <AgentMore row={agent} canApprove={canApprove} canDelete={canDelete} onPick={setDialog} />
          </>
        }
      />
      {emailUnknown && (
        <Note tone="bad" role="alert" className="ag-rec-facts">
          This agent&apos;s email and account could not be loaded, so Approve and Edit agent are off. Reload the page in a moment.
        </Note>
      )}
      <KeyFacts facts={facts} className="ag-rec-facts" />
      <AgentStudents
        agentId={agent.id}
        year={year}
        years={years}
        rows={rows}
        anyStudents={anyStudents}
        hidden={hidden}
        today={today}
        savedRows={savedRows}
      />
      <AgentSheet
        agent={agent}
        open={sheetOpen}
        onOpenChange={(next) => {
          setSheetOpen(next)
          if (!next) setEditOnly(false)
        }}
        canApprove={canApprove}
        canDelete={canDelete}
        canManageDiscounts={canManageDiscounts}
        standard={standard}
        emailUnknown={emailUnknown}
        claimsUnknown={claimsUnknown}
        bare
        step={step}
        onStepChange={changeStep}
        dialog={dialog}
        onDialogChange={setDialog}
        deleteAfter="/staff/agents"
      />
    </>
  )
}
