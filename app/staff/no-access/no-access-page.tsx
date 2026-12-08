import type { ReactNode } from "react"

import { Card, PageHeader, type PageBack } from "@/components/kit"
import type { Permission } from "@/lib/permissions"
import { getAccessRequestReceivers, getMyAccessRequest, type AccessRequestPage } from "@/lib/services/access-requests"
import { createClient } from "@/utils/supabase/server"

import { RequestAccessPanel } from "./request-panel"
import { requestState } from "./request-state"

// A page someone can't see (#614 decision 7): its title alone, with no
// count, actions, search or filters, then the No access state and its
// request. `unavailable` is the page's own sentence for a failed read.
export function NoAccessPage({
  title,
  back,
  ...card
}: {
  title: string
  // Data only: this is a server component, so no onBack.
  back?: Pick<PageBack, "fallback" | "label" | "within">
} & NoAccessCardProps) {
  return (
    <>
      <PageHeader title={title} back={back} />
      <NoAccessCard {...card} />
    </>
  )
}

type NoAccessCardProps = {
  thing: string
  page: AccessRequestPage
  needs: Permission[]
  unavailable: ReactNode
  className?: string
  "aria-label"?: string
  // Passed on to the kit Card: no shadow and tighter padding (Home's chart slot).
  flat?: boolean
}

// The card alone, for a page that keeps the rest of itself (Home).
export async function NoAccessCard({ thing, page, needs, unavailable, ...card }: NoAccessCardProps) {
  const supabase = await createClient()
  const [mine, receivers] = await Promise.all([getMyAccessRequest(supabase), getAccessRequestReceivers(supabase, needs)])
  if (!mine.ok || !receivers.ok) return unavailable
  return (
    <Card {...card}>
      <RequestAccessPanel thing={thing} page={page} needs={needs} initial={requestState(mine.data, receivers.data)} />
    </Card>
  )
}
