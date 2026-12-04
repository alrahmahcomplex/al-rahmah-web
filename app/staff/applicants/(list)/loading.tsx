import { ListBoardSkeleton } from "../../interviews/board-skeleton"

// Applicants while it opens: the list page's outline (board-skeleton.tsx),
// with Import, Export and Register students on the title's line.
export default function Loading() {
  return <ListBoardSkeleton label="Loading applicants…" title={170} actions={[102, 101, 171]} />
}
