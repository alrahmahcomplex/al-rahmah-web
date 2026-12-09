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
  Field,
  ListRow,
  MenuProfileRow,
  PersonPill,
  Popover,
  PopoverRows,
  RoundButton,
  TopBarSearchField,
  TopBarSearchForm,
} from "@/components/kit"

// The top bar's parts (DESIGN.md, Top bar parts), each live: the bell, the
// person's pill, the agents' account menu and the search boxes.

export function BellCard() {
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(false)
  const [emptyOpen, setEmptyOpen] = useState(false)
  const count = seen ? 0 : 3
  return (
    <Card id="bell" title="Bell">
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
      <p className="kp-spec">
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
    <Card id="person-pill" title="Person pill">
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
      <p className="kp-spec">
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
    <Card id="account-menu" title="Account menu">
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
      <p className="kp-spec">
        The Menu behind a 40px Round button (<code>AccountMenu</code>): a menu 270px wide, 12px inside, its rows 6px apart. The profile row first, a Lavender Mist
        line (<code>AccountMenuRule</code>), a quiet 12.5px name over the language switch (<code>AccountMenuLabel</code>), another line, and Sign out
        (<code>AccountMenuSignOut</code>): a 44px row, the <code>signout</code> icon and the words in Geist 600 15px Red, Red Tint on hover. Used on one screen: the
        agents app&apos;s top bar.
      </p>
    </Card>
  )
}

const KEYS = [{ label: "Shift", icon: "shift" as const }, { label: "S" }]

export function TopBarSearchCard() {
  const [value, setValue] = useState("")
  const [focused, setFocused] = useState(false)
  const [plain, setPlain] = useState("")
  return (
    <Card id="top-bar-search" title="Top bar search">
      <div className="kp-rowx">
        <TopBarSearchField
          areaLabel="Top bar search example"
          aria-label="Search, an example"
          keys={KEYS}
          focused={focused}
          clearLabel="Clear the search"
          onClear={() => setValue("")}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Search a student, an agent code, or something else"
          autoComplete="off"
        />
      </div>
      <div className="kp-rowx">
        <TopBarSearchForm aria-label="Plain search example" onSubmit={(event) => event.preventDefault()}>
          <Field size="search" icon="search" value={plain} onChange={(event) => setPlain(event.target.value)} placeholder="Search your students" aria-label="Search your students" />
        </TopBarSearchForm>
      </div>
      <p className="kp-spec">
        The staff top bar&apos;s search (<code>TopBarSearchField</code>): the 40px search field, 520px wide, with 112px of room on the right so the words clear the key
        hint, which sits 12px inside its end while the box is empty and out of focus. While there are words the round Clear × takes that place. The site runs the
        search and passes the combobox props and its results. Under it, the plain form (<code>TopBarSearchForm</code>) the agents app and the design site use: the
        search field in a <code>role=&quot;search&quot;</code> form, a Next.js form when it has an <code>action</code>.
      </p>
    </Card>
  )
}

/** The quiet Round button, pressed while on (the sidebar toggle), for the Button states card. */
export function QuietRoundButton() {
  const [pressed, setPressed] = useState(true)
  return <RoundButton icon="panel" label="Fold or open the sidebar" size={40} quiet aria-pressed={pressed} onClick={() => setPressed((now) => !now)} />
}
