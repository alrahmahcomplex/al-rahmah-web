import { signOutAndReturn } from "@/app/actions/session"
import { Button, QuietLink, StatusLine } from "@/components/kit"
import type { Language } from "@/lib/language"

import { ACCOUNT_COPY, type AccountMessage } from "./account-copy"

// A refusal or problem on a Discount code account page, with the next step
// it points to. Its reason code stays unprinted (#497).
export function AccountMessageView({ language, message }: { language: Language; message: AccountMessage }) {
  const copy = ACCOUNT_COPY[language]
  return (
    <div className="flex flex-col items-center gap-1">
      <StatusLine centred>{message.text}</StatusLine>
      {message.forgot && <QuietLink href="/auth/forgot-password">{copy.forgot}</QuietLink>}
      {message.signIn && <QuietLink href="/auth">{copy.goToSignIn}</QuietLink>}
    </div>
  )
}

// The message with a sign-out button, for a session that can't stay: staff
// signed in here, or a switched-off agent. Signing out returns to `back`.
export function SignOutNotice({ language, message, back }: { language: Language; message: AccountMessage; back: string }) {
  return (
    <form action={signOutAndReturn} className="flex flex-col items-stretch gap-4">
      <input type="hidden" name="back" value={back} />
      <AccountMessageView language={language} message={message} />
      {/* The notice's one next step, so the kit's Go: no button is filled indigo. */}
      <Button type="submit" size="wide">
        {ACCOUNT_COPY[language].signOut}
      </Button>
    </form>
  )
}
