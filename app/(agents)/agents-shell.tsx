"use client"

import { usePathname, useSearchParams } from "next/navigation"
import { Suspense, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react"
import { useFormStatus } from "react-dom"

import { signOutLocalAndReturn } from "@/app/actions/session"
import {
  AccountMenu,
  AccountMenuLabel,
  AccountMenuRule,
  AccountMenuSignOut,
  BellFrame,
  BellLine,
  Button,
  CodeText,
  copyWithToast,
  Field,
  KeyValueList,
  ListRow,
  MenuProfileRow,
  PopoverRows,
  ProfileHeader,
  Shell,
  Sheet,
  TopBarHomeOrBack,
  TopBarSearchForm,
  type ShellItem,
} from "@/components/kit"
import { LanguageSwitch } from "@/components/brand/language-switch"
import { initials } from "@/lib/format"
import type { Language } from "@/lib/language"
import type { AgentRecentChange } from "@/lib/services/agent-students"

import "./agents.css"
import { countUnreadRecent, openedAtFor, readLastOpenedAt, subscribeLastOpenedAt, writeLastOpenedAt } from "@/components/kit/shell/bell-seen"
import { ACCOUNT_COPY, AGENTS_COPY, DISCOUNT_COPY, STUDENTS_COPY } from "./copy"

const SSR_BELL_SNAPSHOT = "__ssr__"
// The agents' two rows sit in one unnamed group.
const GROUPS = [""] as const

function AgentsSearchForm({ placeholder, query }: { placeholder: string; query: string }) {
  const [typed, setTyped] = useState(query)
  const [typedFor, setTypedFor] = useState(query)
  if (typedFor !== query) {
    setTypedFor(query)
    setTyped(query)
  }
  return (
    <TopBarSearchForm action="/students">
      <Field
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        size="search"
        icon="search"
        name="q"
        placeholder={placeholder}
        aria-label={placeholder}
        autoComplete="off"
        maxLength={100}
      />
    </TopBarSearchForm>
  )
}

function StudentsAwareSearch({ placeholder }: { placeholder: string }) {
  const onStudents = usePathname() === "/students"
  const params = useSearchParams()
  const query = onStudents ? (params.get("q") ?? "") : ""
  return <AgentsSearchForm placeholder={placeholder} query={query} />
}

export function AgentsBell({ language, recent }: { language: Language; recent: readonly AgentRecentChange[] }) {
  const copy = AGENTS_COPY[language]
  const studentsCopy = STUDENTS_COPY[language]
  const [open, setOpen] = useState(false)
  const lastOpenedAt = useSyncExternalStore(subscribeLastOpenedAt, readLastOpenedAt, () => SSR_BELL_SNAPSHOT)

  const unread = lastOpenedAt === SSR_BELL_SNAPSHOT ? 0 : countUnreadRecent(recent, lastOpenedAt)

  function markAllSeen() {
    const next = openedAtFor(recent, lastOpenedAt === SSR_BELL_SNAPSHOT ? null : lastOpenedAt)
    if (next) writeLastOpenedAt(next)
  }

  function closeOnLink(event: MouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("a")) setOpen(false)
  }

  return (
    <BellFrame
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) markAllSeen()
      }}
      label={unread > 0 ? `${copy.newsTitle} (${unread})` : copy.newsTitle}
      title={copy.newsTitle}
      closeLabel={studentsCopy.close}
      count={unread}
    >
      {recent.length === 0 ? (
        <BellLine>{copy.noNews}</BellLine>
      ) : (
        <PopoverRows onClick={closeOnLink}>
          {recent.map((item) => (
            <ListRow
              key={item.id}
              icon="applicants"
              title={item.name}
              caption={`${studentsCopy.statuses[item.status]} · ${copy.ago(item.days)}`}
              href={`/students/${item.id}`}
            />
          ))}
        </PopoverRows>
      )}
    </BellFrame>
  )
}

function ConfirmSignOutButton({ label }: { label: string }) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant="bad" size="wide" pending={pending}>
      {label}
    </Button>
  )
}

export type AgentsShellProfile = {
  fullName: string
  code: string
  phone: string | null
  referralUrl: string | null
}

function AgentsMenu({ language, profile }: { language: Language; profile: AgentsShellProfile | null }) {
  const copy = AGENTS_COPY[language]
  const account = ACCOUNT_COPY[language]
  const share = DISCOUNT_COPY[language]
  const studentsCopy = STUDENTS_COPY[language]
  const [menuOpen, setMenuOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [signOutOpen, setSignOutOpen] = useState(false)
  const [prevLanguage, setPrevLanguage] = useState(language)
  if (prevLanguage !== language) {
    setPrevLanguage(language)
    if (menuOpen) setMenuOpen(false)
  }

  async function copyReferralLink() {
    if (!profile?.referralUrl) return
    await copyWithToast(profile.referralUrl, share.copied, share.copyFailed)
  }

  return (
    <>
      <AccountMenu label={copy.menu} closeLabel={studentsCopy.close} open={menuOpen} onOpenChange={setMenuOpen}>
        {profile && (
          <>
            <MenuProfileRow
              initials={initials(profile.fullName)}
              name={profile.fullName}
              subtitle={profile.code}
              onClick={() => {
                setMenuOpen(false)
                setProfileOpen(true)
              }}
            />
            <AccountMenuRule />
          </>
        )}
        <AccountMenuLabel>{copy.language}</AccountMenuLabel>
        <LanguageSwitch language={language} className="ag-lsw" />
        <AccountMenuRule />
        <AccountMenuSignOut
          onClick={() => {
            setMenuOpen(false)
            setSignOutOpen(true)
          }}
        >
          {account.signOut}
        </AccountMenuSignOut>
      </AccountMenu>

      {profile && (
        <Sheet
          open={profileOpen}
          onOpenChange={setProfileOpen}
          title={<ProfileHeader initials={initials(profile.fullName)} title={copy.profileTitle} />}
          closeLabel={studentsCopy.close}
          foot={
            profile.referralUrl ? (
              <Button size="wide" icon="copy" onClick={copyReferralLink}>
                {share.copy}
              </Button>
            ) : undefined
          }
        >
          <KeyValueList
            items={[
              { key: copy.fullName, value: profile.fullName },
              ...(profile.phone ? [{ key: copy.mobile, value: profile.phone }] : []),
              { key: studentsCopy.yourCode, value: <CodeText>{profile.code}</CodeText> },
            ]}
          />
          {profile.referralUrl && (
            <>
              <p className="ag-profile-link-label">{share.linkLabel}</p>
              <p className="ag-link-box">{profile.referralUrl}</p>
            </>
          )}
        </Sheet>
      )}

      <Sheet
        open={signOutOpen}
        onOpenChange={setSignOutOpen}
        title={copy.outQuestion}
        hint={copy.outBody}
        closeLabel={studentsCopy.close}
        foot={
          <>
            <form action={signOutLocalAndReturn} className="ag-signout-form">
              <input type="hidden" name="back" value="/auth" />
              <ConfirmSignOutButton label={account.signOut} />
            </form>
            <Button variant="ghost" size="wide" onClick={() => setSignOutOpen(false)}>
              {copy.stay}
            </Button>
          </>
        }
      />
    </>
  )
}

export function AgentsShell({
  language,
  limited,
  profile,
  recent,
  folded,
  sidebarWidth,
  children,
}: {
  language: Language
  limited: boolean
  profile: AgentsShellProfile | null
  recent: readonly AgentRecentChange[]
  folded: boolean
  sidebarWidth: number | null
  children: ReactNode
}) {
  const pathname = usePathname()
  const copy = AGENTS_COPY[language]

  const items: ShellItem[] = [
    { href: "/home", label: copy.navHome, group: "", iconName: "school" },
    ...(limited ? [] : [{ href: "/students", label: copy.navStudents, group: "" as const, iconName: "applicants" as const }]),
  ]

  const currentHref = pathname.startsWith("/students") ? "/students" : "/home"
  const backFallbackHref = pathname.startsWith("/students/") ? "/students" : "/home"

  const topBar = (
    <>
      <TopBarHomeOrBack
        onHome={pathname === "/home"}
        homeHref="/home"
        homeLabel={copy.navHome}
        backLabel={copy.back}
        backFallbackHref={backFallbackHref}
      />
      {!limited && (
        <Suspense fallback={<AgentsSearchForm placeholder={copy.topSearch} query="" />}>
          <StudentsAwareSearch placeholder={copy.topSearch} />
        </Suspense>
      )}
      <span className="ns-spacer" />
      {!limited && <AgentsBell language={language} recent={recent} />}
      <AgentsMenu language={language} profile={profile} />
    </>
  )

  return (
    <Shell
      site="agents"
      lang={language}
      items={items}
      groups={GROUPS}
      brandSubtitle={copy.codeTitle}
      navLabel={copy.menu}
      current={currentHref}
      folded={folded}
      sidebarWidth={sidebarWidth}
      topBar={topBar}
    >
      {children}
    </Shell>
  )
}
