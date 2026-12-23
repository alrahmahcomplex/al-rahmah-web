"use client"

import { Select as BaseSelect } from "@base-ui/react/select"
import { useEffect, useRef, useState, type Ref } from "react"

import { Icon } from "@/components/icons"
import { cn } from "@/lib/utils"

import "./kit.css"

/** `hint` is a quiet note after the label in the open list only, such as "· 142 interviews". */
export type SelectOption = { value: string; label: string; hint?: string; disabled?: boolean }

export type SelectProps = {
  /** The choices in order. `""` may be a real choice ("Anyone", "Blank role"). */
  options: SelectOption[]
  /** What the empty field says, and the quiet heading inside the open list ("Choose a type"). Never a choice. */
  placeholder?: string
  /** A quiet name inside the pill, before the chosen value, such as "Enrollment year". */
  prefix?: string
  /** Controlled: the chosen option's value. A value no option has shows the placeholder. */
  value?: string
  onValueChange?: (value: string) => void
  /** Uncontrolled inside a form: the field's name and first value. The form posts the chosen option's value. */
  name?: string
  defaultValue?: string
  /** On the button, so a `<label htmlFor>` names it. */
  id?: string
  required?: boolean
  disabled?: boolean
  /**
   * Draws the red outline and sets aria-invalid. Pair it with a FieldError linked by aria-describedby.
   * Left out, a required list with nothing chosen takes the invalid look when its form is sent, until a choice.
   */
  invalid?: boolean
  "aria-invalid"?: boolean | "true" | "false"
  "aria-describedby"?: string
  "aria-label"?: string
  "aria-labelledby"?: string
  /**
   * `field` (the default) is the 44px pill field. `chip` is the 30px line chip
   * with the chevron, for a choice at a card's top right, such as the agents'
   * admission year on Home; its list opens aligned to the chip's right edge.
   */
  size?: "field" | "chip"
  /** What the closed box shows instead of the chosen option's label, such as the rows on show ("1–50") in the Rows chip. */
  valueText?: string
  /** Which edge of the box the open list lines up with. The chip's list lines up with its right edge unless this says start. */
  align?: "start" | "end"
  /** The field size only: as wide as its words, for a list's toolbar (the Enrollment year beside the search). */
  fit?: boolean
  className?: string
  ref?: Ref<HTMLButtonElement>
}

/**
 * The choice list (DESIGN.md, Inputs; prototype version 18): the 44px pill
 * field as a button with a chevron that turns, opening our own list as wide as
 * the field, below it or above it when there is no room. Items are rounded
 * rows: Lavender Mist under the pointer and the keyboard, the chosen one
 * Lavender Whisper with indigo words and an indigo tick (prototype
 * XmeNSdGyrZk4HWkgc7nJnW v12, the column lists' look). Keyboard: arrows, Home, End, Enter, Space and type-ahead;
 * Escape closes the list only, never the Sheet or Popover around it. Built on
 * base-ui's Select, so it is announced as a form field and posts its value
 * like a native select.
 */
export function Select({
  options,
  placeholder,
  prefix,
  value,
  onValueChange,
  name,
  defaultValue = "",
  id,
  required,
  disabled,
  invalid,
  size = "field",
  valueText,
  align,
  fit,
  className,
  ref,
  ...aria
}: SelectProps) {
  const [inner, setInner] = useState(defaultValue)
  const controlled = value !== undefined
  const current = controlled ? value : inner
  const chosen = options.find((option) => option.value === current)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  // Whether the pointer opened the list; the keyboard marks its own item.
  const byPointer = useRef(false)
  // Required with nothing chosen when its form was sent: the pill takes the invalid look and focus,
  // as the approved prototype does, with no sentence. A choice clears it.
  const [missing, setMissing] = useState(false)
  if (missing && chosen) setMissing(false)

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    const onInvalid = (event: Event) => {
      // The browser's own message would sit on the hidden input; the pill shows the state instead.
      event.preventDefault()
      setMissing(true)
      const first = input.form?.querySelector<HTMLElement>(":invalid:not(form):not(fieldset)")
      if (!first || first === input) triggerRef.current?.focus()
    }
    input.addEventListener("invalid", onInvalid)
    return () => input.removeEventListener("invalid", onInvalid)
  }, [])

  // A form's reset clears the "nothing chosen" look and, uncontrolled, puts the first value back, as a native select does.
  useEffect(() => {
    const form = inputRef.current?.form
    if (!form) return
    const reset = () => {
      setMissing(false)
      if (!controlled) setInner(defaultValue)
    }
    form.addEventListener("reset", reset)
    return () => form.removeEventListener("reset", reset)
  }, [controlled, defaultValue])

  return (
    <BaseSelect.Root
      items={options}
      value={current}
      onValueChange={(next) => {
        if (typeof next !== "string") return
        if (!controlled) setInner(next)
        onValueChange?.(next)
      }}
      name={name}
      inputRef={inputRef}
      required={required}
      disabled={disabled}
      modal={false}
      onOpenChange={(open) => {
        if (!open || !byPointer.current) return
        byPointer.current = false
        // As the prototype, a list a click opened marks the chosen item, or the first. Not after a key:
        // the key's release would land on that item and choose it.
        requestAnimationFrame(() => {
          const list = listRef.current
          if (!list || list.querySelector("[data-highlighted]")) return
          list.querySelector<HTMLElement>("[role=option][data-selected]:not([data-disabled]), [role=option]:not([data-disabled])")?.focus({ preventScroll: true })
        })
      }}
    >
      <BaseSelect.Trigger
        ref={(el: HTMLButtonElement | null) => {
          triggerRef.current = el
          if (typeof ref === "function") ref(el)
          else if (ref) ref.current = el
        }}
        id={id}
        aria-label={aria["aria-label"]}
        aria-labelledby={aria["aria-labelledby"]}
        aria-describedby={aria["aria-describedby"]}
        // The caller's own invalid state wins; otherwise "required and nothing chosen" after a send.
        aria-invalid={(invalid ?? (aria["aria-invalid"] === undefined ? missing : aria["aria-invalid"] === true || aria["aria-invalid"] === "true")) || undefined}
        data-empty={chosen ? undefined : ""}
        data-fit={fit && size === "field" ? "" : undefined}
        onPointerDown={() => {
          byPointer.current = true
        }}
        onKeyDown={() => {
          byPointer.current = false
        }}
        className={cn(size === "chip" ? "kit-sel kit-sel-chip" : "kit-field kit-sel", className)}
      >
        {prefix && <span className="kit-sel-pre">{prefix}</span>}
        <span className="kit-sel-v">{chosen ? (valueText ?? chosen.label) : placeholder}</span>
        <Icon name="down" size={16} className="kit-sel-chev" />
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner side="bottom" align={align ?? (size === "chip" ? "end" : "start")} sideOffset={6} collisionPadding={12} alignItemWithTrigger={false} className="kit-up-pos">
          <BaseSelect.Popup className={cn("kit-up kit-sel-pop", size === "chip" && "kit-sel-pop-chip")} data-fit={fit && size === "field" ? "" : undefined}>
            {placeholder && (
              <p className="kit-sel-head" aria-hidden="true">
                {placeholder}
              </p>
            )}
            <BaseSelect.List ref={listRef} className="kit-sel-list">
              {options.map((option) => (
                <BaseSelect.Item key={option.value} value={option.value} label={option.label} disabled={option.disabled} className="kit-sel-o">
                  <span className="kit-sel-ot">
                    <BaseSelect.ItemText>{option.label}</BaseSelect.ItemText>
                    {option.hint && <small>{option.hint}</small>}
                  </span>
                  <Icon name="check" size={18} />
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  )
}
