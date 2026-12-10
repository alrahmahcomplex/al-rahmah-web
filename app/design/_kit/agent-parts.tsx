"use client"

import { useState } from "react"

import {
  Attempt,
  Button,
  Card,
  CardStack,
  CodeChip,
  CompareGrid,
  FieldStack,
  FilterMenu,
  KeyValueList,
  ListRow,
  MenuProfileRow,
  PopHead,
  ProfileHeader,
  Sheet,
  StepTrack,
  StepTrackStopped,
  TextLink,
  toast,
  TopBarHomeOrBack,
  WideOrRoundButton,
} from "@/components/kit"
import { PUBLIC_ORIGIN } from "@/lib/site-hosts"

import { useDesignPage } from "../design-href"

// Kit parts introduced for the agents app (#539, prototype v5). Every part is
// built in components/kit/ and showcased here before any screen uses it
// (DESIGN.md, The Kit First Rule). Fixture data only. Links stay on the
// Design system page, wherever it is served.

const FILTER_OPTIONS = [
  { value: "all", label: "All", count: 24 },
  { value: "Applied", label: "Applied", count: 8 },
  { value: "Visited", label: "Visited", count: 4 },
  { value: "Interviewed", label: "Interviewed", count: 5 },
  { value: "Enrolled", label: "Enrolled", count: 4 },
  { value: "Declined", label: "Declined", count: 3 },
  { value: "Empty", label: "With none", count: 0, disabled: true },
] as const

const DEMO_STEPS = [
  { label: "Applied", state: "done" },
  { label: "Visited", state: "done" },
  { label: "Interviewed", state: "current" },
  { label: "Enrolled", state: "upcoming" },
] as const

export function FilterMenuCard() {
  const [step, setStep] = useState("all")
  const current = FILTER_OPTIONS.find((o) => o.value === step) ?? FILTER_OPTIONS[0]
  return (
    <Card stack id="filter-menu" title="Filter menu with counts">
      <div className="kp-rowx">
        <FilterMenu label="Filter" currentLabel={current.label} value={step} active={step !== "all"} options={FILTER_OPTIONS} onSelect={setStep} />
        <p className="kit-spec">
          Showing: <b>{current.label}</b> ({current.count})
        </p>
      </div>
      <p className="kit-spec">
        A 40px round filter button with an orange dot pip while a filter is active. Opens a radio menu with counts and a check mark; zero-count items stay visible and disabled.
      </p>
    </Card>
  )
}

export function CodeChipCard() {
  return (
    <Card stack id="code-chip" title="Code chip with copy">
      <div className="kp-rowx">
        <CodeChip
          code="ABC-123"
          prefix="Your code"
          copyValue={`${PUBLIC_ORIGIN}/apply?ref=ABC-123`}
          copyLabel="Copy link"
          copiedMessage="Link copied"
          copyFailedMessage="Could not copy"
        />
      </div>
      <p className="kit-spec">Outlined pill carrying the monospace Discount code and a round copy button that copies the referral link.</p>
    </Card>
  )
}

export function TopBarSwapCard() {
  const page = useDesignPage()
  const [onHome, setOnHome] = useState(true)
  return (
    <Card stack id="top-bar-swap" title="Top bar logo and back swap">
      <div className="kp-rowx">
        <TopBarHomeOrBack onHome={onHome} homeHref={page} homeLabel="Home" backLabel="Back" phoneOnlyLogo={false} onBack={() => setOnHome(true)} />
        <Button variant="ghost" size="small" onClick={() => setOnHome((v) => !v)}>
          {onHome ? "Show Back button" : "Show Home logo"}
        </Button>
      </div>
      <p className="kit-spec">On Home, a 40px round logo link (hidden on wide screens when the sidebar shows it); on every other page, a 40px Back button.</p>
    </Card>
  )
}

export function ProfileRowCard() {
  const [profileOpen, setProfileOpen] = useState(false)
  return (
    <Card stack id="profile-row" title="Menu profile row and profile sheet">
      <div role="menu" aria-label="Account preview">
        <MenuProfileRow initials="AK" name="Amina Kassim" subtitle="ABC-123" onClick={() => setProfileOpen(true)} />
      </div>
      <p className="kit-spec">Tap the profile row to open the Profile sheet with key-value details and the referral link.</p>
      <Sheet
        open={profileOpen}
        onOpenChange={setProfileOpen}
        title={<ProfileHeader initials="AK" title="Your profile" />}
        closeLabel="Close"
        foot={
          <Button
            size="wide"
            icon="copy"
            onClick={() => {
              setProfileOpen(false)
              toast("Link copied", { tone: "good" })
            }}
          >
            Copy link
          </Button>
        }
      >
        <KeyValueList
          items={[
            { key: "Full name", value: "Amina Kassim" },
            { key: "Mobile number", value: "0712 345 123" },
            { key: "Your code", value: <code>ABC-123</code> },
          ]}
        />
      </Sheet>
    </Card>
  )
}

export function StepTrackCard() {
  return (
    <Card stack id="step-track" title="Vertical step track">
      <StepTrack label="Student progress" steps={DEMO_STEPS} />
      <p className="kit-spec">Completed steps hold a green check; the current step highlights in orange; upcoming steps stay muted.</p>
    </Card>
  )
}

/** A student's stopped steps on the agents' app, the one StepTrackStopped (#508, a part used once gets its own card). */
export function DeclinedStepCard() {
  return (
    <Card stack id="declined-step" title="Stopped step track">
      <CardStack>
        <StepTrackStopped title="Declined" reason="Did not pass the interview" />
        <p className="kit-spec">
          <code>StepTrackStopped</code>: in place of the track when the steps stopped, the word large in red and why under it, as one block in the card&apos;s
          stack. Used on one screen: a student on the agents&apos; app.
        </p>
      </CardStack>
    </Card>
  )
}

export function LinkRowsCard() {
  const page = useDesignPage()
  return (
    <Card stack id="link-rows" title="Link-row list">
      <ListRow inset icon="followups" title="Faraji Juma Mwita · STD 3" caption="Remind the family about the interview." href={page} />
      <ListRow inset title="Asha Hamisi Ally" caption="FORM 1 · Interviewed" href={page} />
      <p className="kit-spec">Whole rows act as links with a right chevron and inset hover pill, with no per-row buttons.</p>
    </Card>
  )
}

export function CompareGridCard() {
  return (
    <Card stack id="compare-grid" title="Typed beside on record">
      <FieldStack className="kp-col">
        <Attempt>
          <CompareGrid
            heads={["Typed", "On record"]}
            rows={[
              { label: "Name", left: "ASHA MUSA", right: "ASHA MUSA" },
              { label: "Email", left: "asha.m@example.com", right: null, differs: true },
              { label: "Mobile", left: "0712 345 678", right: "0712 345 687", differs: true },
            ]}
          />
          <p className="kit-spec">Claimed 3 Dec 2026, 10:42</p>
        </Attempt>
        <Attempt>
          <CompareGrid heads={["Typed", "On record"]} rows={[{ label: "Name", left: "ASHA MUSSA", right: "ASHA MUSA", differs: true }]} />
        </Attempt>
      </FieldStack>
      <p className="kit-spec">
        <code>CompareGrid</code>: what someone typed beside what is on record, 13.5px; the row names in Slate Quiet, the values in 600 under quiet heads, a typed
        value that differs in Sunrise Deep, a value not on record a quiet None. <code>Attempt</code> holds one attempt, its parts 10px apart; the next starts
        under a dashed line. Used on one screen: an email claim in a Marketing Agent&apos;s sheet.
      </p>
    </Card>
  )
}

export function PopHeadCard() {
  return (
    <Card stack id="pop-head" title="Line at a filter's top">
      <FieldStack className="kp-col">
        <PopHead action={<TextLink onClick={() => toast("Change opens the standard discount sheet")}>Change</TextLink>}>
          Standard <b className="kit-num">TZS 10,000</b>
        </PopHead>
      </FieldStack>
      <p className="kit-spec">
        <code>PopHead</code>: words in 14px Ink Soft with a figure in 600 Ink, a TextLink at the right and a Mist line under it, above a column filter&apos;s list.
        Used on one screen: the standard discount with Change on Marketing Agents&apos; Discount column.
      </p>
    </Card>
  )
}

export function WideOrRoundButtonCard() {
  return (
    <Card stack id="wide-or-round-button" title="Words or a round icon">
      <div className="kp-rowx">
        <WideOrRoundButton icon="info" onClick={() => toast("Details open in a side sheet")}>
          Details
        </WideOrRoundButton>
      </div>
      <p className="kit-spec">
        <code>WideOrRoundButton</code>: a ghost button with its icon and words on a computer; under 720px only its 40px round icon button, named by the same
        words. Narrow the window to see it swap. Used on one screen: Details on a Marketing Agent&apos;s record page.
      </p>
    </Card>
  )
}
