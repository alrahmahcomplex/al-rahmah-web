"use client"

import { useEffect, useId, useState, useTransition, type RefObject } from "react"

import { Button, ChoiceTiles, FieldGroup, FieldLegend, FieldStack, Note, Select, Sheet, SheetFootCount, toast } from "@/components/kit"
import { saveFile } from "@/lib/download"
import { EXPORT_COLUMNS } from "@/lib/export-columns"
import { counted } from "@/lib/format"

import { exportCounts, type ExportCounts } from "./export/full/counts-action"
import { FULL_EXPORT_PATH, fullExportParams, type FullExportScope } from "./export/full/query"

// When the answer is no file and no refusal the route wrote: the connection
// dropped, or the sign-in ended and the answer was the sign-in page.
const EXPORT_LOST = "The export could not be downloaded. Check your connection, reload the page and try again."

/**
 * Export full data, the last line of the Applicants' More menu, for the Super
 * Admin alone: which applicants, then a CSV of every column from its route.
 * The sheet fetches the file and says Exported only once the route has
 * answered with it, since only then is the export recorded; a refusal stays
 * in the sheet with its reason.
 */
export function FullDataSheet({
  open,
  onOpenChange,
  finalFocus,
  shownIds,
  years,
  defaultYear = years[0],
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  // The More button, which the keyboard goes back to.
  finalFocus: RefObject<HTMLElement | null>
  // Every applicant the list shows, on every page, in its order, for "The list as filtered now".
  shownIds: readonly string[]
  years: number[]
  defaultYear?: number
}) {
  const [scope, setScope] = useState<FullExportScope>("shown")
  const [year, setYear] = useState(years.includes(defaultYear) ? defaultYear : years[0])
  const [counts, setCounts] = useState<ExportCounts>(null)
  const [, startCounting] = useTransition()
  const [refusal, setRefusal] = useState<string | null>(null)
  const [downloading, startDownload] = useTransition()

  // How many each choice holds, read each time the sheet opens.
  useEffect(() => {
    if (!open) return
    startCounting(async () => {
      try {
        setCounts(await exportCounts())
      } catch {
        setCounts(null)
      }
    })
  }, [open])

  function openChange(next: boolean) {
    if (downloading) return
    setRefusal(null)
    onOpenChange(next)
  }

  const rows = scope === "shown" ? shownIds.length : scope === "year" ? (counts?.byYear[year] ?? null) : (counts?.all ?? null)
  const columns = counted(EXPORT_COLUMNS.length, "column")
  const fields = fullExportParams({ scope, year, shownIds })

  function download(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (downloading) return
    setRefusal(null)
    startDownload(async () => {
      // The connection can drop before the answer or while its body is read:
      // either way there is no file, and the sheet says so.
      let response: Response
      let file: Blob | null = null
      let refused: string | null = null
      try {
        response = await fetch(FULL_EXPORT_PATH, {
          method: "POST",
          body: new URLSearchParams(fields),
          cache: "no-store",
        })
        const type = response.headers.get("Content-Type") ?? ""
        if (response.ok && type.startsWith("text/csv")) file = await response.blob()
        // The route's refusals are short plain text with their own status.
        else refused = !response.ok && type.startsWith("text/plain") ? await response.text() : EXPORT_LOST
      } catch {
        setRefusal(EXPORT_LOST)
        return
      }
      if (!file) {
        setRefusal(refused ?? EXPORT_LOST)
        return
      }
      const fileName = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "applicants.csv"
      saveFile(file, fileName)
      const exported = Number(response.headers.get("X-Row-Count"))
      toast(`Exported ${counted(exported, "applicant")}. Recorded in the audit history.`)
      onOpenChange(false)
    })
  }

  const formId = useId()
  const scopeId = useId()
  return (
    <Sheet
      open={open}
      onOpenChange={openChange}
      placement="side"
      title="Export full data"
      closeLabel="Close"
      finalFocus={finalFocus}
      foot={
        <>
          <SheetFootCount>{rows === null ? columns : `${counted(rows, "row")}, ${columns}`}</SheetFootCount>
          <Button type="submit" form={formId} size="wide" pending={downloading} disabled={!downloading && rows === 0}>
            {downloading ? "Preparing…" : "Download CSV"}
          </Button>
        </>
      }
    >
      <FieldStack as="form" id={formId} action={FULL_EXPORT_PATH} method="post" onSubmit={download}>
        {fields.map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}

        <FieldGroup>
          <label htmlFor={scopeId} className="sr-only">
            Which applicants
          </label>
          <Select
            id={scopeId}
            placeholder="Which applicants"
            value={scope === "year" ? `year-${year}` : scope}
            onValueChange={(value) => {
              if (value.startsWith("year-")) {
                setScope("year")
                setYear(Number(value.slice(5)))
              } else setScope(value as FullExportScope)
            }}
            options={[
              { value: "shown", label: "The list as filtered now" },
              ...years.map((each) => ({ value: `year-${each}`, label: `Enrollment year ${each}` })),
              { value: "all", label: "Every applicant" },
            ]}
          />
        </FieldGroup>

        <ChoiceTiles
          name="export-columns"
          legend={<FieldLegend>Columns</FieldLegend>}
          value="full"
          onChange={() => {}}
          options={[{ value: "full", label: "Full data", description: "Every column, payments, results, notes and history included" }]}
        />

        <Note tone="wait">Includes payments and notes. Keep this file inside the school.</Note>
        {refusal && (
          <Note tone="bad" role="alert">
            {refusal}
          </Note>
        )}
      </FieldStack>
    </Sheet>
  )
}
