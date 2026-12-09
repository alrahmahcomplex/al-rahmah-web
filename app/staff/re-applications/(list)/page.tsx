import type { Metadata } from "next"

import { Card, EmptyState, FilterPills, ListFoot, Note, PageHeader, PageStack, ToolsRow, pageTitle } from "@/components/kit"
import { listReApplications, type ReApplicationList } from "@/lib/services/re-applications"
import { createClient } from "@/utils/supabase/server"

import { NoAccessPage } from "../../no-access/no-access-page"
import { accessNeeds, opensStudentPage } from "../../no-access/needs"
import { requireStaff } from "../../session"
import { differingText, when } from "../format"
import { ReApplicationsTable, type ReApplicationRow } from "../re-applications-table"
import { parseReApplicationSearch, reApplicationsHref, type ReApplicationSearch } from "../search-params"
import "../re-applications.css"

export const metadata: Metadata = {
  title: pageTitle("Re-applications"),
}

// Admission forms that named a child already on file. The queue holds the
// unreviewed ones, oldest first; Reviewed lists the ones dealt with.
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
  const reviewed = search.filter === "reviewed"
  const stateOptions = [
    { label: "Unreviewed", href: reApplicationsHref(search, { filter: "unreviewed", page: 1 }) },
    { label: "Reviewed", href: reApplicationsHref(search, { filter: "reviewed", page: 1 }) },
  ]

  return (
    <>
      <PageHeader title="Re-applications" subtitle="Admission forms that named a child already on file." />
      <PageStack>
        <ToolsRow>
          <FilterPills label="Review state" options={stateOptions} current={reApplicationsHref(search, { filter: reviewed ? "reviewed" : "unreviewed", page: 1 })} />
        </ToolsRow>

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

function Results({ results, search }: { results: ReApplicationList; search: ReApplicationSearch }) {
  const { reApplications, total, page, pageCount } = results
  const reviewed = search.filter === "reviewed"
  const counted = `${total} ${reviewed ? "reviewed" : "unreviewed"} ${total === 1 ? "re-application" : "re-applications"}`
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
    <section aria-label="Results" className="ra-stack">
      {total === 0 ? (
        <Card role="status">
          <EmptyState
            illustration={reviewed ? "search" : "inbox"}
            title={reviewed ? "No re-application has been reviewed yet." : "No re-applications wait for review."}
          />
        </Card>
      ) : null}

      {rows.length > 0 && (
        <Card>
          <ReApplicationsTable rows={rows} reviewed={reviewed} />
        </Card>
      )}

      {total > 0 && (
        <ListFoot
          summary={counted}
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
    </section>
  )
}
