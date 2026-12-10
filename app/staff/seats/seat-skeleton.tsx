import { PageStack, SkeletonBlock, SkeletonHeader, SkeletonPage, SkeletonSeatTiles } from "@/components/kit"

import "./seats.css"

// The chips under the title: seats, places, over and the fee.
const CHIPS = [78, 69, 70, 74]

/**
 * A class's or a stream's page while it opens, in the page's own boxes
 * (#510): the header and its chips, the five seat tiles in the tiles' own
 * grid (two across on a phone), then the streams card or the classroom.
 */
export function SeatPageSkeleton({ title, action, room }: { title: number; action?: number; room?: boolean }) {
  return (
    <SkeletonPage label="Loading seats…">
      <SkeletonHeader chips={CHIPS} title={title} actions={action ? [action] : undefined} />
      <PageStack>
        <SkeletonSeatTiles />
        {room ? <SkeletonBlock shape="card" className="sm-skel-room" /> : <SkeletonBlock height={168} shape="card" />}
      </PageStack>
    </SkeletonPage>
  )
}
