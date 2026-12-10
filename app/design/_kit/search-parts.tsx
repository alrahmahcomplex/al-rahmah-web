"use client"

import { useId, useState, type KeyboardEvent } from "react"

import { Button, Card, Field, Highlight, KeyCap, KeyHint, SearchResults, searchBoxKey, StatusChip, Tag, type SearchResultGroup } from "@/components/kit"

// The top bar search's parts (prototype KiK2z8WYtqW3ujuhKijF5u v5), built in
// components/kit/key-hint.tsx and components/kit/search-results.tsx and shown
// here before the staff app uses them (DESIGN.md, The Kit First Rule).
// Fixture data only, and nothing read from the clock: the page is built
// ahead of time.

export function KeyHintCard() {
  return (
    <Card stack id="key-hint" title="Key hint">
      <p className="kp-rowx">
        <KeyHint keys={[{ label: "Shift", icon: "shift" }, { label: "S" }]} />
        <span>
          <KeyCap size="small">↑</KeyCap> <KeyCap size="small">↓</KeyCap> <KeyCap size="small">Enter</KeyCap> <KeyCap size="small">Esc</KeyCap>
        </span>
      </p>
      <p className="kit-spec">
        A shortcut as keycaps: 22px tall, 6px corners, Paper with the Line Strong edge and a 2px bottom so each reads as a key, joined by a quiet “+”. The Shift key
        starts with the set 1 <code>shift</code> icon. It sits inside the top bar search’s right end at rest; the keys under the search results are 20px.
      </p>
    </Card>
  )
}

const STUDENTS = [
  { id: "a1", name: "Amina Juma Said", number: "ADMSN-00135", line: "STD 3 · 2027", status: "Interviewed" as const },
  { id: "a2", name: "Amina Hassan Mussa", number: "ADMSN-00208", line: "FORM 1 · 2027", status: "Visited" as const },
  { id: "a3", name: "Aminata Rashidi Kombo", number: "ADMSN-00312", line: "KG 2 · 2028", status: "Applied" as const },
  { id: "a4", name: "Rehema Amina Nassoro", number: "ADMSN-00233", line: "FORM 1 · 2027", status: "Enrolled" as const },
]

const mark = (name: string) =>
  name.split(" ").reduce<{ at: number; marks: [number, number][] }>(
    (acc, word) => ({ at: acc.at + word.length + 1, marks: word.toLowerCase().startsWith("amin") ? [...acc.marks, [acc.at, acc.at + 4]] : acc.marks }),
    { at: 0, marks: [] },
  ).marks

export function SearchResultsCard() {
  const [more, setMore] = useState(false)
  const [active, setActive] = useState("kp-sr-a1")
  const students = more ? STUDENTS : STUDENTS.slice(0, 3)
  const groups: SearchResultGroup[] = [
    {
      key: "applicants",
      title: "Applicants",
      count: STUDENTS.length,
      openIn: { id: "kp-sr-open", label: "Open in Applicants", href: "#search-results" },
      rows: students.map((student) => ({
        id: `kp-sr-${student.id}`,
        icon: "applicants",
        title: <Highlight text={student.name} marks={mark(student.name)} />,
        caption: `${student.number} · ${student.line}`,
        trailing: <StatusChip status={student.status} />,
      })),
      more: more ? 0 : STUDENTS.length - 3,
      moreId: "kp-sr-more",
      onMore: () => setMore(true),
    },
    {
      key: "interviews",
      title: "Interviews",
      count: 1,
      rows: [
        {
          id: "kp-sr-i1",
          icon: "interviews",
          title: <Highlight text="Amina Juma Said" marks={[[0, 4]]} />,
          caption: "S/N 41 · STD 3 · 2027",
          trailing: (
            <>
              <Tag tone="ok">Passed</Tag>
              <Tag tone="line">78%</Tag>
            </>
          ),
        },
      ],
    },
  ]
  return (
    <Card stack id="search-results" title="Search results" data-bento="full">
      <div className="kp-sr">
        <SearchResults id="kp-sr" state="results" groups={groups} activeId={active} onPick={(row) => setActive(row.id)} onPoint={setActive} />
        <SearchResults id="kp-sr-wait" state="waiting" keys={false} />
        <SearchResults
          id="kp-sr-none"
          state="empty"
          emptyTitle="Nothing matches “zzq”."
          emptyHint="Check the spelling, or try part of a name or a code."
        />
        <SearchResults
          id="kp-sr-done"
          state="empty"
          emptyTitle="JUMA ALI MWINYI is already checked in."
          emptyHint="Their visit was on 14 Nov."
          emptyAction={
            <Button type="button" variant="ghost" size="small">
              Open the record
            </Button>
          }
        />
      </div>
      <p className="kit-spec">
        The popover under the top bar search, after the first letter typed: a group per page, the page you are on first, 3 rows and “Show N more”, with “Open in …”
        where the page has its own search. The row pointed at or moved to takes the Whisper fill and its icon’s detail turns orange; the typed letters use the search
        match. While the first search runs it says Searching…; when nothing matches it holds the kit EmptyState with its search picture, and at most one action, such as Home’s Open the record for an
        applicant already checked in. <code>keys=&quot;wide&quot;</code> shows the keys only wider than 860px, and <code>trailingOnPhone={"{false}"}</code> leaves out
        the tags at 860px and narrower, as Home’s Find a family does.
      </p>
    </Card>
  )
}

export function SearchBoxKeysCard() {
  const listId = useId()
  const [typed, setTyped] = useState("")
  const [focused, setFocused] = useState(false)
  const [active, setActive] = useState(0)
  const [picked, setPicked] = useState("")
  const query = typed.trim().toLowerCase()
  const rows = STUDENTS.filter((student) => student.name.toLowerCase().includes(query))
  const open = focused && query !== ""
  const at = open && rows.length > 0 ? Math.min(active, rows.length - 1) : -1
  const rowId = (id: string) => `${listId}-${id}`

  function clear() {
    setTyped("")
    setActive(0)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault()
      if (at >= 0) {
        setPicked(rows[at].name)
        clear()
      }
    } else searchBoxKey(event, { options: at < 0 ? 0 : rows.length, active: at, onMove: setActive, typed: typed !== "", onClear: clear })
  }

  return (
    <Card stack id="search-box-keys" title="Search box keys">
      <div className="kp-sbk-room">
        <div className="kp-sbk">
          <Field
            size="compact"
            icon="search"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value)
              setActive(0)
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={at >= 0 ? rowId(rows[at].id) : undefined}
            aria-label="Student name"
            placeholder="Type “amina”"
            autoComplete="off"
          />
          {open && (
            <SearchResults
              id={listId}
              state={rows.length > 0 ? "results" : "empty"}
              groups={[
                {
                  key: "applicants",
                  title: "Applicants",
                  count: rows.length,
                  rows: rows.map((student) => ({ id: rowId(student.id), icon: "applicants", title: student.name, caption: `${student.number} · ${student.line}` })),
                },
              ]}
              activeId={at >= 0 ? rowId(rows[at].id) : null}
              onPick={(row) => {
                setPicked(rows.find((student) => rowId(student.id) === row.id)?.name ?? "")
                clear()
              }}
              onPoint={(id) => setActive(rows.findIndex((student) => rowId(student.id) === id))}
              emptyTitle={`Nothing matches “${typed.trim()}”.`}
              keys="wide"
              under
            />
          )}
        </div>
        <p className="kit-spec" role="status">
          {picked === "" ? "Nothing opened yet." : `Opened ${picked}.`}
        </p>
      </div>
      <p className="kit-spec">
        <code>searchBoxKey(event, box)</code> from the kit: ↑ and ↓ move the active row, round from the last to the first; Esc empties the box, then leaves it.
        Enter stays with the box. <code>under</code> opens the results straight under their box, as wide as it, 8px down. Used by the top bar search and
        Home’s Find a family, which also opens its results <code>under</code>.
      </p>
    </Card>
  )
}

