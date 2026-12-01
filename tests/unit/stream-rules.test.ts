import { describe, expect, test } from "vitest"

import {
  afterQueue,
  firstFit,
  bringUpPlan,
  clashingStream,
  labelAt,
  movingGender,
  NEW_STREAM,
  nextLabel,
  placeholderSeats,
  previewTakes,
  seatNeeds,
  seatsSoNobodyWaits,
  suggestedLabel,
  tanzaniaTime,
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
  test("run A to Z, then AA, AB … AZ, BA", () => {
    expect([0, 1, 25, 26, 27, 51, 52].map(labelAt)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA"])
  })

  test("Boys and Girls may share a letter; Mixed shares with neither", () => {
    const form1 = [stream("A", "Girls"), stream("B", "Boys")]
    expect(nextLabel(form1, "Boys")).toBe("A")
    expect(nextLabel(form1, "Girls")).toBe("B")
    expect(nextLabel(form1, "Mixed")).toBe("C")
    expect(nextLabel([stream("A", "Mixed")], "Boys")).toBe("B")
  })

  test("a clash ignores case and spaces", () => {
    const form1 = [stream("Ruby", "Boys")]
    expect(clashingStream(form1, " ruby ", "Boys")?.label).toBe("Ruby")
    expect(clashingStream(form1, "ruby", "Girls")).toBeNull()
  })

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

describe("placeholderSeats", () => {
  test("takes the latest stream with places, and none when every stream has 0", () => {
    expect(placeholderSeats([stream("A", "Mixed", 30), stream("B", "Mixed", 25), stream("C", "Mixed", 0)])).toBe(25)
    expect(placeholderSeats([stream("A", "Mixed", 0)])).toBeNull()
    expect(placeholderSeats([])).toBeNull()
  })
})

describe("seatNeeds", () => {
  test("a Mixed-only class that is full gives one notice for any child", () => {
    const std6 = cls("STD 6", [stream("A", "Mixed", 30, 30), stream("B", "Mixed", 25, 25)], { freeForAny: false, freeForBoy: false, freeForGirl: false })
    const needs = seatNeeds([std6], [])
    expect(needs).toHaveLength(1)
    expect(needs[0]).toMatchObject({ className: "STD 6", need: null })
    expect(needs[0].fullStream?.label).toBe("B")
  })

  test("a split class gives a notice only for the need it takes and has no seat for", () => {
    const form1 = cls("FORM 1", [stream("A", "Girls", 20, 5), stream("B", "Boys", 20, 20)], { freeForBoy: false, freeForAny: false })
    const needs = seatNeeds([form1], [])
    expect(needs.map((n) => n.need)).toEqual(["Boys"])
    expect(needs[0].fullStream?.label).toBe("B")
  })

  test("no notice for a need no stream takes, nor for a class without streams", () => {
    const girlsOnly = cls("FORM 2", [stream("A", "Girls", 20, 20)], {
      freeForBoy: false,
      freeForGirl: false,
      freeForAny: false,
    })
    expect(seatNeeds([girlsOnly, cls("DAY CARE", [])], []).map((n) => n.need)).toEqual(["Girls"])
  })

  test("carries the newest open request for the same class and need", () => {
    const form1 = cls("FORM 1", [stream("B", "Boys", 20, 20)], {
      freeForBoy: false,
      freeForAny: false,
    })
    const requests = [
      request("FORM 1", "Boys", "2027-01-10T06:00:00Z"),
      request("FORM 1", "Boys", "2027-01-11T06:40:00Z"),
      request("FORM 1", "Boys", "2027-01-12T06:00:00Z", "2027-01-12T07:00:00Z"),
      request("FORM 1", "Girls", "2027-01-13T06:00:00Z"),
    ]
    expect(seatNeeds([form1], requests)[0].request?.requestedAt).toBe("2027-01-11T06:40:00Z")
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

  test("a Mixed stream with one free seat and two children with no Boy or girl answer waiting gives the notice, asking for the one left out", () => {
    const streams = [stream("A", "Mixed", 20, 19), stream("B", "Girls", 20, 5), stream("C", "Boys", 20, 5)]
    const form1 = { ...cls("FORM 1", streams), waiting: [child("x", null, 1), child("y", null, 2)] }
    const needs = seatNeeds([form1], [])
    expect(needs).toHaveLength(1)
    // The first takes the Mixed seat on their retry; only the second still needs a stream.
    expect(needs[0]).toMatchObject({ need: null, waiting: 1, fullStream: { label: "A" }, request: null, askFor: "y" })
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

  test("a stream with 0 seats takes no one", () => {
    expect(afterQueue([stream("A", "Mixed", 0, 0)], [child("x", "Girl")])).toMatchObject({ unseated: [{ leadId: "x" }], mixedSeatLeft: false })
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

describe("tanzaniaTime", () => {
  test("shows Tanzania's clock, three hours ahead of UTC", () => {
    expect(tanzaniaTime("2027-01-11T06:40:00Z")).toBe("09:40")
    expect(tanzaniaTime("2027-01-11T21:05:00Z")).toBe("00:05")
  })
})

describe("seatNeeds and requests from a child's page", () => {
  test("a full Mixed-only class shows a request sent for a child, whatever their need", () => {
    const std6 = cls("STD 6", [stream("A", "Mixed", 1, 1)], { freeForAny: false, freeForBoy: false, freeForGirl: false })
    const fromChild = { ...request("STD 6", "Girls", "2027-01-11T06:40:00Z"), studentName: "Rehema Saidi Bakari" }
    expect(seatNeeds([std6], [fromChild])[0].request?.studentName).toBe("Rehema Saidi Bakari")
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

  test("a new stream comes last in the order; raising a stream gives its new seats", () => {
    const plan = form1()
    const opened = previewTakes({ ...plan, extra: { kind: "open", takes: "Girls", label: "C", seats: 5 } })
    expect(opened.leaving.map((m) => m.to)).toEqual([plan.streams[1].id, null, NEW_STREAM])
    const raised = previewTakes({ ...plan, extra: { kind: "raise", streamId: plan.streams[1].id, seats: 9 } })
    expect(raised.leaving.map((m) => m.to)).toEqual([plan.streams[1].id, null, plan.streams[1].id])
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

  test("nobody moves when the stream widens to Mixed", () => {
    const plan = form1()
    const preview = previewTakes({ ...plan, change: { ...plan.change, takes: "Mixed" } })
    expect(preview.leaving).toEqual([])
    expect(preview.staying).toBe(4)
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

  test("no label never matches a stream with no label, and a label's stream that does not take the child is passed", () => {
    const first = stream("A", "Boys", 1, 0)
    const noLabel = stream("", "Mixed", 1, 0)
    const b = stream("B", "Girls", 1, 0)
    // No old label: the first stream that takes a boy, not the stream with no label.
    expect(firstFit([first, noLabel, b], { gender: "Boy", oldLabel: null }, () => 1)).toBe(first)
    expect(firstFit([first, noLabel, b], { gender: "Boy", oldLabel: "" }, () => 1)).toBe(first)
    // From B, a boy: B takes girls only.
    expect(firstFit([first, noLabel, b], { gender: "Boy", oldLabel: "B" }, () => 1)).toBe(first)
    expect(firstFit([first, noLabel, b], { gender: "Girl", oldLabel: "B" }, () => 1)).toBe(b)
    expect(firstFit([first, noLabel, b], { gender: "Girl", oldLabel: "B" }, (s) => (s === b ? 0 : 1))).toBe(noLabel)
  })

  test("previewTakes sends a child who must move to the stream with their old label", () => {
    const a = stream("A", "Mixed", 5, 1)
    const b = stream("B", "Girls", 5, 0)
    const c = stream("C", "Girls", 5, 0)
    const girl = { leadId: "g", studentName: "Girl", gender: "Girl" as const, rank: 1, oldLabel: "C", streamId: a.id }
    const preview = previewTakes({ streams: [a, b, c], placed: [girl], waiting: [], change: { streamId: a.id, takes: "Boys", seats: 5 } })
    expect(preview.leaving).toEqual([{ child: girl, to: c.id }])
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
