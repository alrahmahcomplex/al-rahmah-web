"use client"

import Image from "next/image"
import Link from "next/link"
import { Component, Fragment, useState, type ReactNode, type Ref } from "react"

import { Icon } from "@/components/icons"

import { groupNav } from "../navigation"
import type { ShellItem, ShellSections } from "../shell-types"
import { SidebarSections } from "./sidebar-sections"

type SidebarProps = {
  items: ShellItem[]
  current: string | undefined
  folded?: boolean
  /** Called when an entry is chosen, so the phone drawer can close. */
  onChoose?: () => void
  /** The brand title, which the width code measures. */
  nameRef?: Ref<HTMLDivElement>
  /** Subtitle under "Al-Rahmah Complex". Defaults to "Admissions Portal" for staff. */
  brandSubtitle?: string
  /** Accessible name of the navigation landmark. Defaults to "Staff". */
  navLabel?: string
  /** The groups, in order, for a site other than staff. */
  groups?: readonly string[]
  /** A page's sections, listed under its row. */
  sections?: ShellSections
  /** Tells the sections apart when the sidebar and the drawer both hold them. */
  sectionsId?: string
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
  brandSubtitle = "Admissions Portal",
  navLabel = "Staff",
  groups,
  sections,
  sectionsId = "ns-sections",
}: SidebarProps) {
  const [sectionsOpen, setSectionsOpen] = useState(true)
  return (
    <>
      <div className="ns-head">
        <Image className="ns-logo" src="/brand/logo-round.png" alt="" width={36} height={36} priority />
        <div ref={nameRef} className="ns-name">
          <b>Al-Rahmah Complex</b>
          <small>{brandSubtitle}</small>
        </div>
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
