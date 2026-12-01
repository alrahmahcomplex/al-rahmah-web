import { beforeEach, describe, expect, test, vi } from "vitest"

// A stream holds at most 50 (#590). The database refuses more with
// `too_many_seats`; the Seats sheets say so in the words of the approved
// Class Over Places prototype v3.

const rpc = vi.fn()
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({ rpc }) }))

import { changeStreamAction, openStreamAction } from "@/app/staff/seats/stream-actions"
import { changeStream } from "@/lib/services/streams"

const WORDS = "A stream can hold up to 50 students. Type 50 or fewer."
const refusal = (field: string) => ({ data: null, error: { message: "too_many_seats", code: "P0001", details: JSON.stringify({ field }) } })

beforeEach(() => rpc.mockReset())

describe("more than 50 seats", () => {
  test("the service reads the database's refusal as too_many_seats", async () => {
    rpc.mockResolvedValue(refusal("seats"))
    const supabase = { rpc } as unknown as Parameters<typeof changeStream>[0]
    expect(await changeStream(supabase, { streamId: "s1", label: "A", seats: 51, takes: "Mixed" })).toEqual({ ok: false, error: "too_many_seats" })
  })

  test("opening a stream with more than 50 seats is refused in the prototype's words", async () => {
    rpc.mockResolvedValue(refusal("seats"))
    const outcome = await openStreamAction({ year: 2027, className: "FORM 1", label: "B", takes: "Mixed", seats: 55, requestId: "r1", name: "FORM 1 B" })
    expect(outcome).toEqual({ status: "refused", message: WORDS })
  })

  test.each(["seats", "open_seats", "raise_seats"])("changing a stream is refused in the prototype's words (%s)", async (field) => {
    rpc.mockResolvedValue(refusal(field))
    const outcome = await changeStreamAction({ streamId: "s1", label: "A", seats: 55, takes: "Mixed", name: "FORM 1 A" })
    expect(outcome).toEqual({ status: "refused", message: WORDS })
  })
})
