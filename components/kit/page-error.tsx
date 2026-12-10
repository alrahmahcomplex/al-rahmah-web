"use client"

import { Button, ButtonLink } from "./button"
import { PageHeader } from "./page-header"
import "./kit.css"

/**
 * A page that failed to render: its title and a line on what to do, then Try
 * again and a ghost link back, 10px apart, and the server's reference in
 * monospace 12.5px quiet, 14px below, for staff to quote when they report it.
 * The error's own message is never shown. Used on one screen: the staff
 * side's error page (app/staff/error.tsx).
 */
export function PageError({
  title,
  text,
  digest,
  retry,
  backHref,
  backLabel,
  level = 1,
}: {
  title: string
  text: string
  digest?: string
  retry: () => void
  backHref: string
  backLabel: string
  /** 2 where the page already has its h1, as on the design site. */
  level?: 1 | 2
}) {
  return (
    <>
      <PageHeader level={level} title={title} subtitle={text} />
      <div className="kit-pgerr-act">
        <Button onClick={() => retry()}>Try again</Button>
        <ButtonLink variant="ghost" href={backHref}>
          {backLabel}
        </ButtonLink>
      </div>
      {digest && <ErrorReference digest={digest} />}
    </>
  )
}

/**
 * The server's reference for a page that failed, in monospace 12.5px quiet,
 * 14px below what comes before it, for the person to quote when they report
 * it. PageError's own, and the public error page's under its Try again.
 */
export function ErrorReference({ digest }: { digest: string }) {
  return <p className="kit-pgerr-ref">Reference: {digest}</p>
}
