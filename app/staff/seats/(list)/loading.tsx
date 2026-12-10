import { ActionLine, Bento, PageStack, SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "../seats.css"

// Seats while it opens, in the page's own boxes (#510): the header with
// Import current students, the year tabs, the line of totals, then a card per
// class, two across on a wide screen.
export default function Loading() {
  return (
    <SkeletonPage label="Loading seats…">
      <SkeletonHeader title={160} subtitle={["min(40rem, 100%)", "min(22rem, 60%)"]} actions={[225]} />
      <PageStack>
        <SkeletonBlock height={48} shape="pill" />
        <ActionLine>
          <SkeletonBlock width="min(29rem, 100%)" height={22} />
        </ActionLine>
        <Bento columns={2}>
          {Array.from({ length: 6 }, (_, index) => (
            <SkeletonBlock key={index} height={150} shape="card" />
          ))}
        </Bento>
      </PageStack>
    </SkeletonPage>
  )
}
