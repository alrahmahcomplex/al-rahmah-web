import { PageStack, SkeletonBlock, SkeletonHeader, SkeletonPage, SkeletonTool, ToolsRow } from "@/components/kit"

// An agent's record while it opens (#670), in its own boxes: the round Back,
// the name with its count, Details, Edit agent and More; the key facts strip;
// the search, the Enrollment year box and Filter; the table's card.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the Marketing Agent…">
      <SkeletonHeader back title={260} count actions={[96, 112, 76]} actionHeight={36} />
      <PageStack>
        <SkeletonBlock height={84} shape="card" />
        <PageStack>
          <ToolsRow>
            <SkeletonTool box="search" />
            <SkeletonTool box="status" />
            <SkeletonTool box="filter" />
          </ToolsRow>
          <SkeletonBlock height={420} shape="card" />
        </PageStack>
      </PageStack>
    </SkeletonPage>
  )
}
