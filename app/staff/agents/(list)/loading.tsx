import { SkeletonList } from "@/components/kit"

// Marketing Agents while it opens, in the list's own boxes (#510, #669): the
// title and its count with Import, Send invites and Add agent; the search,
// the Status box and Filter; the table's card and the count under it.
export default function Loading() {
  return <SkeletonList label="Loading Marketing Agents…" title={260} count actions={[100, 140, 132]} status />
}
