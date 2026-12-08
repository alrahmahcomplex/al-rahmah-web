"use client"

import { useLayoutEffect, useRef, type ReactNode } from "react"

import { Icon } from "@/components/icons"
import { copyText } from "@/lib/clipboard"
import { cn } from "@/lib/utils"

import "./agents-parts.css"
import "./kit.css"
import "./message-box.css"
import { TextArea } from "./text-area"
import { toast } from "./toast"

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
    if (await copyText(value)) {
      toast(copiedMessage, { tone: "good" })
    } else {
      ref.current?.focus()
      ref.current?.select()
      toast(copyFailedMessage, { tone: "bad" })
    }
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
 * a Lavender Whisper block with the Share and Copy buttons under it (the
 * Discount code app). `live` reads it out again when another message is
 * picked in its place.
 */
export function MessageText({ live, lang, className, children }: { live?: boolean; lang?: string; className?: string; children: ReactNode }) {
  return (
    <p className={cn("kit-msgtext", className)} lang={lang} aria-live={live ? "polite" : undefined}>
      {children}
    </p>
  )
}
