import { PageStack, SkeletonBlock, SkeletonHeader, SkeletonPage, SkeletonSectionTitle, TileGrid } from "@/components/kit"

import "./reports.css"

// Reports while it opens, in the page's own boxes (#510): the title, the
// Dashboard heading, the six count cards with Applicants by enrollment class
// in the right-hand column, Seats by class across, then Sibling discount
// follow-up.
export default function Loading() {
  return (
    <SkeletonPage label="Loading reports…">
      <SkeletonHeader title={160} />
      <PageStack>
        <div>
          <SkeletonSectionTitle width={110} />
          <TileGrid side={<SkeletonBlock shape="card" className="rp-skel-side" />} wide={<SkeletonBlock height={600} shape="card" />}>
            {Array.from({ length: 6 }, (_, index) => (
              <SkeletonBlock key={index} height={281} shape="card" />
            ))}
          </TileGrid>
        </div>
        <SkeletonBlock shape="card" className="rp-skel-sib" />
      </PageStack>
    </SkeletonPage>
  )
}
