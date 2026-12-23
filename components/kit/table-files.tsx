"use client"

import { useId, type ReactNode, type RefObject } from "react"

import { Icon } from "@/components/icons"
import { OUTPUT_LABELS, SCOPE_LABELS, TABLE_OUTPUTS, TABLE_SCOPES, type TableOutput, type TableScope } from "@/lib/table-file"

import { Button, TextLink } from "./button"
import { ChoiceTiles } from "./choices"
import { Note, SectionTitle } from "./details"
import { FilePicker } from "./file-picker"
import { Sheet } from "./sheet"
import "./kit.css"
import "./table-files.css"

// A standard table's Export, Print and Import sheets (#811, prototype
// AWArJ7kASGbcg3GeC7UyVM v35), opened from the page's More menu. Each only
// asks and shows; the page makes the file, prints, and reads the import.

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** How many columns and rows each choice of what goes in takes. */
export type ScopeCounts = Readonly<Record<TableScope, { columns: number; rows: number }>>

/** What goes in: the three choice rows, each with its columns and rows. */
function ScopeRows({ legend, counts, value, onChange }: { legend: string; counts: ScopeCounts; value: TableScope; onChange: (scope: TableScope) => void }) {
  const name = useId()
  return (
    <ChoiceTiles
      name={name}
      legend={
        <SectionTitle rule>
          {legend}
        </SectionTitle>
      }
      value={value}
      onChange={(next) => onChange(next as TableScope)}
      options={TABLE_SCOPES.map((scope) => ({
        value: scope,
        label: SCOPE_LABELS[scope],
        description: `${counted(counts[scope].columns, "column", "columns")} · ${counted(counts[scope].rows, "row", "rows")}`,
      }))}
    />
  )
}

type TableSheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Such as "Export interviews". */
  title: string
  /** The More button, which takes the keyboard back when the sheet closes. */
  finalFocus?: RefObject<HTMLElement | null>
  /** Why the last try gave nothing, in red over the foot. */
  problem?: ReactNode
}

const Problem = ({ children }: { children: ReactNode }) =>
  children ? (
    <Note tone="bad" role="alert">
      {children}
    </Note>
  ) : null

/** Export: what goes in the file, the kind of file, then Download. */
export function ExportSheet({
  open,
  onOpenChange,
  title,
  finalFocus,
  problem,
  counts,
  scope,
  onScope,
  output,
  onOutput,
  onDownload,
  pending = false,
}: TableSheetProps & {
  counts: ScopeCounts
  scope: TableScope
  onScope: (scope: TableScope) => void
  output: TableOutput
  onOutput: (output: TableOutput) => void
  onDownload: () => void
  /** The file is being made: the sheet stays open and Download waits. */
  pending?: boolean
}) {
  const kind = useId()
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      closeLabel="Close"
      busy={pending}
      finalFocus={finalFocus}
      foot={
        <Button size="wide" icon="download" pending={pending} onClick={onDownload}>
          {pending ? "Preparing…" : "Download"}
        </Button>
      }
    >
      <ScopeRows legend="What goes in the file" counts={counts} value={scope} onChange={onScope} />
      <ChoiceTiles
        name={kind}
        legend={
          <SectionTitle rule>
            Kind of file
          </SectionTitle>
        }
        layout="three"
        compact
        value={output}
        onChange={(next) => onOutput(next as TableOutput)}
        options={TABLE_OUTPUTS.map((each) => ({ value: each, label: OUTPUT_LABELS[each] }))}
      />
      <Problem>{problem}</Problem>
    </Sheet>
  )
}

/** Print: what to print, then Print, which opens the browser's print window. */
export function PrintSheet({
  open,
  onOpenChange,
  onClosed,
  title,
  finalFocus,
  problem,
  counts,
  scope,
  onScope,
  onPrint,
  pending = false,
}: TableSheetProps & {
  counts: ScopeCounts
  scope: TableScope
  onScope: (scope: TableScope) => void
  onPrint: () => void
  pending?: boolean
  /** Once the sheet has gone from the screen: the moment to hand the pages to `PrintTable`. */
  onClosed?: () => void
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      onClosed={onClosed}
      title={title}
      closeLabel="Close"
      busy={pending}
      finalFocus={finalFocus}
      foot={
        <Button size="wide" icon="print" pending={pending} onClick={onPrint}>
          {pending ? "Preparing…" : "Print"}
        </Button>
      }
    >
      <ScopeRows legend="What to print" counts={counts} value={scope} onChange={onScope} />
      <Problem>{problem}</Problem>
    </Sheet>
  )
}

/** What a file would change, worked out before anything goes into the table. */
export type ImportReview = {
  changes: number
  /** The rows of the table those changes are in. */
  rows: number
  /** The file's rows left out, each with why. */
  refused: readonly { row: number; why: string }[]
  /** The file's columns the person can't edit, by name. */
  locked: readonly string[]
}

/**
 * Import: pick an Excel workbook or a CSV, see what it changes, then put the
 * changes in the table, where they wait for Save as any edit does. `file` is
 * the one picked; `review` is the second step, once Check the file is pressed.
 */
export function ImportSheet({
  open,
  onOpenChange,
  title,
  finalFocus,
  problem,
  accept,
  file,
  onFile,
  onTemplate,
  onCheck,
  review,
  onPut,
  onRefused,
}: TableSheetProps & {
  accept: string
  /** The file picked, and its rows once it is read. */
  file: { name: string; rows: number | null } | null
  onFile: (file: File | null) => void
  onTemplate: () => void
  onCheck: () => void
  review: ImportReview | null
  onPut: () => void
  /** Downloads the rows left out, each with why. */
  onRefused: () => void
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      closeLabel="Close"
      finalFocus={finalFocus}
      foot={
        review ? (
          <>
            <Button size="wide" chevron disabled={review.changes === 0} onClick={onPut}>
              Put the changes in the table
            </Button>
            {review.refused.length > 0 && (
              <Button variant="ghost" size="small" icon="download" onClick={onRefused}>
                Download the rows left out
              </Button>
            )}
          </>
        ) : (
          <Button size="wide" chevron disabled={!file || file.rows === null} onClick={onCheck}>
            Check the file
          </Button>
        )
      }
    >
      {review && file ? (
        <>
          <p className="kit-imp-file">
            <Icon name="check" size={18} />
            <b>{file.name}</b>
          </p>
          <div className="kit-imp-sum">
            <p>
              <b>{counted(review.changes, "change", "changes")}</b> in {counted(review.rows, "row", "rows")}
            </p>
            {review.refused.length > 0 && (
              <>
                <p className="kit-imp-bad">
                  <Icon name="alert" size={16} />
                  <span>
                    <b>{counted(review.refused.length, "row", "rows")}</b> left out
                  </span>
                </p>
                <ul className="kit-imp-list">
                  {review.refused.map(({ row, why }) => (
                    <li key={row}>
                      Row {row}: {why}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {review.locked.length > 0 && <p className="kit-imp-quiet">Columns you can’t edit, left out: {review.locked.join(", ")}</p>}
          </div>
        </>
      ) : (
        <>
          <FilePicker
            look="area"
            accept={accept}
            title="Choose a file"
            hint="Excel workbook or CSV"
            inputLabel="Excel workbook or CSV"
            picked={!file || problem ? undefined : file.rows === null ? "Reading…" : counted(file.rows, "row", "rows")}
            refused={!!problem}
            onFileChange={onFile}
          />
          <TextLink className="kit-imp-tpl" onClick={onTemplate}>
            <Icon name="download" size={16} />
            Download the template
          </TextLink>
          <Problem>{problem}</Problem>
        </>
      )}
    </Sheet>
  )
}
