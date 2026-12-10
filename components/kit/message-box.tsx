"use client"

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react"

import { Icon } from "@/components/icons"
import { cn } from "@/lib/utils"

import "./agents-parts.css"
import { copyWithToast } from "./copy-with-toast"
import "./kit.css"
import "./message-box.css"
import { TextArea } from "./text-area"

export type MessageBoxProps = {
  id: string
  /** The message, which the person can change before sending it. */
  value: string
  onChange: (value: string) => void
  /** The copy button's name and tooltip ("Copy message"). */
  copyLabel: string
  copiedMessage: string
  /** Said when the browser refuses the clipboard; the message is then selected so it can be copied by hand. */
  copyFailedMessage: string
  /** The message's language, such as "sw", so a screen reader reads it right. */
  lang?: string
  "aria-label"?: string
  "aria-describedby"?: string
  className?: string
}

/**
 * The message box (DESIGN.md, Inputs; Share promo code, 28 Nov 2026): a
 * ready message to send, in the kit's text area, which grows with the text
 * so it never scrolls inside a sheet. The code block's round copy button sits
 * in its top-right corner. When the browser refuses the clipboard, the
 * message is selected so it can be copied by hand.
 */
export function MessageBox({ id, value, onChange, copyLabel, copiedMessage, copyFailedMessage, lang, className, ...aria }: MessageBoxProps) {
  const ref = useRef<HTMLTextAreaElement>(null)

  // Grows with the text: the height the text needs, measured after each
  // change and whenever the box gets narrower or wider (a turned phone).
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    const fit = () => {
      box.style.height = "auto"
      box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`
    }
    fit()
    if (typeof ResizeObserver === "undefined") return
    let width = box.clientWidth
    const watch = new ResizeObserver(() => {
      if (box.clientWidth === width) return
      width = box.clientWidth
      fit()
    })
    watch.observe(box)
    return () => watch.disconnect()
  }, [value])

  async function copy() {
    await copyWithToast(value, copiedMessage, copyFailedMessage, ref.current)
  }

  return (
    <div className={cn("kit-msgbox", className)}>
      <TextArea
        ref={ref}
        id={id}
        rows={3}
        lang={lang}
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={aria["aria-label"]}
        aria-describedby={aria["aria-describedby"]}
      />
      <button type="button" className="kit-code-copy" data-icon-host="" aria-label={copyLabel} title={copyLabel} onClick={copy}>
        <Icon name="copy" size={16} />
      </button>
    </div>
  )
}

/**
 * A ready message shown as it will be sent, which the person can't change:
 * a Lavender Whisper block that keeps the message's line breaks and scrolls
 * inside past 24rem. The agents' share and reminder messages, and the
 * record's WhatsApp invitation, result message and SMS. `live` reads it out
 * again when another message is picked in its place; `label` names it as a
 * group ("SMS text"); `ref` is for a Copy button's `shown`. A message taller
 * than the box takes keyboard focus, with the focus ring, so the keyboard can
 * scroll it; with a `label` it is then a region of that name.
 */
export function MessageText({
  live,
  lang,
  label,
  className,
  ref,
  children,
}: {
  live?: boolean
  lang?: string
  label?: string
  className?: string
  ref?: Ref<HTMLParagraphElement>
  children: ReactNode
}) {
  const box = useRef<HTMLParagraphElement | null>(null)
  const [scrolls, setScrolls] = useState(false)
  const setRefs = useCallback(
    (node: HTMLParagraphElement | null) => {
      box.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [ref],
  )
  useLayoutEffect(() => {
    const node = box.current
    if (!node) return
    const measure = () => setScrolls(node.scrollHeight > node.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [children])
  return (
    <p
      ref={setRefs}
      className={cn("kit-msgtext", className)}
      lang={lang}
      role={label ? (scrolls ? "region" : "group") : undefined}
      aria-label={label}
      aria-live={live ? "polite" : undefined}
      tabIndex={scrolls ? 0 : undefined}
    >
      {children}
    </p>
  )
}

/**
 * A labelled ready message (#508 step 2): the `label` in Small ("Read this
 * to each family:", "SMS to 0712 345 123"), then the words in the message
 * block, 6px down. Switch a code back on, Change an agent's discount, and
 * the messages in Home's Activity log sheets, and the result SMS to send by
 * hand on the applicant record. `ref` is the message's, for a Copy button's
 * `shown`; `name` names the message for a screen reader ("SMS text"), as
 * MessageText's `label`.
 */
export function ReadOut({ label, name, lang, ref, children }: { label: ReactNode; name?: string; lang?: string; ref?: Ref<HTMLParagraphElement>; children: ReactNode }) {
  return (
    <div className="kit-readout">
      <p className="kit-small">{label}</p>
      <MessageText ref={ref} lang={lang} label={name}>
        {children}
      </MessageText>
    </div>
  )
}
