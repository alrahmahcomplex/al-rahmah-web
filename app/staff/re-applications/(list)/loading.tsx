import { SkeletonList } from "@/components/kit"

// Re-applications while it opens (#510): the header, the search box and the
// Unreviewed and Reviewed pills, the table's card, then the count under it.
export default function Loading() {
  return (
    <SkeletonList
      label="Loading re-applications…"
      title={250}
      subtitle="min(26rem, 90%)"
      tabs={[109, 95]}
      table={260}
      foot={{ width: 180, height: 18 }}
    />
  )
}
