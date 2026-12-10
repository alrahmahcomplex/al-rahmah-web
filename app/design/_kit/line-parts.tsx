"use client"

import { Card, Change, PlainList, TypedText } from "@/components/kit"

// Short lines and typed values (#508 gap 2). Fixture data only.

export function PlainListCard() {
  return (
    <Card id="plain-list" title="Plain list">
      <div className="kp-col">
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
      </div>
      <p className="kp-spec">
        <code>PlainList</code>: short lines in a sheet or a card, 14px, 6px apart, in the colour around them. <code>bullets</code> adds a disc, 20px in;{" "}
        <code>indent</code> sets the lines 20px in without one. Interviews&apos; Send results and Other interviews, and Import current students&apos; check.
      </p>
    </Card>
  )
}

export function TypedTextCard() {
  return (
    <Card id="typed-text" title="Value as typed">
      <p className="kp-spec">
        Mobile: <Change was={<TypedText spaces>{"0712  345 678 "}</TypedText>} now={<TypedText>+255712345678</TypedText>} said="saved as" />
      </p>
      <p className="kp-spec">
        <code>TypedText</code>: a value kept as it was typed, such as a cell of an uploaded file, in the mono face and the line&apos;s own size, weight and
        colour. <code>spaces</code> keeps every space, so extra ones show. A code is <code>CodeText</code>. Used on one screen: Import agents&apos; rows.
      </p>
    </Card>
  )
}
