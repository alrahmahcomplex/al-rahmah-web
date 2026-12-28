import { Bento, PageStack, SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

// Seats while it opens, in the page's own boxes (#510): the header with its
// More button, the year tabs, the Seats chart, then a card per class, two
// across on a wide screen.
export default function Loading() {
  return (
    <SkeletonPage label="Loading seats…">
      <SkeletonHeader title={160} more />
      <PageStack>
        <SkeletonBlock height={48} shape="pill" />
        <SkeletonBlock height={345} shape="card" />
        <Bento columns={2}>
          {Array.from({ length: 6 }, (_, index) => (
            <SkeletonBlock key={index} height={150} shape="card" />
          ))}
        </Bento>
      </PageStack>
    </SkeletonPage>
  )
}
