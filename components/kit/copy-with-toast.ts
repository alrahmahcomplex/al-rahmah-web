import { copyText } from "@/lib/clipboard"

import { toast } from "./toast"

// Copies `text` and says so in a toast: `copied` in green, or `failed` in red
// when the browser refuses. True when it copied, for callers with a next step.
export async function copyWithToast(text: string, copied: string, failed: string): Promise<boolean> {
  const done = await copyText(text)
  if (done) toast(copied, { tone: "good" })
  else toast(failed, { tone: "bad" })
  return done
}
