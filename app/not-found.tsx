import { Illustration } from "@/components/illustrations"
import { GoBackOrHome } from "@/components/kit/go-back-or-home"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

// Any address the app does not know. It keeps the landing page's look, says
// it in Swahili and English at once (it reads no cookie, so it can't know the
// visitor's language), and offers one way out and, quietly, staff sign-in:
// back to the page they came from on the site, or Home when the link was
// opened directly (#509).
export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center bg-gradient-to-br from-blue-50 via-blue-100/50 to-white px-4 py-4 sm:px-8 sm:py-6">
      <div className="flex w-full flex-1 flex-col items-center justify-center py-6">
        <section className="w-full max-w-[420px] rounded-[40px] bg-white px-6 py-10 text-center shadow-[0_30px_80px_-15px] shadow-blue-600/25 sm:rounded-[50px] sm:px-8">
          <Illustration name="notfound" size={150} />
          <h1 lang="sw" className="mt-3 font-exo text-[clamp(1.625rem,7vw,2rem)] leading-tight font-extrabold text-blue-600 italic">
            Ukurasa haupatikani
          </h1>
          <p className="mt-3 text-base text-slate-800">
            <span lang="sw">Anwani hii haipo.</span> <span className="text-slate-600">This page does not exist.</span>
          </p>
          <GoBackOrHome
            bare
            homeHref="/"
            backLabel={
              <>
                <span lang="sw">Rudi nyuma</span>
                <span aria-hidden="true">·</span>
                <span>Go back</span>
              </>
            }
            homeLabel={
              <>
                <span lang="sw">Rudi mwanzo</span>
                <span aria-hidden="true">·</span>
                <span>Home</span>
              </>
            }
            className={cn(
              buttonVariants({ variant: "orange" }),
              "mt-8 h-12 w-full rounded-full font-exo text-lg italic shadow-md shadow-orange-500/20",
            )}
          />
        </section>
      </div>
      {/* A plain link: on production /auth is on the portal (#497). */}
      <a
        href="/auth"
        className="inline-flex min-h-11 items-center px-3 text-sm text-slate-600 underline-offset-4 hover:text-blue-600 hover:underline"
      >
        Staff sign-in
      </a>
    </main>
  )
}
