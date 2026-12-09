"use client"

// The error and not-found pages of the staff side; forbidden.tsx has the No access one.

import { Button, ButtonLink } from "@/components/kit/button"
import { Card } from "@/components/kit/card"
import { GoBackOrHome } from "@/components/kit/go-back-or-home"
import { PageHeader } from "@/components/kit/page-header"
import { EmptyState } from "@/components/kit/states"

/**
 * A staff page or record that is not there (#509): the Empty state with the
 * `notfound` picture in a card, and one Go button: Go back to the page they
 * came from in the app, or Go to Home when the link was opened directly.
 */
export function PageNotFound() {
  return (
    <Card>
      <EmptyState
        heading={1}
        illustration="notfound"
        title="This page does not exist"
        hint="The link may be wrong or out of date."
        action={<GoBackOrHome homeHref="/staff" within="/staff" size="small" />}
      />
    </Card>
  )
}

/** A staff page that failed to render. The error's own message is never shown. */
export function PageError({ title, text, digest, retry }: { title: string; text: string; digest?: string; retry: () => void }) {
  return (
    <>
      <PageHeader title={title} subtitle={text} />
      <div className="ns-state-act">
        <Button onClick={() => retry()}>Try again</Button>
        <ButtonLink variant="ghost" href="/staff">
          Back to the staff area
        </ButtonLink>
      </div>
      {digest && <p className="ns-state-ref">Reference: {digest}</p>}
    </>
  )
}
