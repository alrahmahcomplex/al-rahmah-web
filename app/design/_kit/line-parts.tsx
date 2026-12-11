"use client"

import { Beside, Button, ButtonRow, Card, Change, ChangeLines, FieldStack, PlainList, Popover, PopoverBody, Switch, SwitchValue, Tag, TagRow, TextLink, TypedText } from "@/components/kit"

// Short lines and typed values (#508 gap 2). Fixture data only.

export function PlainListCard() {
  return (
    <Card stack id="plain-list" title="Plain list">
      <FieldStack className="kp-col">
        <PlainList bullets>
          <li>3 Passed, 1 Conditional, 2 Failed</li>
          <li>Each goes to the parent&apos;s phone on the record, with that result&apos;s message.</li>
        </PlainList>
        <PlainList indent>
          <li>Each student moves up one class and keeps the stream letter.</li>
          <li>An empty “Day or boarding” means Day.</li>
        </PlainList>
        <PlainList>
          <li>S/N 14 for 2026 · No result yet</li>
          <li>S/N 9 for 2025 · 62%</li>
        </PlainList>
      </FieldStack>
      <p className="kit-spec">
        <code>PlainList</code>: short lines in a sheet or a card, 14px, 6px apart, in the colour around them. <code>bullets</code> adds a disc, 20px in;{" "}
        <code>indent</code> sets the lines 20px in without one. The lines always read from the left, also in a centred finished card (Import agents).
        Interviews&apos; Send results and Other interviews, Import current students&apos; check and Import agents&apos; result.
      </p>
    </Card>
  )
}

export function TypedTextCard() {
  return (
    <Card stack id="typed-text" title="Value as typed">
      <p className="kit-spec">
        Mobile: <Change was={<TypedText spaces>{"0712  345 678 "}</TypedText>} now={<TypedText>+255712345678</TypedText>} said="saved as" />
      </p>
      <p className="kit-spec">
        <code>TypedText</code>: a value kept as it was typed, such as a cell of an uploaded file, in the mono face and the line&apos;s own size, weight and
        colour. <code>spaces</code> keeps every space, so extra ones show. A code is <code>CodeText</code>. Used on one screen: Import agents&apos; rows.
      </p>
    </Card>
  )
}

export function ChangeLinesCard() {
  return (
    <Card stack id="change-lines" title="Changed fields">
      <FieldStack className="kp-col">
        <p className="kit-text">
          <span className="kit-strong">ZAWADI HASSANI</span> changed Admissions Officer
        </p>
        <ChangeLines
          changes={[
            { field: "Name", from: "Admissions officer", to: "Admissions Officer" },
            { field: "Manages", from: null, to: "Receptionist" },
            { field: "Retired", from: "yes", to: null },
          ]}
        />
        <p className="kit-text">
          <span className="kit-strong">TEST ADMISSIONS</span> changed the student
        </p>
        <ChangeLines
          trail
          changes={[
            { field: "Class", from: "STD 3", to: "STD 4" },
            { field: "Day or boarding", from: null, to: "Boarding" },
          ]}
        />
      </FieldStack>
      <p className="kit-spec">
        <code>ChangeLines</code>: the fields one log entry changed, a quiet 12.5px line each, 2px apart. A field that had a value shows <code>Change</code>; one
        that had none shows its value in Ink; an empty value reads &ldquo;none&rdquo;. <code>trail</code> sets them after a Mist line on the left, 4px
        apart and 8px down, as the kit <code>Trail</code>. Staff and roles&apos; History, and a record&apos;s History (<code>trail</code>).
      </p>
    </Card>
  )
}

export function PopoverBodyCard() {
  return (
    <Card stack id="popover-body" title="Popover words and links">
      <div className="kp-rowx">
        <Popover trigger={<Button variant="ghost" size="small">Seat B4</Button>} title="AMINA JUMA MRISHO" description="AR/2027/0148 · Current student" closeLabel="Close">
          <PopoverBody>
            <TagRow>
              <Tag>Seat B4</Tag>
            </TagRow>
            <p>Paid the first instalment on 3 Dec 2026.</p>
            <ButtonRow links>
              <TextLink>Open the student</TextLink>
            </ButtonRow>
          </PopoverBody>
        </Popover>
      </div>
      <p className="kit-spec">
        <code>PopoverBody</code>: the tags, words and links under a popover&apos;s title, left-aligned, 8px apart and 8px under the title, at 13.5px Ink.
        Used on one screen: a seat&apos;s popover on a stream page.
      </p>
    </Card>
  )
}

export function BesideCard() {
  return (
    <Card stack id="beside" title="Part with a button beside it">
      <Beside
        action={
          <Button variant="ghost" size="small">
            Edit
          </Button>
        }
      >
        <Switch checked label="A brother or sister studied at Al-Rahmah before" />
        <SwitchValue>AMINA JUMA MRISHO, FORM 2</SwitchValue>
      </Beside>
      <p className="kit-spec">
        <code>Beside</code>: a part with a small button at its right, top-aligned, 8px apart, the part taking the rest of the width. Used on one screen:
        the applicant record&apos;s prior sibling, its Switch with Edit beside it.
      </p>
    </Card>
  )
}
