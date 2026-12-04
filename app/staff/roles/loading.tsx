import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "./roles.css"

// Staff and roles while it opens, in the page's own boxes (#510): the title,
// then the role rail beside the chosen role, both the stage's height.
export default function Loading() {
  return (
    <SkeletonPage label="Loading staff and roles…" className="ro-skel-page" fill>
      <SkeletonHeader title={240} />
      <div className="ro-grid">
        <SkeletonBlock shape="card" className="ro-skel-rail" />
        <SkeletonBlock shape="card" />
      </div>
    </SkeletonPage>
  )
}
