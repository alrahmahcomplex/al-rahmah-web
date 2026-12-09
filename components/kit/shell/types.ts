import type { IconName } from "@/components/icons"

// What a site hands the shell (staff, the agents app, the design site).

// One destination: an entry the person may see, with its icon by name.
// No count: the bell is the only one (The One Pip Rule). `group` is one of
// the groups the site passes the shell.
export type ShellItem = { href: string; label: string; group: string; iconName: IconName }

// A page's sections, listed under its row in the sidebar (design site,
// prototype v6): groups that open one at a time, each section a link to the
// card or block with that id on the page. A section with an href is a
// page of its own (the design docs): the link opens that page.
export type ShellSectionGroup = { name: string; sections: { id: string; label: string; badge?: string; href?: string }[] }
// `current` is the id of the section whose page is on screen, when sections are pages.
export type ShellSections = { href: string; groups: ShellSectionGroup[]; current?: string }
