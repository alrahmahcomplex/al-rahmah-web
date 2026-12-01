import { SkeletonBlock } from "@/components/kit"

// Import current students while it opens: the heading, then the file and upload cards.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <span className="sr-only">Loading the import of current students…</span>
      <SkeletonBlock width={360} height={32} />
      <SkeletonBlock width="min(36rem, 100%)" height={16} />
      <SkeletonBlock height={180} shape="card" />
      <SkeletonBlock height={260} shape="card" />
    </div>
  )
}
