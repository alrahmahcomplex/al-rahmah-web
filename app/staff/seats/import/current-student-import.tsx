"use client"

import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, useTransition } from "react"

import { Button, ButtonLink, Card, FilePicker, Note, Table, Tag } from "@/components/kit"
import {
  countVerdicts,
  CURRENT_STUDENT_COLUMNS,
  CURRENT_STUDENT_FILE_ACCEPT,
  CURRENT_STUDENT_FILE_LIMITS,
  downloadName,
  moveRows,
  numbersSheet,
  refusedNote,
  refusedRows,
  refusedSheet,
  TEMPLATE_HEADERS,
  type MoveRow,
} from "@/lib/current-student-import"
import { formatCount } from "@/lib/format"
import { importFileMessage } from "@/lib/import"
import type { CurrentStudentFileRow, CurrentStudentImportCheck } from "@/lib/services/current-student-import"

import { checkCurrentStudentUpload, confirmCurrentStudentRows, currentStudentNumbers, undoCurrentStudentImport } from "./actions"
import { CHECK_LOST, SAVE_LOST, type ImportMessage } from "./messages"

// The import of current students (prototype v24, "Import students"): the
// file, the check, the result, and undoing it. Every step is one card.

// `file`: the file checked, checked again if the rows change before the import.
type Checked = { file: File; fileName: string; rowCount: number; rows: CurrentStudentFileRow[]; check: CurrentStudentImportCheck; changed: boolean }

type Step =
  | { name: "upload" }
  | ({ name: "check" } & Checked)
  // waiting: null on a result reopened from the address, which cannot tell waiting from a class with no stream.
  | { name: "done"; fileName: string; batchId: string; created: number; seated: number; waiting: number | null }
  | { name: "undo"; fileName: string; batchId: string; created: number; seated: number; waiting: number | null }
  | { name: "undone"; withdrawn: number; kept: number }

// The result of an import, read again when the address names it (page.tsx).
export type Reopened = { batchId: string; fileName: string; year: number; created: number; seated: number }

const students = (count: number) => (count === 1 ? "1 student" : `${formatCount(count)} students`)

// Writes an Excel file in the browser and saves it; nothing is stored on the server.
async function saveSheet(fileName: string, rows: readonly (readonly string[])[]) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser")
  const [header, ...body] = rows
  await writeXlsxFile([header.map((value) => ({ value, fontWeight: "bold" as const })), ...body.map((row) => [...row])], {
    columns: header.map(() => ({ width: 20 })),
  }).toFile(fileName)
}

function Message({ message }: { message: ImportMessage }) {
  return (
    <Note tone="bad" role="alert">
      <span className="st-import-lines">
        <span>{message.en}</span>
        {message.sw && <span lang="sw">{message.sw}</span>}
      </span>
    </Note>
  )
}

export function CurrentStudentImport({ year, reopened }: { year: number; reopened: Reopened | null }) {
  const [step, setStep] = useState<Step>(
    reopened
      ? { name: "done", batchId: reopened.batchId, fileName: reopened.fileName, created: reopened.created, seated: reopened.seated, waiting: null }
      : { name: "upload" },
  )
  const [file, setFile] = useState<File | null>(null)
  const [message, setMessage] = useState<ImportMessage | null>(null)
  const [pending, start] = useTransition()
  const top = useRef<HTMLDivElement>(null)
  const router = useRouter()

  // The address carries the import once it is saved, and loses it once it
  // is undone. Through the router, so Back from Seats finds the import too;
  // this card keeps its own step meanwhile.
  const markAddress = (batchId: string | null) => {
    const url = new URL(window.location.href)
    if (batchId) url.searchParams.set("batch", batchId)
    else url.searchParams.delete("batch")
    router.replace(`${url.pathname}${url.search}`, { scroll: false })
  }

  // Each new step's title takes focus, so it is read out; the page's first step keeps the page's own focus.
  const shown = useRef(false)
  useEffect(() => {
    if (!shown.current) {
      shown.current = true
      return
    }
    const title = top.current?.querySelector<HTMLElement>("h2")
    if (!title) return
    title.tabIndex = -1
    title.focus({ preventScroll: false })
  }, [step.name])

  const go = (next: Step) => {
    setMessage(null)
    setStep(next)
  }

  // `again`: the rows changed since the check, so the same file is checked again.
  const check = (chosen: File, again: boolean) => {
    setMessage(null)
    // Larger than the limit: said here, as the request itself would be refused before it is read.
    if (chosen.size > CURRENT_STUDENT_FILE_LIMITS.maxBytes) {
      setMessage(importFileMessage({ kind: "too-large", maxBytes: CURRENT_STUDENT_FILE_LIMITS.maxBytes }))
      return
    }
    // Back to the upload card from the check, the file input starts empty.
    const backToUpload = (refusal: ImportMessage) => {
      if (again) setFile(null)
      setStep({ name: "upload" })
      setMessage(refusal)
    }
    start(async () => {
      const form = new FormData()
      form.set("file", chosen)
      form.set("year", String(year))
      try {
        const answer = await checkCurrentStudentUpload(form)
        if (answer.status === "refused") backToUpload(answer.message)
        else go({ name: "check", file: chosen, fileName: answer.fileName, rowCount: answer.rowCount, rows: answer.rows, check: answer.check, changed: again })
      } catch {
        backToUpload(CHECK_LOST)
      }
    })
  }

  const confirm = (checked: Checked) => {
    setMessage(null)
    start(async () => {
      const expected = new Map(checked.check.rows.map((row) => [row.sheetRow, row.expected]))
      try {
        const answer = await confirmCurrentStudentRows({
          year: checked.check.year,
          fileName: checked.fileName,
          rowCount: checked.rowCount,
          rows: checked.rows.flatMap((row) => {
            const verdict = expected.get(row.sheetRow)
            return verdict ? [{ ...row, expected: verdict }] : []
          }),
        })
        if (answer.status === "refused") setMessage(answer.message)
        else if (answer.status === "changed") {
          // Something changed since the check: check the same file again and show what it finds now.
          check(checked.file, true)
        } else {
          markAddress(answer.batchId)
          go({ name: "done", fileName: checked.fileName, batchId: answer.batchId, created: answer.created, seated: answer.seated, waiting: answer.waiting })
        }
      } catch {
        setMessage(SAVE_LOST)
      }
    })
  }

  const undo = (batchId: string) => {
    setMessage(null)
    start(async () => {
      try {
        const answer = await undoCurrentStudentImport(batchId)
        if (answer.status === "refused") setMessage(answer.message)
        else {
          markAddress(null)
          go({ name: "undone", withdrawn: answer.withdrawn, kept: answer.kept })
        }
      } catch {
        setMessage(SAVE_LOST)
      }
    })
  }

  const downloadNumbers = (fileName: string, batchId: string) => {
    setMessage(null)
    start(async () => {
      try {
        const answer = await currentStudentNumbers(batchId)
        if (answer.status === "refused") setMessage(answer.message)
        else {
          setMessage(null)
          await saveSheet(downloadName(fileName, "admission-numbers"), numbersSheet(answer.numbers))
        }
      } catch {
        setMessage({ en: "The list could not be downloaded. Try again in a moment." })
      }
    })
  }

  return (
    <div ref={top} className="st-import">
      {message && <Message message={message} />}

      {step.name === "upload" && (
        <>
          <Card title="1. Fill in the file" caption={`One row for each student of ${year - 1}. Write each name in CAPITAL letters. The three outlined columns may stay empty.`}>
            <div className="st-import-chips">
              {CURRENT_STUDENT_COLUMNS.map((column) => (
                <Tag key={column.key} tone={column.optional ? "line" : undefined}>
                  {column.header}
                </Tag>
              ))}
            </div>
            <div className="st-import-acts">
              <Button variant="ghost" onClick={() => void saveSheet("current-students.xlsx", [TEMPLATE_HEADERS])}>
                Download the empty Excel file
              </Button>
            </div>
          </Card>
          <Card title="2. Upload the file">
            <form
              className="st-import-form"
              onSubmit={(event) => {
                event.preventDefault()
                if (file && !pending) check(file, false)
              }}
            >
              <FilePicker
                name="file"
                disabled={pending}
                accept={CURRENT_STUDENT_FILE_ACCEPT}
                required
                title="Drop the Excel file here or choose a file"
                hint="Excel (.xlsx) or CSV. The system checks every row before it imports anything."
                chooseLabel="Choose a file"
                inputLabel="Excel or CSV file"
                onFileChange={(chosen) => {
                  setFile(chosen)
                  setMessage(null)
                }}
              />
              <div className="st-import-acts">
                <Button type="submit" pending={pending} aria-disabled={!file || undefined}>
                  Check the file
                </Button>
              </div>
            </form>
          </Card>
        </>
      )}

      {step.name === "check" && <CheckCard step={step} year={year} pending={pending} onImport={() => confirm(step)} onAnother={() => {
            setFile(null)
            go({ name: "upload" })
          }} />}

      {step.name === "done" && (
        <Card title={`${step.fileName} is imported`}>
          <p className="st-text">
            {step.created === 1 ? "1 current student now has" : `${formatCount(step.created)} current students now have`} a record and a new Admission Number.{" "}
            {formatCount(step.seated)} {step.seated === 1 ? "holds" : "hold"} an orange seat for {year}.
            {step.waiting !== null && ` ${formatCount(step.waiting)} ${step.waiting === 1 ? "waits" : "wait"} for a stream.`}
          </p>
          <Note>Parents do not know the new numbers yet. Download the list and give it to the class teachers.</Note>
          <div className="st-import-acts">
            <ButtonLink href={`/staff/seats?year=${year}`}>Open Seats</ButtonLink>
            <Button variant="ghost" pending={pending} onClick={() => downloadNumbers(step.fileName, step.batchId)}>
              Download the Admission Numbers
            </Button>
            <Button variant="ghost" aria-disabled={pending || undefined} onClick={() => go({ ...step, name: "undo" })}>
              Undo this import
            </Button>
          </div>
        </Card>
      )}

      {step.name === "undo" && (
        <Card title={`Undo the import of ${step.fileName}?`}>
          <p className="st-text">{students(step.created)} lose their record, their Admission Number and their seat. A student with a payment stays.</p>
          <div className="st-import-acts">
            <Button pending={pending} onClick={() => undo(step.batchId)}>
              Undo the import
            </Button>
            <Button variant="ghost" aria-disabled={pending || undefined} onClick={() => go({ ...step, name: "done" })}>
              Keep it
            </Button>
          </div>
        </Card>
      )}

      {step.name === "undone" && (
        <Card title="The import is undone">
          <p className="st-text">
            {step.withdrawn === 1 ? "1 student was" : `${formatCount(step.withdrawn)} students were`} removed.
            {step.kept > 0 && ` ${step.kept === 1 ? "1 student with a payment stays" : `${formatCount(step.kept)} students with a payment stay`}.`} Correct the file and import it again.
          </p>
          <div className="st-import-acts">
            <Button
              onClick={() => {
                setFile(null)
                go({ name: "upload" })
              }}
            >
              Import again
            </Button>
          </div>
        </Card>
      )}
    </div>
  )
}

function CheckCard({
  step,
  year,
  pending,
  onImport,
  onAnother,
}: {
  step: Checked
  year: number
  pending: boolean
  onImport: () => void
  onAnother: () => void
}) {
  const counts = countVerdicts(step.check.rows)
  const refused = refusedRows(step.rows, step.check.rows)
  const rows = moveRows(step.check.classes, counts.leaves)
  const dash = (value: number | null) => (value ? formatCount(value) : "–")
  const sum = (pick: (row: MoveRow) => number | null) => formatCount(rows.reduce((total, row) => total + (pick(row) ?? 0), 0))
  return (
    <Card title={`Check ${step.fileName}`}>
      {step.changed && (
        <Note tone="wait" role="status">
          Some rows changed since the last check. This is the new check.
        </Note>
      )}
      {refused.length > 0 && <Note tone="wait">{refusedNote(refused)}</Note>}
      {rows.length > 0 && (
        <Table
          label={`Where the students of ${step.fileName} move`}
          columns={[
            { header: `Class in ${year - 1}`, cell: (row: MoveRow) => row.from, rowHeader: true },
            { header: "Students", cell: (row: MoveRow) => formatCount(row.students), align: "end" },
            { header: `Class in ${year}`, cell: (row: MoveRow) => row.to ?? "They leave the school" },
            { header: "Get a seat", cell: (row: MoveRow) => dash(row.seated), align: "end" },
            { header: "Wait for a stream", cell: (row: MoveRow) => dash(row.waiting), align: "end" },
          ]}
          rows={rows}
          rowKey={(row) => row.from}
          total={["All classes", sum((row) => row.students), "", sum((row) => row.seated), sum((row) => row.waiting)]}
        />
      )}
      <ul className="st-import-list">
        <li>Each student moves up one class and keeps the stream letter.</li>
        <li>An empty “Day or boarding” means Day.</li>
        <li>Each student gets a new Admission Number.</li>
        <li>Each student takes an orange seat (Occupied) until the {year} fee is paid.</li>
        <li>You can remove a student who leaves or repeats, from the seat of that student.</li>
        {counts.present > 0 && <li>{counts.present === 1 ? "1 student is" : `${formatCount(counts.present)} students are`} already on file and stay as they are.</li>}
      </ul>
      <div className="st-import-acts">
        {counts.create > 0 && (
          <Button pending={pending} onClick={onImport}>
            Import {students(counts.create)}
          </Button>
        )}
        {refused.length > 0 && (
          <Button variant="ghost" onClick={() => void saveSheet(downloadName(step.fileName, "refused-rows"), refusedSheet(refused))}>
            Download refused rows ({formatCount(refused.length)})
          </Button>
        )}
        <Button variant="ghost" aria-disabled={pending || undefined} onClick={onAnother}>
          Choose another file
        </Button>
      </div>
    </Card>
  )
}
