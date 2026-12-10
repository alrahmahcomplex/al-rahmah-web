"use client"

import { useEffect } from "react"

import { BrandCard, PublicPage } from "@/components/brand/brand-card"
import { Button, QuietLink, TaskTitle } from "@/components/kit"

// A public page that failed to render. In the landing page's look, in both
// languages, with Try again and the reference the office can quote when they
// report it (the digest matches the server log; the message never shows, as
// it may carry details).
export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <PublicPage className="flex flex-col items-center px-4 py-4 sm:px-8 sm:py-6">
      <div className="flex w-full flex-1 flex-col items-center justify-center py-6">
        <BrandCard plain wide className="text-center">
          <TaskTitle size="big">
            <span lang="sw">Kuna hitilafu</span>
          </TaskTitle>
          <p className="mt-3 text-base text-gf-ink">
            <span lang="sw">Ukurasa huu haukufunguka.</span>{" "}
            <span className="text-gf-ink-soft">This page could not be shown.</span>
          </p>
          <Button size="wide" icon="reset" wrap onClick={() => retry()} className="mt-8">
            <span lang="sw">Jaribu tena</span>
            {" "}<span aria-hidden="true">·</span>&nbsp;
            <span>Try again</span>
          </Button>
          {error.digest && (
            <div className="mt-4">
              <p className="kit-small font-mono">Reference: {error.digest}</p>
            </div>
          )}
        </BrandCard>
      </div>
      <QuietLink href="/">
        <span lang="sw">Rudi mwanzo</span>&nbsp;· Home
      </QuietLink>
    </PublicPage>
  )
}
