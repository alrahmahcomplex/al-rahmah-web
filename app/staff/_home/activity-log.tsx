import { Card, Note, SkeletonBlock } from "@/components/kit"
import type { Permission } from "@/lib/permissions"
import { createClient } from "@/utils/supabase/server"

import { activityScreenPage } from "./activity-data"
import { ActivityList } from "./activity-list"
import "./activity.css"

/**
 * Home's Activity log card (prototype HVYEGfBB17CBXUgsa3Byps v2): today's
 * first page, read as this staff member. The card stays on an empty day, with
 * the day picker to look at another; a failed read says so in Home's usual
 * words.
 */
export async function ActivityLog({ permissions, today }: { permissions: readonly Permission[]; today: string }) {
  const supabase = await createClient()
  const first = await activityScreenPage(supabase, { day: today, page: 1, permissions, today })
  if (!first.ok) {
    if (first.error === "forbidden") return null
    return <Note tone="bad">The Activity log could not be loaded. Try again in a moment.</Note>
  }
  return <ActivityList first={first.data} today={today} />
}

/** The card's shape while the first page loads. */
export function ActivitySkeleton() {
  return (
    <Card title="Activity log" className="hm-al" aria-busy="true">
      <div className="al-skel">
        {Array.from({ length: 4 }, (_, i) => (
          <SkeletonBlock key={i} height={44} />
        ))}
      </div>
    </Card>
  )
}
