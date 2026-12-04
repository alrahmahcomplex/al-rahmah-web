"use client"

import Image from "next/image"
import Link from "next/link"
import { useActionState, useState } from "react"

import { AGENT_SESSION, OtherSessionNotice } from "@/app/auth/other-session-notice"
import { Icon } from "@/components/icons"
import { Illustration } from "@/components/illustrations"
import { buttonVariants } from "@/components/ui/button"
import { MINIMUM_PASSWORD_LENGTH } from "@/lib/password"
import { cn } from "@/lib/utils"

import { setInvitePassword, type AcceptInviteState } from "./actions"

const EXPIRED = "This invite link has expired or was already used. Ask an Admissions Manager to send a new one."

const ORANGE = cn(buttonVariants({ variant: "orange" }), "rounded-full font-exo italic shadow-md shadow-orange-500/20")

const MESSAGES: Record<NonNullable<AcceptInviteState>["error"], string> = {
  "password-too-short": `Use at least ${MINIMUM_PASSWORD_LENGTH} characters.`,
  "password-mismatch": "The two passwords don't match.",
  "invalid-link": EXPIRED,
  deactivated: "Your staff account was deactivated before you accepted the invite. Ask an Admissions Manager to reactivate it.",
  "not-staff": "This account is not on the staff list. Ask an Admissions Manager to invite you.",
  "password-not-saved": "Your password could not be saved. Try again in a moment.",
  "joined-unavailable": "Your password is set, but the staff side isn't answering right now. Sign in with it in a moment.",
  unavailable: "Something went wrong. Open the link from your email again in a moment.",
  "agent-session": AGENT_SESSION,
}

// Errors after which the link is spent, so the form goes away.
const FINAL = new Set<keyof typeof MESSAGES>(["invalid-link", "deactivated", "not-staff", "joined-unavailable"])

const INPUT =
  "w-full bg-white border border-blue-600/30 rounded-full h-11 pl-10 pr-10 outline-none focus:border-blue-600 transition-colors font-exo font-light italic placeholder:text-slate-400 text-slate-800 text-[12px]"

export function ConfirmForm({ tokenHash, agentSession = false }: { tokenHash: string | null; agentSession?: boolean }) {
  const [state, formAction, pending] = useActionState(setInvitePassword, null)
  const [showPassword, setShowPassword] = useState(false)
  const message = state ? MESSAGES[state.error] : null
  const showForm = tokenHash !== null && !(state && FINAL.has(state.error))
  // A link with no token, or one already used or out of date (#509).
  const expired = !tokenHash || state?.error === "invalid-link"

  if (expired) return <ExpiredInvite />

  return (
    <main className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-blue-100/50 to-white w-full p-4 sm:p-8 relative">
      {/* 400px with 288px contents, as components/auth-card.tsx (owner, agent sign-up prototype v5). */}
      <div className="w-[400px] max-w-[90vw] shrink-0 bg-white px-8 py-[40px] rounded-[40px] sm:rounded-[50px] shadow-[0_30px_80px_-15px] shadow-blue-600/25 flex flex-col items-center">
        <div className="mb-5 shrink-0">
          <Image
            src="/Al-Rahmah_Official_Logo.svg"
            alt="Al-Rahmah Logo"
            width={140}
            height={140}
            className="object-contain w-[130px] h-auto"
            priority
          />
        </div>

        <div className="flex w-full max-w-[288px] flex-col items-center" data-auth-card-contents>
        <h1 className="text-blue-600 font-exo font-extrabold italic text-2xl mb-2">Set your password</h1>
        {showForm && (
          <p className="text-center text-[12px] font-exo text-slate-500 mb-5">
            You&apos;ll use it with your email address to sign in to the staff side.
          </p>
        )}

        {agentSession && tokenHash ? (
          <OtherSessionNotice
            message={AGENT_SESSION}
            back={`/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=invite`}
          />
        ) : showForm ? (
          <form action={formAction} className="w-full flex flex-col gap-3">
            <input type="hidden" name="token_hash" value={tokenHash ?? ""} />

            {(["password", "confirm"] as const).map((field) => (
              <div key={field} className="relative">
                <label htmlFor={field} className="sr-only">
                  {field === "password" ? "New password" : "Confirm new password"}
                </label>
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <Icon name="lock" size={16} />
                </div>
                <input
                  id={field}
                  name={field}
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder={field === "password" ? "New password" : "Confirm new password"}
                  className={INPUT}
                  required
                  minLength={MINIMUM_PASSWORD_LENGTH}
                />
                {field === "password" && (
                  <button
                    type="button"
                    onClick={() => setShowPassword((shown) => !shown)}
                    aria-label={showPassword ? "Hide passwords" : "Show passwords"}
                    aria-pressed={showPassword}
                    data-icon-host=""
                    className="absolute inset-y-0 right-0 pr-4 flex items-center focus:outline-none"
                  >
                    <Icon name={showPassword ? "eye-off" : "eye"} size={18} />
                  </button>
                )}
              </div>
            ))}

            {message && (
              <p role="alert" className="text-center text-[12px] font-exo text-red-600">
                {message}
              </p>
            )}

            <button
              disabled={pending}
              type="submit"
              className={cn(ORANGE, "h-11 w-full text-base transition-transform hover:-translate-y-0.5 active:scale-95 disabled:opacity-70 disabled:hover:translate-y-0")}
            >
              {pending ? "Saving..." : "Set password"}
            </button>
          </form>
        ) : (
          <div className="flex flex-col items-center gap-4">
            <p role="alert" className="text-center text-[13px] font-exo text-red-600">
              {message}
            </p>
            <Link href="/auth" className="text-[12px] font-exo text-blue-600 underline underline-offset-2">
              Go to sign-in
            </Link>
          </div>
        )}
        </div>
      </div>
    </main>
  )
}

/** The invite link is spent or out of date: the not-found picture in place of the logo, and Go to sign-in as the card's one action. */
function ExpiredInvite() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-blue-100/50 to-white w-full p-4 sm:p-8 relative">
      <div className="w-[400px] max-w-[90vw] shrink-0 bg-white px-8 py-[40px] rounded-[40px] sm:rounded-[50px] shadow-[0_30px_80px_-15px] shadow-blue-600/25 flex flex-col items-center">
        <Illustration name="notfound" size={150} className="mb-2" />
        <div className="flex w-full max-w-[288px] flex-col items-center text-center" data-auth-card-contents>
          <h1 className="text-blue-600 font-exo font-extrabold italic text-2xl mb-2 text-balance">This invite link has expired</h1>
          <p role="alert" className="text-[15px] text-slate-600">
            It may be old or already used. Ask an Admissions Manager to send a new one.
          </p>
          <Link href="/auth" className={cn(ORANGE, "mt-6 h-12 w-full text-lg")}>
            Go to sign-in
          </Link>
        </div>
      </div>
    </main>
  )
}
