import { SkeletonBlock, SkeletonHeader, SkeletonPage } from "@/components/kit"

import "./interviews.css"

/**
 * The standard list page while it opens (Interviews, and Applicants built
 * from it): the title and its count, the page's actions, the row of tools
 * (search, Enrollment year, Class, the date and Filter), the table's card and
 * the count under it. The blocks sit in the board's own boxes (`iv-stack`,
 * `iv-toolbar`) and take the tools' sizes from interviews.css, so they follow
 * the board at every width (#510).
 */
export function ListBoardSkeleton({ label, title, actions }: { label: string; title: number; actions?: readonly number[] }) {
  return (
    <SkeletonPage label={label}>
      <SkeletonHeader title={title} count actions={actions} actionHeight={36} />
      <div className="iv-stack">
        <div className="iv-toolbar">
          <SkeletonBlock height={44} shape="pill" className="iv-search" />
          <SkeletonBlock height={44} shape="pill" className="iv-skel-year" />
          <SkeletonBlock height={44} shape="pill" className="iv-skel-class" />
          <SkeletonBlock height={44} shape="pill" className="iv-skel-date" />
          <SkeletonBlock width={44} height={44} shape="pill" />
        </div>
        <SkeletonBlock height={640} shape="card" />
        <div className="kit-lfoot">
          <SkeletonBlock width={240} height={20} />
        </div>
      </div>
    </SkeletonPage>
  )
}
