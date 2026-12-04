import { SeatPageSkeleton } from "../../../seat-skeleton"

// A stream's seats while it opens: the header with Share, the seat tiles, then the classroom.
export default function Loading() {
  return <SeatPageSkeleton title={320} action={310} room />
}
