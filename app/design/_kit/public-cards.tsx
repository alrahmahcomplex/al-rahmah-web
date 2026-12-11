"use client"

import { useState } from "react"

import { BrandCard } from "@/components/brand/brand-card"
import { LanguageButtons } from "@/components/brand/language-switch"
import { FieldInput, GuidedSubHead, ChangeLink, ContinuePill, DefaultTile, Hint, InfoButton, QuestionTitle, StepGroup } from "@/components/guided-form"
import { Icon } from "@/components/icons"
import {
  Button,
  Card,
  CardPart,
  CodeDisplay,
  CopyResult,
  FeeSummary,
  Field,
  FieldGroup,
  FieldStack,
  FieldWithButton,
  FinishedState,
  IconDisc,
  GuidedPasswordField,
  IconList,
  LogoLoader,
  LogoMark,
  MenuDangerRow,
  Note,
  OptionalField,
  PublicCard,
  QuietLink,
  RegisteredChip,
  Saving,
  SignInField,
  SignInPasswordField,
  StartOverSheet,
  TaskTitle,
  TextLinkTo,
} from "@/components/kit"

// The parts the public pages share (#508 step 8, prototype MJbntFTYTbX9PCQKrn14Bu):
// the sign-in pages, the Discount code and the Admission form drew each by hand.

export function TaskTitleCard() {
  return (
    <Card stack id="task-title" title="Task title">
      <TaskTitle as="h2" intro="Type the email or mobile number you sign in with.">
        Forgot your password?
      </TaskTitle>
      <TaskTitle as="h2" size="big" introSize="big" intro={["Apply for a place in a few minutes.", "We will call you to book the interview."]}>
        Welcome to Al-Rahmah Schools
      </TaskTitle>
      <p className="kit-spec">
        <code>TaskTitle</code>: a public step&apos;s or result&apos;s title, Exo 800 italic Indigo, 26px, balanced. With a <code>ref</code>, or{" "}
        <code>focusable</code> where the step finds it by its id (a guided form&apos;s question), it takes focus without a ring when a step changes. <code>intro</code> is the 14px Slate Ink Soft line under it.{" "}
        <code>size=&quot;big&quot;</code> (26–32px) is for the landing page, 404 and 500. A list as the intro gives one paragraph each;{" "}
        <code>introSize=&quot;big&quot;</code> sets them 16px Ink, 12px apart and under the title: the landing page&apos;s welcome. The sign-in pages, the Discount code and the
        Admission form.
      </p>
    </Card>
  )
}

export function CodeDisplayCard() {
  return (
    <Card stack id="code-display" title="Code display">
      <CodeDisplay>AAN-132</CodeDisplay>
      <CodeDisplay size="small">agents.alrahmahcomplex.or.tz</CodeDisplay>
      <p className="kit-spec">
        <code>CodeDisplay</code>: a person&apos;s own code, large in a dashed Line Strong outline, 40px Exo (32px under 330px), 18px corners.{" "}
        <code>size=&quot;small&quot;</code> is the same outline at 15px for an address. The Discount code result, the agents&apos; Home
        while a code waits, and the moved notice.
      </p>
    </Card>
  )
}

export function OptionalFieldCard() {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState("")
  return (
    <Card stack id="optional-field" title="Optional field">
      <FieldStack className="kp-col">
        <FieldInput aria-label="Phone" placeholder="0712 345 678" icon={<Icon name="phone" />} readOnly value="0712 345 678" />
        <OptionalField id="kp-optional-wa" label="My WhatsApp number is different" open={open} onToggle={() => setOpen((o) => !o)}>
          <FieldInput aria-label="WhatsApp (optional)" placeholder="WhatsApp (optional)" icon={<Icon name="chat" />} value={value} onChange={(e) => setValue(e.target.value)} />
        </OptionalField>
      </FieldStack>
      <p className="kit-spec">
        <code>OptionalField</code>: one more optional box under the main one. The form&apos;s Change link with a plus unfolds it, and folds
        it shut again (a down chevron while open); only the fold and the fade move. Closed, Tab skips it. The Admission form and the
        Discount code&apos;s phone step.
      </p>
    </Card>
  )
}

export function FieldWithButtonCard() {
  return (
    <Card stack id="field-with-button" title="Field with a button">
      <FieldWithButton
        button={
          <Button variant="ghost" size="slim">
            Check Discount
          </Button>
        }
      >
        <Field aria-label="Discount code" placeholder="Discount code" defaultValue="AAN-132" />
      </FieldWithButton>
      <Note pending role="status">
        Checking the code…
      </Note>
      <p className="kit-spec">
        <code>FieldWithButton</code>: a box that takes the room with a ghost button beside it, 8px apart and centred on the box; under 380px the box takes the whole row and the button drops below it.{" "}
        <code>Note pending</code> swaps the icon for a 16px indigo spinner while the
        check runs. The Admission form&apos;s Discount code question, and Staff and roles&apos; New role name with its Small Add.
      </p>
    </Card>
  )
}

export function StartOverSheetCard() {
  const [open, setOpen] = useState(false)
  return (
    <Card stack id="start-over-sheet" title="Start over sheet">
      <Button variant="ghost" icon="reset" onClick={() => setOpen(true)}>
        Start over
      </Button>
      <StartOverSheet
        open={open}
        onClose={() => setOpen(false)}
        onClear={() => setOpen(false)}
        words={{
          title: "Start over?",
          close: "Close",
          body: "Every answer on this form will be removed from this phone.",
          warning: "This can't be undone.",
          yes: "Yes, clear the form",
          no: "No, keep my answers",
        }}
      />
      <p className="kit-spec">
        <code>StartOverSheet</code>: the kit Sheet that asks before a guided form is cleared, with a bad note, the red{" "}
        <b>Yes, clear the form</b> (Bad, wide) and <b>No, keep my answers</b> (Ghost, wide). The words come as props. The Admission form,
        the Discount code and the brand menu&apos;s Clear the whole form open it.
      </p>
    </Card>
  )
}

export function FeeSummaryCard() {
  return (
    <Card stack id="fee-summary" title="Fee summary, saving and icon list">
      <FeeSummary
        rows={["AMINA HAMISI JUMA", "SALIM HAMISI JUMA"].map((name) => ({
          key: name,
          name,
          was: "50,000",
          info: <InfoButton label="About the limited time discount" onClick={() => undefined} />,
          fee: "TZS 40,000",
        }))}
        totalLabel="Total"
        total="TZS 80,000"
        saved="You save TZS 20,000"
        hint="You don't pay anything on this form. You pay when you come to the school."
      />
      <Saving label="You save" amount="TZS 20,000" />
      <IconList
        items={[
          { key: "time", icon: "clock", text: "The TZS 10,000 discount for each student is for a limited time." },
          { key: "withdrawn", icon: "alert", text: "It can be withdrawn at any time, even before your interview." },
          { key: "bring", icon: "calendar", text: "Bring your students for the interview this week, on a working day." },
        ]}
      />
      <p className="kit-spec">
        <code>FeeSummary</code>: the fee for each student, the standard fee struck through with an ⓘ when a code lowers it, the total on
        Orange Tint, the saving in green and a hint. <code>Saving</code> is the offer sheet&apos;s green box; <code>IconList</code> its
        reasons, each after a featured icon. Used on one screen: the Admission form (the fee question and the offer sheet).
      </p>
    </Card>
  )
}

export function FinishedResultsCard() {
  return (
    <Card stack id="finished-results" title="Finished state: numbers and disc">
      <FinishedState
        title="Application received!"
        resultsLook="stacked"
        rise
        results={["AR-27-0142", "AR-27-0143"].map((n, i) => ({
          label: `${i === 0 ? "AMINA" : "SALIM"} HAMISI JUMA · Admission Number`,
          value: n,
          action: <CopyResult value={n} label="Copy" copied="Copied" ariaLabel={`Copy ${n}`} failed="Could not copy. The number is selected: copy it by hand." />,
        }))}
      />
      <FinishedState
        title="Registered"
        results={[
          { label: "AMINA HAMISI JUMA", value: "AR-27-0142", tag: <RegisteredChip /> },
          { label: "SALIM HAMISI JUMA", value: "AR-27-0143" },
        ]}
      />
      <FinishedState mark="clock" title="Your code is paused" hint="The Marketing Office paused it. Call them to start it again." />
      <FinishedState picture="notfound" title="This invite link has expired" hint="It may be old or already used. Ask an Admissions Manager to send a new one." />
      <p className="kit-spec">
        <code>resultsLook=&quot;stacked&quot;</code> puts each label over its number at 24px with an <code>action</code> at the right (
        <code>CopyResult</code>: Copy, then Copied for 1.6s; a refused copy selects the number and shows a red toast). A result&apos;s <code>tag</code> sits 5px under its label (Check in&apos;s Registered for interview). <code>rise</code>{" "}
        brings the rows in once the mark has drawn (520ms, then 90ms each), at once under reduced motion. <code>mark</code> swaps the
        finish mark for a 64px Lavender Whisper disc with a featured icon, for a result that is not a success; <code>picture</code> for
        a 150px line illustration, as the empty state&apos;s (the expired staff invite). <code>level</code>,{" "}
        <code>titleRef</code> and <code>markRef</code> (for <code>rainConfetti</code>) let a page own its title and mark.{" "}
        <code>mark=&quot;none&quot;</code> leaves the mark out (the agents&apos; waiting code after the first visit); with no{" "}
        <code>title</code> it holds only its children (the agents&apos; Home when the service is down); <code>role=&quot;alert&quot;</code>{" "}
        reads a result that is not a success out at once. The Admission form&apos;s result, the Discount code result and the agents&apos;
        Home.
      </p>
    </Card>
  )
}

export function IconDiscCard() {
  return (
    <Card stack id="icon-disc" title="Icon disc">
      <div className="kp-rowx">
        <IconDisc name="clock" featured />
        <IconDisc name="lock" />
        <IconDisc name="smscode" />
      </div>
      <p className="kit-spec">
        <code>IconDisc</code>: an icon on its own above a title, 28px and indigo in a 64px Lavender Whisper disc. <code>featured</code>{" "}
        turns its detail orange: FinishedState&apos;s <code>mark</code>, for a result that is not a success (the paused code).{" "}
        <code>step</code> puts it above a guided step&apos;s title, 4px closer to the title than the stack&apos;s gap: the Discount
        code&apos;s self-confirm steps and the lock card. Decorative: the title names it.
      </p>
    </Card>
  )
}

export function StepGroupCard() {
  const [picked, setPicked] = useState(false)
  return (
    <Card stack id="step-group" title="Step group">
      <StepGroup labelledBy="kp-stepgroup-q">
        <QuestionTitle id="kp-stepgroup-q">Which class will AMINA join?</QuestionTitle>
        <DefaultTile label="FORM 1" tagline="Most parents choose" pressed={picked} onClick={() => setPicked((on) => !on)} />
        <ContinuePill variant="ghost">Choose another class</ContinuePill>
      </StepGroup>
      <p className="kit-spec">
        <code>StepGroup</code>: a step&apos;s parts as one group its question names (<code>labelledBy</code>, the{" "}
        <code>QuestionTitle</code>&apos;s id), 16px apart as the step spaces them. Used on one screen: the Admission form&apos;s class
        question (the year band, the class tiles, Choose another class).
      </p>
    </Card>
  )
}

export function GuidedSubHeadCard() {
  return (
    <Card stack id="guided-subhead" title="Sub-heading">
      <GuidedSubHead
        aside={
          <ChangeLink small tone="quiet">
            Remove Student
          </ChangeLink>
        }
      >
        SALIM
      </GuidedSubHead>
      <p className="kit-spec">
        <code>GuidedSubHead</code>: a level 3 heading inside a guided form&apos;s group, one student&apos;s name over that student&apos;s
        questions, in the kit sub-heading (<code>.kit-subhead</code>, 15px Slate Ink 600), with an action such as Remove at the right. It takes focus without a ring when the form moves to
        it. Used on one screen: the Admission form, with two or more students.
      </p>
    </Card>
  )
}

export function BrandCardCard() {
  return (
    <Card stack id="brand-card" title="Brand card and the public wash">
      <div className="kp-wash">
        <BrandCard>
          <TaskTitle as="h2">Welcome!</TaskTitle>
          <Button size="wide" chevron>
            Sign in
          </Button>
          <QuietLink href="#brand-card">Forgot your password?</QuietLink>
        </BrandCard>
        <BrandCard plain>
          <TaskTitle as="h2" size="big">
            Page not found
          </TaskTitle>
        </BrandCard>
      </div>
      <p className="kit-spec">
        <code>BrandCard</code> (components/brand): 400px on white with the indigo lift (<code>--gf-lift</code>), 40px corners (50px from 640px), the logo at 130px
        and the AL-RAHMAH COMPLEX band (the top bar&apos;s badge across the column, <code>gf-badge-band</code>), with the contents kept at 288px (the sign-in pages). <code>wide</code> lets them fill the card (the landing page, 404 and 500), and{" "}
        <code>plain</code> leaves out the logo and band (404 and 500). <code>big</code> spaces the card&apos;s parts for the landing page, 404
        and 500: the title 12px under the picture, every other part 32px apart, the 500&apos;s reference 14px under its button. Without{" "}
        <code>big</code> the card spaces a sign-in page&apos;s parts: 20px apart, so the title sits 20px over the form; a{" "}
        <code>QuietLink</code> (Forgot your password?) 4px under the part above, centred; a <code>CardPart</code> at the foot (Sign up) 16px
        under, its words centred. A text link on its own line, straight in the card or in a <code>FieldStack</code> in it, sits centred (Go to sign-in, Forgot password&apos;s Send again). A part placed straight in the card must render nothing while it is hidden, or it takes 20px.{" "}
        <code>PublicPage</code> is the full-height page on <code>--gf-public-wash</code>: the lavender wash at 135°, fixed while the page
        scrolls. Its <code>layout</code> gives the public edges (16px; from 640px, 32px at the sides and 24px above and below) and the column:{" "}
        <code>centre</code> holds one card in the middle of the height left (<code>PublicCentre</code>: the landing page, the sign-in pages, 404 and 500),{" "}
        <code>column</code> is the form&apos;s 480px column with its parts 16px apart (the Discount code; <code>PublicColumn</code> on the
        Admission form, which renders its own page) and <code>wide</code> the same at 640px (the Discount code account).{" "}
        <code>publicPageLook</code> gives a page that renders its own <code>main</code> the same frame (the forgot-password card). The sign-in pages,
        the Discount code, the Admission form, the landing page, 404 and 500.
      </p>
    </Card>
  )
}

export function LanguageSwitchCard() {
  return (
    <Card stack id="language-switch" title="Language switch">
      <FieldStack as="form" className="kp-col" onSubmit={(event) => event.preventDefault()}>
        <LanguageButtons language="en" label="Language" />
        <LanguageButtons language="sw" label="Lugha" size="menu" />
      </FieldStack>
      <p className="kit-spec">
        <code>LanguageButtons</code> (components/brand): Kiswahili | English, each named in its own language, the current one filled
        Indigo. <code>card</code> sits above the sign-in card, on the landing page and in the agents&apos; menu (<code>LanguageSwitch</code>
        posts it); <code>menu</code> fills the brand menu. Each is a submit button in the caller&apos;s form, so the caller decides what a
        pick does.
      </p>
    </Card>
  )
}

export function LogoLoaderCard() {
  return (
    <Card stack id="logo-loader" title="Logo loader and emblem">
      <div className="kp-rowx">
        <LogoLoader size={64} />
        <LogoMark size={48} />
      </div>
      <p className="kit-spec">
        <code>LogoLoader</code>: the globe-and-book emblem from the official logo. It appears after 300ms, the book&apos;s pages open from the
        spine once, then the globe lights from the spine up, pair by pair, on a 1.4s loop; under reduced motion only its opacity pulses.{" "}
        <code>LogoMark</code> is the same emblem standing still. Both are hidden from screen readers. Used on no screen today: a loading page
        shows its skeleton blocks.
      </p>
    </Card>
  )
}

export function SignInFieldsCard() {
  const [shown, setShown] = useState(false)
  return (
    <Card stack id="sign-in-fields" title="Sign-in boxes">
      <FieldStack className="max-w-[288px]">
        <SignInField id="kp-signin-login" label="Email or mobile number" icon="user" autoComplete="off" />
        <SignInPasswordField
          id="kp-signin-password"
          label="Password"
          autoComplete="off"
          shown={shown}
          onToggle={() => setShown((now) => !now)}
          toggleLabels={{ show: "Show password", hide: "Hide password" }}
        />
      </FieldStack>
      <p className="kit-spec">
        <code>SignInField</code> and <code>SignInPasswordField</code>: the sign-in card&apos;s 44px pill boxes, a 1px Indigo line at 30% that turns
        Indigo on focus, a 16px icon at the start and the label as the placeholder (a hidden label keeps the name). The password box&apos;s eye
        (with <code>onToggle</code> and <code>toggleLabels</code>) shows every password box on the form at once. Sign-in, Forgot password, the expired-link request and the staff invite&apos;s Set password.
      </p>
    </Card>
  )
}

export function GuidedPasswordCard() {
  const [shown, setShown] = useState(false)
  return (
    <Card stack id="guided-password" title="Guided password box">
      <FieldGroup>
        <GuidedPasswordField
          id="kp-guided-password"
          label="New password"
          autoComplete="off"
          shown={shown}
          toggle={{ onToggle: () => setShown((now) => !now), show: "Show passwords", hide: "Hide passwords" }}
          aria-describedby="kp-guided-rule"
        />
        <Hint id="kp-guided-rule" inset>
          At least 8 characters.
        </Hint>
      </FieldGroup>
      <GuidedPasswordField id="kp-guided-confirm" label="Confirm new password" autoComplete="off" shown={shown} />
      <p className="kit-spec">
        <code>GuidedPasswordField</code>: the guided form&apos;s pill box with the lock and the label as the placeholder. With <code>toggle</code>{" "}
        it carries a 44px round eye at its right end; <code>shown</code> belongs to the form, so both boxes show or hide together. The
        password rule under it is the guided <code>Hint</code> with <code>inset</code>, 20px in. The Discount code&apos;s Set password and its
        self-confirm, and staff and agents&apos; password reset.
      </p>
    </Card>
  )
}

export function PublicCardCard() {
  return (
    <Card stack id="public-card" title="Public form card">
      <div className="kp-wash">
        <PublicCard as="div">
          <TaskTitle as="h2" intro="The card every public form step sits in.">Your Discount code</TaskTitle>
          <CardPart foot>
            <p className="kit-quiet">
              Already set a password? <TextLinkTo href="#public-card">Sign in</TextLinkTo>
            </p>
          </CardPart>
        </PublicCard>
        <PublicCard as="div" stack>
          <TaskTitle as="h2" intro="Its parts 20px apart, as the sign-in card's.">Set your password</TaskTitle>
          <Button size="wide" chevron>
            Set password
          </Button>
        </PublicCard>
      </div>
      <p className="kit-spec">
        <code>PublicCard</code>: white, 32px corners on a phone, 26px under 330px wide, 40px from 640px, 20px at the sides and 24px top and bottom inside
        (12px at the sides under 330px, 28px and 32px from 640px) and the indigo lift. The Admission form and every Discount code page.{" "}
        <code>stack</code> spaces its parts as the sign-in card does, 20px apart, for a card of steps outside a guided stack: the Discount
        code&apos;s self-confirm and Set password. A part placed straight in it must render nothing while hidden. A text link on its own line in it, or in a{" "}
        <code>FieldStack</code> in it, sits centred, as in the sign-in card. <code>centred</code> centres its words too, as the self-confirm; a <code>FieldStack start</code> in it keeps a form&apos;s words at the start. Under the sign-up form,
        &quot;Already set a password? Sign in&quot; is the card&apos;s foot, <code>CardPart foot</code>: 16px under the form, kit quiet text, centred.
      </p>
    </Card>
  )
}

export function MenuDangerRowCard() {
  return (
    <Card stack id="menu-danger-row" title="Red menu row">
      <FieldGroup className="max-w-[270px]">
        <MenuDangerRow icon="trash" onClick={() => {}}>
          Clear the whole form
        </MenuDangerRow>
        <MenuDangerRow icon="signout" onClick={() => {}}>
          Sign out
        </MenuDangerRow>
      </FieldGroup>
      <p className="kit-spec">
        <code>MenuDangerRow</code>: the red row at a menu&apos;s foot. A 44px row, an 18px icon and the words in Geist 600 15px Red, Red Tint on hover,
        the kit focus outline. <code>menuItem</code> inside a <code>role=&quot;menu&quot;</code>. The brand menu&apos;s Clear the whole form and the
        account menu&apos;s Sign out.
      </p>
    </Card>
  )
}
