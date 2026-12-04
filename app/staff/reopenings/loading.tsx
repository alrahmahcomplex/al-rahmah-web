import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

// Reopening requests while it opens (#510): the header with its two-line
// subtitle, then the table's card.
export default function Loading() {
  return (
    <SkeletonPage label="Loading reopening requests…">
      <SkeletonHeader title={300} subtitle={["min(36rem, 100%)", "min(20rem, 60%)"]} />
      <SkeletonBlock height={281} shape="card" />
    </SkeletonPage>
  )
}
