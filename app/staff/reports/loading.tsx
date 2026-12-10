import { PageStack, SkeletonBlock, SkeletonHeader, SkeletonPage, TileGrid } from "@/components/kit"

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
          <SkeletonBlock width={110} height={20} className="kit-sec-title" />
          <TileGrid>
            {Array.from({ length: 6 }, (_, index) => (
              <SkeletonBlock key={index} height={281} shape="card" className="kit-cgrid-tile" />
            ))}
            <SkeletonBlock shape="card" className="kit-cgrid-side rp-skel-side" />
            <SkeletonBlock height={600} shape="card" className="kit-cgrid-wide" />
          </TileGrid>
        </div>
        <SkeletonBlock shape="card" className="rp-skel-sib" />
      </PageStack>
    </SkeletonPage>
  )
}
