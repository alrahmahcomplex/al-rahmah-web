import { PageStack, SkeletonBlock, SkeletonHeader, SkeletonPage, SkeletonReadWithEdit } from "@/components/kit"

// One year's fee schedule while it opens, in the page's own boxes (#510): the
// header with its trail and Delete, the amounts' Edit bar over their cards
// (the kit's ReadWithEdit), then the academic year.
export default function Loading() {
  return (
    <SkeletonPage label="Loading the fee schedule…">
      <SkeletonHeader trail={64} title={280} actions={[98]} actionHeight={36} />
      <PageStack>
        <SkeletonReadWithEdit edit={121}>
          <PageStack>
            <SkeletonBlock height={373} shape="card" />
            <SkeletonBlock height={252} shape="card" />
            <SkeletonBlock height={159} shape="card" />
          </PageStack>
        </SkeletonReadWithEdit>
        <SkeletonBlock height={155} shape="card" />
      </PageStack>
    </SkeletonPage>
  )
}
