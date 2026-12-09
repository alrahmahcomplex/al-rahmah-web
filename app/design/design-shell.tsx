"use client"

import { useSelectedLayoutSegments } from "next/navigation"
import { useMemo, useState, type ReactNode } from "react"

import { Button, Highlight, PersonPill, Popover, Shell, TopBarSearch, type ShellItem, type ShellSections, type TopBarSearchAnswer } from "@/components/kit"
import { PART_GROUPS, partMatches, partsIn } from "@/lib/design-site/catalog"
import { searchWords, wordMarks } from "@/lib/staff-search"

import { useDesignBase, useDesignPage } from "./design-href"

// The design site's frame (prototype v6): the staff shell, the site's
// signature, with the design pages in its sidebar, the kit's search box
// over the parts and the lock pill in the top bar. Since the design docs (29 Nov 2026) every part
// has its own page: the parts sit under the Design system row in their
// groups, each a link to its page.

const GROUPS = ["Pages"] as const
// Parts added in the design site round, marked in the sidebar.
const NEW_PARTS = new Set(["password-field", "code-block"])

/** The parts in their groups, each a link to its page under `base`. */
const sectionsUnder = (base: string): ShellSections["groups"] =>
  PART_GROUPS.map((group) => ({
    name: group,
    sections: partsIn(group).map((part) => ({ id: part.id, label: part.title, badge: NEW_PARTS.has(part.id) ? "New" : undefined, href: `${base}/parts/${part.id}` })),
  }))

function LockPill() {
  const [locking, setLocking] = useState(false)
  const page = useDesignPage()
  return (
    <Popover
      size="narrow"
      trigger={<PersonPill icon="lock" name="Open" detail="For 30 days" />}
      title="This browser is open"
      description="It stays open for 30 days. Lock it on a shared computer."
      closeLabel="Close"
    >
      {/* A form, so the browser leaves this page in one step (app/design-api/lock/route.ts). */}
      <form method="post" action="/design-api/lock" onSubmit={() => setLocking(true)}>
        <input type="hidden" name="next" value={page} />
        <Button type="submit" variant="ghost" size="wide" icon="lock" pending={locking}>
          {locking ? "Locking…" : "Lock this browser"}
        </Button>
      </form>
    </Popover>
  )
}

/** The parts whose name, group, summary or files hold every word typed, by group: each opens its page. */
function DesignSearch({ base }: { base: string }) {
  async function search(query: string): Promise<TopBarSearchAnswer> {
    const words = searchWords(query)
    return {
      ok: true,
      groups: PART_GROUPS.map((group) => {
        const parts = partsIn(group).filter((part) => partMatches(part, query))
        return {
          key: group,
          title: group,
          count: parts.length,
          rows: parts.map((part) => ({
            key: part.id,
            href: `${base}/parts/${part.id}`,
            icon: "panel" as const,
            title: <Highlight text={part.title} marks={wordMarks(part.title, words)} />,
            caption: part.summary,
          })),
        }
      }),
    }
  }

  return (
    <TopBarSearch
      areaLabel="Design system"
      label="Search the design system"
      placeholder="Search a part or a colour"
      clearLabel="Clear the search"
      search={search}
      emptyTitle={(query) => `No part matches “${query}”.`}
      emptyHint="Check the spelling, or try a part's name."
      failedTitle="The search could not be run."
      failedHint="Try again in a moment."
    />
  )
}

export function DesignShell({ children }: { children: ReactNode }) {
  const base = useDesignBase()
  const kit = base || "/"
  const rules = `${base}/rules`
  const connect = `${base}/connect`
  // The page on screen, from the route itself: the same on design.'s short addresses and under /design.
  const [section, page] = useSelectedLayoutSegments()
  const groups = useMemo(() => sectionsUnder(base), [base])

  const items: ShellItem[] = [
    { href: kit, label: "Design system", group: "Pages", iconName: "house" },
    { href: rules, label: "Rules", group: "Pages", iconName: "audit" },
    { href: connect, label: "Connect an AI", group: "Pages", iconName: "link" },
  ]

  return (
    <Shell
      site="design"
      items={items}
      groups={GROUPS}
      sections={{ href: kit, groups, current: section === "parts" ? page : undefined }}
      current={section === "connect" ? connect : section === "rules" ? rules : kit}
      brandSubtitle="Design system"
      navLabel="Design system"
      folded={false}
      sidebarWidth={null}
      topBarEnd={
        <>
          <DesignSearch base={base} />
          <span className="ns-spacer" />
          <LockPill />
        </>
      }
    >
      {children}
    </Shell>
  )
}
