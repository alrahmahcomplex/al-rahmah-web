import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

// Discount requests while it opens (#510): the header with its two-line
// subtitle, then the card of requests.
export default function Loading() {
  return (
    <SkeletonPage label="Loading discount requests…">
      <SkeletonHeader title={260} subtitle={["min(36rem, 100%)", "min(24rem, 70%)"]} />
      <SkeletonBlock height={200} shape="card" />
    </SkeletonPage>
  )
}
