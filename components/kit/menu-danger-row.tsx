import type { ReactNode } from "react"

import { Icon, type IconName } from "@/components/icons"

import "./kit.css"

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
