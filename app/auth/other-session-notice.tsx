import { signOutAndReturn } from "@/app/actions/session"
import { Button } from "@/components/kit"

export const AGENT_SESSION = "This browser is signed in to the Discount code pages. Sign out first, then sign in here."

// Shown instead of a form while this browser is signed in as the other kind
// of account. Signing out returns to `back`, so an invite link still works.
export function OtherSessionNotice({
  message,
  back,
  signOutLabel = "Sign out",
}: {
  message: string
  back: string
  signOutLabel?: string
}) {
  return (
    <form action={signOutAndReturn} className="w-full flex flex-col items-center gap-3">
      <input type="hidden" name="back" value={back} />
      <p role="alert" className="text-center text-[13px] font-exo text-red-600">
        {message}
      </p>
      {/* The notice's one next step, so the kit's Go: no button is filled indigo. */}
      <Button type="submit" size="wide">
        {signOutLabel}
      </Button>
    </form>
  )
}
