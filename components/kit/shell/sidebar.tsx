"use client"

import Link from "next/link"
import { Component, Fragment, useState, type ReactNode, type Ref } from "react"

import { Icon } from "@/components/icons"

import { BrandLockup } from "../brand-lockup"
import { SidebarSections } from "./sidebar-sections"
import type { ShellItem, ShellSections } from "./types"

type SidebarProps = {
  items: ShellItem[]
  current: string | undefined
  folded?: boolean
  /** Called when an entry is chosen, so the phone drawer can close. */
  onChoose?: () => void
  /** The brand title, which the width code measures. */
  nameRef?: Ref<HTMLDivElement>
  /** Subtitle under "Al-Rahmah Complex" ("Admissions Portal" for staff). */
  brandSubtitle: string
  /** Accessible name of the navigation landmark ("Staff" for staff). */
  navLabel: string
  /** The groups, in order. */
  groups: readonly string[]
  /** A page's sections, listed under its row. */
  sections?: ShellSections
  /** Tells the sections apart when the sidebar and the drawer both hold them. */
  sectionsId?: string
}

/**
 * The entries by group, in the order of `groups` and each group's entries in
 * the order given, leaving out every group with nothing in it.
 */
export function groupNav<T extends { group: string }, G extends string>(entries: readonly T[], groups: readonly G[]): { name: G; entries: T[] }[] {
  return groups.map((name) => ({ name, entries: entries.filter((entry) => entry.group === name) })).filter((group) => group.entries.length > 0)
}

/** The chevron that folds a page's sections, beside its row. */
function SectionsToggle({ id, open, label, onToggle }: { id: string; open: boolean; label: string; onToggle: () => void }) {
  return (
    <button type="button" className="ns-chev" aria-expanded={open} aria-controls={id} aria-label={`${label} sections`} onClick={onToggle}>
      <Icon name="down" size={16} />
    </button>
  )
}

/**
 * The sidebar's contents (DESIGN.md, The sidebar): the logo with "Al-Rahmah
 * Complex" over the app subtitle, then every entry the person may see, in its
 * group. No counts: the bell is the only one (The One Pip Rule).
 */
export function SidebarContent({
  items,
  current,
  folded = false,
  onChoose,
  nameRef,
  brandSubtitle,
  navLabel,
  groups,
  sections,
  sectionsId = "ns-sections",
}: SidebarProps) {
  const [sectionsOpen, setSectionsOpen] = useState(true)
  return (
    <>
      <div className="ns-head">
        <BrandLockup subtitle={brandSubtitle} nameRef={nameRef} />
      </div>
      <nav aria-label={navLabel} className="ns-nav">
        {groupNav(items, groups).map((group) => [
          group.name ? (
            <p key={group.name} className="ns-group">
              <span>{group.name}</span>
            </p>
          ) : null,
          ...group.entries.map((item) => {
            const withSections = sections?.href === item.href && !folded
            const link = (
              <Link
                key={item.href}
                href={item.href}
                className="ns-link"
                data-icon-host=""
                data-has-sections={withSections ? "" : undefined}
                aria-current={item.href === current ? "page" : undefined}
                // Folded, the label is out of sight: the tooltip names the icon.
                title={folded ? item.label : undefined}
                onClick={onChoose}
              >
                <Icon name={item.iconName} size={16} />
                <span className="ns-label" data-label={item.label}>
                  <span className="ns-roll">
                    {item.label}
                    <span className="ns-copy" aria-hidden="true">
                      {item.label}
                    </span>
                  </span>
                </span>
              </Link>
            )
            if (!withSections || !sections) return link
            return (
              <Fragment key={item.href}>
                <div className="ns-link-w">
                  {link}
                  <SectionsToggle id={sectionsId} open={sectionsOpen} label={item.label} onToggle={() => setSectionsOpen((now) => !now)} />
                </div>
                {sectionsOpen && <SidebarSections id={sectionsId} pageHref={sections.href} groups={sections.groups} current={sections.current} onChoose={onChoose} />}
              </Fragment>
            )
          }),
        ])}
      </nav>
    </>
  )
}

/**
 * If the sidebar fails to draw, a plain list of the same links stands in, so
 * every page stays reachable: it scrolls on a short window, and choosing a
 * link closes the phone drawer as the sidebar's own links do.
 */
export class SidebarBoundary extends Component<{ items: ShellItem[]; onChoose?: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error(error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <nav aria-label="Staff" className="ns-plain-nav">
        <ul className="ns-plain">
          {this.props.items.map((item) => (
            <li key={item.href}>
              <Link href={item.href} onClick={this.props.onChoose}>
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    )
  }
}
