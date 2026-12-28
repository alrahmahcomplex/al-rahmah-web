"use client"

import { useEffect, useState, useTransition } from "react"

import { ButtonLink, EmptyState, type KeyValueItem, KeyValueList, Note, Section, Sheet, SheetSkeleton, Tag, TagRow, useLastShown } from "@/components/kit"
import { formatCount, spacedPhone, tzs } from "@/lib/format"
import { orLost } from "@/lib/save"
import { formatDate } from "@/lib/school-calendar"
import { FEE_DISCOUNT_NAMES } from "@/lib/services/discounts"
import { BAND_NAMES } from "@/lib/services/fees"

import { enrolledBy } from "../applicants/[id]/enrolment-text"
import { InstalmentTable } from "../applicants/[id]/instalment-table"
import { PaymentList } from "../applicants/[id]/payment-list"
import { SeatPriorityTag } from "../applicants/[id]/seat-priority-tag"
import type { BoardRow } from "./board"
import { loadEnrollmentSheet, type SheetDetails, type SheetMoney, type SheetOutcome } from "./sheet-actions"

const INSTALMENTS = ["First", "Second", "Third"] as const
const quiet = (words: string) => <span className="kit-quiet">{words}</span>

/**
 * The student of a row on the Enrollments list, in a read-only side sheet
 * (#825, prototype v6): the student, the custodian, and with payments.view
 * the School fee, its instalments and the payments as the record shows them.
 * View full record opens the record.
 */
export function EnrollmentSheet({ row, year, money, fullRecordHref, onClose }: { row: BoardRow | null; year: number; money: boolean; fullRecordHref: (row: BoardRow) => string; onClose: () => void }) {
  // The row as it was last shown, so the sheet keeps its content while it closes.
  const current = useLastShown(row)
  const [outcome, setOutcome] = useState<{ id: string; value: SheetOutcome } | null>(null)
  const [, startLoading] = useTransition()

  // Read each time a row opens, so the payments are today's.
  useEffect(() => {
    if (!row) return
    let live = true
    startLoading(async () => {
      const value: SheetOutcome = await orLost(() => loadEnrollmentSheet(row.leadId), { ok: false, message: "This student could not be loaded. Check your connection and try again." })
      if (live) setOutcome({ id: row.id, value })
    })
    return () => {
      live = false
    }
  }, [row])

  // Another student's details never show.
  const loaded = outcome && current && outcome.id === current.id ? outcome.value : null

  return (
    <Sheet
      open={row !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      placement="side"
      title={current?.studentName ?? ""}
      hint={current ? `${current.admissionNumber} · ${current.className} · ${current.dayOrBoarding}` : undefined}
      chips={
        current && (
          <TagRow>
            <Tag tone={current.status === "Enrolled" ? "ok" : "line"}>{current.status}</Tag>
            {current.imported && <Tag tone="line">Imported</Tag>}
            {current.closure && <Tag tone="line">{current.closure}</Tag>}
          </TagRow>
        )
      }
      closeLabel="Close"
      foot={
        current && (
          <ButtonLink href={fullRecordHref(current)} size="wide">
            View full record
          </ButtonLink>
        )
      }
    >
      {current &&
        (loaded === null ? (
          <SheetSkeleton label="Loading the student" />
        ) : !loaded.ok ? (
          <Note tone="bad" role="alert">
            {loaded.message}
          </Note>
        ) : (
          <Details row={current} year={year} money={money} details={loaded.details} />
        ))}
    </Sheet>
  )
}

function Details({ row, year, money, details }: { row: BoardRow; year: number; money: boolean; details: SheetDetails }) {
  const enrolled = row.status === "Enrolled"
  const student: KeyValueItem[] = [
    { key: "Admission Number", value: row.admissionNumber, numeric: true },
    { key: "Class", value: row.className },
    // A stream with no label is named by its class alone.
    { key: "Stream", value: row.stream === null ? quiet("Waiting for a stream") : row.stream === row.className ? row.stream : `${row.className} ${row.stream}` },
    { key: "Day or boarding", value: row.dayOrBoarding },
    { key: "Gender", value: row.gender ?? quiet("Not given") },
    { key: "Enrollment year", value: String(year), numeric: true },
  ]
  // Without payments.view there is no School fee section, so the day stands here and names no payment.
  if (!money) {
    student.push({ key: "Enrolled", value: enrolled ? (row.since ? formatDate(row.since) : "Yes") : quiet("Not yet"), numeric: enrolled })
    if (!enrolled && row.since) student.push({ key: "Holding a seat since", value: formatDate(row.since), numeric: true })
  }
  return (
    <>
      <Section title="Student">
        <KeyValueList items={student} />
      </Section>
      <Section title="Custodian">
        {details.custodian.length === 0 ? (
          <EmptyState size="line" title="No custodian on file." />
        ) : (
          <KeyValueList items={details.custodian.map(([key, value]) => (key === "Phone" ? { key, value: spacedPhone(value), numeric: true } : { key, value }))} />
        )}
      </Section>
      {details.money && <Money row={row} money={details.money} />}
    </>
  )
}

function Money({ row, money: { fee, payments, refunds } }: { row: BoardRow; money: SheetMoney }) {
  return (
    <>
      <Section title="School fee">
        {fee.kind === "no-schedule" ? (
          <EmptyState size="line" title={`No fee schedule for ${fee.year} yet.`} />
        ) : (
          <>
            <KeyValueList
              items={[
                {
                  key: "Annual fee",
                  keyReason: [
                    <>
                      {BAND_NAMES[fee.band]}, {fee.dayOrBoarding}
                    </>,
                    fee.discount && (
                      <>
                        {FEE_DISCOUNT_NAMES[fee.discount.kind]} discount, {fee.discount.percent}% off TZS {formatCount(fee.bandFee)}
                      </>
                    ),
                  ],
                  value: tzs(fee.schoolFee),
                  numeric: true,
                },
                { key: "Total paid", value: tzs(fee.totalPaid), numeric: true },
                { key: "Balance", value: tzs(fee.balance), numeric: true },
                {
                  key: "Seat priority",
                  keyReason: fee.priorityReachedOn && <>Since {formatDate(fee.priorityReachedOn)}</>,
                  value: fee.priority ? <SeatPriorityTag priority={fee.priority} /> : quiet("None yet"),
                },
                enrolledItem(row, fee.enrolment && { on: fee.enrolment.on, words: enrolledBy(fee.enrolment) }),
              ]}
            />
            <InstalmentTable rows={fee.instalments.map((instalment, index) => ({ name: INSTALMENTS[index], due: formatDate(instalment.due), amount: formatCount(instalment.amount) }))} />
          </>
        )}
      </Section>
      <Section title="Payments">
        {payments.length === 0 && refunds.length === 0 ? <EmptyState size="line" title="No payments recorded yet." /> : <PaymentList leadId={row.leadId} payments={payments} refunds={refunds} canAdjust={false} />}
      </Section>
    </>
  )
}

/** How the student enrolled: by a payment or the Academic-year start as the record says it, by the import, or not yet. */
function enrolledItem(row: BoardRow, enrolment: { on: string; words: string } | null): KeyValueItem {
  if (enrolment) return { key: "Enrolled", keyReason: <>On {formatDate(enrolment.on)}</>, value: enrolment.words }
  if (row.money?.enrolledBy === "import") return { key: "Enrolled", keyReason: row.since && <>On {formatDate(row.since)}</>, value: "Imported as enrolled" }
  return { key: "Enrolled", value: quiet("Not yet") }
}
