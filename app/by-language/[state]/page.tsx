import type { Metadata } from "next"

import { BrandCard, PublicPage } from "@/components/brand/brand-card"
import { LanguageSwitch } from "@/components/brand/language-switch"
import { ButtonLink, CallOffice, QuietLink, TaskTitle } from "@/components/kit"
import type { Language } from "@/lib/language"
import { isLanguageState, LANGUAGE_STATES, languageOfState, type LanguageState } from "@/lib/language-state"
import { OFFICE_PHONE } from "@/lib/office"

// The basic landing page a parent opens from a WhatsApp link, at `/`. It reads no
// Supabase and stays out of the proxy matcher, so it loads with Supabase down.
// It reads nothing from the request either: it is built once per language
// state and served from Vercel's cache, and a rewrite picks the copy from the
// `lang` cookie (lib/language-state.ts).
// The full School Landing Page (programmes, photos, fees) is a later Feature.

const COPY: Record<
  Language,
  { welcome: string; pitch: readonly string[]; apply: string; question: string; description: string }
> = {
  sw: {
    welcome: "Karibu",
    pitch: [
      "Tunamlea mtoto wako kwa maadili ya Kiislamu pamoja na ubora wa taaluma, kuanzia Day Care hadi Kidato cha Nne, katika kampasi moja.",
      "Wanafunzi wetu hujifunza AI na roboti katika ICT Club na hupata mafunzo ya uongozi. Shule imethibitishwa na ISO 9001:2015 tangu 2023.",
    ],
    apply: "Omba sasa",
    question: "Una swali? Piga simu ofisi ya udahili",
    description: "Al-Rahmah Schools: maadili ya Kiislamu na ubora wa taaluma, kuanzia Day Care hadi Kidato cha Nne.",
  },
  en: {
    welcome: "Welcome to",
    pitch: [
      "We raise your child with Islamic values and strong academic results, from Day Care to Form 4, on one campus.",
      "Our students learn AI and robotics in the ICT Club and train as leaders. The school has held ISO 9001:2015 certification since 2023.",
    ],
    apply: "Apply now",
    question: "Questions? Call the admissions office",
    description: "Al-Rahmah Schools: Islamic values and strong academic results, from Day Care to Form 4.",
  },
}

type Props = { params: Promise<{ state: string }> }

export const dynamicParams = false

export function generateStaticParams(): { state: LanguageState }[] {
  return LANGUAGE_STATES.map((state) => ({ state }))
}

async function languageOf(params: Props["params"]): Promise<Language> {
  const { state } = await params
  return isLanguageState(state) ? languageOfState(state) : languageOfState("sw")
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const language = await languageOf(params)
  return { title: "Al-Rahmah Complex", description: COPY[language].description }
}

export default async function HomePage({ params }: Props) {
  const language = await languageOf(params)
  const copy = COPY[language]

  return (
    <PublicPage lang={language} className="flex flex-col items-center px-4 py-4 sm:px-8 sm:py-6">
      <LanguageSwitch language={language} returnTo="/" className="self-end" />

      <div className="flex w-full flex-1 flex-col items-center justify-center py-6">
        <BrandCard wide className="text-center">
          <div className="flex flex-col items-center">
            {/* The band above is the card's; the page's heading is the welcome. */}
            <TaskTitle size="big" className="mt-2">
              {copy.welcome} <span className="whitespace-nowrap">Al-Rahmah Schools</span>
            </TaskTitle>

            {copy.pitch.map((sentence) => (
              <p key={sentence} className="mt-3 text-base leading-relaxed text-slate-800">
                {sentence}
              </p>
            ))}

            <ButtonLink href="/apply" size="wide" chevron className="mt-8">
              {copy.apply}
            </ButtonLink>

            <CallOffice label={copy.question} phone={OFFICE_PHONE} className="mt-8" />
          </div>
        </BrandCard>
      </div>

      {/* A plain link: on production /auth is on the portal (#497), and a
          Next.js prefetch of another host's page fails on the redirect. */}
      <QuietLink href="/auth" plain>
        Staff sign-in
      </QuietLink>
    </PublicPage>
  )
}
