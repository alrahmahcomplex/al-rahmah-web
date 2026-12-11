"use client"

import type { InputHTMLAttributes, Ref } from "react"

import { Icon, type IconName } from "@/components/icons"
import { cn } from "@/lib/utils"

// The boxes of the sign-in card (#264; #508 moved them into the kit as they
// look): a 44px pill with a 1px Indigo line at 30%, a 16px indigo icon, then
// the label as the placeholder. A visually hidden <label> names the box for
// screen readers and keeps its name after the placeholder disappears. The
// card's submit is the kit Go button, wide with the chevron. Sign-in, Forgot
// password, the expired-link request and the staff invite's Set password use them.

const INPUT =
  "h-11 w-full rounded-full border border-gf-indigo/30 bg-gf-paper pl-10 pr-4 text-base text-gf-ink outline-none transition-colors placeholder:text-gf-quiet focus:border-gf-indigo"

type FieldProps = { id: string; label: string; ref?: Ref<HTMLInputElement> } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "id" | "placeholder" | "className"
>

/** A sign-in box with an icon at its start ("Email or mobile number"). */
export function SignInField({ id, label, icon, name, ...input }: FieldProps & { icon: IconName }) {
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4">
        <Icon name={icon} size={16} />
      </div>
      <input id={id} name={name ?? id} placeholder={label} className={INPUT} {...input} />
    </div>
  )
}

/**
 * The sign-in card's password box, with the lock. With `onToggle` it carries
 * the show/hide eye; `shown` belongs to the form, so every password box on it
 * shows or hides together.
 */
export function SignInPasswordField({
  id,
  label,
  shown,
  onToggle,
  toggleLabels,
  ...input
}: FieldProps & { shown: boolean; onToggle?: () => void; toggleLabels?: { show: string; hide: string } }) {
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4">
        <Icon name="lock" size={16} />
      </div>
      <input id={id} name={id} type={shown ? "text" : "password"} placeholder={label} className={cn(INPUT, "pr-10")} {...input} />
      {onToggle && toggleLabels && (
        <button
          type="button"
          onClick={onToggle}
          aria-label={shown ? toggleLabels.hide : toggleLabels.show}
          aria-pressed={shown}
          data-icon-host=""
          className="absolute inset-y-0 right-0 flex items-center pr-4 focus:outline-none"
        >
          <Icon name={shown ? "eye-off" : "eye"} size={18} />
        </button>
      )}
    </div>
  )
}
