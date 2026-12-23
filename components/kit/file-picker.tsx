"use client"

import { useEffect, useRef, useState, type DragEvent, type ReactNode, type Ref } from "react"

import { Icon } from "@/components/icons"
import { cn } from "@/lib/utils"

import "./kit.css"

/**
 * The file area (prototype version 18): a dashed 20px-corner area to drop a
 * file on, with an upload icon, a title, a hint and a "Choose file" ghost
 * button. The area is an icon host: the upload arrow turns orange on hover
 * and while a file is dragged over it (#507). While a file is dragged over
 * it the area also turns Lavender Whisper with a solid indigo line; once a file is chosen its name replaces the
 * title, in indigo. The file input is a real one, so it works uncontrolled
 * inside a form with `name`, `accept` and `required`. `look="area"` (the
 * Import sheet, #811): the whole area is the button, 150px tall on Lavender
 * Chrome, its title in Exo; a file picked shows a tick, its name and the line
 * in `picked`.
 */
export function FilePicker({
  id,
  name,
  accept,
  required,
  disabled,
  title,
  hint,
  chooseLabel,
  inputLabel,
  look,
  picked,
  refused,
  onFileChange,
  "aria-describedby": describedBy,
  className,
  ref,
}: {
  id?: string
  name?: string
  /** What the screen accepts today, such as ".csv,text/csv". */
  accept?: string
  required?: boolean
  disabled?: boolean
  /** The first line, until a file is chosen ("Drop the CSV here or choose a file"). */
  title: ReactNode
  hint?: ReactNode
  /** The button's words ("Choose file"). */
  chooseLabel?: string
  /** Names the file input ("CSV file") when no `<label htmlFor={id}>` does. */
  inputLabel?: string
  /** `area`: the whole area is the button, with no Choose file under it. */
  look?: "area"
  /** `area` only: the line under the chosen file's name, such as "31 rows". */
  picked?: ReactNode
  /** The chosen file can't be used (the page says why): the area asks for a file again, and the same name can be picked once it is put right. */
  refused?: boolean
  /** Called with the chosen file, or null when it is cleared. */
  onFileChange?: (file: File | null) => void
  "aria-describedby"?: string
  className?: string
  ref?: Ref<HTMLInputElement>
}) {
  const input = useRef<HTMLInputElement | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const file = refused ? null : chosen
  const [dragging, setDragging] = useState(false)

  // A form's reset empties the input; the title comes back with it.
  useEffect(() => {
    const form = input.current?.form
    if (!form) return
    const reset = () => {
      setChosen(null)
      onFileChange?.(null)
    }
    form.addEventListener("reset", reset)
    return () => form.removeEventListener("reset", reset)
  }, [onFileChange])

  const take = (files: FileList | null) => {
    const first = files?.[0] ?? null
    setChosen(first?.name ?? null)
    onFileChange?.(first)
  }

  // A browser says nothing when the same file is picked twice, so a refused one is let go first.
  const choose = () => {
    if (refused && input.current) input.current.value = ""
    input.current?.click()
  }

  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    // A disabled fieldset around the area disables the input too, and the drop with it.
    if (disabled || !input.current || input.current.matches(":disabled") || !event.dataTransfer.files.length) return
    // The dropped file goes into the real input, so the form posts it.
    const transfer = new DataTransfer()
    transfer.items.add(event.dataTransfer.files[0])
    input.current.files = transfer.files
    take(input.current.files)
  }

  const area = look === "area"
  return (
    <div
      className={cn("kit-file", className)}
      data-look={look}
      data-icon-host=""
      data-drag={dragging ? "" : undefined}
      data-on={dragging ? "" : undefined}
      data-has={file ? "" : undefined}
      onDragOver={(event) => {
        event.preventDefault()
        if (!disabled) setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
    >
      {area ? (
        <button type="button" className="kit-file-area" disabled={disabled} aria-describedby={describedBy} onClick={choose}>
          <Icon name={file ? "check" : "upload"} className="kit-file-ic" />
          <span className="kit-file-t">{file ?? title}</span>
          <span className="kit-file-hint">{file ? picked : hint}</span>
        </button>
      ) : (
        <>
          <Icon name="upload" className="kit-file-ic" />
          <p className="kit-file-t">{file ?? title}</p>
          {hint && <p className="kit-file-hint">{hint}</p>}
          <button
            type="button"
            className="kit-btn kit-ghost kit-sm"
            disabled={disabled}
            // The button is what a keyboard reaches, so it carries the field's hint. Its name stays its own words,
            // so getByLabel finds only the file input (specs call setInputFiles on it).
            aria-describedby={describedBy}
            onClick={choose}
          >
            <span>{chooseLabel}</span>
          </button>
        </>
      )}
      <input
        ref={(el) => {
          input.current = el
          if (typeof ref === "function") ref(el)
          else if (ref) ref.current = el
        }}
        id={id}
        type="file"
        name={name}
        accept={accept}
        required={required}
        disabled={disabled}
        aria-label={inputLabel}
        aria-describedby={describedBy}
        tabIndex={-1}
        className="kit-file-in"
        onChange={(event) => take(event.target.files)}
      />
    </div>
  )
}
