import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { Card, FilterMenu, ListRow, Note, PageHeader, Tag, pageTitle, type FilterMenuOption } from "@/components/kit"
import { getLanguage } from "@/lib/language"
import { getAgentStudents, type AgentStudentStatus } from "@/lib/services/agent-students"
import { createClient } from "@/utils/supabase/server"

import { AGENTS_COPY, MAX_SHOWN, PAGE_SIZE, PROGRESS_STEPS, shownFrom, stepFrom, STUDENTS_COPY } from "../copy"
import { shownYears, withYear, yearFrom, yearList } from "../year"

export async function generateMetadata(): Promise<Metadata> {
  const language = await getLanguage()
  return { title: pageTitle(AGENTS_COPY[language].navStudents) }
}

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>

const ALL_STEPS: readonly AgentStudentStatus[] = [...PROGRESS_STEPS, "Declined"]

// The current year opens on its first few students, so Earlier years shows on
// the same phone screen; See all opens the whole list (owner, 28 Nov 2026).
const PREVIEW = 5

export default async function AgentsStudentsPage({ searchParams }: { searchParams: SearchParams }) {
  const [language, params, supabase] = await Promise.all([getLanguage(), searchParams, createClient()])
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100) : ""
  const step = stepFrom(params.step)
  const shown = shownFrom(params.n)
  const seeAll = params.all === "1" || params.n !== undefined
  const askedYear = yearFrom(params.year)

  const list = await getAgentStudents(supabase, { search, limit: shown, offset: 0, step, year: askedYear })
  if (!list.ok && list.error === "not-agent") redirect("/auth?from=home")
  if (!list.ok || list.data.kind !== "active") redirect("/home")

  const { allTotal, total, matched, students, steps } = list.data
  const copy = AGENTS_COPY[language]
  const studentsCopy = STUDENTS_COPY[language]

  if (allTotal === 0) {
    return (
      <>
        <PageHeader title={copy.navStudents} />
        <Note>{studentsCopy.emptyNote}</Note>
      </>
    )
  }

  const { shown: year, current } = shownYears(list.data)
  const isCurrent = year === current
  const otherYears = yearList(list.data, current).filter((each) => each.year !== current && each.total > 0)
  // A search looks in every year, so its links leave the year out.
  const linkYear = search ? current : year
  const studentsHref = (next: { q?: string | null; step?: AgentStudentStatus | null; n?: number | null; all?: boolean }) =>
    withYear("/students", linkYear, current, {
      q: next.q,
      step: next.step,
      n: next.n ? String(next.n) : null,
      all: next.all ? "1" : null,
    })

  const preview = isCurrent && !search && !step && !seeAll && matched > PREVIEW
  const rows = preview ? students.slice(0, PREVIEW) : students

  const currentLabel = step ? studentsCopy.statuses[step] : studentsCopy.all
  const filterOptions: FilterMenuOption[] = [
    {
      value: "all",
      label: studentsCopy.all,
      count: total,
      href: studentsHref({ q: search || null, step: null }),
    },
    ...ALL_STEPS.map((status) => ({
      value: status,
      label: studentsCopy.statuses[status],
      count: steps[status],
      href: studentsHref({ q: search || null, step: status }),
      disabled: steps[status] === 0 && step !== status,
    })),
  ]
  const filter = (
    <FilterMenu label={copy.filter} currentLabel={currentLabel} value={step ?? "all"} active={step !== null} options={filterOptions} />
  )

  const subtitle = search ? (
    <span className="ag-sub">
      <span>
        {copy.resultsFor(search)} · {matched} · {copy.allYears}
      </span>
      <Link href={studentsHref({ step })} className="kit-link">
        {studentsCopy.showAll}
      </Link>
    </span>
  ) : (
    <span className="ag-sub">
      <span>
        {currentLabel} · {matched}
      </span>
    </span>
  )

  const header =
    search || isCurrent ? (
      <PageHeader
        className="ag-ph"
        title={copy.navStudents}
        subtitle={subtitle}
        actions={
          <>
            {!search && <Tag tone="line">{year}</Tag>}
            {filter}
          </>
        }
      />
    ) : (
      <PageHeader
        className="ag-ph"
        title={String(year)}
        trail={[{ label: copy.navStudents, href: "/students" }]}
        subtitle={subtitle}
        actions={filter}
      />
    )

  const listCard =
    total === 0 && !search ? (
      <Note>{copy.emptyYear(year)}</Note>
    ) : (
      <Card className="ag-list-card">
        {matched === 0 ? (
          <p className="ag-empty-line">{studentsCopy.noMatch}</p>
        ) : (
          rows.map((student) => (
            <ListRow
              key={student.id}
              inset
              title={student.name}
              caption={
                <>
                  {student.className} ·{" "}
                  <span
                    className="ag-stt"
                    data-tone={student.status === "Enrolled" ? "enrolled" : student.status === "Declined" ? "declined" : undefined}
                  >
                    {studentsCopy.statuses[student.status]}
                  </span>
                  {student.notActive && ` · ${studentsCopy.notActive}`}
                  {search && (
                    <>
                      {" · "}
                      <span className="ag-yr">{student.enrollmentYear}</span>
                    </>
                  )}
                </>
              }
              href={`/students/${student.id}`}
            />
          ))
        )}

        {preview && (
          <div className="ag-allrow">
            <Link href={studentsHref({ all: true })} scroll={false} className="kit-link">
              {studentsCopy.seeAllReminders(matched)}
            </Link>
          </div>
        )}
        {!preview && matched > students.length && shown < MAX_SHOWN && (
          <Link
            href={studentsHref({ q: search || null, step, n: shown + PAGE_SIZE })}
            scroll={false}
            className="kit-btn kit-ghost ag-more"
          >
            {studentsCopy.more}
          </Link>
        )}
        {!preview && matched > students.length && shown >= MAX_SHOWN && <p className="ag-empty-line">{studentsCopy.searchForMore}</p>}
      </Card>
    )

  return (
    <>
      {header}

      {!search && !isCurrent && (
        <div className="ag-past-note">
          <Note icon="clock">
            {copy.pastNote(year, current)}{" "}
            <Link href="/students" className="kit-link">
              {copy.backToYear(current)}
            </Link>
          </Note>
        </div>
      )}

      {listCard}

      {!search && isCurrent && otherYears.length > 0 && (
        <Card title={copy.earlier} caption={copy.earlierCaption} className="ag-earlier">
          {otherYears.map((each) => (
            <ListRow
              key={each.year}
              inset
              icon="calendar"
              title={String(each.year)}
              caption={copy.yearRowCaption(each.total, each.enrolled)}
              href={withYear("/students", each.year, current)}
            />
          ))}
        </Card>
      )}
    </>
  )
}
