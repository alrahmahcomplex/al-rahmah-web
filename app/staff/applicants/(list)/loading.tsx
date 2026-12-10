import { SkeletonList } from "@/components/kit"

// Applicants while it opens: the list page's outline (board-skeleton.tsx),
// with Import, Export and Register students on the title's line.
export default function Loading() {
  return <SkeletonList label="Loading applicants…" title={170} count actions={[102, 101, 171]} />
}
