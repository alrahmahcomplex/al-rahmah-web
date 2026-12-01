import { Tag } from "@/components/kit"

import { readLostSeat } from "./lead-reads"

// A child on Lost seats (#590, prototype Seat Map Build 2 v3), on the
// application page and the current student's page alike: their seat went to
// another family. A seat taken by the whole fee leaves its child waiting for a
// stream in the class; a current student who lost an unpaid (orange) seat
// waits for none until they pay.
export async function LostSeatTags({ leadId }: { leadId: string }) {
  const lost = await readLostSeat(leadId)
  if (!lost.ok || !lost.data) return null
  return (
    <>
      <Tag tone="wait">Lost seat</Tag>
      {lost.data.rule === "whole_fee" && <Tag tone="line">Waiting for a stream</Tag>}
    </>
  )
}
