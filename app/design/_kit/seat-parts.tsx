"use client"

import { useState } from "react"

import {
  Card,
  ChipButtons,
  ClassPicture,
  ClassroomMap,
  Padlock,
  PadlockDefs,
  Popover,
  Seat,
  SeatCapsuleKey,
  SeatCapsules,
  SeatDrawing,
  SeatTiles,
  StreamMeter,
  StreamRow,
  StreamRows,
  StreamTable,
  Table,
  TableFigure,
  Tag,
  useSvgId,
  type SeatCounts,
  type SeatInfo,
  type SeatKind,
  type SeatTile,
} from "@/components/kit"
import { classPictureWords } from "@/lib/class-picture"
import type { Language } from "@/lib/languages"

// The seat map's parts (#581, prototype "Class Seat Map" v23, its Design
// system page), with the prototype's own made-up Admission Numbers and
// counts. No real student or family.

const KIND_NAME: Record<SeatKind, string> = { empty: "Empty", occupied: "Occupied", booked: "Booked", taken: "Taken" }

/** What a screen reader hears for a desk. */
function seatLabel(seat: SeatInfo): string {
  if (seat.kind === "empty") return "Empty seat"
  return `${KIND_NAME[seat.kind]}${seat.locked ? ", fully paid" : ""}${seat.number ? `, Admission Number ${seat.number}` : ""}`
}

/** A stream's seats in desk order: the held ones in a fixed shuffle, then the empty ones. */
function sampleSeats(size: number, held: { occupied: number; booked: number; taken: number; locked: number }, seed: number): SeatInfo[] {
  let s = seed
  const rnd = () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
  const used = new Set<string>()
  const number = () => {
    let n: string
    do n = String(10000 + Math.floor(rnd() * 89999))
    while (used.has(n))
    used.add(n)
    return n
  }
  const seats: SeatInfo[] = []
  const add = (kind: SeatKind, count: number, locked = false) => {
    for (let i = 0; i < count; i++) seats.push({ kind, number: number(), locked })
  }
  add("occupied", held.occupied)
  add("booked", held.booked)
  add("taken", held.taken)
  add("taken", held.locked, true)
  for (let i = seats.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[seats[i], seats[j]] = [seats[j], seats[i]]
  }
  while (seats.length < size) seats.push({ kind: "empty" })
  return seats.slice(0, size)
}

const STREAMS = {
  35: { title: "KG 2 A", seats: sampleSeats(35, { occupied: 8, booked: 7, taken: 8, locked: 4 }, 11) },
  40: { title: "FORM 1 C (Boys)", seats: sampleSeats(40, { occupied: 6, booked: 9, taken: 9, locked: 9 }, 23) },
  45: { title: "FORM 1 A (Boys)", seats: sampleSeats(45, { occupied: 4, booked: 13, taken: 14, locked: 10 }, 37) },
} as const
type Size = keyof typeof STREAMS
const SIZES: Size[] = [35, 40, 45]

// Three children over the 40 seats of FORM 1 C (#590): the extra back row.
const OVER: SeatInfo[] = [
  { kind: "booked", number: "36017" },
  { kind: "booked", number: "52480" },
  { kind: "taken", number: "70452" },
]

function countsOf(seats: readonly SeatInfo[]): SeatCounts {
  const c: SeatCounts = { seats: seats.length, empty: 0, occupied: 0, booked: 0, taken: 0, locked: 0 }
  for (const seat of seats) {
    if (seat.locked) c.locked++
    else c[seat.kind]++
  }
  return c
}

function tilesOf(c: SeatCounts): SeatTile[] {
  return [
    { kind: "empty", name: "Empty", caption: "Nobody holds it.", count: c.empty },
    { kind: "occupied", name: "Occupied", caption: "A current student moving up who has not paid for 2027 yet.", count: c.occupied },
    { kind: "booked", name: "Booked", caption: "A deposit is paid, below the first instalment.", count: c.booked },
    { kind: "taken", name: "Taken", caption: "The first instalment or more is paid.", count: c.taken },
    { kind: "taken", locked: true, name: "Taken and locked", caption: "The whole school fee is paid.", count: c.locked },
  ]
}

const LOOKS: (SeatInfo & { name: string })[] = [
  { kind: "empty", name: "Empty" },
  { kind: "occupied", number: "40719", name: "Occupied" },
  { kind: "booked", number: "28306", name: "Booked" },
  { kind: "taken", number: "51922", name: "Taken" },
  { kind: "taken", number: "77140", locked: true, name: "Taken and locked" },
]

export function SeatCard() {
  const lockId = useSvgId()
  return (
    <Card stack id="seat" title="Seat" data-bento="full">
      <p className="kit-spec">
        Two round-cornered rectangles: a large desk and a small chair. The Admission Number, digits only, sits on the desk; an empty seat has none. Four kinds; a
        padlock marks a Taken seat whose whole fee is paid, so Taken and Taken and locked never look the same.
      </p>
      <div className="kp-seats">
        {LOOKS.map((look) => (
          <div key={look.name} className="kp-seat-item">
            <Seat kind={look.kind} number={look.number} locked={look.locked} label={seatLabel(look)} />
            <span className="kit-small">{look.name}</span>
          </div>
        ))}
      </div>
      <p className="kit-spec">
        The padlock is a small coloured drawing, the first in the kit that is not a line icon: yellow body, metal shackle, keyhole. It sits on the desk’s top right
        corner and reaches a little past the edge, clear of the number. Colours are tokens: Empty is Paper with an indigo line, Occupied is Orange Tint with an orange
        line, Booked is the green tint with a green line, Taken is Success Green with white.
      </p>
      <div className="kp-seats">
        <svg viewBox="-3 -1 26 27" width="110" height="114" aria-hidden="true" style={{ overflow: "visible" }}>
          <PadlockDefs id={lockId} />
          <Padlock id={lockId} sharedDefs />
        </svg>
        <span className="kp-seat-big">
          <SeatDrawing kind="taken" number="77140" locked />
        </span>
      </div>
    </Card>
  )
}

export function ClassroomMapCard() {
  const [size, setSize] = useState<Size | "over">(35)
  const [open, setOpen] = useState<number | null>(null)
  const over = size === "over"
  const stream = over ? { title: STREAMS[40].title, seats: [...STREAMS[40].seats, ...OVER] } : STREAMS[size]
  const inRoom = over ? 40 : stream.seats.length
  return (
    <Card stack id="classroom-map" title="Classroom map" data-bento="full">
      <p className="kit-spec">
        A room with thin walls, a door at the top left, two windows on each side and a whiteboard at the front. Five rows. Columns stand in groups with a walkway
        between them: 2, 3 and 2 columns for 35 seats; four groups of 2 for 40; 3, 3 and 3 for 45. Desks in a group stand close together. The same on a phone,
        smaller. Each seat is a button that opens a kit Popover. Children over the seats stand in an extra row at the back, under the red caption
        “Over the seats”, aligned with the room’s columns. The picture for parents never shows them.
      </p>
      <ChipButtons
        label="Seats in the stream"
        options={[...SIZES.map((n) => ({ value: String(n), label: `${n} seats` })), { value: "over", label: "40 seats, 3 over" }]}
        value={String(size)}
        onChange={(v) => {
          setOpen(null)
          setSize(v === "over" ? "over" : (Number(v) as Size))
        }}
      />
      <ClassroomMap
        seats={inRoom}
        over={stream.seats.length - inRoom}
        overLabel="Over the seats"
        front="Front of the class"
        seat={(i) => {
          const seat = stream.seats[i]
          return (
            <Popover
              size="narrow"
              closeLabel="Close"
              open={open === i}
              onOpenChange={(next) => setOpen((current) => (next ? i : current === i ? null : current))}
              title={seat.kind === "empty" ? "Empty seat" : KIND_NAME[seat.kind]}
              description={seat.number ? `Admission Number ${seat.number}` : undefined}
              trigger={<Seat kind={seat.kind} number={seat.number} locked={seat.locked} label={seatLabel(seat)} on={open === i} />}
            />
          )
        }}
      />
    </Card>
  )
}

export function SeatTilesCard() {
  return (
    <Card stack id="seat-tiles" title="Seat tiles" data-bento="full">
      <p className="kit-spec">The kinds of seat with their counts, for one stream or a whole class.</p>
      <SeatTiles label="Kinds of seat" tiles={tilesOf(countsOf(STREAMS[40].seats))} />
    </Card>
  )
}

const FORM_ONE: { name: string; takes: string; seats: SeatInfo[] }[] = [
  { name: "FORM 1 A", takes: "Boys", seats: STREAMS[45].seats },
  { name: "FORM 1 B", takes: "Girls", seats: sampleSeats(45, { occupied: 6, booked: 9, taken: 11, locked: 8 }, 53) },
  { name: "FORM 1 C", takes: "Boys", seats: STREAMS[40].seats },
]

export function StreamTableCard() {
  return (
    <Card stack id="stream-table" title="Stream table" data-bento="full">
      <p className="kit-spec">The class page’s rows: a stream, its bar in the seat colours, its seats and how many of each kind. The whole row opens the stream.</p>
      <StreamTable
        label="FORM 1 streams"
        words={{
          stream: "Stream",
          headings: { seats: "Seats", empty: "Empty", occupied: "Occupied", booked: "Booked", taken: "Taken", locked: "Locked" },
          units: { seats: "seats", empty: "empty", occupied: "occupied", booked: "booked", taken: "taken", locked: "locked" },
        }}
        rows={FORM_ONE.map((s) => {
          const counts = countsOf(s.seats)
          return {
            key: s.name,
            name: s.name,
            href: "#stream-table",
            counts,
            chips: (
              <>
                <Tag tone="line">{s.takes}</Tag>
                {counts.empty === 0 && <Tag tone="bad">Full</Tag>}
              </>
            ),
          }
        })}
      />
    </Card>
  )
}

const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "sw", label: "Kiswahili" },
]

export function ClassPictureCard() {
  const [language, setLanguage] = useState<Language>("en")
  const stream = STREAMS[40]
  const counts = countsOf(stream.seats)
  const words = classPictureWords({ title: stream.title, seats: counts.seats, empty: counts.empty, year: 2027, day: "2026-11-30" }, language)
  return (
    <Card stack id="class-picture" title="Class picture" data-bento="full">
      <p className="kit-spec">
        The image parents get, 1080 wide. The plain logo, the Al-Rahmah Schools pill, the ISO mark, the class, the key, the classroom and the closing sentence, which
        names the year. Admission Numbers only, never a name.
      </p>
      <ChipButtons label="Language" options={LANGUAGES} value={language} onChange={(v) => setLanguage(v as Language)} />
      <div className="kp-picture">
        <ClassPicture seats={stream.seats} words={words} />
      </div>
    </Card>
  )
}

// The Seats screen's rows (#449; full and over from "Class Over Places" v3).
const ROWS = [
  { label: "A", takes: "Mixed", seats: 40, placed: 31, caption: "15 boys · 16 girls" },
  { label: "B", takes: "Boys", seats: 45, placed: 45, caption: "45 boys" },
  { label: "C", takes: "Boys", seats: 40, placed: 43, caption: "43 boys" },
  { label: "D", takes: "Girls", seats: 45, placed: 50, caption: "50 girls" },
] as const

export function StreamRowCard() {
  return (
    <Card stack id="stream-row" title="Stream row" data-bento="full">
      <p className="kit-spec">
        A class’s streams on Seats: the place, the name as a link over the whole row, its tags and the boys and girls in it, the stream meter, the count and the
        pencil. Four states: empty seats, Full, Over by N, and at 50. Full and over rows turn Red Tint, with a red tag and a red bar.
      </p>
      <StreamRows label="FORM 1 streams">
        {ROWS.map((row, i) => {
          const over = row.placed - row.seats
          return (
            <StreamRow
              key={row.label}
              position={i + 1}
              name={`FORM 1 ${row.label}`}
              href="#stream-row"
              tags={<Tag tone="line">{row.takes}</Tag>}
              caption={row.caption}
              seats={row.seats}
              placed={row.placed}
              count={over > 0 ? <Tag tone="bad">Over by {over}</Tag> : over === 0 ? <Tag tone="bad">Full</Tag> : `${-over} empty`}
              of={`${row.placed} of ${row.seats}${over > 0 && row.placed >= 50 ? " · at 50" : ""}`}
            />
          )
        })}
      </StreamRows>
      <p className="kit-spec">The stream meter alone. Over its seats the bar runs red to the end, and a small white mark shows where its seats end: 43 of 40.</p>
      <div style={{ maxWidth: 320, display: "grid" }}>
        <StreamMeter seats={40} placed={43} />
      </div>
    </Card>
  )
}

export function SeatCapsulesCard() {
  return (
    <Card stack id="seat-capsules" title="Seats capsules" data-bento="full">
      <p className="kit-spec">
        One capsule per class, the seats filled stacked from the foot: paid in full, partial payment, current students. Children over the seats stack on top in
        Red and the capsule’s empty part turns Red Tint; the label adds “N over” in red. “Full” is red. In a narrow space the words stand up.
      </p>
      <div style={{ maxWidth: 520, display: "flex", flexDirection: "column", height: 260 }}>
        <SeatCapsules
          capsules={[
            { key: "FORM 1", name: "FORM 1", seats: 130, paid: 40, partial: 86, current: 0, over: 3, empty: 7, label: "FORM 1: 126 of 130, 7 empty, 3 over" },
            { key: "STD 2", name: "STD 2", seats: 40, paid: 14, partial: 26, current: 0, over: 0, empty: null, label: "STD 2: 40 of 40, Full" },
            { key: "KG 1", name: "KG 1", seats: 35, paid: 8, partial: 9, current: 5, over: 0, empty: 13, label: "KG 1: 22 of 35, 13 empty" },
          ]}
        />
      </div>
      <p className="kit-spec">In a narrow space, as on a phone:</p>
      <div style={{ maxWidth: 300, display: "flex", flexDirection: "column", height: 360 }}>
        <SeatCapsules
          capsules={[
            { key: "FORM 1", name: "FORM 1", seats: 130, paid: 40, partial: 86, current: 0, over: 3, empty: 7, label: "FORM 1: 126 of 130, 7 empty, 3 over" },
            { key: "STD 2", name: "STD 2", seats: 40, paid: 14, partial: 26, current: 0, over: 0, empty: null, label: "STD 2: 40 of 40, Full" },
            { key: "KG 1", name: "KG 1", seats: 35, paid: 8, partial: 9, current: 5, over: 0, empty: 13, label: "KG 1: 22 of 35, 13 empty" },
          ]}
        />
      </div>
      <SeatCapsuleKey
        label="Seats key"
        items={[
          { kind: "paid", name: "Paid in full" },
          { kind: "partial", name: "Partial payment" },
          { kind: "current", name: "Current students" },
          { kind: "over", name: "Over the seats" },
          { kind: "free", name: "Empty" },
        ]}
      />
    </Card>
  )
}

type FigureRow = { stream: string; empty: number; over: number }
const FIGURES: FigureRow[] = [
  { stream: "FORM 1 A", empty: 0, over: 0 },
  { stream: "FORM 1 C", empty: 0, over: 3 },
  { stream: "FORM 1 B", empty: 7, over: 0 },
]

export function TableFigureCard() {
  return (
    <Card stack id="table-figure" title="Table figure" data-bento="full">
      <p className="kit-spec">A figure in a table cell that needs attention, in Red and bold: no empty seat, or children over the seats. “–” for none.</p>
      <Table<FigureRow>
        label="Figures"
        rows={FIGURES}
        rowKey={(row) => row.stream}
        columns={[
          { header: "Stream", cell: (row) => row.stream },
          { header: "Empty", align: "end", cell: (row) => (row.empty === 0 ? <TableFigure tone="bad">0</TableFigure> : row.empty) },
          { header: "Over", align: "end", cell: (row) => (row.over > 0 ? <TableFigure tone="bad">{row.over}</TableFigure> : "–") },
        ]}
      />
    </Card>
  )
}
