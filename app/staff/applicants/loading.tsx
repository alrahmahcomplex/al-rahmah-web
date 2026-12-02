import { SkeletonBlock } from "@/components/kit"

// Applicants while it opens: the title, the row of tools (search, year,
// class, date, Filter), then the table's card.
const TOOLS = [260, 180, 150, 140, 44]

export default function Loading() {
  return (
    <div role="status" aria-busy="true" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <span className="sr-only">Loading applicants…</span>
      <SkeletonBlock width={220} height={32} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        {TOOLS.map((width, index) => (
          <SkeletonBlock key={index} width={width} height={44} shape="pill" />
        ))}
      </div>
      <SkeletonBlock height={520} shape="card" />
    </div>
  )
}
