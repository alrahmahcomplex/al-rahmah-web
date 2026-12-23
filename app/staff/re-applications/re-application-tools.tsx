"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"

import { FilterPills, LiveAnnouncer, SearchField, ToolsRow, useAnnouncer } from "@/components/kit"

import { reApplicationsHref, searchText, type ReApplicationSearch } from "./search-params"

// How long the box waits after a letter before it asks the server.
const PAUSE = 250

// What staff typed: not asked for yet, asked for, or on the page. `asked` is
// the search on its way from the server, null when none is.
type Typed = { text: string; stage: "typing" | "asked" | "shown"; asked: string | null }

/**
 * The search box and the Unreviewed and Reviewed pills (#726). The server
 * reads one page of the list, so the search is in the URL and each pause in
 * the typing opens that URL in place of the last. The box shows what is being
 * typed until its results arrive; when the URL changes in any other way
 * (Back, Clear the search), the box takes the URL's search. `found` is the
 * count of a search's matches in words, read out for each search.
 */
export function ReApplicationTools({ search, found }: { search: ReApplicationSearch; found: string | null }) {
  const router = useRouter()
  const { announcement, announce } = useAnnouncer()
  const [, startTransition] = useTransition()
  const [typed, setTyped] = useState<Typed | null>(null)

  // The URL's search changed. Either the one asked for has landed, or staff
  // went Back or cleared it, and what they had typed goes.
  const [shownQ, setShownQ] = useState(search.q)
  if (search.q !== shownQ) {
    setShownQ(search.q)
    const landed = typed?.stage === "shown" ? searchText(typed.text) : typed?.asked
    setTyped(typed && landed === search.q ? { ...typed, asked: null } : null)
  }

  useEffect(() => {
    if (typed?.stage !== "typing") return
    const timer = setTimeout(() => {
      const asked = searchText(typed.text)
      // Only a space more, or a letter typed and taken back, with nothing on its way: the page has it.
      if (asked === search.q && typed.asked === null) return setTyped({ text: typed.text, stage: "shown", asked: null })
      setTyped({ text: typed.text, stage: "asked", asked })
      startTransition(() => {
        router.replace(reApplicationsHref(search, { q: asked, page: 1 }), { scroll: false })
        // Lands with the new results, and never over letters typed since.
        setTyped({ text: typed.text, stage: "shown", asked: null })
      })
    }, PAUSE)
    // A link pressed during the pause goes first. When it lands on this list
    // with the same search in the URL, the pause starts again and the letters
    // are asked for there.
    const linkPressed = (event: MouseEvent) => {
      const staysHere = event.ctrlKey || event.metaKey || event.shiftKey || event.altKey
      if (!staysHere && event.target instanceof Element && event.target.closest("a[href]")) clearTimeout(timer)
    }
    document.addEventListener("click", linkPressed, true)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("click", linkPressed, true)
    }
  }, [typed, search, router])

  useEffect(() => announce(found ?? ""), [search.q, found, announce])

  // The typed text outlives its results only for its spaces: "juma " stays as typed.
  const box = typed && (typed.stage !== "shown" || searchText(typed.text) === search.q) ? typed.text : search.q
  // A pill pressed while the results are on their way keeps the search asked for.
  const q = typed?.stage === "asked" ? (typed.asked ?? "") : search.q
  const state = (filter: ReApplicationSearch["filter"]) => reApplicationsHref(search, { filter, q, page: 1 })

  return (
    <>
      <ToolsRow>
        <SearchField
          value={box}
          onChange={(text) => setTyped({ text, stage: "typing", asked: typed?.asked ?? null })}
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
      <LiveAnnouncer text={announcement} />
    </>
  )
}
