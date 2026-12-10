import { CardPart, ChangeLines, Disclosure, EmptyState, EntryList, EntryMeta, StatusLine, TextLines } from "@/components/kit"
import { tanzaniaTime } from "@/lib/school-calendar"
import type { Result } from "@/lib/services/result"
import type { HistoryEntry } from "@/lib/services/staff-admin"

// Every staff-and-role change and invite, newest first. Collapsed by default,
// because it answers "who did this?" and is not part of every visit.
export function History({ result }: { result: Result<HistoryEntry[], "forbidden" | "unavailable"> }) {
  return (
    <CardPart className="ro-history">
      <Disclosure label="History" variant="plain">
        {!result.ok ? (
          <StatusLine role={false} className="ro-history-err">History could not be loaded. Try again in a moment.</StatusLine>
        ) : result.data.length === 0 ? (
          <EmptyState size="line" title="No changes yet." />
        ) : (
          <EntryList ordered aria-label="History" className="ro-history-list">
            {result.data.map((entry) => (
              <TextLines as="li" key={entry.id}>
                <p className="kit-text">
                  <b>{entry.actor}</b> {entry.summary}
                </p>
                <EntryMeta>
                  <time dateTime={entry.at}>{tanzaniaTime(entry.at)}</time>
                </EntryMeta>
                {entry.changes.length > 0 && <ChangeLines changes={entry.changes} />}
              </TextLines>
            ))}
          </EntryList>
        )}
      </Disclosure>
    </CardPart>
  )
}
