import type { ReactNode } from "react"

import { Icon, type IconName } from "@/components/icons"

import "./kit.css"

/** A Lavender Mist line between a menu's parts: the account menu, and the public brand menu above Clear the whole form. */
export function AccountMenuRule() {
  return <hr className="kit-acct-hr" />
}

/** A quiet name over a control in a menu ("Language"); `icon` sets a 16px icon before it in the label's Ink Soft, as the public brand menu's globe. */
export function AccountMenuLabel({ icon, children }: { icon?: IconName; children: ReactNode }) {
  return (
    <p className="kit-acct-label" data-icon={icon ? "" : undefined} data-icon-tone={icon ? "inherit" : undefined}>
      {icon && <Icon name={icon} size={16} />}
      {children}
    </p>
  )
}

/**
 * The red row at the foot of a menu: Sign out in the account menu, Clear the
 * whole form in the public brand menu (#508, owner 2026-12-10). The 18px
 * icon and the words in Red, Red Tint on hover, the kit focus outline.
 * `menuItem` when it sits in a `role="menu"`.
 */
export function MenuDangerRow({ icon, menuItem, onClick, children }: { icon: IconName; menuItem?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" role={menuItem ? "menuitem" : undefined} className="kit-danger-row" data-icon-tone="inherit" onClick={onClick}>
      <Icon name={icon} size={18} />
      <span>{children}</span>
    </button>
  )
}
