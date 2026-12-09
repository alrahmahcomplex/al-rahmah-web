"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { FilterPopover, Select } from "@/components/kit"

import { SEATS_YEAR_KEY, seatsHref } from "./filters"
import { useLatestPick } from "./latest-pick"

// The filter button on Seats by class and its one list, the Enrollment
// year, offering the years with a Fee schedule. A change goes into the
// address at once and leaves the other panels' filters alone.
export function SeatsYearFilter({ year, years }: { year: number; years: number[] }) {
  const router = useRouter()
  const searchParams = useSearchParams()

  // The year as the list shows it: the latest pick stays until its page
  // arrives, as on the other panels' filters.
  const [shown, pick] = useLatestPick(year, String)

  function choose(next: number) {
    if (!pick(next)) return
    router.push(seatsHref(new URLSearchParams(searchParams), next), { scroll: false })
  }

  return (
    <FilterPopover label="Filter Seats by class" on={searchParams.has(SEATS_YEAR_KEY)} title="Seats by class">
        <div>
          <Select
            id="seats-filter-year"
            aria-label="Enrollment year"
            prefix="Enrollment year"
            options={years.map((each) => ({ value: String(each), label: String(each) }))}
            value={String(shown)}
            onValueChange={(value) => choose(Number(value))}
          />
        </div>
    </FilterPopover>
  )
}
