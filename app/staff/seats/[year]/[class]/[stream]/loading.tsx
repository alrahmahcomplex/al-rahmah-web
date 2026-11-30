import { SkeletonBlock } from "@/components/kit"

// The stream page while it opens: the header and its chips, the seat tiles, then the classroom.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <span className="sr-only">Loading seats…</span>
      <SkeletonBlock width={320} height={32} />
      <div style={{ display: "flex", gap: 6 }}>
        <SkeletonBlock width={72} height={24} />
        <SkeletonBlock width={72} height={24} />
        <SkeletonBlock width={72} height={24} />
      </div>
      <SkeletonBlock height={110} shape="card" />
      <SkeletonBlock height={520} shape="card" />
    </div>
  )
}
