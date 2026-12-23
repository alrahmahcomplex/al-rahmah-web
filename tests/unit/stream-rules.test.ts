import { describe, expect, test } from "vitest"

import {
  afterQueue,
  bringUpPlan,
  movingGender,
  previewTakes,
  seatNeeds,
  seatsSoNobodyWaits,
  type TakesPlan,
} from "@/app/staff/seats/stream-rules"
import { needCaption } from "@/app/staff/_home/seats-named"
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

describe("afterQueue", () => {
  test("seats each child waiting in rank order, in the first stream by position that takes them", () => {
    const mixed = stream("A", "Mixed", 10, 8)
    const boys = stream("B", "Boys", 10, 9)
    const girls = stream("C", "Girls", 10, 10)
    // Out of order on purpose, streams and children both.
    const waiting = [child("no-answer", null, 4), child("boy-2", "Boy", 2), child("girl", "Girl", 3), child("boy-1", "Boy", 1), child("boy-3", "Boy", 5)]
    const after = afterQueue([girls, boys, mixed], waiting)
    // The first two boys take the Mixed seats, which come first; the girl finds Mixed and Girls full; the third boy takes the Boys seat.
    expect(after.unseated.map((w) => w.leadId)).toEqual(["girl", "no-answer"])
    expect(after.mixedSeatLeft).toBe(false)
    expect([girls, boys, mixed].map(after.freeAfter)).toEqual([0, 0, 0])
  })

  test("a child with no Boy or girl answer takes a Mixed seat only", () => {
    const streams = [stream("A", "Boys", 10, 0), stream("B", "Girls", 10, 0), stream("C", "Mixed", 10, 9)]
    expect(afterQueue(streams, [child("x", null, 1), child("y", null, 2)])).toMatchObject({ unseated: [{ leadId: "y" }], mixedSeatLeft: false })
    expect(afterQueue(streams, [])).toMatchObject({ unseated: [], mixedSeatLeft: true })
    expect(afterQueue(streams.slice(0, 2), [])).toMatchObject({ unseated: [], mixedSeatLeft: false })
  })
})

describe("bringUpPlan", () => {
  test("moves each stream up one class, renames a clash, skips FORM 4 and streams already brought up", () => {
    const std7a = stream("A", "Mixed", 30)
    const std7b = stream("B", "Mixed", 30)
    const form4 = stream("A", "Mixed", 30)
    const form2 = stream("A", "Boys", 30)
    const previous = [cls("STD 7", [std7a, std7b]), cls("FORM 4", [form4]), cls("FORM 2", [form2])]
    const current = [cls("FORM 1", [stream("A", "Mixed", 40)]), cls("FORM 3", [stream("A", "Boys", 0, 0, { broughtUpFrom: form2.id })])]
    const rows = bringUpPlan(previous, current)
    expect(rows.map((r) => [r.source.id, r.toClass, r.label, r.renamed])).toEqual([
      [std7a.id, "FORM 1", "B", true],
      [std7b.id, "FORM 1", "C", true],
    ])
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

// A current student tries the stream with their old stream's label first
// (#581), as reconcile_class_seats does. tests/integration/current-students.test.ts
// holds the database's side of the same cases.
describe("the old label comes first", () => {
  const from = (leadId: string, oldLabel: string | null, rank: number, gender: WaitingChild["gender"] = null) => ({ ...child(leadId, gender, rank), oldLabel })

  test("afterQueue seats a child in the stream with their old label, not the first with a seat", () => {
    const noLabel = stream("", "Mixed", 3, 0)
    const b = stream("B", "Mixed", 2, 0)
    const after = afterQueue([noLabel, b], [from("same", "B", 1), from("lower", "b", 2), from("full", "B", 3), from("none", null, 4), from("unknown", "Z", 5)])
    expect(after.unseated).toEqual([])
    // Two took B; the third found it full and took the first stream, with the two that had no match.
    expect(after.freeAfter(b)).toBe(0)
    expect(after.freeAfter(noLabel)).toBe(0)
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

// A class whose only streams are for the other gender (#606): it needs a
// stream once a child waits for one or staff ask for one, and says nothing
// before that. Home's Seats caption reads the same needs.
describe.each([
  { only: "Girls", need: "Boys", gender: "Boy", other: "Girl", said: "boys" },
  { only: "Boys", need: "Girls", gender: "Girl", other: "Boy", said: "girls" },
] as const)("a class with only a $only stream", ({ only, need, gender, other, said }) => {
  const request = (extra: Partial<StreamRequest> = {}): StreamRequest => ({
    id: "r1",
    className: "FORM 1",
    need,
    leadId: null,
    studentName: null,
    requestedByName: "Asha",
    requestedByRole: null,
    requestedAt: "2027-01-10T07:00:00Z",
    resolvedAt: null,
    resolvedByStreamId: null,
    ...extra,
  })
  // The stream has free seats for its own gender, and none for the other.
  const form1 = (waiting: WaitingChild[] = [], freeForOwn = true): ClassStreams => ({
    ...cls("FORM 1", [stream("A", only)], only === "Girls" ? { freeForBoy: false, freeForGirl: freeForOwn } : { freeForBoy: freeForOwn, freeForGirl: false }),
    waiting,
  })
  const caption = (classes: ClassStreams[], requests: StreamRequest[]) => needCaption({ year: 2027, classes, requests })

  test("needs nothing while no child waits and no request is open", () => {
    // A closed request, another class's and one for the stream's own gender ask for nothing here.
    const requests = [request({ resolvedAt: "2027-01-11T07:00:00Z" }), request({ className: "FORM 2" }), request({ need: only })]
    expect(seatNeeds([form1()], [])).toEqual([])
    expect(seatNeeds([form1([child("own", other)])], requests)).toEqual([])
    expect(caption([form1()], requests)).toBeNull()
  })

  test.each([
    { state: "waiting only", waiting: [child("w1", gender), child("w2", gender, 2), child("own", other, 3)], requests: [], count: 2, asked: null },
    { state: "a request only", waiting: [], requests: [request()], count: 0, asked: "r1" },
    { state: "both", waiting: [child("w1", gender)], requests: [request({ id: "older", leadId: "w1", requestedAt: "2027-01-09T07:00:00Z" }), request()], count: 1, asked: "r1" },
  ])("needs a stream with $state", ({ waiting, requests, count, asked }) => {
    const classes = [form1(waiting)]
    const needs = seatNeeds(classes, requests)
    expect(needs).toHaveLength(1)
    expect(needs[0]).toMatchObject({ className: "FORM 1", need, fullStream: null, waiting: count, askFor: null })
    expect(needs[0].request?.id ?? null).toBe(asked)
    expect(caption(classes, requests)).toBe(`FORM 1 needs a new stream for ${said}`)
  })

  test("its own full stream is still named, beside the other gender's need", () => {
    const full = form1([child("w1", gender)], false)
    expect(seatNeeds([full], []).map((n) => [n.need, n.fullStream?.id ?? null])).toEqual(
      only === "Girls" ? [["Boys", null], ["Girls", full.streams[0].id]] : [["Boys", full.streams[0].id], ["Girls", null]],
    )
  })
})
