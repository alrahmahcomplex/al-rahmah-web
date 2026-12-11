"use client"

import { useId, useRef, useState, type FormEvent } from "react"

import {
  AgentCodeBox,
  CallOffice,
  CodeBox,
  ConfirmationNumber,
  FatherNameBoxes,
  FieldError,
  FullNameBox,
  hasTwoNames,
  PersonNameBoxes,
  StudentNameBoxes,
  type ConfirmationNumberHandle,
  type ConfirmationResult,
} from "@/components/guided-form"
import { Accordion, Avatar, AvatarGroup, type AvatarTone, Button, Card, FieldStack, IconDisc, InitialsDisc, Note, Pagination, RoundButton, StepSlider, SubHeading, Tabs, TabSwitch, TextLink, Timeline, type TimelineItem, Tooltip } from "@/components/kit"

// The parts the owner picked on prototype v38's Design system page (#402),
// with the prototype's own example words. Nothing is saved.

const NAME_LABELS = { first: "First name", middle: "Middle name", last: "Last name" }
const RECORD_TABS = ["Overview", "Interview", "School fee", "Follow-ups"]
const SAVED_YEARS = ["2020", "2021", "2022", "2023", "2024", "2025", "2026", "2027"]
const PEOPLE = [
  ["RM", "Rehema M."],
  ["AS", "Asha Saidi"],
  ["JK", "Juma Khamis"],
  ["LO", "Latifa Omari"],
  ["BS", "Bakari Said"],
  ["MK", "Mwajuma Kombo"],
  ["HA", "Hassan Ali"],
] as const
const SIZES = [24, 32, 40, 56] as const
const TONES: AvatarTone[] = ["indigo", "orange", "green", "indigo"]
const QUESTIONS = [
  ["Who sees the family’s Discount code?", "The person who gave the code sees each student’s admission progress. Nobody else does."],
  ["When does the sibling discount start?", "As soon as the fathers’ names match. When they don’t, the Admissions Manager decides after seeing proof."],
  ["Can a fee be changed by hand?", "Yes, by staff who may record payments. Every change keeps its reason in the audit log."],
] as const
// The prototype's Timeline example: newest first, green for done, orange for waiting.
const HISTORY: TimelineItem[] = [
  { key: 1, title: "Released the interview result", meta: "Rehema M. · Today 09:12", tone: "ok" },
  { key: 2, title: "Recorded a payment of TZS 300,000", meta: "Example Staff One · Yesterday 16:40" },
  { key: 3, title: "Asked for the sibling discount", meta: "Example Staff Two · 9 Nov 11:05", tone: "wait" },
  { key: 4, title: "Application received", meta: "Admission form · 9 Nov 10:20" },
]
const TIPS = [
  ["filter", "Filter Visited applicants"],
  ["bell", "New requests"],
  ["panel", "Fold the sidebar"],
] as const

export function TabsCard() {
  return (
    <Card stack id="tabs" title="Tabs: sliding track" data-bento="full">
      <p className="kit-spec">
        Sections of one record. One indigo pill slides to the chosen tab; the arrow keys move along. <code>fill</code> takes the height left in a column card
        and <code>compact</code> shrinks the tabs to 11.5px in a container 520px or narrower, as on Home&apos;s chart.
      </p>
      <TabSwitch label="Record sections" tabs={RECORD_TABS.map((t) => ({ value: t, label: t, panel: <p className="kit-spec">Showing: {t}</p> }))} />
      <p className="kit-spec">
        <code>scrolls</code> keeps each tab at least 56px wide, so a year shows whole, and scrolls the track sideways when they don&apos;t fit, as WhatsApp
        groups&apos; saved years. Narrow the window to see it. <code>short</code> keeps the row at most 420px wide, for a few tabs that would stretch too
        far: WhatsApp groups&apos; years and a current student&apos;s three tabs.
      </p>
      <Tabs label="Saved group years" short scrolls scroll={false} tabs={SAVED_YEARS.map((y) => ({ label: y, href: `#year-${y}` }))} current="#year-2027" />
    </Card>
  )
}

export function PaginationCard() {
  const [page, setPage] = useState(3)
  return (
    <Card stack id="pagination" title="Pagination: numbered pills" data-bento="full">
      <p className="kit-spec">For lists longer than 10 rows, such as Applicants and Audit.</p>
      <Pagination label="Applicant pages" page={page} pageCount={12} onPage={setPage} previousLabel="Previous page" nextLabel="Next page" pageLabel={(n) => `Page ${n}`} />
      <p className="kit-spec" aria-live="polite">
        Page {page} of 12
      </p>
      <Pagination label="Activity pages" page={page} pageCount={12} onPage={setPage} previousLabel="Previous page" nextLabel="Next page" foot="rule" />
      <p className="kit-spec">
        <code>foot</code>, under a card&apos;s rows: <code>space</code> puts 14px above the numbers (Follow-ups); <code>rule</code> centres them under a
        Lavender Mist line, 6px above the line and 14px below it (Home&apos;s Activity log).
      </p>
    </Card>
  )
}

export function AvatarsCard() {
  return (
    <Card stack id="avatars" title="Avatars: soft tints">
      <div className="kp-rowx" style={{ alignItems: "flex-end" }}>
        {SIZES.map((size, i) => (
          <Avatar key={size} initials={PEOPLE[i][0]} name={PEOPLE[i][1]} size={size} tone={TONES[i]} />
        ))}
      </div>
      <AvatarGroup people={PEOPLE.map(([initials]) => ({ initials }))} label="Rehema M., Asha Saidi, Juma Khamis, Latifa Omari and 3 others" />
      <p className="kit-spec">Initials stand in for photos. Sizes 24, 32, 40 and 56; a group stacks with a count.</p>
      <InitialsDisc initials="AJ" />
      <p className="kit-spec">
        <code>InitialsDisc</code>: a record&apos;s 48px disc, white initials on solid indigo, beside its title. Used on two screens: an applicant&apos;s record and a
        current student&apos;s page.
      </p>
    </Card>
  )
}

export function TooltipsCard() {
  return (
    <Card stack id="tooltips" title="Tooltips: light">
      <div className="kp-rowx" style={{ justifyContent: "center", paddingTop: 34 }}>
        {TIPS.map(([icon, label]) => (
          <Tooltip key={icon} label={label}>
            <RoundButton icon={icon} label={label} />
          </Tooltip>
        ))}
      </div>
      <p className="kit-spec">A short name for an icon button, shown on hover and on keyboard focus. Escape hides it.</p>
    </Card>
  )
}

export function SliderCard() {
  const [discount, setDiscount] = useState(10)
  return (
    <Card stack id="slider" title="Slider: steps with labels">
      <StepSlider min={0} max={25} step={5} value={discount} onValueChange={setDiscount} unit="%" aria-label="Discount, percent" />
      <p className="kit-spec">
        Discount on the school fee: <b>{discount}%</b>
      </p>
    </Card>
  )
}

export function AccordionCard() {
  return (
    <Card stack id="accordion" title="Accordion: separate cards">
      <Accordion items={QUESTIONS.map(([title, answer]) => ({ title, content: <p>{answer}</p> }))} />
    </Card>
  )
}

export function TimelineCard() {
  return (
    <Card stack id="timeline" title="Timeline">
      <Timeline label="History" items={HISTORY} />
      <p className="kit-spec">What happened, newest first. A student’s history and the audit log use it.</p>
    </Card>
  )
}

/** The name boxes and the code box, which open the kit page's last grid. */
export function NamesCard() {
  const ids = { person: useId(), student: useId(), father: useId(), who: useId(), whoError: useId(), code: useId(), agentCode: useId() }
  const [whoError, setWhoError] = useState("")
  const check = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const who = new FormData(event.currentTarget).get("brought_by_name")
    setWhoError(hasTwoNames(String(who ?? "")) ? "" : "Type their full name, at least two names.")
  }
  return (
    <Card stack id="names-codes" title="Names and codes" data-bento="full">
      <p className="kit-spec">
        Names are typed in capitals. Space moves to the next box, a pasted full name spreads across the boxes, and Backspace in an empty box goes back. The rules are
        in <code>typing.ts</code>: <code>cleanName</code>, <code>hasTwoNames</code>, <code>typeInNameBox</code>, <code>formatCode</code> and{" "}
        <code>formatAgentCode</code>.
      </p>
      <form className="kp-fpg" data-kit-form="names" noValidate onSubmit={check}>
        <FieldStack className="kp-fpc">
          <SubHeading id={ids.person}>Agent or custodian</SubHeading>
          <PersonNameBoxes id={ids.person + "-n"} aria-labelledby={ids.person} labels={NAME_LABELS} required={false} />
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading id={ids.student}>Student</SubHeading>
          <StudentNameBoxes id={ids.student + "-n"} aria-labelledby={ids.student} labels={{ ...NAME_LABELS, student: "Student’s name", father: "Father’s name" }} required={false} />
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading id={ids.father}>Father, on his own</SubHeading>
          <FatherNameBoxes id={ids.father + "-n"} aria-labelledby={ids.father} labels={NAME_LABELS} required={false} />
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading>Who brought the students</SubHeading>
          <FullNameBox
            id={ids.who}
            name="brought_by_name"
            placeholder="Their full name"
            aria-label="Their full name"
            invalid={!!whoError}
            aria-describedby={ids.whoError}
            onValueChange={() => setWhoError("")}
          />
          <FieldError id={ids.whoError} message={whoError} />
          <Button variant="ghost" size="small" type="submit" style={{ alignSelf: "flex-start" }}>
            Check the name
          </Button>
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading>Discount code</SubHeading>
          <CodeBox id={ids.code} name="code" placeholder="Discount code, e.g. ABC-123" aria-label="Discount code" />
          <p className="kit-spec">Capitals and the hyphen by themselves: AAN132 becomes AAN-132.</p>
        </FieldStack>
        <FieldStack className="kp-fpc">
          <SubHeading>An agent’s code</SubHeading>
          <AgentCodeBox id={ids.agentCode} name="agent_code" placeholder="Agent’s code, e.g. ABC-123" aria-label="Agent’s code" />
          <p className="kit-spec">Three letters, the hyphen by itself, then three digits; anything else is dropped.</p>
        </FieldStack>
      </form>
    </Card>
  )
}

// The prototype's demo numbers (v57): 123456 is right, anything else wrong.
const RIGHT_DEMO_NUMBER = "123456"

/** The confirmation-number boxes (#503), as the reset by SMS uses them. */
export function ConfirmationNumberCard() {
  const boxes = useRef<ConfirmationNumberHandle>(null)
  const [result, setResult] = useState<ConfirmationResult | null>(null)
  const check = async (code: string): Promise<ConfirmationResult> => {
    setResult(null)
    await new Promise((resolve) => setTimeout(resolve, 300))
    return code === RIGHT_DEMO_NUMBER ? "ok" : "bad"
  }
  return (
    <Card stack id="confirmation-number" title="Confirmation number">
      <p className="kit-spec">
        Six boxes for a number sent by SMS. They send themselves on the sixth digit or a paste; focus never skips ahead. Right closes into the outline circle with a green tick, anything else into the red circle with a cross, each circle drawn before its mark. Try <b>{RIGHT_DEMO_NUMBER}</b>, or any other number.
      </p>
      <ConfirmationNumber ref={boxes} label="Confirmation number" digitLabel={(n) => `Digit ${n} of 6`} onComplete={check} onSettled={setResult} />
      {result && (
        <Note role={result === "ok" ? "status" : "alert"} tone={result === "ok" ? "good" : "info"}>
          {result === "ok" ? "Right number. The next step opens by itself." : "That number isn't right. Check it, then try again."}
          <br />
          <TextLink onClick={() => (setResult(null), boxes.current?.reset())}>Try again</TextLink>
        </Note>
      )}
    </Card>
  )
}

/**
 * The agent sign-up's step parts (owner, prototype v5, 25 Nov 2026): the icon
 * disc above a step's title and the office's number at a step's foot. The
 * stacked answer row is on the Summary rows card.
 */
export function SignUpPartsCard() {
  return (
    <Card stack id="sign-up-steps" title="Sign-up steps" data-bento="full">
      <p className="kit-spec">
        Above a step&apos;s title, its icon in a Lavender Whisper disc; at its foot, the office&apos;s number.
      </p>
      <div className="kp-rowx">
        <IconDisc name="lock" step />
        <IconDisc name="smscode" step />
        <IconDisc name="mail" step />
      </div>
      <CallOffice label="Questions? Call the admissions office" phone="+255 673 526 644" />
    </Card>
  )
}
