"use client"

import { useMemo, useState, useTransition } from "react"

import { Button, ButtonLink, EmptyState, FilterChoices, KeyValueList, KeyValueRows, Note, Section, Sheet, SheetSkeleton, StatusChip, Tag, TagRow, useLastShown } from "@/components/kit"
import type { StaffName } from "@/lib/services/applicant-assignees"
import type { LeadClosure, LeadStatus } from "@/lib/services/leads"

import { FeeEditNeededTag, SiblingFeeControls } from "./[id]/fee-edit"
import { FatherNameRow, PreviousSchoolRow } from "./[id]/father-school"
import { SeatPriorityTag } from "./[id]/seat-priority-tag"
import { SiblingGroupCard } from "./[id]/sibling-group"
import type { SiblingMemberView } from "@/lib/sibling-group-view"
import type { SiblingFeeFacts } from "./[id]/sibling-read"
import type { ApplicantSheetAnswer, ApplicantSheetFee } from "./sheet-view"

// The row the sheet opened from: what the list already knows, shown while
// the rest loads.
export type SheetApplicant = {
  id: string
  studentName: string
  status: LeadStatus
  closure: LeadClosure | null
  // Marks beside the status, from the list: Initially declined, Returning family, Imported.
  tags?: readonly string[]
}

// Who the applicant is assigned to, and, for staff who hold leads.assign, the
// people they may pick (the staff their role manages); null staff hides Assign.
export type SheetAssignee = {
  current: StaffName | null
  staff: StaffName[] | null
  onAssign: (staffId: string | null) => Promise<void>
}

// The side sheet an Applicants row opens (the owner's shell decision 4,
// 2026-11-11): Student with the father's name and previous school, Custodian,
// the Sibling group (#310), School fee and the next step, with
// "Open full record" in the foot. Kept mounted, so it slides out; focus goes
// back to the row that opened it.
export function ApplicantSheet({
  applicant: liveApplicant,
  answer: liveAnswer,
  open,
  onOpenChange,
  onChanged,
  onOpenMember,
  fullRecordHref = (id) => `/staff/applicants/${id}`,
  assignee: liveAssignee = null,
}: {
  applicant: SheetApplicant | null
  // Null while the applicant loads.
  answer: ApplicantSheetAnswer | null
  open: boolean
  onOpenChange: (open: boolean) => void
  // Reads the applicant again after a change made in the sheet.
  onChanged: () => void
  // Opens a sibling in the sheet.
  onOpenMember: (member: SiblingMemberView) => void
  // Open full record's address; from the list it carries the list back (record-link.ts).
  fullRecordHref?: (id: string) => string
  // The Assignee section, at the top; null leaves it out (prototype D7FoCbSoow7QWMMDAf1MVf v5).
  assignee?: SheetAssignee | null
}) {
  // While it slides out, the sheet keeps the applicant it showed: its title,
  // buttons and details stay until it is gone, as the other side sheets do.
  const live = useMemo(
    () => (liveApplicant ? { applicant: liveApplicant, answer: liveAnswer, assignee: liveAssignee } : null),
    [liveApplicant, liveAnswer, liveAssignee],
  )
  const kept = useLastShown(live)
  const applicant = kept?.applicant ?? null
  const answer = kept?.answer ?? null
  const assignee = kept?.assignee ?? null
  const view = answer?.status === "ready" ? answer.view : null
  const shown = view ?? applicant
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      placement="side"
      title={shown?.studentName ?? ""}
      chips={
        shown && (
          <TagRow>
            <StatusChip status={shown.status} />
            {shown.closure && <StatusChip status={shown.closure} />}
            {applicant?.tags?.map((tag) => (
              <Tag key={tag} tone="line">
                {tag}
              </Tag>
            ))}
          </TagRow>
        )
      }
      closeLabel="Close"
      foot={
        applicant && (
          <>
            {view?.id === applicant.id && view.checkInHref && (
              <ButtonLink href={view.checkInHref} size="wide" chevron>
                Check in this family
              </ButtonLink>
            )}
            <ButtonLink href={fullRecordHref(applicant.id)} variant="ghost" size="wide">
              Open full record
            </ButtonLink>
          </>
        )
      }
    >
      {answer === null ? (
        <SheetSkeleton label="Opening the record…" />
      ) : answer.status === "not-found" ? (
        <Note tone="bad" role="alert">
          This application can&apos;t be found. It may have been removed.
        </Note>
      ) : answer.status === "failed" ? (
        <Note tone="bad" role="alert">
          This application could not be loaded. Try again in a moment.
        </Note>
      ) : (
        <>
          {assignee && <AssigneeSection key={answer.view.id} assignee={assignee} />}
          <Section title="Student">
            <KeyValueList items={answer.view.student.map(([key, value]) => ({ key, value, numeric: key === "Admission Number" }))} />
            {answer.view.fatherAndSchool ? (
              <KeyValueRows>
                <FatherNameRow
                  key={"f-" + answer.view.id}
                  leadId={answer.view.id}
                  studentName={answer.view.studentName}
                  father={answer.view.fatherAndSchool.father}
                  enrolled={answer.view.status === "Enrolled"}
                  compareWith={answer.view.sibling?.compareWith ?? null}
                  canEdit={answer.view.canEdit}
                  onChanged={onChanged}
                />
                <PreviousSchoolRow
                  key={"s-" + answer.view.id}
                  leadId={answer.view.id}
                  className={answer.view.className}
                  school={answer.view.fatherAndSchool.previousSchool}
                  canEdit={answer.view.canEdit}
                  onChanged={onChanged}
                />
              </KeyValueRows>
            ) : (
              <Note tone="bad" role="alert">
                The father’s name and previous school could not be loaded. Try again in a moment.
              </Note>
            )}
          </Section>
          <Section title="Custodian">
            <KeyValueList items={answer.view.custodian.map(([key, value]) => ({ key, value }))} />
          </Section>
          {answer.view.sibling ? (
            <SiblingGroupCard
              key={answer.view.id}
              view={answer.view.sibling}
              open={answer.view.open}
              inSheet
              familyHref={answer.view.familyHref}
              onChanged={onChanged}
              onOpenMember={onOpenMember}
            />
          ) : (
            <Section title="Sibling group">
              <Note tone="bad" role="alert">
                The sibling group could not be loaded. Try again in a moment.
              </Note>
            </Section>
          )}
          {answer.view.fee && (
            <FeeSection leadId={answer.view.id} fee={answer.view.fee} sibling={answer.view.sibling?.fee ?? null} onChanged={onChanged} />
          )}
          {answer.view.checkInHref ? (
            <Note tone="wait" icon="info">
              Sent from the Admission form. Check-in fills in the missing answers.
            </Note>
          ) : (
            answer.view.nextStep &&
            (answer.view.nextStep.state === "ready" ? (
              <Note>Next step: {answer.view.nextStep.title}.</Note>
            ) : (
              <Note tone="bad" role="alert">
                The next step could not be worked out. Try again in a moment.
              </Note>
            ))
          )}
        </>
      )}
    </Sheet>
  )
}

// Who the applicant is assigned to; Assign (or Change) opens the staff the
// signed-in person may assign, Not assigned first. A pick saves at once.
function AssigneeSection({ assignee }: { assignee: SheetAssignee }) {
  const [choosing, setChoosing] = useState(false)
  const [saving, startSaving] = useTransition()
  const { current, staff } = assignee
  return (
    <Section title="Assignee">
      <div className="ap-assign">
        {current ? <b>{current.name}</b> : <span className="kit-quiet">Not assigned</span>}
        {staff && (
          <Button variant="ghost" size="small" aria-expanded={choosing} onClick={() => setChoosing((open) => !open)} pending={saving}>
            {saving ? "Saving…" : current ? "Change" : "Assign"}
          </Button>
        )}
      </div>
      {staff && choosing && (
        <div className="ap-assign-list">
          <p className="kit-small">Staff you manage</p>
          <FilterChoices
            label="Assign to"
            allLabel="Not assigned"
            options={staff.map((each) => ({ value: each.id, label: each.name }))}
            value={current?.id ?? ""}
            onChange={(value) =>
              startSaving(async () => {
                await assignee.onAssign(value || null)
                setChoosing(false)
              })
            }
          />
        </div>
      )}
    </Section>
  )
}

// The record's School fee summary: the same four rows as its Overview card,
// with "Granted: fee edit needed", and Edit fee and "Leave the fee as it is"
// beside Record payment for staff who may record payments (#311).
function FeeSection({
  leadId,
  fee,
  sibling,
  onChanged,
}: {
  leadId: string
  fee: ApplicantSheetFee
  sibling: SiblingFeeFacts | null
  onChanged: () => void
}) {
  return (
    <Section title="School fee">
      {sibling && <FeeEditNeededTag fee={sibling} />}
      {fee.state === "failed" ? (
        <Note tone="bad" role="alert">
          The School fee could not be loaded. Try again in a moment.
        </Note>
      ) : fee.state === "no-schedule" ? (
        <EmptyState size="line" title={<>No fee schedule for {fee.year} yet.</>} />
      ) : (
        <>
          <KeyValueList
            items={[
              { key: "Annual fee", value: fee.annualFee, numeric: true, reason: fee.why },
              { key: "Paid", value: fee.paid, numeric: true },
              { key: "Balance", value: fee.balance, numeric: true },
              {
                key: "Seat priority",
                value: fee.priority ? <SeatPriorityTag priority={fee.priority} /> : "none yet",
                reason: fee.priority && fee.priorityReachedOn ? `since ${fee.priorityReachedOn}` : undefined,
              },
            ]}
          />
          {sibling ? (
            <SiblingFeeControls key={leadId} leadId={leadId} fee={sibling} recordHref={fee.recordPaymentHref} onChanged={onChanged} />
          ) : (
            fee.recordPaymentHref && (
              <ButtonLink href={fee.recordPaymentHref} variant="ghost" size="small">
                Record payment
              </ButtonLink>
            )
          )}
        </>
      )}
    </Section>
  )
}
