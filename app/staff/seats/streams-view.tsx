import type { ReactNode } from "react"

import { Bento, ButtonLink, Card, CardHead, MoreMenu, Note, PageHeader, PageStack, RankedList, RankedRow, Section, StreamRow, StreamRows, Tag, TextLinkTo } from "@/components/kit"
import { formatDate, tanzaniaClock } from "@/lib/school-calendar"
import { SEAT_RELEASE_REASON } from "@/lib/services/lead-closure"
import { LEAD_CLASSES, type LeadClass } from "@/lib/services/leads"
import { streamName, type ClassStreams, type PlacedChild, type Stream, type WaitingChild, type YearStreams } from "@/lib/services/streams"

import type { SeatsTab } from "../_home/charts"
import { seatsAnchor } from "../_new-shell/search-anchors"
import { declineHref } from "../applicants/decline-link"
import { BringUpButton, ChangeStreamButton, OpenStreamButton, RequestStreamButton, TakesTag } from "./stream-sheets"
import { classHref, streamHref } from "./seat-map-routes"
import { bringUpPlan, childName, seatNeeds, type SeatNeed } from "./stream-rules"
import { SeatsChart } from "./seats-chart"

// Seats once streams are on (#449, prototype v42): the Seats chart, then a
// card per class with its own notices, its streams and the children waiting
// for a seat in it. Words are v42's. The Manager (academic_years.manage) opens and changes streams;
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

/** " 2 boys wait for a seat.", or children when the need is for any child. */
function waitingText(need: SeatNeed["need"], waiting: number): string {
  const [one, many] = need === "Boys" ? ["boy", "boys"] : need === "Girls" ? ["girl", "girls"] : ["child", "children"]
  return ` ${waiting} ${waiting === 1 ? `${one} waits` : `${many} wait`} for a seat.`
}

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
      ? `${asked.requestedByName}${asked.requestedByRole ? ` (${asked.requestedByRole})` : ""} asked at ${tanzaniaClock(asked.requestedAt)}`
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
      const plainBy = asked && `${asked.requestedByName} asked at ${tanzaniaClock(asked.requestedAt)}`
      const tail =
        plainBy &&
        (asked?.studentName && childNeed && notice.atFifty
          ? ` ${plainBy}: ${asked.studentName} can’t pay ${pronoun.his} school fee until a stream takes ${pronoun.him}.`
          : ` ${plainBy}.`)
      return (
        <Note tone="bad" action={open} title={notice.title}>
          {notice.text}
          {tail}
        </Note>
      )
    }
    return (
      <Note tone="wait" action={open} title={need.need ? `Open a new ${need.className} stream for ${needWord(need.need)}.` : `Open a new ${need.className} stream.`}>
        {full}
        {need.fullStream === null && need.waiting > 0 && waitingText(need.need, need.waiting)}
        {askedBy}
      </Note>
    )
  }
  if (asked) {
    return (
      <Note title={`Request sent at ${tanzaniaClock(asked.requestedAt)}.`}>
        The Admissions Manager has been asked to open a new {need.className} stream
        {need.need ? ` for ${needWord(need.need)}` : ""}. You’ll see it here when it’s open.
      </Note>
    )
  }
  return (
    <Note
      tone="wait"
      action={
        <RequestStreamButton
          // For a child with no Boy or girl answer in a class with Boys or
          // Girls streams, the request is the child's: the database checks a
          // class request for any child against every free seat.
          target={need.askFor ? { leadId: need.askFor } : { year, className: need.className, need: need.need }}
          className={need.className}
          need={need.need}
          variant={need.need ? "go" : "ghost"}
        />
      }
      title={`${need.className} has no seat left${need.need ? ` for ${needWord(need.need)}` : ""}.`}
    >
      {full && `${full} `}Only the Admissions Manager can open a new stream.
    </Note>
  )
}

/** Children over a stream's seats (#590). */
const overOf = (stream: Stream) => Math.max(0, stream.placed - stream.seats)

/** A stream's count on Seats: Over by N, Type the seats, Full, or "3 empty" (#449, v42; over from "Class Over Places" v3). */
function StreamCount({ stream }: { stream: Stream }) {
  // Children placed in a stream whose seats aren't typed yet are over them too.
  const over = overOf(stream)
  if (over > 0) return <Tag tone="bad">Over by {over}</Tag>
  if (stream.seats === 0) return <Tag tone="wait">Type the seats</Tag>
  const free = Math.max(0, stream.seats - stream.placed)
  return free === 0 ? <Tag tone="bad">Full</Tag> : <>{free} empty</>
}

function ClassCard({
  className,
  year,
  entry,
  who,
  placed,
  needs,
  allStreams,
}: {
  className: LeadClass
  year: number
  entry: ClassStreams | undefined
  who: Who
  // The class’s own notices, shown in its card rather than on top of the page.
  needs: SeatNeed[]
  allStreams: Stream[]
  // The children placed in the class’s streams, for the Change sheet; null when they couldn’t be read, which hides the pencils.
  placed: PlacedChild[] | null
}) {
  const streams = (entry?.streams ?? []).toSorted((a, b) => a.position - b.position)
  const add = who.manages ? <OpenStreamButton year={year} className={className} streams={streams} label="Add a stream" /> : null
  if (streams.length === 0) {
    return (
      <Card className="st-class" id={seatsAnchor(className)}>
        <CardHead title={className} caption="Seats not set · no limit" actions={add} />
        <p className="kit-text">Any child can take a seat in {className}: it has no streams, so nothing is ever blocked here.</p>
      </Card>
    )
  }
  const zero = streams.filter((s) => s.seats === 0).length
  const notices = (
    <>
      {needs.map((need) => (
        <NeedNotice key={`${need.className}-${need.need ?? "any"}`} need={need} year={year} classStreams={allStreams} who={who} />
      ))}
      {who.manages && zero > 0 && (
        <Note tone="wait" title={`${zero} ${zero === 1 ? "stream has" : "streams have"} 0 seats.`}>
          Children can’t take a seat in {zero === 1 ? "it" : "them"} until you type the seats. Use the pencil.
        </Note>
      )}
    </>
  )
  const held = streams.reduce((sum, s) => sum + s.placed, 0)
  const seats = streams.reduce((sum, s) => sum + s.seats, 0)
  return (
    <Card stack className="st-class" id={seatsAnchor(className)}>
      <CardHead
        title={
          <TextLinkTo href={classHref(year, className)} heading>
            {className}
          </TextLinkTo>
        }
        caption={
          <span className="kit-num">
            {held} of {seats} seats filled · {streams.length} {streams.length === 1 ? "stream" : "streams"}
          </span>
        }
        actions={add}
      />
      {notices}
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
      <WaitingSection waiting={entry?.waiting ?? []} who={who} />
    </Card>
  )
}

/**
 * The children of one class with a Seat priority and no seat, at the foot of
 * their class card in the order they take a seat; nothing when there are none.
 */
function WaitingSection({ waiting, who }: { waiting: WaitingChild[]; who: Who }) {
  if (waiting.length === 0) return null
  return (
    <Section title={`Waiting for a seat · ${waiting.length}`}>
      <RankedList>
        {waiting
          .toSorted((a, b) => a.rank - b.rank)
          .map((child, i) => (
            <RankedRow
              key={child.leadId}
              rank={i + 1}
              name={childName(child)}
              href={`/staff/applicants/${child.leadId}`}
              caption={
                // A current student who has not paid holds no Seat priority yet (#581).
                child.priority && child.reachedOn ? `${child.priority} since ${formatDate(child.reachedOn)}` : "Current student"
              }
              action={
                // A current student is removed from their record, never declined (#581).
                who.mayDecline && !child.currentStudent
                  ? { href: declineHref(child.leadId, SEAT_RELEASE_REASON), label: <>Decline: {SEAT_RELEASE_REASON}</>, ariaLabel: `Decline ${childName(child)}: ${SEAT_RELEASE_REASON}` }
                  : undefined
              }
            />
          ))}
      </RankedList>
    </Section>
  )
}

export function StreamsView({
  data,
  previous,
  who,
  tabs,
  placed = null,
  chart = null,
}: {
  // Home’s Seats tab for the year, its classes taking you to their cards.
  chart?: SeatsTab | null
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
  const streamCount = data.classes.reduce((n, c) => n + c.streams.length, 0)
  const fresh = plan.length > 0
  return (
    <>
      <PageHeader
        title="Seats"
        more={
          who.imports ? (
            <MoreMenu>
              <ButtonLink variant="ghost" size="small" icon="upload" href="/staff/seats/import">
                Import current students
              </ButtonLink>
            </MoreMenu>
          ) : undefined
        }
      />
      <PageStack>
        {tabs}
        {fresh &&
          (who.manages ? (
            <Note title={`${plan.length} ${plan.length === 1 ? "stream" : "streams"} from ${year - 1} can come up.`} action={<BringUpButton year={year} rows={plan} />}>
              Bring up last year’s streams one class, then type the seats in each room.
            </Note>
          ) : (
            <Note>
              {year} has {streamCount === 1 ? "one stream" : `${streamCount} streams`} so far. Only the Admissions Manager can bring up last year’s streams.
            </Note>
          ))}

        {chart && <SeatsChart tab={chart} />}

        <Bento columns={2}>
          {LEAD_CLASSES.map((className) => (
            <ClassCard
              key={className}
              className={className}
              year={year}
              entry={byClass.get(className)}
              who={who}
              placed={placed === null ? null : placed.filter((child) => child.className === className)}
              needs={needs.filter((need) => need.className === className)}
              allStreams={byClass.get(className)?.streams ?? []}
            />
          ))}
        </Bento>
      </PageStack>
    </>
  )
}
