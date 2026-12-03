"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { Button, ListRow, Note, Sheet, toast } from "@/components/kit"

import { resetDemoNow } from "../demo-reset-actions"

// The staff menu's Reset demo (prototype PpFUDfvznis7PQTW68iaGS, approved
// 2026-12-03). The menu shows the row only on the demo deployment, to staff
// whose role holds lifecycle.intervene.
export const RESET_DEMO_WORDS = {
  item: "Reset demo",
  itemCap: "Back to the starting point",
  question: "Reset the demo?",
  hint: "Everything done since the starting point goes, for everyone. Everyone stays signed in.",
  go: "Reset demo",
  going: "Resetting…",
  cancel: "Cancel",
  close: "Close",
  done: "Demo reset to the starting point.",
  fail: "Couldn't reset the demo. Try again.",
} as const

const W = RESET_DEMO_WORDS

/** The menu's row: closes the menu and asks. */
export function ResetDemoRow({ onAsk }: { onAsk: () => void }) {
  return <ListRow icon="reset" title={W.item} caption={W.itemCap} onClick={onAsk} inset />
}

/**
 * The question: a red Reset demo and Cancel. While it runs neither Cancel
 * nor Close nor Escape closes it. Done opens Home with a toast; a failure
 * stays here and says so.
 */
export function ResetDemoSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter()
  const [pending, startReset] = useTransition()
  const [failed, setFailed] = useState(false)

  function change(next: boolean) {
    if (pending) return
    if (!next) setFailed(false)
    onOpenChange(next)
  }

  function reset() {
    setFailed(false)
    startReset(async () => {
      let ok = false
      try {
        ok = (await resetDemoNow()).ok
      } catch {
        ok = false
      }
      if (!ok) {
        setFailed(true)
        return
      }
      onOpenChange(false)
      router.push("/staff")
      toast(W.done, { tone: "good" })
    })
  }

  return (
    <Sheet
      open={open}
      onOpenChange={change}
      placement="centre"
      title={W.question}
      hint={W.hint}
      closeLabel={W.close}
      foot={
        <>
          <Button variant="bad" size="wide" pending={pending} onClick={reset}>
            {pending ? W.going : W.go}
          </Button>
          <Button variant="ghost" size="wide" aria-disabled={pending || undefined} onClick={() => change(false)}>
            {W.cancel}
          </Button>
        </>
      }
    >
      {failed ? (
        <Note tone="bad" role="alert">
          {W.fail}
        </Note>
      ) : (
        <div className="ns-reset-empty" />
      )}
    </Sheet>
  )
}
