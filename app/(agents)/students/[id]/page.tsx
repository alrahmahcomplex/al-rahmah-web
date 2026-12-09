import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { Card, CardPart, KeyValueList, MessageText, Note, PageHeader, StepTrack, StepTrackStopped, pageTitle, type StepTrackItem } from "@/components/kit"
import { getLanguage } from "@/lib/language"
import { OFFICE_PHONE } from "@/lib/office"
import { formatDateIn } from "@/lib/school-calendar"
import { getAgentStudent } from "@/lib/services/agent-students"
import { createClient } from "@/utils/supabase/server"

import { AGENTS_COPY, firstName, PROGRESS_STEPS, STUDENTS_COPY } from "../../copy"
import { StudentReminderActions } from "./reminder-actions"

type Props = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [{ id }, language, supabase] = await Promise.all([params, getLanguage(), createClient()])
  const result = await getAgentStudent(supabase, id)
  if (result.ok && result.data.kind === "active" && result.data.student) {
    return { title: pageTitle(result.data.student.name) }
  }
  return { title: pageTitle(AGENTS_COPY[language].navStudents) }
}

export default async function AgentStudentDetailPage({ params }: Props) {
  const [{ id }, language, supabase] = await Promise.all([params, getLanguage(), createClient()])
  const result = await getAgentStudent(supabase, id)

  if (!result.ok && result.error === "not-agent") redirect("/auth?from=home")
  if (!result.ok || result.data.kind !== "active") redirect("/home")

  const student = result.data.student
  if (!student) notFound()

  const copy = AGENTS_COPY[language]
  const studentsCopy = STUDENTS_COPY[language]

  const isDeclined = student.status === "Declined"
  const currentIndex = PROGRESS_STEPS.indexOf(student.status)
  const stepItems: StepTrackItem[] = PROGRESS_STEPS.map((status, index) => ({
    key: status,
    label: studentsCopy.statuses[status],
    state:
      student.status === "Enrolled" || index < currentIndex
        ? "done"
        : index === currentIndex
          ? "current"
          : "upcoming",
  }))

  const interviewText = student.result
    ? copy.resultValue(student.result.outcome, student.result.score)
    : student.interviewRegistered
      ? studentsCopy.resultPending
      : "—"

  const declinedWhy = student.declinedReason
    ? (studentsCopy.declinedReasons[student.declinedReason] ?? student.declinedReason)
    : null

  const reminderMessage = student.reminder
    ? studentsCopy.reminder[student.reminder.step](firstName(student.name), OFFICE_PHONE)
    : null

  return (
    <>
      <PageHeader title={student.name} />
      <div className={student.reminder ? "ag-cols" : "ag-cols ag-cols-single"}>
        <Card title={copy.stepNow}>
          {isDeclined ? (
            <StepTrackStopped title={studentsCopy.statuses.Declined} reason={declinedWhy} />
          ) : (
            <div className="ag-step-wrap">
              <StepTrack label={copy.stepNow} steps={stepItems} />
            </div>
          )}
          {student.notActive && <Note className="ag-not-active">{studentsCopy.notActive}</Note>}

          <CardPart>
            <KeyValueList
              items={[
                { key: copy.classLabel, value: student.className },
                { key: copy.interviewLabel, value: interviewText },
                { key: copy.changedLabel, value: formatDateIn(student.lastChange, language) },
              ]}
            />
          </CardPart>
        </Card>

        {student.reminder && reminderMessage && (
          <Card title={copy.remindLine[student.reminder.step]}>
            <MessageText>{reminderMessage}</MessageText>
            <StudentReminderActions language={language} message={reminderMessage} />
          </Card>
        )}
      </div>
    </>
  )
}
