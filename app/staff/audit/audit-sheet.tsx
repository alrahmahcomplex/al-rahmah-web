"use client"

import { useEffect, useState, useTransition } from "react"

import { ButtonLink, Change, KeyValueList, Note, Section, Sheet, SheetSkeleton, Tag, useLastShown } from "@/components/kit"
import { orLost } from "@/lib/save"

import type { DescribedAuditEntry } from "../_audit-words"
import type { AuditBoardRow } from "./board"
import { loadAuditEntry, type EntryOutcome } from "./sheet-actions"

/**
 * One entry of the Audit list, in a side sheet: what it is about, what
 * changed in plain words, and the stored details, read when it opens.
 */
export function AuditSheet({ row, onClose }: { row: AuditBoardRow | null; onClose: () => void }) {
  // The row as it was last shown, so the sheet keeps its content while it closes.
  const shown = useLastShown(row)
  const [outcome, setOutcome] = useState<{ id: number; value: EntryOutcome } | null>(null)
  const [, startLoading] = useTransition()
  const id = row?.id

  useEffect(() => {
    if (id === undefined) return
    let live = true
    startLoading(async () => {
      const value: EntryOutcome = await orLost(() => loadAuditEntry(id), { ok: false, message: "This entry could not be loaded. Check your connection and try again." })
      if (live) setOutcome({ id, value })
    })
    return () => {
      live = false
    }
  }, [id])

  const loaded = outcome && shown && outcome.id === shown.id ? outcome.value : null
  const link = loaded?.ok ? loaded.entry.link : null

  return (
    <Sheet
      open={row !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      placement="side"
      title={shown?.event ?? ""}
      hint={shown ? `${shown.actor} · ${shown.when}` : undefined}
      chips={shown && <Tag tone="line">{shown.area}</Tag>}
      closeLabel="Close"
      foot={
        link && (
          <ButtonLink href={link.href} variant="ghost" size="wide">
            {link.label}
          </ButtonLink>
        )
      }
    >
      {shown &&
        (loaded === null ? (
          <SheetSkeleton label="Loading the entry" />
        ) : !loaded.ok ? (
          <Note tone="bad" role="alert">
            {loaded.message}
          </Note>
        ) : (
          <Entry entry={loaded.entry} />
        ))}
    </Sheet>
  )
}

function Entry({ entry }: { entry: DescribedAuditEntry }) {
  const { record, changes, unknownCount, details } = entry
  return (
    <>
      <Section title="Record">
        <KeyValueList items={[{ key: record.kind, value: record.title, reason: record.subtitle ?? undefined, numeric: true }]} />
      </Section>

      {(changes.length > 0 || unknownCount > 0) && (
        <Section title="What changed">
          {changes.length > 0 && (
            <KeyValueList
              items={changes.map((change) => ({
                key: change.label,
                value: change.from !== null ? <Change was={change.from} now={change.to} /> : change.to,
              }))}
            />
          )}
          {unknownCount > 0 && (
            <p className="kit-small">
              {unknownCount === 1 ? "1 more change, listed under Details." : `${unknownCount} more changes, listed under Details.`}
            </p>
          )}
        </Section>
      )}

      <Section title="Details">
        <KeyValueList
          items={[
            { key: "Action", value: details.action, numeric: true },
            { key: "Table", value: details.table ?? "—", numeric: true },
            { key: "Row", value: details.rowId ?? "—", numeric: true },
            ...details.fields.map((field) => ({
              key: field.field,
              value: field.from !== null ? `${field.from} → ${field.to}` : field.to,
              numeric: true,
            })),
          ]}
        />
      </Section>
    </>
  )
}
