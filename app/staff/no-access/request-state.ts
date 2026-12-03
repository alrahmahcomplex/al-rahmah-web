import type { AccessRequestState } from "@/components/kit"
import type { MyAccessRequest } from "@/lib/services/access-requests"

// Where the signed-in person's request stands, as the No access state shows
// it (prototype v6). One request a person: a waiting one shows Request sent
// on every page, and a declined one, the newest, shows who declined and when.

const NAMES = new Intl.ListFormat("en-GB", { style: "long", type: "conjunction" })
// "2 Dec", in Tanzania time.
const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short" })

export function namesOf(names: readonly string[]): string {
  return NAMES.format(names)
}

// `receivers`: who a new request would go to now.
export function requestState(mine: MyAccessRequest | null, receivers: readonly string[]): AccessRequestState {
  if (mine?.state === "waiting") return { state: "sent", to: namesOf(mine.sentTo) }
  if (mine?.state === "declined" && mine.decidedBy && mine.decidedAt) {
    return { state: "declined", by: mine.decidedBy, on: DAY.format(new Date(mine.decidedAt)) }
  }
  return { state: "ask", to: namesOf(receivers) }
}
