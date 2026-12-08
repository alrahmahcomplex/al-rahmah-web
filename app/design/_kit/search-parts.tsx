"use client"

import { useState } from "react"

import { Button, Card, Highlight, KeyCap, KeyHint, SearchResults, StatusChip, Tag, type SearchResultGroup } from "@/components/kit"

// The top bar search's parts (prototype KiK2z8WYtqW3ujuhKijF5u v5), built in
// components/kit/key-hint.tsx and components/kit/search-results.tsx and shown
// here before the staff app uses them (DESIGN.md, The Kit First Rule).
// Fixture data only, and nothing read from the clock: the page is built
// ahead of time.

export function KeyHintCard() {
  return (
    <Card id="key-hint" title="Key hint">
      <p className="kp-rowx">
        <KeyHint keys={[{ label: "Shift", icon: "shift" }, { label: "S" }]} />
        <span>
          <KeyCap size="small">↑</KeyCap> <KeyCap size="small">↓</KeyCap> <KeyCap size="small">Enter</KeyCap> <KeyCap size="small">Esc</KeyCap>
        </span>
      </p>
      <p className="kp-spec">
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
    <Card id="search-results" title="Search results" data-bento="full">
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
      <p className="kp-spec">
        The popover under the top bar search, after the first letter typed: a group per page, the page you are on first, 3 rows and “Show N more”, with “Open in …”
        where the page has its own search. The row pointed at or moved to takes the Whisper fill and its icon’s detail turns orange; the typed letters use the search
        match. While the first search runs it says Searching…; when nothing matches it holds the kit EmptyState with its search picture, and at most one action, such as Home’s Open the record for an
        applicant already checked in. <code>keys=&quot;wide&quot;</code> shows the keys only wider than 860px, and <code>trailingOnPhone={"{false}"}</code> leaves out
        the tags at 860px and narrower, as Home’s Find a family does.
      </p>
    </Card>
  )
}
