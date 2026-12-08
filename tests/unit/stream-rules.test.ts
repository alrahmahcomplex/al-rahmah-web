import { describe, expect, test } from "vitest"

import {
  afterQueue,
  clashingStream,
  movingGender,
  nextLabel,
  previewTakes,
  seatNeeds,
  seatsSoNobodyWaits,
  suggestedLabel,
  type TakesPlan,
} from "@/app/staff/seats/stream-rules"
import type { LeadClass } from "@/lib/services/leads"
import type { ClassStreams, Stream, StreamRequest, StreamTakes, WaitingChild } from "@/lib/services/streams"

// The Seats screen's suggestions and notices (#449, v42). The database
// decides; these must agree with it on what they suggest.

let ids = 0
function stream(label: string, takes: StreamTakes, seats = 10, placed = 0, extra: Partial<Stream> = {}): Stream {
  ids += 1
  return {
    id: `s${ids}`,
    label,
    takes,
    seats,
    position: ids,
    placed,
    boys: 0,
    girls: 0,
    over: 0,
    broughtUpFrom: null,
    ...extra,
  }
}

function cls(className: LeadClass, streams: Stream[], free: Partial<Pick<ClassStreams, "freeForBoy" | "freeForGirl" | "freeForAny">> = {}): ClassStreams {
  return {
    className,
    streams,
    freeForBoy: true,
    freeForGirl: true,
    freeForAny: true,
    waiting: [],
    ...free,
  }
}

function request(className: LeadClass, need: "Boys" | "Girls" | null, at: string, resolvedAt: string | null = null): StreamRequest {
  return {
    id: `r-${at}`,
    className,
    need,
    leadId: null,
    studentName: null,
    requestedByName: "Asha",
    requestedByRole: "Admissions Staff",
    requestedAt: at,
    resolvedAt,
    resolvedByStreamId: null,
  }
}

function child(leadId: string, gender: WaitingChild["gender"], rank = 1): WaitingChild {
  return {
    leadId,
    admissionNumber: leadId,
    studentName: leadId,
    gender,
    priority: "Deposit",
    reachedOn: "2027-01-10",
    rank,
    currentStudent: false,
    oldLabel: null,
    lost: false,
  }
}

describe("labels", () => {

  test("no label (empty) counts as a label: one per overlap, A skipped next to it, none suggested for a class's first stream (owner 2026-11-26)", () => {
    const std1 = [stream("", "Mixed")]
    expect(clashingStream(std1, " ", "Boys")?.label).toBe("")
    expect(clashingStream([stream("", "Girls")], "", "Boys")).toBeNull()
    expect(nextLabel(std1, "Mixed")).toBe("B")
    expect(suggestedLabel(std1, "Mixed")).toBe("B")
    expect(suggestedLabel([], "Mixed")).toBe("")
    expect(suggestedLabel([stream("", "Girls")], "Boys")).toBe("")
    expect(suggestedLabel([stream("A", "Girls")], "Mixed")).toBe("B")
  })
})

describe("seatNeeds", () => {

  test("a split class gives a notice only for the need it takes and has no seat for", () => {
    const form1 = cls("FORM 1", [stream("A", "Girls", 20, 5), stream("B", "Boys", 20, 20)], { freeForBoy: false, freeForAny: false })
    const needs = seatNeeds([form1], [])
    expect(needs.map((n) => n.need)).toEqual(["Boys"])
    expect(needs[0].fullStream?.label).toBe("B")
  })

  test("children with no Boy or girl answer get a notice for any child when no Mixed stream is there, though Boys and Girls seats are free", () => {
    // As the database reports it: seats free for boys, for girls and so for "any" child.
    const split = { ...cls("FORM 1", [stream("A", "Girls", 20, 5), stream("B", "Boys", 20, 5)]), waiting: [child("y", null, 2), child("x", null, 1)] }
    const needs = seatNeeds([split], [])
    expect(needs).toHaveLength(1)
    // Other staff ask for the first of them by rank, not for the class.
    expect(needs[0]).toMatchObject({ className: "FORM 1", need: null, waiting: 2, fullStream: null, askFor: "x" })

    const withMixed = { ...cls("FORM 2", [stream("A", "Mixed", 20, 20), stream("B", "Boys", 20, 5)], { freeForGirl: false }), waiting: [child("z", null)] }
    expect(seatNeeds([withMixed], []).find((n) => n.need === null)).toMatchObject({ askFor: "z", fullStream: { label: "A" } })

    // None without an answer waits and no request is open: no notice.
    expect(seatNeeds([{ ...split, waiting: [child("b", "Boy")] }], [])).toEqual([])
    expect(seatNeeds([{ ...split, waiting: [] }], [request("FORM 1", null, "2027-01-10T06:00:00Z", "2027-01-10T07:00:00Z")])).toEqual([])
    // A request sent from such a child's page is enough, and needs no child to ask for.
    expect(seatNeeds([{ ...split, waiting: [] }], [request("FORM 1", null, "2027-01-11T06:40:00Z")])[0]).toMatchObject({ need: null, askFor: null })
  })

  test("no notice for any child while a Mixed seat is left after the queue, though one waits and a request is open", () => {
    // Two Mixed seats free: the child waiting (a busy row, so a retry is pending) takes one, and one is left.
    const form1 = { ...cls("FORM 1", [stream("A", "Mixed", 20, 18), stream("B", "Boys", 20, 20)]), waiting: [child("x", null)] }
    expect(seatNeeds([form1], [request("FORM 1", null, "2027-01-11T06:40:00Z")])).toEqual([])
  })

  test("a child the last Mixed seat is for gets no notice, nor does their own open request; another child's request does", () => {
    const streams = [stream("A", "Mixed", 20, 19), stream("B", "Girls", 20, 5), stream("C", "Boys", 20, 5)]
    const form1 = { ...cls("FORM 1", streams), waiting: [child("x", null)] }
    const own = { ...request("FORM 1", null, "2027-01-11T06:40:00Z"), leadId: "x" }
    expect(seatNeeds([form1], [])).toEqual([])
    expect(seatNeeds([form1], [own])).toEqual([])
    // A child who can't pay yet holds no Seat priority, so they aren't in the queue: the seat is not theirs.
    const needs = seatNeeds([form1], [own, { ...request("FORM 1", null, "2027-01-11T06:00:00Z"), leadId: "other" }])
    expect(needs).toHaveLength(1)
    expect(needs[0]).toMatchObject({ need: null, waiting: 0, askFor: null, request: { leadId: "other" } })
  })
})

describe("afterQueue", () => {

  test("a child with no Boy or girl answer takes a Mixed seat only", () => {
    const streams = [stream("A", "Boys", 10, 0), stream("B", "Girls", 10, 0), stream("C", "Mixed", 10, 9)]
    expect(afterQueue(streams, [child("x", null, 1), child("y", null, 2)])).toMatchObject({ unseated: [{ leadId: "y" }], mixedSeatLeft: false })
    expect(afterQueue(streams, [])).toMatchObject({ unseated: [], mixedSeatLeft: true })
    expect(afterQueue(streams.slice(0, 2), [])).toMatchObject({ unseated: [], mixedSeatLeft: false })
  })
})

// Changing who a stream takes (owner 2026-11-26): the Change sheet's preview
// follows reconcile_class_seats.
describe("previewTakes", () => {
  const seat = (leadId: string, gender: WaitingChild["gender"], rank: number, streamId: string) => ({ leadId, studentName: leadId, gender, rank, streamId })

  function form1(): TakesPlan {
    const a = stream("A", "Mixed", 4, 4)
    const b = stream("B", "Girls", 3, 1)
    return {
      streams: [a, b],
      placed: [seat("boy1", "Boy", 1, a.id), seat("girl1", "Girl", 2, a.id), seat("none1", null, 3, a.id), seat("girl2", "Girl", 4, a.id), seat("girlB", "Girl", 5, b.id)],
      waiting: [child("boyW", "Boy", 6), child("girlW", "Girl", 7)],
      change: { streamId: a.id, takes: "Boys", seats: 4 },
    }
  }

  test("keeps who still fits; the waiting go first, then those moving in rank order, each to the first stream with room", () => {
    const plan = form1()
    const preview = previewTakes(plan)
    expect(preview.staying).toBe(1)
    // B had 2 free seats: the waiting girl takes one, then girl1 (rank 2) the other; girl2 and the child with no answer wait.
    expect(preview.fromWaiting.map((m) => [m.child.leadId, m.to])).toEqual([
      ["boyW", plan.streams[0].id],
      ["girlW", plan.streams[1].id],
    ])
    expect(preview.leaving.map((m) => [m.child.leadId, m.to])).toEqual([
      ["girl1", plan.streams[1].id],
      ["none1", null],
      ["girl2", null],
    ])
    expect(preview.stranded).toBe(2)
    expect(movingGender(preview.leaving)).toBeNull()
  })

  test("the fewest seats so nobody moving waits counts the waiting first, and is null when no stream of that kind can take everyone", () => {
    const girlsOnly = form1()
    girlsOnly.placed = girlsOnly.placed.filter((c) => c.leadId !== "none1")
    // B: 1 placed, then the waiting girl, girl1 and girl2: 4 seats.
    expect(seatsSoNobodyWaits({ ...girlsOnly, extra: { kind: "raise", streamId: girlsOnly.streams[1].id, seats: 0 } })).toBe(4)
    // A new stream after B (2 free): only girl2 needs it.
    expect(seatsSoNobodyWaits({ ...girlsOnly, extra: { kind: "open", takes: "Girls", label: "C", seats: 0 } })).toBe(1)
    // The child with no answer fits only a Mixed stream.
    expect(seatsSoNobodyWaits({ ...form1(), extra: { kind: "open", takes: "Girls", label: "C", seats: 0 } })).toBeNull()
    expect(seatsSoNobodyWaits({ ...form1(), extra: { kind: "open", takes: "Mixed", label: "C", seats: 0 } })).toBe(2)
  })
})

// A desk that opens as a current student loses theirs goes to them, not
// to a new student who was already waiting (#581; Greptile on PR #584).
describe("current students take their seats first", () => {
  test("previewTakes seats a current student who must move before a new student already waiting", () => {
    const a = stream("A", "Mixed", 1, 1)
    const b = stream("B", "Boys", 1, 0)
    const current = { leadId: "current", studentName: "Current", gender: "Boy" as const, rank: 1, currentStudent: true, streamId: a.id }
    const applicant = { leadId: "applicant", studentName: "Applicant", gender: "Boy" as const, rank: 2, currentStudent: false }
    const preview = previewTakes({ streams: [a, b], placed: [current], waiting: [applicant], change: { streamId: a.id, takes: "Girls", seats: 1 } })
    expect(preview.leaving).toEqual([{ child: current, to: b.id }])
    expect(preview.fromWaiting).toEqual([])
    expect(preview.stranded).toBe(0)
    // Two new students keep the old order: the one already waiting first.
    const moved = { ...current, currentStudent: false }
    const before = previewTakes({ streams: [a, b], placed: [moved], waiting: [applicant], change: { streamId: a.id, takes: "Girls", seats: 1 } })
    expect(before.fromWaiting).toEqual([{ child: applicant, to: b.id }])
    expect(before.stranded).toBe(1)
  })
})
