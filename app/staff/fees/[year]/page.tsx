import type { Metadata } from "next"
import { Suspense } from "react"

import { Card, CardStack, Note, PageHeader, PageStack, pageTitle, ScrollToAnchor } from "@/components/kit"
import { getFeeSchedule } from "@/lib/services/fees"
import { findYearRecordId } from "@/lib/services/record-delete"
import { createClient } from "@/utils/supabase/server"

import { DeleteRecordButton } from "../../_delete-records/delete-sheet"
import { mayDelete } from "../../_delete-records/words"
import StaffForbidden from "../../forbidden"
import StaffNotFound from "../../not-found"
import { requireStaff } from "../../session"
import { AcademicYearEditor } from "../academic-year-editor"
import { AcademicYearView } from "../academic-year-view"
import { ScheduleEditor } from "../schedule-editor"
import { ScheduleView } from "../schedule-view"
import {
  canEditAcademicYear,
  canEditFeeAmounts,
  canReadFeeSchedule,
  canSeeFeeAmounts,
  NOT_SHOWN_WITHOUT_PAYMENTS_VIEW,
  parseScheduleYear,
} from "../years"

import "../fees.css"

export const metadata: Metadata = {
  title: pageTitle("Fee schedule"),
}

// One enrollment year's Fee schedule. The amounts are editable for staff who
// may record payments, the Academic-year start for staff who manage academic
// years, and everything is read-only for everyone else who may open it. Seats
// are set on the Seats screen (#449). Drawn in the new shell (#329).
export default async function FeeSchedulePage({ params }: { params: Promise<{ year: string }> }) {
  const staff = await requireStaff()
  if (!canReadFeeSchedule(staff.permissions)) return <StaffForbidden title="Fee schedule" thing="the fee schedule" />
  const canEdit = canEditFeeAmounts(staff.permissions)
  const canSetYear = canEditAcademicYear(staff.permissions)

  const year = parseScheduleYear((await params).year)
  if (year === null) return <StaffNotFound />

  // The schedule needs payments.view; without it the database would return
  // nothing and the page would wrongly say the year has no schedule.
  const supabase = await createClient()
  const schedule = canSeeFeeAmounts(staff.permissions) ? await getFeeSchedule(supabase, year) : null
  // Delete, for staff who hold Delete records and record payments (#648).
  const deletable = schedule?.ok && mayDelete(staff.permissions, "fee_schedule") ? await findYearRecordId(supabase, "fee_schedule", year) : null
  const scheduleId = deletable?.ok ? deletable.data : null

  return (
    <>
      <PageHeader
        title={`Fee schedule ${year}`}
        trail={[{ label: "All years", href: "/staff/fees" }]}
        actions={
          scheduleId && <DeleteRecordButton target={{ kind: "fee_schedule", id: scheduleId, name: String(year) }} after="/staff/fees" />
        }
      />
      {/* A band opened from the top bar search. */}
      <Suspense>
        <ScrollToAnchor block="center" />
      </Suspense>

      <PageStack>
        {schedule === null ? (
          <p className="kit-text">{NOT_SHOWN_WITHOUT_PAYMENTS_VIEW}</p>
        ) : !schedule.ok && schedule.error === "unavailable" ? (
          <Note tone="bad" role="alert">
            This fee schedule could not be loaded. Try again in a moment.
          </Note>
        ) : canEdit ? (
          // One editor whether or not the year has a schedule yet, so the
          // confirmation outlasts the refresh that brings the new schedule in.
          <ScheduleEditor year={year} amounts={schedule.ok ? schedule.data : null}>
            {schedule.ok && <ScheduleView schedule={schedule.data} />}
          </ScheduleEditor>
        ) : schedule.ok ? (
          <ScheduleView schedule={schedule.data} />
        ) : (
          <p className="kit-text">
            No fee schedule for {year} yet.
            {canSetYear && ` Once the Accountant creates it, you can set the Academic-year start here.`}
          </p>
        )}

        {schedule?.ok && (
          <Card title="Academic year" titleId="fees-academic-year">
            <CardStack>
              {canSetYear ? (
                <AcademicYearEditor year={year} start={schedule.data.academicYearStart}>
                  <AcademicYearView schedule={schedule.data} />
                </AcademicYearEditor>
              ) : (
                <AcademicYearView schedule={schedule.data} />
              )}
            </CardStack>
          </Card>
        )}
      </PageStack>
    </>
  )
}
