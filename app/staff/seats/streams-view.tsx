import Link from "next/link"
import type { ReactNode } from "react"

import { ButtonLink, Card, Note, PageHeader, StreamRow, StreamRows, Tag } from "@/components/kit"
import { formatDate } from "@/lib/school-calendar"
import { SEAT_RELEASE_REASON } from "@/lib/services/lead-closure"
import { LEAD_CLASSES, type LeadClass } from "@/lib/services/leads"
import { streamName, type ClassStreams, type PlacedChild, type Stream, type YearStreams } from "@/lib/services/streams"

import { seatsAnchor } from "../_new-shell/search-anchors"
import { declineHref } from "../applicants/decline-link"
import { BringUpButton, ChangeStreamButton, OpenStreamButton, RequestStreamButton, TakesTag } from "./stream-sheets"
import { classHref, streamHref } from "./seat-map-routes"
import { bringUpPlan, childName, seatNeeds, tanzaniaTime, type SeatNeed } from "./stream-rules"

// Seats once streams are on (#449, prototype v42): the notices, the children
// waiting for a stream, and a card per class with its streams. Words are
// v42's. The Manager (academic_years.manage) opens and changes streams;
// other staff who may view payments see the same and can ask for a stream.

// imports: may import current students (#581, slice B2).
export type Who = { manages: boolean; mayDecline: boolean; imports: boolean }

/** "26 boys · 14 girls" under a stream’s name, with any child who has no Boy or girl answer. */
export function mixLine(stream: Stream): string {
  if (stream.boys === null || stream.girls === null) return ""
  const other = stream.placed - stream.boys - stream.girls
  return [
    stream.boys > 0 && `${stream.boys} ${stream.boys === 1 ? "boy" : "boys"}`,
    stream.girls > 0 && `${stream.girls} ${stream.girls === 1 ? "girl" : "girls"}`,
    other > 0 && `${other} with no Boy or girl answer`,
  ]
    .filter(Boolean)
    .join(" · ")
}

const needWord = (need: "Boys" | "Girls") => (need === "Boys" ? "boys" : "girls")

const andList = (names: string[]) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`)

/**
 * The Manager's red notice for a class and need whose streams are all full
 * (#590, prototype "Class Over Places" v3, its "places" said as "seats"): at
 * 50, over their seats, or full. Null when no stream takes the need, which
 * keeps v42's words. `atFifty`: only the whole fee can take a seat.
 */
export function fullNotice(need: Pick<SeatNeed, "className" | "need">, classStreams: readonly Stream[]): { title: string; text: string; atFifty: boolean } | null {
  const taking = classStreams
    // A child with no Boy or girl answer, or a class of Mixed streams only (need null), fits Mixed streams only.
    .filter((s) => s.takes === "Mixed" || s.takes === need.need)
    .toSorted((a, b) => a.position - b.position)
  if (taking.length === 0) return null
  const name = (s: Stream) => streamName(need.className, s.label, s.takes)
  const side = need.need ? ` for ${needWord(need.need)}` : ""
  if (taking.every((s) => s.placed >= 50)) {
    return {
      title: `${andList(taking.map(name))} ${taking.length === 1 ? "is" : "are"} at 50, the most a stream can hold.`,
      text: `Only the whole fee can take a seat until a new stream${side} opens.`,
      atFifty: true,
    }
  }
  const over = taking.filter((s) => s.placed > s.seats)
  if (over.length > 0) {
    const one = over.length === 1
    const counts = over.map((s) => `${one ? "It" : (s.label ? `${need.className} ${s.label}` : need.className)} has ${s.placed} students for ${s.seats} seats.`)
    return {
      title: `${andList(over.map(name))} ${one ? "is over its seats" : "are over their seats"}.`,
      text: `${counts.join(" ")} Open a new stream${side}, or raise the seats.`,
      atFifty: false,
    }
  }
  const child = need.need === "Boys" ? "A boy" : need.need === "Girls" ? "A girl" : "A child"
  return {
    title: `The ${need.className} streams${side} are full.`,
    text: `${child} who pays the deposit now goes over the seats of the stream with the fewest students, up to 50.`,
    atFifty: false,
  }
}

function NeedNotice({ need, year, classStreams, who }: { need: SeatNeed; year: number; classStreams: Stream[]; who: Who }) {
  // No full stream to name when no stream takes these children at all.
  const full = need.fullStream ? `${streamName(need.className, need.fullStream.label, need.fullStream.takes)} is full.` : null
  const asked = need.request
  if (who.manages) {
    const by = asked
      ? `${asked.requestedByName}${asked.requestedByRole ? ` (${asked.requestedByRole})` : ""} asked at ${tanzaniaTime(asked.requestedAt)}`
      : null
    // v42 names the child only when the request came from their page; the
    // child's need (from their Boy or girl answer) gives the pronoun.
    const childNeed = asked?.need === "Boys" || asked?.need === "Girls" ? asked.need : null
    const pronoun = childNeed === "Girls" ? { his: "her", him: "her" } : { his: "his", him: "him" }
    const askedBy =
      by &&
      (asked?.studentName && childNeed ? ` ${by}: ${asked.studentName} can’t pay ${pronoun.his} school fee until a stream takes ${pronoun.him}.` : ` ${by}.`)
    // Since #590 a child in a full class can still pay, over the seats: the
    // child is named as unable to pay only at 50.
    const notice = fullNotice(need, classStreams)
    const open = (
      <OpenStreamButton
        year={year}
        className={need.className}
        streams={classStreams}
        need={need.need ?? "Mixed"}
        label={`Open a new ${need.className} stream`}
        variant="go"
      />
    )
    if (notice) {
      // Never a role name here: production roles are the owner's own (#590 lead).
      const plainBy = asked && `${asked.requestedByName} asked at ${tanzaniaTime(asked.requestedAt)}`
      const tail =
        plainBy &&
        (asked?.studentName && childNeed && notice.atFifty
          ? ` ${plainBy}: ${asked.studentName} can’t pay ${pronoun.his} school fee until a stream takes ${pronoun.him}.`
          : ` ${plainBy}.`)
      return (
        <Note tone="bad" className="st-notice">
          <span>
            <b>{notice.title}</b> {notice.text}
            {tail}
          </span>
          {open}
        </Note>
      )
    }
    return (
      <Note tone="wait" className="st-notice">
        <span>
          {need.need ? (
            <>
              <b>
                Open a new {need.className} stream for {needWord(need.need)}.
              </b>{" "}
              {full}
              {askedBy}
            </>
          ) : (
            <>
              <b>Open a new {need.className} stream.</b>
              {full && ` ${full}`}
              {need.waiting > 0 && ` ${need.waiting} ${need.waiting === 1 ? "child waits" : "children wait"} for a seat.`}
              {askedBy}
            </>
          )}
        </span>
        <OpenStreamButton
          year={year}
          className={need.className}
          streams={classStreams}
          need={need.need ?? "Mixed"}
          label={`Open a new ${need.className} stream`}
          variant="go"
        />
      </Note>
    )
  }
  if (asked) {
    return (
      <Note className="st-notice">
        <span>
          <b>Request sent at {tanzaniaTime(asked.requestedAt)}.</b> The Admissions Manager has been asked to open a new {need.className} stream
          {need.need ? ` for ${needWord(need.need)}` : ""}. You’ll see it here when it’s open.
        </span>
      </Note>
    )
  }
  return (
    <Note tone="wait" className="st-notice">
      <span>
        <b>
          {need.className} has no seat left
          {need.need ? ` for ${needWord(need.need)}` : ""}.
        </b>{" "}
        {full && `${full} `}Only the Admissions Manager can open a new stream.
      </span>
      <RequestStreamButton
        // For a child with no Boy or girl answer in a class with Boys or
        // Girls streams, the request is the child's: the database checks a
        // class request for any child against every free seat.
        target={need.askFor ? { leadId: need.askFor } : { year, className: need.className, need: need.need }}
        className={need.className}
        need={need.need}
        variant={need.need ? "go" : "ghost"}
      />
    </Note>
  )
}

/** Children over a stream's seats (#590). */
const overOf = (stream: Stream) => Math.max(0, stream.placed - stream.seats)

/** A stream's count on Seats: Type the seats, Over by N, Full, or "3 empty" (#449, v42; over from "Class Over Places" v3). */
function StreamCount({ stream }: { stream: Stream }) {
  if (stream.seats === 0) return <Tag tone="wait">Type the seats</Tag>
  const over = overOf(stream)
  if (over > 0) return <Tag tone="bad">Over by {over}</Tag>
  const free = Math.max(0, stream.seats - stream.placed)
  return free === 0 ? <Tag tone="bad">Full</Tag> : <>{free} empty</>
}

function ClassCard({
  className,
  year,
  entry,
  who,
  placed,
}: {
  className: LeadClass
  year: number
  entry: ClassStreams | undefined
  who: Who
  // The children placed in the class’s streams, for the Change sheet; null when they couldn’t be read, which hides the pencils.
  placed: PlacedChild[] | null
}) {
  const streams = (entry?.streams ?? []).toSorted((a, b) => a.position - b.position)
  const add = who.manages ? <OpenStreamButton year={year} className={className} streams={streams} label="Add a stream" /> : null
  if (streams.length === 0) {
    return (
      <Card className="st-class" id={seatsAnchor(className)}>
        <header className="st-class-head">
          <div>
            <h2 className="kit-card-title">{className}</h2>
            <p className="kit-card-cap">Seats not set · no limit</p>
          </div>
          {add}
        </header>
        <p className="st-text st-empty">Any child can take a seat in {className}: it has no streams, so nothing is ever blocked here.</p>
      </Card>
    )
  }
  const held = streams.reduce((sum, s) => sum + s.placed, 0)
  const seats = streams.reduce((sum, s) => sum + s.seats, 0)
  return (
    <Card className="st-class" id={seatsAnchor(className)}>
      <header className="st-class-head">
        <div>
          <h2 className="kit-card-title">
            <Link href={classHref(year, className)} className="st-cls-link">
              {className}
            </Link>
          </h2>
          <p className="kit-card-cap st-num">
            {held} of {seats} seats filled · {streams.length} {streams.length === 1 ? "stream" : "streams"}
          </p>
        </div>
        {add}
      </header>
      <StreamRows label={`${className} streams`}>
        {streams.map((stream, i) => (
          <StreamRow
            key={stream.id}
            position={i + 1}
            name={stream.label ? `${className} ${stream.label}` : className}
            href={streamHref(year, className, stream.id)}
            tags={<TakesTag takes={stream.takes} />}
            caption={mixLine(stream) || undefined}
            seats={stream.seats}
            placed={stream.placed}
            count={<StreamCount stream={stream} />}
            of={`${stream.placed} of ${stream.seats}${overOf(stream) > 0 && stream.placed >= 50 ? " · at 50" : ""}`}
            action={
              who.manages &&
              placed !== null && (
                <ChangeStreamButton
                  year={year}
                  className={className}
                  stream={stream}
                  streams={streams}
                  placed={placed}
                  waiting={entry?.waiting ?? []}
                />
              )
            }
          />
        ))}
      </StreamRows>
    </Card>
  )
}

function WaitingCard({ classes, who }: { classes: ClassStreams[]; who: Who }) {
  const waiting = classes
    .toSorted((a, b) => LEAD_CLASSES.indexOf(a.className) - LEAD_CLASSES.indexOf(b.className))
    .flatMap((each) => each.waiting.toSorted((a, b) => a.rank - b.rank).map((child) => ({ ...child, className: each.className })))
  if (waiting.length === 0) return null
  return (
    <Card
      title="Waiting for a stream"
      caption="They hold a Seat priority but no stream has a free seat that takes them. They take the first seat that frees, in this order."
    >
      <ol className="st-list">
        {waiting.map((child, i) => (
          <li key={child.leadId}>
            <span className="st-no">{i + 1}.</span>
            <span className="st-who">
              <Link href={`/staff/applicants/${child.leadId}`} className="st-name">
                {childName(child)}
              </Link>
              <span className="st-cap">
                {/* A current student who has not paid holds no Seat priority yet (#581). */}
                {child.priority && child.reachedOn ? `${child.className} · ${child.priority} since ${formatDate(child.reachedOn)}` : child.className}
              </span>
            </span>
            {/* A current student is removed from their record, never declined (#581). */}
            {who.mayDecline && !child.currentStudent && (
              <Link
                href={declineHref(child.leadId, SEAT_RELEASE_REASON)}
                aria-label={`Decline ${childName(child)}: ${SEAT_RELEASE_REASON}`}
                className="st-decline"
              >
                Decline: {SEAT_RELEASE_REASON}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </Card>
  )
}

export function StreamsView({
  data,
  previous,
  who,
  tabs,
  placed = null,
}: {
  data: YearStreams
  previous: YearStreams | null
  who: Who
  tabs: ReactNode
  // Every child placed in a stream of the year, read only for staff who manage streams; null hides the pencils.
  placed?: PlacedChild[] | null
}) {
  const year = data.year
  const byClass = new Map(data.classes.map((each) => [each.className, each]))
  const needs = seatNeeds(data.classes, data.requests)
  const plan = previous ? bringUpPlan(previous.classes, data.classes) : []
  const zero = data.classes.flatMap((c) => c.streams).filter((s) => s.seats === 0).length
  const streamCount = data.classes.reduce((n, c) => n + c.streams.length, 0)
  const fresh = plan.length > 0
  return (
    <>
      <PageHeader
        title="Seats"
        subtitle={
          fresh
            ? "Bring up last year’s streams one class, then type the seats in each room."
            : "Streams and their seats for the Enrollment year. Press a class to see its streams, or a stream to see its seats."
        }
        actions={
          who.imports ? (
            <ButtonLink variant="ghost" href="/staff/seats/import">
              Import current students
            </ButtonLink>
          ) : undefined
        }
      />
      <div className="st-stack">
        {tabs}
        <div className="st-bar">
          <p className="st-text">
            Year <b>{year}</b>
            {!fresh && " · Day or boarding no longer splits seats; it only sets the fee."}
          </p>
          {who.manages && fresh && <BringUpButton year={year} rows={plan} />}
        </div>

        {fresh &&
          (who.manages ? (
            <Note>
              <b>
                {plan.length} {plan.length === 1 ? "stream" : "streams"} from {year - 1} can come up.
              </b>
            </Note>
          ) : (
            <Note>
              {year} has {streamCount === 1 ? "one stream" : `${streamCount} streams`} so far. Only the Admissions Manager can bring up last year’s streams.
            </Note>
          ))}
        {who.manages && zero > 0 && (
          <Note tone="wait">
            <b>
              {zero} {zero === 1 ? "stream has" : "streams have"} 0 seats.
            </b>{" "}
            Children can’t take a seat in them until you type the seats. Use the pencil on each.
          </Note>
        )}

        {needs.map((need) => (
          <NeedNotice
            key={`${need.className}-${need.need ?? "any"}`}
            need={need}
            year={year}
            classStreams={byClass.get(need.className)?.streams ?? []}
            who={who}
          />
        ))}

        <WaitingCard classes={data.classes} who={who} />

        <div className="st-grid">
          {LEAD_CLASSES.map((className) => (
            <ClassCard
              key={className}
              className={className}
              year={year}
              entry={byClass.get(className)}
              who={who}
              placed={placed === null ? null : placed.filter((child) => child.className === className)}
            />
          ))}
        </div>
      </div>
    </>
  )
}
