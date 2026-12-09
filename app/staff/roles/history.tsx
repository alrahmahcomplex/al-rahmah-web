import { Change, Disclosure, EmptyState, EntryList, EntryMeta, StatusLine } from "@/components/kit"
import { tanzaniaTime } from "@/lib/school-calendar"
import type { Result } from "@/lib/services/result"
import type { HistoryEntry } from "@/lib/services/staff-admin"

// Every staff-and-role change and invite, newest first. Collapsed by default,
// because it answers "who did this?" and is not part of every visit.
export function History({ result }: { result: Result<HistoryEntry[], "forbidden" | "unavailable"> }) {
  return (
    <div className="ro-history">
      <Disclosure label="History" variant="plain">
        {!result.ok ? (
          <StatusLine role={false} className="ro-history-err">History could not be loaded. Try again in a moment.</StatusLine>
        ) : result.data.length === 0 ? (
          <EmptyState size="line" title="No changes yet." />
        ) : (
          <EntryList ordered aria-label="History" className="ro-history-list">
            {result.data.map((entry) => (
              <li key={entry.id} className="flex flex-col gap-1">
                <p className="m-0">
                  <b>{entry.actor}</b> {entry.summary}
                </p>
                <EntryMeta>
                  <time dateTime={entry.at}>{tanzaniaTime(entry.at)}</time>
                </EntryMeta>
                {entry.changes.length > 0 && (
                  <ul className="ro-changes">
                    {entry.changes.map((change) => (
                      <li key={`${change.field}-${change.to}`}>
                        {change.field}:{" "}
                        {change.from !== null ? (
                          <Change was={change.from} now={change.to ?? "none"} />
                        ) : (
                          <span className="ro-to">{change.to ?? "none"}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </EntryList>
        )}
      </Disclosure>
    </div>
  )
}
