import { Tag } from "@/components/kit"

import { readLostSeat } from "./lead-reads"

// A child on Lost seats (#590, prototype Seat Map Build 2 v3), on the
// application page and the current student's page alike: their seat went to
// another family and they wait for a stream, until they are placed again or
// their application closes.
export async function LostSeatTags({ leadId }: { leadId: string }) {
  const lost = await readLostSeat(leadId)
  if (!lost.ok || !lost.data) return null
  return (
    <>
      <Tag tone="wait">Lost seat</Tag>
      <Tag tone="line">Waiting for a stream</Tag>
    </>
  )
}
