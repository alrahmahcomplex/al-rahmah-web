import type { SupabaseClient } from "@supabase/supabase-js"

import type { Permission } from "@/lib/permissions"
import { getHomeActivity } from "@/lib/services/home-activity"
import type { Result } from "@/lib/services/result"

import { activityView, type ActivityView } from "./activity"

export type ActivityScreenPage = { day: string; rows: ActivityView[]; total: number; page: number; pageCount: number }

/** Whether Home shows the log: every kind needs leads.view. */
export function mayReadActivity(permissions: readonly Permission[]): boolean {
  return permissions.includes("leads.view")
}

/** One page of the log for `day`, each row as this staff member sees it. */
export async function activityScreenPage(
  supabase: SupabaseClient,
  { day, page, permissions, today }: { day: string; page: number; permissions: readonly Permission[]; today: string },
): Promise<Result<ActivityScreenPage, "forbidden" | "invalid_day" | "unavailable">> {
  const read = await getHomeActivity(supabase, day, page)
  if (!read.ok) return read
  const context = { today, day, permissions }
  return { ok: true, data: { ...read.data, day, rows: read.data.rows.map((row) => activityView(row, context)) } }
}
