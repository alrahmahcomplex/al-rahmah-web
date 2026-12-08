"use client"

import { useRouter } from "next/navigation"
import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent } from "react"

import { Icon } from "@/components/icons"
import { Button, ButtonLink, Field, FieldError, Highlight, SearchResults, Tag, type SearchResultGroup, type SearchResultRow } from "@/components/kit"
import { orLost } from "@/lib/save"

import { lookUpAdmissionNumber } from "../check-in/actions"
import type { CheckInRowView, Marked } from "./check-in-search"
import { searchCheckInAction, type CheckInSearchAnswer } from "./check-in-search-actions"

const NOT_FOUND = "No applicant with this Admission Number"
const LOST_REQUEST = "The lookup could not be completed. Check your connection and try again."

const PAUSE_MS = 200
const SHOWN = 5
const WORDS = { label: "Families waiting for their visit", open: "check in" }

type Found = { query: string; answer: CheckInSearchAnswer }

// One stop of the arrows: a row, which opens its page, or "Show N more".
type Item = { id: string; kind: "row"; href: string } | { id: string; kind: "more" }

function Caption({ parts }: { parts: Marked[] }) {
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && " · "}
          <Highlight text={part.text} marks={part.marks} />
        </span>
      ))}
    </>
  )
}

/**
 * Home's check-in bar (#323; live search, prototype TP1NeoihcdmrhDAmnuuPXY
 * v1). The first letter or digit typed lists the Admission form children
 * still waiting for their visit whose name or Admission Number matches,
 * found on the server after a short pause; a row, or Enter on the active
 * one, opens that child's check-in. Arrows move, Esc clears and then leaves
 * the bar. Leaving the bar keeps the words and closes the list; coming back
 * opens it again; another page or a reload empties it.
 * Find the family opens the active row while the list shows one, and
 * otherwise looks the Admission Number up as Check-in always has: a child
 * still waiting opens check-in (#309), any other number found the
 * student's record, and anything else says why under the bar.
 */
export function FindFamily() {
  const router = useRouter()
  const listId = useId()
  const [typed, setTyped] = useState("")
  const [error, setError] = useState<string | undefined>()
  const [pending, startTransition] = useTransition()
  const [focused, setFocused] = useState(false)
  const [found, setFound] = useState<Found | null>(null)
  const [active, setActive] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const latest = useRef(0)

  const query = typed.trim()

  // The search, a short pause after the last letter. An answer to an older query is dropped.
  useEffect(() => {
    const ask = ++latest.current
    if (query === "") return
    const timer = setTimeout(async () => {
      const answer: CheckInSearchAnswer = await orLost(() => searchCheckInAction(query), { ok: false, error: "unavailable" })
      if (ask === latest.current) setFound({ query, answer })
    }, PAUSE_MS)
    return () => clearTimeout(timer)
  }, [query])

  // A lookup's error under the bar stands in for the list until the words change.
  const open = focused && query !== "" && !error
  // Only the answer to the words in the bar is shown or chosen: while the next
  // one is on its way the list waits, so Enter can't open a row of the words before.
  const answer = found !== null && found.query === query ? found.answer : null
  const view = answer?.ok ? answer.view : null
  const rows: CheckInRowView[] = view?.kind === "rows" ? view.rows : []
  const state: "results" | "waiting" | "empty" | "failed" = !answer ? "waiting" : !answer.ok ? "failed" : rows.length > 0 ? "results" : "empty"

  const rowId = (row: CheckInRowView) => `${listId}-${row.key}`
  const moreId = `${listId}-more`
  const shown = expanded ? rows : rows.slice(0, SHOWN)
  const more = expanded ? 0 : rows.length - shown.length
  // What the arrows move through: the rows, then "Show N more". Nothing moved to yet means the first row.
  const items: Item[] = [...shown.map((row): Item => ({ id: rowId(row), kind: "row", href: row.href })), ...(more > 0 ? [{ id: moreId, kind: "more" as const }] : [])]
  const at = open && items.length > 0 ? Math.min(active, items.length - 1) : -1
  const activeId = at >= 0 ? items[at].id : null

  // The active row stays in view as the arrows move, inside the list only: the page never scrolls.
  useEffect(() => {
    const body = listRef.current?.querySelector<HTMLElement>(".kit-sr-body")
    const row = activeId ? document.getElementById(activeId) : null
    if (!body || !row) return
    const top = row.offsetTop - body.offsetTop
    const bottom = top + row.offsetHeight
    if (top < body.scrollTop) body.scrollTop = top - 8
    else if (bottom > body.scrollTop + body.clientHeight) body.scrollTop = bottom - body.clientHeight + 8
  }, [activeId])

  function clear() {
    latest.current++
    setTyped("")
    setFound(null)
    setExpanded(false)
    setActive(0)
    setError(undefined)
  }

  function go(href: string) {
    startTransition(() => router.push(href))
  }

  // A row opens its page; "Show N more" shows the rest, and the arrows stay where it was, on the first row it showed.
  function choose(item: Item) {
    if (item.kind === "row") go(item.href)
    else setExpanded(true)
  }

  function lookUp() {
    startTransition(async () => {
      try {
        const outcome = await lookUpAdmissionNumber(typed)
        if (outcome.status === "found") router.push(outcome.href)
        else setError(outcome.status === "not-found" ? NOT_FOUND : outcome.message)
      } catch {
        setError(LOST_REQUEST)
      }
    })
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    if (query === "") {
      setError(undefined)
      inputRef.current?.focus()
      return
    }
    if (at >= 0) choose(items[at])
    else {
      setError(undefined)
      lookUp()
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      if (at < 0) return
      const step = event.key === "ArrowDown" ? 1 : -1
      setActive((at + step + items.length) % items.length)
    } else if (event.key === "Escape") {
      event.preventDefault()
      if (typed !== "") clear()
      else inputRef.current?.blur()
    }
  }

  const groups: SearchResultGroup[] =
    view?.kind === "rows"
      ? [
          {
            key: "waiting",
            title: "Waiting for their visit",
            count: view.count,
            rows: shown.map(
              (row): SearchResultRow => ({
                id: rowId(row),
                icon: "checkin",
                title: <Highlight text={row.title.text} marks={row.title.marks} />,
                caption: <Caption parts={row.caption} />,
                trailing: row.family ? <Tag tone="line">Family of {row.family}</Tag> : undefined,
              }),
            ),
            more,
            moreId,
            onMore: () => setExpanded(true),
          },
        ]
      : []
  const byId = new Map(items.map((item) => [item.id, item]))

  const empty =
    view?.kind === "checked-in"
      ? {
          title: `${view.name} is already checked in.`,
          hint: `Their visit was on ${view.visitedOn}.`,
          action: (
            <ButtonLink href={view.href} variant="ghost" size="small">
              Open the record
            </ButtonLink>
          ),
        }
      : view?.kind === "current-student"
        ? {
            title: `${view.name} is a current student.`,
            action: (
              <ButtonLink href={view.href} variant="ghost" size="small">
                Open the student
              </ButtonLink>
            ),
          }
        : answer && !answer.ok
          ? answer.error === "refused"
            ? { title: "Your role can't look up applicants." }
            : { title: "The search could not be run.", hint: "Try again in a moment." }
          : {
              title: `Nothing matches “${query}”.`,
              hint: "Only families still waiting for their visit show here. Check the spelling, or try part of a name or a number.",
            }

  return (
    <form className="hm-find" role="search" aria-label="Check in a family" onSubmit={submit} noValidate>
      <div className="hm-find-bar">
        <span className="hm-find-l" aria-hidden="true">
          <Icon name="checkin" size={18} />
          <b>Check in a family</b>
        </span>
        <div className="hm-find-q">
          <Field
            ref={inputRef}
            size="compact"
            icon="search"
            alignStart
            name="number"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value)
              setError(undefined)
              setActive(0)
              setExpanded(false)
            }}
            onFocus={() => {
              setFocused(true)
              setActive(0)
            }}
            onBlur={() => setFocused(false)}
            onKeyDown={onKeyDown}
            readOnly={pending}
            role="combobox"
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={activeId ?? undefined}
            placeholder="Student name or Admission Number"
            aria-label="Student name or Admission Number"
            autoComplete="off"
            spellCheck={false}
            invalid={!!error}
            aria-describedby="hm-find-error"
          />
          {typed !== "" && (
            <button
              type="button"
              className="kit-search-x hm-find-x"
              aria-label="Clear the search"
              data-icon-host=""
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                clear()
                inputRef.current?.focus()
              }}
            >
              <Icon name="x" size={16} />
            </button>
          )}
        </div>
        {/* A press keeps the focus in the bar, so the list stays open and Find the family opens its active row. */}
        <Button type="submit" variant="ghost" size="small" pending={pending} onMouseDown={(event) => event.preventDefault()}>
          Find the family
        </Button>
      </div>
      <FieldError id="hm-find-error" message={error} alignStart />
      {open && (
        <SearchResults
          ref={listRef}
          id={listId}
          state={state}
          groups={groups}
          activeId={activeId}
          onPick={(row) => {
            const picked = byId.get(row.id)
            if (picked) choose(picked)
          }}
          onPoint={(id) => setActive(items.findIndex((item) => item.id === id))}
          emptyTitle={empty.title}
          emptyHint={empty.hint}
          emptyAction={"action" in empty ? empty.action : undefined}
          words={WORDS}
          keys="wide"
          trailingOnPhone={false}
          className="hm-results"
        />
      )}
    </form>
  )
}
