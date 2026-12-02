"use client"

import { useRouter, useSelectedLayoutSegments } from "next/navigation"
import { useMemo, useState, type ReactNode } from "react"

import { NewShell } from "@/app/staff/_new-shell/new-shell"
import type { ShellItem, ShellSections } from "@/app/staff/shell-types"
import { Icon } from "@/components/icons"
import { Button, Field, Popover } from "@/components/kit"
import { PART_GROUPS, partsIn } from "@/lib/design-site/catalog"

import { useDesignBase, useDesignPage } from "./design-href"
import { PartSearch } from "./part-search"

// The design site's frame (prototype v6): the staff shell, the site's
// signature, with the design pages in its sidebar, the parts search and the
// lock pill in the top bar. Since the design docs (29 Nov 2026) every part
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
      trigger={
        <button type="button" className="ns-me" data-icon-host="">
          <i aria-hidden="true" data-icon-host="indigo">
            <Icon name="lock" size={16} featured />
          </i>
          <span>
            <b>Open</b>
            <small>For 30 days</small>
          </span>
        </button>
      }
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

export function DesignShell({ children }: { children: ReactNode }) {
  const router = useRouter()
  const base = useDesignBase()
  const kit = base || "/"
  const rules = `${base}/rules`
  const connect = `${base}/connect`
  // The page on screen, from the route itself: the same on design.'s short addresses and under /design.
  const [section, page] = useSelectedLayoutSegments()
  const onStart = section === undefined
  const [query, setQuery] = useState("")
  const groups = useMemo(() => sectionsUnder(base), [base])

  const items: ShellItem[] = [
    { href: kit, label: "Design system", group: "Pages", iconName: "house" },
    { href: rules, label: "Rules", group: "Pages", iconName: "audit" },
    { href: connect, label: "Connect an AI", group: "Pages", iconName: "link" },
  ]

  return (
    <PartSearch.Provider value={query}>
      <NewShell
        shellApp="design"
        items={items}
        groups={GROUPS}
        sections={{ href: kit, groups, current: section === "parts" ? page : undefined }}
        currentHref={section === "connect" ? connect : section === "rules" ? rules : kit}
        brandSubtitle="Design system"
        navLabel="Design system"
        bell={null}
        canSearch={false}
        folded={false}
        sidebarWidth={null}
        topBarEnd={
          <>
            <form
              role="search"
              aria-label="Design system"
              className="ns-search"
              onSubmit={(event) => {
                event.preventDefault()
                if (!onStart) router.push(kit)
              }}
            >
              <Field
                size="search"
                icon="search"
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  if (!onStart && event.target.value.trim()) router.push(kit)
                }}
                placeholder="Search a part or a colour"
                aria-label="Search the design system"
              />
            </form>
            <span className="ns-spacer" />
            <LockPill />
          </>
        }
      >
        {children}
      </NewShell>
    </PartSearch.Provider>
  )
}
