"use client"

import { useState } from "react"

import {
  Card,
  ColumnHeader,
  CopyButton,
  EmptyState,
  KeyFacts,
  NamedField,
  Table,
  Tag,
  TextLink,
  ValueList,
  ValuePanel,
  valueShown,
  type SortDirection,
} from "@/components/kit"

// Kit parts for the Marketing Agents build (#666 decisions 24–27, prototype
// B1nQxzuAU68nMuy94osFze v8, Design system), shown here before a screen uses
// them (DESIGN.md, The Kit First Rule). Fixture data only.

type Agent = { id: string; name: string; code: string }

const AGENTS: Agent[] = [
  { id: "a", name: "SALUM KHAMIS OMARY", code: "SKO-041" },
  { id: "b", name: "ZAWADI NGOWI MREMA", code: "ZNM-012" },
  { id: "c", name: "HALIMA SAIDI JUMA", code: "HSJ-007" },
  { id: "d", name: "BAKARI RASHIDI KOMBO", code: "BRK-023" },
  { id: "e", name: "LATIFA OMARI HASSAN", code: "LOH-030" },
  { id: "f", name: "KASSIM ALLY MBWANA", code: "KAM-018" },
  { id: "g", name: "MWANAIDI JUMA NYONI", code: "MJN-044" },
  { id: "h", name: "IDRISA HAMISI KIBWANA", code: "IHK-002" },
  { id: "i", name: "NEEMA PETRO MOSHA", code: "NPM-051" },
  { id: "j", name: "RAJABU SEIF KASSIM", code: "RSK-036" },
  { id: "k", name: "AMINA SULEIMAN ALLY", code: "ASA-009" },
  { id: "l", name: "OMARI SHABANI MSUYA", code: "OSM-027" },
]

const NAMES = AGENTS.map((a) => a.name)
const CODES = AGENTS.map((a) => a.code)

export function ValueListCard() {
  const [names, setNames] = useState<string[] | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [sort, setSort] = useState<SortDirection | null>(null)
  const [still, setStill] = useState<string[] | null>(NAMES.filter((_, i) => i !== 2 && i !== 5))
  const rows = AGENTS.filter((a) => valueShown(names, a.name) && valueShown(codes, a.code)).sort((a, b) =>
    sort === null ? 0 : a.name.localeCompare(b.name) * (sort === "asc" ? 1 : -1),
  )
  return (
    <Card id="value-list" title="Tick-box value list" data-bento="full">
      <div className="kp-vdemo">
        <div className="kit-pop kp-vpop">
          <ValueList label="Agent" values={NAMES} value={still} onChange={setStill} />
        </div>
        <Table
          label="Example agents"
          rowKey={(a) => a.id}
          rows={rows}
          minWidth={360}
          columns={[
            {
              header: (
                <ColumnHeader
                  label="Agent"
                  sort={sort}
                  onSort={() => setSort((now) => (now === null ? "asc" : now === "asc" ? "desc" : null))}
                  filterOn={names !== null}
                  filter={(close) => <ValuePanel label="Agent" values={NAMES} value={names} onChange={setNames} clearLabel="Show every agent" onDone={close} />}
                />
              ),
              name: "Agent",
              rowHeader: true,
              ariaSort: sort === "asc" ? "ascending" : sort === "desc" ? "descending" : undefined,
              cell: (a) => a.name,
            },
            {
              header: (
                <ColumnHeader
                  label="Code"
                  filterOn={codes !== null}
                  filter={(close) => (
                    <ValuePanel label="Code" values={CODES} value={codes} onChange={setCodes} show={(v) => <code>{v}</code>} clearLabel="Show every code" onDone={close} />
                  )}
                />
              ),
              name: "Code",
              width: 120,
              cell: (a) => <code>{a.code}</code>,
            },
          ]}
          empty={<EmptyState illustration="search" title="No agents match these filters." action={<TextLink onClick={() => (setNames(null), setCodes(null))}>Clear filters</TextLink>} />}
        />
      </div>
      <p className="kp-spec">
        A column&apos;s filter for values that don&apos;t repeat enough for chips. Every value in the column once, sorted, a tick box on the left, Select all first, and a
        search box on top once it holds more than 8. With a search typed, Select all ticks or clears only what shows. Rows 32px. It scrolls inside the popup, and
        the popup never grows past the screen. The reset shows every value again. Press a column&apos;s name to open it.
      </p>
    </Card>
  )
}

export function KeyFactsCard() {
  return (
    <Card id="key-facts" title="Key facts strip" data-bento="full">
      <KeyFacts
        facts={[
          {
            name: "Code",
            code: true,
            value: (
              <>
                SKO-041
                <CopyButton value="https://example.com/r/SKO-041" label="Copy the referral link" copiedMessage="Link copied" copyFailedMessage="Couldn’t copy the link" />
              </>
            ),
          },
          { name: "Mobile", value: "0712 345 678", href: "tel:+255712345678" },
          { name: "Interview discount", value: "TZS 50,000", note: "Standard" },
          {
            name: "Account",
            value: (
              <>
                <Tag tone="line">Not invited</Tag>
                <TextLink>Send invite</TextLink>
              </>
            ),
          },
        ]}
      />
      <KeyFacts
        label="Key facts of an agent waiting for approval"
        facts={[
          { name: "Code", code: true, value: "ZNM-012" },
          { name: "Mobile", value: "None", quiet: true },
          { name: "Interview discount", value: "TZS 75,000" },
          { name: "Account", value: "After approval", quiet: true },
        ]}
      />
      <p className="kp-spec">
        Under a record page&apos;s title: up to four facts, each a Slate Quiet name over its value, in one row on a wide screen and two by two on a phone. A value can
        hold one small action (copy, call, Send invite). The rest of the record goes in the Details side sheet.
      </p>
    </Card>
  )
}

export function LockedFieldCard() {
  return (
    <Card id="locked-field" title="Locked field">
      <NamedField id="kp-locked-code" name="Code" icon="tag" size="compact" value="KLM-058" locked="3 applicants carry this code, so it stays." />
      <NamedField id="kp-locked-email" name="Email" icon="mail" size="compact" words value="zawadi.ngowi@example.com" locked="Only the agent can change this now." />
      <p className="kp-spec">
        A box that can&apos;t change: pale fill, grey value, the lock at the end, and the reason under it. It stays in the keyboard&apos;s path and is read-only, so a
        screen reader hears the reason.
      </p>
    </Card>
  )
}
