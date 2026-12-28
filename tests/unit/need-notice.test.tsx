// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { requestStreamAction } from "@/app/staff/seats/stream-actions"
import { StreamsView } from "@/app/staff/seats/streams-view"
import type { StreamRequest, WaitingChild } from "@/lib/services/streams"

// The Seats notice for a class whose only stream is for the other gender
// (#606): what the Manager and other staff read, and what its button does.

vi.mock("@/app/staff/seats/stream-actions", () => ({
  bringUpAction: vi.fn(),
  changeStreamAction: vi.fn(),
  deleteStreamAction: vi.fn(),
  openStreamAction: vi.fn(),
  requestStreamAction: vi.fn(async () => ({ status: "done", message: "" })),
}))

beforeEach(() => vi.mocked(requestStreamAction).mockClear())
afterEach(cleanup)

const child = (leadId: string, gender: WaitingChild["gender"]): WaitingChild => ({
  leadId,
  admissionNumber: leadId,
  studentName: leadId,
  gender,
  priority: "Deposit",
  reachedOn: "2027-01-10",
  rank: 1,
  currentStudent: false,
  oldLabel: null,
  lost: false,
})

describe.each([
  { only: "Girls", need: "Boys", gender: "Boy", said: "boys", one: "1 boy waits for a seat.", two: "2 boys wait for a seat.", cant: "can’t pay his school fee until a stream takes him." },
  { only: "Boys", need: "Girls", gender: "Girl", said: "girls", one: "1 girl waits for a seat.", two: "2 girls wait for a seat.", cant: "can’t pay her school fee until a stream takes her." },
] as const)("a class with only a $only stream", ({ only, need, gender, said, one, two, cant }) => {
  // 07:00 UTC is 10:00 in Tanzania.
  const request: StreamRequest = {
    id: "r1",
    className: "FORM 1",
    need,
    leadId: "w1",
    studentName: "SAM ALI",
    requestedByName: "Asha",
    requestedByRole: "Accountant",
    requestedAt: "2027-01-10T07:00:00Z",
    resolvedAt: null,
    resolvedByStreamId: null,
  }

  function show(manages: boolean, waiting: number, requests: StreamRequest[]) {
    render(
      <StreamsView
        data={{
          year: 2027,
          classes: [
            {
              className: "FORM 1",
              streams: [{ id: "s1", label: "A", takes: only, seats: 10, position: 1, placed: 0, boys: 0, girls: 0, over: 0, broughtUpFrom: null }],
              freeForBoy: only === "Boys",
              freeForGirl: only === "Girls",
              freeForAny: true,
              waiting: Array.from({ length: waiting }, (_, i) => child(`w${i + 1}`, gender)),
            },
          ],
          requests,
        }}
        previous={null}
        who={{ manages, mayDecline: false, imports: false }}
        tabs={null}
      />,
    )
  }
  const notice = (title: string) => screen.getByText(title).closest<HTMLElement>(".kit-note")!
  const words = (title: string) => screen.getByText(title).parentElement!.textContent!.replace(/\s+/g, " ")

  const manager = `Open a new FORM 1 stream for ${said}.`
  const staff = `FORM 1 has no seat left for ${said}.`

  it("shows no notice while no child waits and no request is open", () => {
    show(true, 0, [])
    expect(document.querySelector(".kit-note")).toBeNull()
    cleanup()
    show(false, 0, [])
    expect(document.querySelector(".kit-note")).toBeNull()
  })

  it("gives the Manager the waiting count, the request, or both", () => {
    show(true, 1, [])
    expect(words(manager)).toBe(`${manager} ${one}`)
    cleanup()
    show(true, 2, [])
    expect(words(manager)).toBe(`${manager} ${two}`)
    cleanup()
    show(true, 0, [{ ...request, leadId: null, studentName: null }])
    expect(words(manager)).toBe(`${manager} Asha (Accountant) asked at 10:00.`)
    cleanup()
    show(true, 1, [request])
    expect(words(manager)).toBe(`${manager} ${one} Asha (Accountant) asked at 10:00: SAM ALI ${cant}`)
  })

  it("opens the Manager's sheet with that gender chosen", async () => {
    show(true, 1, [])
    fireEvent.click(within(notice(manager)).getByRole("button", { name: "Open a new FORM 1 stream" }))
    expect(await screen.findByRole("radio", { name: need })).toHaveProperty("checked", true)
  })

  it("lets other staff ask while a child waits, and says so once a request is open", async () => {
    show(false, 1, [])
    expect(words(staff)).toBe(`${staff} Only the Admissions Manager can open a new stream.`)
    fireEvent.click(within(notice(staff)).getByRole("button", { name: "Send a request to open a new stream" }))
    await waitFor(() => expect(requestStreamAction).toHaveBeenCalledWith({ year: 2027, className: "FORM 1", need }))
    cleanup()
    show(false, 1, [request])
    const sent = "Request sent at 10:00."
    expect(words(sent)).toBe(`${sent} The Admissions Manager has been asked to open a new FORM 1 stream for ${said}. You’ll see it here when it’s open.`)
    expect(screen.queryByText(staff)).toBeNull()
  })
})

// Seats redesign: what a class needs is in its own card, not on top of the page.
describe("a class card", () => {
  it("lists its waiting children in order and counts its streams with 0 seats", () => {
    const stream = { takes: "Mixed", position: 1, placed: 0, boys: 0, girls: 0, over: 0, broughtUpFrom: null } as const
    const full = { freeForBoy: false, freeForGirl: false, freeForAny: false }
    render(
      <StreamsView
        data={{
          year: 2027,
          classes: [
            { className: "STD 1", streams: [{ ...stream, id: "s1", label: "A", seats: 10 }], ...full, waiting: [] },
            {
              className: "STD 2",
              streams: [{ ...stream, id: "s2", label: "A", seats: 0 }],
              ...full,
              waiting: [{ ...child("SECOND", "Girl"), rank: 2 }, child("FIRST", "Boy")],
            },
          ],
          requests: [],
        }}
        previous={null}
        who={{ manages: true, mayDecline: true, imports: false }}
        tabs={null}
      />,
    )
    const card = (className: string) => within(document.getElementById(`seats-${className.toLowerCase().replace(" ", "-")}`)!)
    expect(card("STD 2").getByText("Waiting for a seat · 2")).toBeTruthy()
    expect(
      card("STD 2")
        .getAllByRole("link", { name: /^(FIRST|SECOND)$/ })
        .map((link) => link.textContent),
    ).toEqual(["FIRST", "SECOND"])
    expect(card("STD 2").getByText("1 stream has 0 seats.")).toBeTruthy()
    expect(card("STD 1").queryByText(/Waiting for a seat|has 0 seats/)).toBeNull()
  })
})

describe("Import current students", () => {
  const show = (imports: boolean) =>
    render(<StreamsView data={{ year: 2027, classes: [], requests: [] }} previous={null} who={{ manages: false, mayDecline: false, imports }} tabs={null} />)

  it("is under the More button, only for staff who may import", async () => {
    show(true)
    expect(screen.queryByRole("link", { name: "Import current students" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "More actions" }))
    expect((await screen.findByRole("link", { name: "Import current students" })).getAttribute("href")).toBe("/staff/seats/import")
    cleanup()
    show(false)
    expect(screen.queryByRole("button", { name: "More actions" })).toBeNull()
  })
})
