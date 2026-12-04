"use client"

import { Icon } from "@/components/icons"
import { cn } from "@/lib/utils"

import "./agents-parts.css"
import "./kit.css"
import { toast } from "./toast"

export type CodeChipProps = {
  /** Monospace code shown in the chip (e.g. "ABC-123"). */
  code: string
  /** Screen-reader prefix before the code (e.g. "Your code" / "Code yako"). */
  prefix: string
  /** Text copied to the clipboard when the copy icon is pressed (typically the referral link). */
  copyValue: string | null
  /** Accessible label and tooltip for the copy button. */
  copyLabel: string
  copiedMessage: string
  copyFailedMessage: string
  className?: string
}

/**
 * The code chip's 30px round copy button on its own, for a code shown
 * elsewhere, such as the key facts strip. It copies `value` and says so in a
 * toast. An icon host: the copy icon's back page turns orange on hover (#507).
 */
export function CopyButton({ value, label, copiedMessage, copyFailedMessage }: { value: string; label: string; copiedMessage: string; copyFailedMessage: string }) {
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value)
      toast(copiedMessage, { tone: "good" })
    } catch {
      toast(copyFailedMessage, { tone: "bad" })
    }
  }
  return (
    <button type="button" className="kit-code-copy" aria-label={label} title={label} data-icon-host="" onClick={handleCopy}>
      <Icon name="copy" size={16} />
    </button>
  )
}

/**
 * Outlined code pill with a 30px round copy icon button (prototype v5, #539).
 */
export function CodeChip({ code, prefix, copyValue, copyLabel, copiedMessage, copyFailedMessage, className }: CodeChipProps) {
  return (
    <p className={cn("kit-code-chip", className)}>
      <span className="sr-only">{prefix} </span>
      <b>{code}</b>
      {copyValue && <CopyButton value={copyValue} label={copyLabel} copiedMessage={copiedMessage} copyFailedMessage={copyFailedMessage} />}
    </p>
  )
}
