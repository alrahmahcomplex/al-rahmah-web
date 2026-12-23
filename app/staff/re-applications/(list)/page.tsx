import type { Metadata } from "next"

import { Card, EmptyState, ListFoot, Note, PageHeader, PageStack, pageTitle, TextLinkTo } from "@/components/kit"
import { listReApplications, type ReApplicationList } from "@/lib/services/re-applications"
import { createClient } from "@/utils/supabase/server"

import { NoAccessPage } from "../../no-access/no-access-page"
import { accessNeeds, opensStudentPage } from "../../no-access/needs"
import { requireStaff } from "../../session"
import { differingText, when } from "../format"
import { ReApplicationTools } from "../re-application-tools"
import { ReApplicationsTable, type ReApplicationRow } from "../re-applications-table"
import { parseReApplicationSearch, reApplicationsHref, type ReApplicationSearch } from "../search-params"
import "../re-applications.css"

export const metadata: Metadata = {
  title: pageTitle("Re-applications"),
}

// Admission forms that named a child already on file. The queue holds the
// unreviewed ones, oldest first; Reviewed lists the ones dealt with. The
// search box narrows either by the student's name or Admission Number (#726).
// Drawn in the new shell (#328).
export default async function ReApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const staff = await requireStaff()
  if (!opensStudentPage(staff)) {
    return (
      <NoAccessPage
        title="Re-applications"
        thing="re-applications"
        page="re_applications"
        needs={accessNeeds(staff)}
        unavailable={
          <Note tone="bad" role="alert">
            Re-applications could not be loaded. Try again in a moment.
          </Note>
        }
      />
    )
  }

  const search = parseReApplicationSearch(await searchParams)
  const results = await listReApplications(await createClient(), search)

  return (
    <>
      <PageHeader title="Re-applications" subtitle="Admission forms that named a child already on file." />
      <PageStack>
        <ReApplicationTools search={search} found={search.q && results.ok && results.data.total > 0 ? countWords(results.data.total, search) : null} />

        {!results.ok ? (
          <Note tone="bad" role="alert">
            Re-applications could not be loaded. Try again in a moment.
          </Note>
        ) : (
          <Results results={results.data} search={search} />
        )}
      </PageStack>
    </>
  )
}

// "3 matching unreviewed re-applications", the count under the list.
function countWords(total: number, { filter, q }: ReApplicationSearch) {
  return `${total} ${q ? "matching " : ""}${filter} ${total === 1 ? "re-application" : "re-applications"}`
}

function Results({ results, search }: { results: ReApplicationList; search: ReApplicationSearch }) {
  const { reApplications, total, page, pageCount } = results
  const reviewed = search.filter === "reviewed"
  const rows: ReApplicationRow[] = reApplications.map((entry) => ({
    id: entry.id,
    admissionNumber: entry.admissionNumber,
    studentName: entry.studentName,
    status: entry.status,
    closure: entry.closure,
    receivedAt: entry.receivedAt,
    receivedOn: when(entry.receivedAt),
    differences: differingText(entry.differingFields.length),
    reviewedBy: entry.reviewedBy,
    reviewedAt: entry.reviewedAt,
    reviewedOn: entry.reviewedAt ? when(entry.reviewedAt) : null,
  }))

  return (
    <PageStack as="section" aria-label="Results">
      {total === 0 ? (
        <Card role="status">
          {search.q ? (
            <EmptyState
              illustration="search"
              title={`No ${reviewed ? "reviewed" : "unreviewed"} re-application matches “${search.q}”.`}
              clear={[
                <TextLinkTo key="search" href={reApplicationsHref(search, { q: "", page: 1 })}>
                  Clear the search
                </TextLinkTo>,
              ]}
            />
          ) : (
            <EmptyState
              illustration={reviewed ? "search" : "inbox"}
              title={reviewed ? "No re-application has been reviewed yet." : "No re-applications wait for review."}
            />
          )}
        </Card>
      ) : null}

      {rows.length > 0 && (
        <Card>
          <ReApplicationsTable rows={rows} reviewed={reviewed} />
        </Card>
      )}

      {total > 0 && (
        <ListFoot
          summary={countWords(total, search)}
          pagination={{
            label: "Re-application pages",
            page,
            pageCount,
            href: (each) => reApplicationsHref(search, { page: each }),
            previousLabel: "Previous page",
            nextLabel: "Next page",
            pageLabel: (each) => `Page ${each}`,
          }}
        />
      )}
    </PageStack>
  )
}
