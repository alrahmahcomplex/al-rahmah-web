import { tanzaniaToday } from "@/lib/school-calendar"
import type { InterviewListItem } from "@/lib/services/interview-list"
import type { ReleaseStatus } from "@/lib/services/result-release"

export type InterviewRow = InterviewListItem & {
  // The day the result on show was last sent, in Tanzania ("YYYY-MM-DD");
  // null when never sent, or changed since, which counts as not sent.
  sentOn: string | null
  // Whether release_result would take it now: current, the lead open, a
  // result, the fee Paid, and never sent or changed since.
  readyToSend: boolean
}

// The list and the release status are two reads, and a result can be
// corrected and sent in between. Each row takes its result and score from the status
// read, so they are the ones its sent date was judged against. An interview
// the status read did not find keeps the list's values and claims no send.
export function interviewRows(
  interviews: readonly InterviewListItem[],
  statuses: ReadonlyMap<string, ReleaseStatus>,
): InterviewRow[] {
  return interviews.map((interview) => {
    const status = statuses.get(interview.id)
    if (!status) return { ...interview, sentOn: null, readyToSend: false }
    const sent = status.lastReleasedAt !== null && !status.changedSinceSent
    return {
      ...interview,
      result: status.result,
      score: status.score,
      sentOn: sent ? tanzaniaToday(new Date(status.lastReleasedAt!)) : null,
      readyToSend: status.readyToSend,
    }
  })
}
