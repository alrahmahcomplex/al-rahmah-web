import { BrandCard, PublicCentre, PublicPage } from "@/components/brand/brand-card"
import { Illustration } from "@/components/illustrations"
import { QuietLink, TaskTitle } from "@/components/kit"
import { GoBackOrHome } from "@/components/kit/go-back-or-home"

// Any address the app does not know. It keeps the landing page's look, says
// it in Swahili and English at once (it reads no cookie, so it can't know the
// visitor's language), and offers one way out and, quietly, staff sign-in:
// back to the page they came from on the site, or Home when the link was
// opened directly (#509).
export default function NotFound() {
  return (
    <PublicPage layout="centre">
      <PublicCentre>
        <BrandCard plain wide big className="text-center">
          <Illustration name="notfound" size={150} />
          <TaskTitle
            size="big"
            intro={
              <>
                <span lang="sw">Anwani hii haipo.</span> This page does not exist.
              </>
            }
          >
            <span lang="sw">Ukurasa haupatikani</span>
          </TaskTitle>
          <GoBackOrHome
            homeHref="/"
            size="wide"
            wrap
            backLabel={
              <>
                <span lang="sw">Rudi nyuma</span>
                {" "}<span aria-hidden="true">·</span>&nbsp;
                <span>Go back</span>
              </>
            }
            homeLabel={
              <>
                <span lang="sw">Rudi mwanzo</span>
                {" "}<span aria-hidden="true">·</span>&nbsp;
                <span>Home</span>
              </>
            }
          />
        </BrandCard>
      </PublicCentre>
      {/* A plain link: on production /auth is on the portal (#497). */}
      <QuietLink href="/auth" plain>
        Staff sign-in
      </QuietLink>
    </PublicPage>
  )
}
