"use client"

import { usePathname } from "next/navigation"

import { Highlight, StatusChip, Tag, TopBarSearch, type ShellItem, type TopBarSearchAnswer, type TopBarSearchGroup } from "@/components/kit"

import { currentNavHref } from "../navigation"
import { searchStaffAppAction } from "./search-actions"
import { orderGroups, pageGroup, type Marked, type SearchViewGroup } from "./search-view"

// The staff app's top bar search: the kit's one search box, fed by the staff
// search on the server, with the app's own pages as a group. The page you
// are on comes first.

function MarkedText({ value }: { value: Marked }) {
  return <Highlight text={value.text} marks={value.marks} />
}

function Caption({ parts }: { parts: Marked[] }) {
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && " · "}
          <MarkedText value={part} />
        </span>
      ))}
    </>
  )
}

function kitGroup(group: SearchViewGroup): TopBarSearchGroup {
  return {
    key: group.area,
    title: group.title,
    count: group.count,
    openIn: group.openIn,
    rows: group.rows.map((row) => ({
      key: row.key,
      href: row.href,
      icon: row.icon,
      title: <MarkedText value={row.title} />,
      caption: <Caption parts={row.caption} />,
      trailing:
        row.tags.length > 0 ? (
          <>
            {row.tags.map((tag) => (tag.status ? <StatusChip key={tag.label} status={tag.status} /> : <Tag key={tag.label} tone={tag.tone ?? "line"}>{tag.label}</Tag>))}
          </>
        ) : undefined,
    })),
  }
}

export function StaffSearch({ pages }: { pages: readonly ShellItem[] }) {
  const pathname = usePathname()
  const current = currentNavHref(pathname, pages.map((page) => page.href))

  async function search(query: string): Promise<TopBarSearchAnswer> {
    const answer = await searchStaffAppAction(query)
    if (!answer.ok) return { ok: false }
    const pagesGroup = pageGroup(query, pages)
    return { ok: true, groups: orderGroups(pagesGroup ? [...answer.groups, pagesGroup] : answer.groups, current).map(kitGroup) }
  }

  return (
    <TopBarSearch
      areaLabel="Staff app"
      label="Search the staff app"
      placeholder="Search a student, an agent code, or something else"
      clearLabel="Clear the search"
      search={search}
      emptyTitle={(query) => `Nothing matches “${query}”.`}
      emptyHint="Check the spelling, or try part of a name or a code."
      failedTitle="The search could not be run."
      failedHint="Try again in a moment."
    />
  )
}
