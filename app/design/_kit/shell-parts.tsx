"use client"

import { useState } from "react"

import {
  AccountMenu,
  AccountMenuLabel,
  AccountMenuRule,
  AccountMenuSignOut,
  BellFrame,
  BellLine,
  Button,
  Card,
  Highlight,
  ListRow,
  MenuProfileRow,
  PersonPill,
  Popover,
  PopoverRows,
  RoundButton,
  TopBarSearch,
  type TopBarSearchAnswer,
} from "@/components/kit"
import { searchWords, wordMarks } from "@/lib/staff-search"

// The top bar's parts (DESIGN.md, Top bar parts), each live: the bell, the
// person's pill, the agents' account menu and the search boxes.

export function BellCard() {
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(false)
  const [emptyOpen, setEmptyOpen] = useState(false)
  const count = seen ? 0 : 3
  return (
    <Card stack id="bell" title="Bell">
      <div className="kp-rowx">
        <BellFrame
          open={open}
          onOpenChange={(next) => {
            setOpen(next)
            if (next) setSeen(true)
          }}
          label={count ? `New requests, ${count} waiting` : "New requests"}
          title="New requests"
          closeLabel="Close"
          count={count}
        >
          <PopoverRows onClick={() => setOpen(false)}>
            <ListRow icon="discounts" title="AMINA KASSIM" caption="Discount · Form 1" href="#bell" />
            <ListRow icon="discounts" title="JUMA ALLY" caption="Discount · STD 3" href="#bell" />
            <ListRow icon="reopen" title="HALIMA SAID" caption="Reopening · KG 2" href="#bell" />
          </PopoverRows>
        </BellFrame>
        <BellFrame open={emptyOpen} onOpenChange={setEmptyOpen} label="New requests" title="New requests" closeLabel="Close" count={0}>
          <BellLine>Nothing is waiting.</BellLine>
        </BellFrame>
        <Button variant="ghost" size="small" onClick={() => setSeen(false)}>
          Bring the count back
        </Button>
      </div>
      <p className="kit-spec">
        The bell (<code>BellFrame</code>): a 40px Round button with the <code>bell</code> icon, opening the wide popover. While something waits, the orange count
        (<code>CountPip</code>) sits on its top-right corner: a 17px pill, the number in white Geist 700 10.5px, a 2px white ring. Opening it clears the count. Each site
        loads its own list: staff see the requests they may decide, the agents app its students&apos; news. A one-line state in the popover is <code>BellLine</code>,
        13px Ink Soft (&ldquo;Loading…&rdquo;, &ldquo;Nothing is waiting.&rdquo;).
      </p>
    </Card>
  )
}

export function PersonPillCard() {
  return (
    <Card stack id="person-pill" title="Person pill">
      <div className="kp-rowx">
        <Popover
          size="narrow"
          trigger={<PersonPill initials="AK" name="AMINA KASSIM" detail="Admissions Officer" />}
          title="AMINA KASSIM"
          description="Admissions Officer"
          closeLabel="Close"
        >
          <Button variant="ghost">Sign out</Button>
        </Popover>
        <PersonPill icon="lock" name="Open" detail="For 30 days" />
      </div>
      <p className="kit-spec">
        The signed-in person at the top bar&apos;s end (<code>PersonPill</code>): a 40px outlined pill, a 30px indigo disc with the initials in Exo 800 italic 12px white,
        then the name (Geist 600 12.5px) over the role (11px Slate Quiet). Lavender Whisper on hover and while its menu is open. On a phone only the disc shows. An
        icon can take the initials&apos; place, as the design site&apos;s lock does. It opens the narrow popover with Sign out.
      </p>
    </Card>
  )
}

export function AccountMenuCard() {
  const [open, setOpen] = useState(false)
  return (
    <Card stack id="account-menu" title="Account menu">
      <div className="kp-rowx">
        <AccountMenu label="Menu" closeLabel="Close" open={open} onOpenChange={setOpen}>
          <MenuProfileRow initials="AK" name="AMINA KASSIM" subtitle="ABC-123" onClick={() => setOpen(false)} />
          <AccountMenuRule />
          <AccountMenuLabel>Language</AccountMenuLabel>
          <Button variant="ghost" size="wide">
            English
          </Button>
          <AccountMenuRule />
          <AccountMenuSignOut onClick={() => setOpen(false)}>Sign out</AccountMenuSignOut>
        </AccountMenu>
      </div>
      <p className="kit-spec">
        The Menu behind a 40px Round button (<code>AccountMenu</code>): a menu 270px wide, 12px inside, its rows 6px apart. The profile row first, a Lavender Mist
        line (<code>AccountMenuRule</code>), a quiet 12.5px name over the language switch (<code>AccountMenuLabel</code>), another line, and Sign out
        (<code>AccountMenuSignOut</code>): a 44px row, the <code>signout</code> icon and the words in Geist 600 15px Red, Red Tint on hover. The menu itself is used on
        one screen, the agents app&apos;s top bar. Its line and its name (with <code>icon</code>, a 16px icon before the words) also draw the public brand menu&apos;s
        Language name, with the globe, and the line above Clear the whole form.
      </p>
    </Card>
  )
}

// Made-up students for the example: the search finds the names holding every word typed.
const EXAMPLE_STUDENTS = [
  { id: "s1", name: "AMINA HAMISI JUMA", caption: "STD 3 · 2027 · Applied" },
  { id: "s2", name: "YUSUF SAID OMARI", caption: "FORM 1 · 2027 · Interviewed" },
  { id: "s3", name: "HALIMA SALUM ALLY", caption: "STD 1 · 2027 · Enrolled" },
  { id: "s4", name: "NEEMA JUMA MRISHO", caption: "KG 2 · 2027 · Visited" },
  { id: "s5", name: "JUMA ALLY HAMISI", caption: "STD 5 · 2027 · Applied" },
]

async function searchExample(query: string): Promise<TopBarSearchAnswer> {
  const words = searchWords(query)
  const found = EXAMPLE_STUDENTS.filter((student) => words.every((word) => student.name.toLowerCase().includes(word)))
  return {
    ok: true,
    groups: [
      {
        key: "students",
        title: "Students",
        count: found.length,
        rows: found.map((student) => ({
          key: student.id,
          href: "#top-bar-search",
          icon: "applicants" as const,
          title: <Highlight text={student.name} marks={wordMarks(student.name, words)} />,
          caption: student.caption,
        })),
      },
    ],
  }
}

export function TopBarSearchCard() {
  return (
    <Card stack id="top-bar-search" title="Top bar search">
      <div className="kp-rowx">
        <TopBarSearch
          areaLabel="Top bar search example"
          label="Search, an example"
          placeholder="Search a student, an agent code, or something else"
          clearLabel="Clear the search"
          search={searchExample}
          emptyTitle={(query) => `Nothing matches “${query}”.`}
          emptyHint="Try JUMA or AMINA."
          failedTitle="The search could not be run."
          failedHint="Try again in a moment."
        />
      </div>
      <p className="kit-spec">
        The one top bar search (<code>TopBarSearch</code>) of the staff app, the agents app and the design site: the 40px search field, 520px wide, the search icon,
        the Shift + S key hint 12px inside its end while the box is empty and out of focus, and the round Clear × while there are words. The words leave room only
        for what sits at the end: 112px beside the key hint, 44px beside the Clear ×, 20px otherwise. The first letter typed opens the results under the box (<code>SearchResults</code>),
        grouped, 3 a group with Show N more; arrows move, Enter opens, Esc clears and then leaves the box, Shift + S comes to it from anywhere you are not typing.
        Each site passes its own words and its own <code>search</code>: the staff search, the agent&apos;s students, the kit&apos;s parts. The box alone is{" "}
        <code>TopBarSearchField</code>.
      </p>
    </Card>
  )
}

/** The quiet Round button, pressed while on (the sidebar toggle), for the Button states card. */
export function QuietRoundButton() {
  const [pressed, setPressed] = useState(true)
  return <RoundButton icon="panel" label="Fold or open the sidebar" size={40} quiet aria-pressed={pressed} onClick={() => setPressed((now) => !now)} />
}
