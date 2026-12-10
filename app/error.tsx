"use client"

import { useEffect } from "react"

import { BrandCard, PublicCentre, PublicPage } from "@/components/brand/brand-card"
import { Button, ErrorReference, QuietLink, TaskTitle } from "@/components/kit"

// A public page that failed to render. In the landing page's look, in both
// languages, with Try again and the reference the office can quote when they
// report it (the digest matches the server log; the message never shows, as
// it may carry details).
export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <PublicPage layout="centre">
      <PublicCentre>
        <BrandCard plain wide big className="text-center">
          <TaskTitle
            size="big"
            intro={
              <>
                <span lang="sw">Ukurasa huu haukufunguka.</span> This page could not be shown.
              </>
            }
          >
            <span lang="sw">Kuna hitilafu</span>
          </TaskTitle>
          <Button size="wide" icon="reset" wrap onClick={() => retry()}>
            <span lang="sw">Jaribu tena</span>
            {" "}<span aria-hidden="true">·</span>&nbsp;
            <span>Try again</span>
          </Button>
          {error.digest && <ErrorReference digest={error.digest} />}
        </BrandCard>
      </PublicCentre>
      <QuietLink href="/">
        <span lang="sw">Rudi mwanzo</span>&nbsp;· Home
      </QuietLink>
    </PublicPage>
  )
}
