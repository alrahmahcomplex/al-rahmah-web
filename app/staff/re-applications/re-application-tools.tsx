"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"

import { FilterPills, SearchField, ToolsRow } from "@/components/kit"

import { reApplicationsHref, searchText, type ReApplicationSearch } from "./search-params"

// How long the box waits after a letter before it asks the server.
const PAUSE = 250

// What staff typed: not asked for yet, asked for, or on the page.
type Typed = { text: string; stage: "typing" | "asked" | "shown" }

/**
 * The search box and the Unreviewed and Reviewed pills (#726). The server
 * reads one page of the list, so the search is in the URL and each pause in
 * the typing opens that URL in place of the last. The box shows what is being
 * typed until its results arrive; when the URL changes in any other way
 * (Back, Clear the search), the box takes the URL's search.
 */
export function ReApplicationTools({ search }: { search: ReApplicationSearch }) {
  const router = useRouter()
  const [, startTransition] = useTransition()
  const [typed, setTyped] = useState<Typed | null>(null)

  useEffect(() => {
    if (typed?.stage !== "typing") return
    const { text } = typed
    const timer = setTimeout(() => {
      setTyped({ text, stage: "asked" })
      startTransition(() => {
        router.replace(reApplicationsHref(search, { q: searchText(text), page: 1 }), { scroll: false })
        // Lands with the new results, and never over letters typed since.
        setTyped({ text, stage: "shown" })
      })
    }, PAUSE)
    return () => clearTimeout(timer)
  }, [typed, search, router])

  // The typed text outlives its results only for its spaces: "juma " stays as typed.
  const box = typed && (typed.stage !== "shown" || searchText(typed.text) === search.q) ? typed.text : search.q
  // A pill pressed while the results are on their way keeps the search asked for.
  const q = typed?.stage === "asked" ? searchText(typed.text) : search.q
  const state = (filter: ReApplicationSearch["filter"]) => reApplicationsHref(search, { filter, q, page: 1 })

  return (
    <ToolsRow>
      <SearchField
        value={box}
        onChange={(text) => setTyped({ text, stage: "typing" })}
        label="Search re-applications by name or Admission Number"
        placeholder="Search a name or Admission Number"
      />
      <FilterPills
        label="Review state"
        options={[
          { label: "Unreviewed", href: state("unreviewed") },
          { label: "Reviewed", href: state("reviewed") },
        ]}
        current={state(search.filter)}
      />
    </ToolsRow>
  )
}
