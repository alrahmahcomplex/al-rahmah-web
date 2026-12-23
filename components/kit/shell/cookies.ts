// The sidebar as the person left it, kept in cookies so the server renders
// the first paint that way and nothing flashes. The browser writes them when
// the sidebar is folded or resized; app/staff/layout.tsx reads them (never
// the root layout, ADR 0006) through parseSidebarCookies.

// Whether the sidebar is folded to its icons, "1" or "0".
export const SIDEBAR_RAIL_COOKIE = "staff-sidebar-rail"
// The open width the sidebar was dragged to, in whole pixels.
// No cookie means the narrowest width, which the browser measures.
export const SIDEBAR_WIDTH_COOKIE = "staff-sidebar-width"
export const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 365
// How many rows a long list shows a page (25, 50 or 100), as last picked in
// its Rows chip, so the next visit starts there (prototype XmeNSdGyrZk4HWkgc7nJnW
// v13, the owner's answer B). Read by the list's page with parseRows.
export const LIST_ROWS_COOKIE = "staff-list-rows"
// How a standard table looks on this computer, one cookie per table: the
// columns shown, their order, their widths and the rows' height (spec #794,
// #811), only what differs from the defaults, by column key
// (lib/table-board.ts, parseView and writeView). Read by the table's page.
export const LIST_VIEW_COOKIE_PREFIX = "staff-list-view-"
/** The view cookie of one table, such as "staff-list-view-interviews". */
export function listViewCookie(table: string): string {
  return `${LIST_VIEW_COOKIE_PREFIX}${table}`
}

// What the server accepts from the width cookie. The real limits depend on
// the labels and the window, so the browser clamps again to those; this
// range only keeps a broken or edited cookie from drawing a silly first paint.
export const SIDEBAR_WIDTH_BOUNDS = { min: 120, max: 600 } as const

export type SidebarCookies = { folded: boolean; width: number | null }

/** The two sidebar cookies' raw values, read safely: anything unexpected means the default. */
export function parseSidebarCookies(rail: string | undefined, width: string | undefined): SidebarCookies {
  const value = width?.trim() ?? ""
  const pixels = /^\d{1,6}(\.\d+)?$/.test(value) ? Math.round(Number(value)) : NaN
  return {
    folded: rail === "1",
    width: Number.isFinite(pixels) && pixels > 0 ? Math.min(SIDEBAR_WIDTH_BOUNDS.max, Math.max(SIDEBAR_WIDTH_BOUNDS.min, pixels)) : null,
  }
}

/** One cookie's value from a `document.cookie` string, or undefined. */
export function readCookie(cookies: string, name: string): string | undefined {
  for (const part of cookies.split(";")) {
    const at = part.indexOf("=")
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim()
  }
  return undefined
}

/** A cookie the browser keeps for a year on every staff page. */
export function sidebarCookie(name: string, value: string): string {
  return `${name}=${value}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}; samesite=lax`
}

/** Removes a sidebar cookie, so the default applies again. */
export function clearedSidebarCookie(name: string): string {
  return `${name}=; path=/; max-age=0; samesite=lax`
}
