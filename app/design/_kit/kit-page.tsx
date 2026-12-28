"use client"

import { useSearchParams } from "next/navigation"
import { Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import { ChangeLink, GuidedHead, GuidedNote, GuidedStack, GuidedStep, Icon as GuidedIcon, OfferPill, SummaryRow } from "@/components/guided-form"
import { ProgressBar, type ProgressGroup } from "@/components/guided-form/progress-bar"
import { Icon, ICONS, type IconName } from "@/components/icons"
import { Illustration, type IllustrationName } from "@/components/illustrations"
import {
  ActionLine,
  AffectedList,
  BackButton,
  BackPill,
  Bento,
  BrandLockup,
  BringList,
  BringRow,
  Button,
  ButtonLine,
  ButtonLink,
  ButtonRow,
  CallGroup,
  CallList,
  CallOffice,
  CallRow,
  CaptionCut,
  Card,
  CardHead,
  CardCount,
  CardPart,
  CardStack,
  CardStickyFoot,
  CellNote,
  Change,
  ChangePreview,
  ChangePreviewList,
  ChangePreviewRow,
  Checkbox,
  ChipButtons,
  ChoiceTiles,
  ClassPicker,
  ClosedCard,
  CodeBlock,
  CodeText,
  Columns,
  CompactItem,
  CompactList,
  ContactBlock,
  ContactPeople,
  DateField,
  DateTimeField,
  DefaultTile,
  EmptyState,
  EmptyValue,
  EntryList,
  EntryMeta,
  Eyebrow,
  Field,
  FieldError,
  FieldHint,
  FieldStack,
  FieldTable,
  FilterBar,
  FilterBarActions,
  FilterField,
  FilterPills,
  FinishedState,
  FoldedButton,
  GoBackOrHome,
  InsetBox,
  KeyFigure,
  KeyValueList,
  KeyValueRows,
  LinkBox,
  ListRow,
  LoadingLine,
  LoadingState,
  LogList,
  LogRow,
  MessageBox,
  MessageText,
  MoneyRow,
  MoveList,
  MoveRow,
  NameCell,
  NamedField,
  NewBadge,
  Note,
  NoteLines,
  NumberText,
  PageHeader,
  PageStack,
  PasswordField,
  PersonCardHead,
  PersonList,
  PersonRow,
  QuietLink,
  RailCard,
  RailItem,
  RankedList,
  RankedRow,
  ReadOut,
  RecordHeader,
  RecordSince,
  RegisteredChip,
  ResultTag,
  ReviewRow,
  ReviewRows,
  RoundButton,
  SampleTile,
  RoundButtonLink,
  RowEnd,
  SeatRow,
  Section,
  SectionTitle,
  SheetSkeleton,
  SkeletonBlock,
  SkeletonHeader,
  SkeletonGuided,
  SkeletonList,
  SkeletonReadWithEdit,
  SkeletonRows,
  SkeletonSeatTiles,
  SkeletonSectionTitle,
  SkeletonTool,
  StatCard,
  StatCardHoverButton,
  StatColumn,
  StatusChip,
  StatusLine,
  StatusWithLinks,
  StatusWord,
  StepCard,
  SubHeading,
  Table,
  Tag,
  TagRow,
  TaskCard,
  TaskTitle,
  TextLines,
  TextLink,
  TextLinkTo,
  TickLabel,
  TickList,
  TickText,
  ToolsRow,
  TotalBand,
  Trail,
  WaitingRequest,
  YearBand,
  YearPicker,
} from "@/components/kit"
import { useDesignPage } from "@/app/design/design-href"
import { tanzaniaToday } from "@/lib/school-calendar"
import { DESIGN_ORIGIN, PUBLIC_ORIGIN } from "@/lib/site-hosts"
import type { LeadStatus } from "@/lib/services/leads"

import { BarListCard, ChartPlotCard, LinkTileCard, RingChartCard, SampleTileCard, SparkCard, StatTilesCard, TileGridCard } from "./chart-parts"
import { CopyCard, DatesCard, DownloadsCard, DraftsCard, LanguageCardCard, LeaveGuardCard, ListAddressCard, MoneyCard, PhonesCard, WhatsAppCard } from "./behaviour-parts"
import {
  AnnouncerCard,
  BellSeenCard,
  BrowserSaysNoCard,
  CardScrollTopCard,
  CountdownCard,
  FreshOpenCard,
  KeyboardLandsCard,
  LastShownCard,
  LatestAnswerCard,
  LatestPickCard,
  LatestRequestCard,
  LocalFormatsCard,
  LostSaveCard,
  MotionProviderCard,
  OpenWithTodayCard,
  OptimisticSaveCard,
  RememberedRowsCard,
  SaveFileCard,
  ScrollToAnchorCard,
  SearchShortcutCard,
  ShellMemoryCard,
  StepInAddressCard,
  TurnstileCard,
} from "./behaviour-more"
import {
  BrandCardCard,
  CodeDisplayCard,
  FeeSummaryCard,
  FieldWithButtonCard,
  FinishedResultsCard,
  GuidedPasswordCard,
  GuidedSubHeadCard,
  IconDiscCard,
  LanguageSwitchCard,
  LogoLoaderCard,
  MenuDangerRowCard,
  OptionalFieldCard,
  PublicCardCard,
  SignInFieldsCard,
  StartOverSheetCard,
  StepGroupCard,
  TaskTitleCard,
} from "./public-cards"
import { SaveBarCard, ScrollBarCard } from "./save-parts"
import {
  CellStatesCard,
  ChangeViewCard,
  ColumnFiltersCard,
  ColumnWidthCard,
  ConfirmPopupCard,
  ExportSheetCard,
  ImportSheetCard,
  MoreButtonCard,
  MoveColumnCard,
  OverdueDateCard,
  PaperPageCard,
  PopSpacingCard,
  PrintSheetCard,
  RangeFiltersCard,
  RememberedViewCard,
  RowHeightCard,
  SaveCheckCard,
  StandardTableCard,
  TableAddressCard,
  TableDraftsCard,
  TableHeaderCard,
  TableSaveBarCard,
  TableToolbarCard,
} from "./table-parts"
import { KeyHintCard, SearchBoxKeysCard, SearchResultsCard } from "./search-parts"
import { CheckInBarCard, ChipPickerCard, ColumnHeaderCard, DateChoiceCard, FilterGroupsCard, ListFootCard, ListToolbarCard, SearchFieldCard, SearchMatchCard, SelectChipsCard } from "./list-tools-parts"
import { AccountMenuCard, BellCard, PersonPillCard, QuietRoundButton, TopBarSearchCard } from "./shell-parts"
import { CodeChipCard, CompareGridCard, DeclinedStepCard, FilterMenuCard, LinkRowsCard, PopHeadCard, ProfileRowCard, StepTrackCard, TopBarSwapCard, WideOrRoundButtonCard } from "./agent-parts"
import { BesideCard, ChangeLinesCard, PlainListCard, PopoverBodyCard, TypedTextCard } from "./line-parts"
import { APPLICANTS, CAMPUS, DISCOUNT_REQUESTS, FEE_SCHEDULE, FILTERS, PAYMENT_KINDS, type Applicant } from "./fixtures"
import { FieldStackCard, FormPartsCard, InPlaceFormCard, ListInPopoverCard, YearChipCard } from "./form-parts"
import { GuidedDemo } from "./guided-demo"
import { BrandTopBarCard, CodePickerCard, GuidedIcons, OfferPriceCard, SwitchRowCard } from "./guided-parts"
import "@/components/kit/folding-button.css"

import "./kit-page.css"
import { AssigneePickerCard, FinishCard, LockCardCard, PopoverCard, SheetCard, SheetDeleteSectionCard, SheetFootCountCard, SideSheetCard, ToastCard } from "./overlays"
import { AccordionCard, AvatarsCard, ConfirmationNumberCard, NamesCard, PaginationCard, SignUpPartsCard, SliderCard, TabsCard, TimelineCard, TooltipsCard } from "./picked-parts"
import { TablePickCard } from "./pick-parts"
import { ChipUpBarCard, LastNameCard, PlaceListsCard, SchoolFieldsCard, TwoChoicesCard } from "./place-parts"
import { FieldHintCard, LiveNameCard, NamePairCard } from "./hint-parts"
import { KeyFactsCard, LockedFieldCard, ValueListCard } from "./record-parts"
import { AccessRequestCardCard, NoAccessCard, OtherSchoolCardCard, PageErrorCard, SiblingRowsCard } from "./school-parts"
import { ClassPictureCard, ClassroomMapCard, SeatCapsulesCard, SeatCard, SeatTilesCard, StreamRowCard, StreamTableCard, TableFigureCard } from "./seat-parts"

// The cards of the approved prototype's "Design system" page (version 13),
// rebuilt with the kit, then the kit's other pieces, filled with the
// prototype's own example data. Each card's id is its part's in
// lib/design-site/catalog.ts, and each card is drawn alone on its part's page
// (PartDemo). Fixture text only. The pages are static: the date and the ?tab=
// and ?filter= links are read in the browser.

const ICON_NAMES = Object.keys(ICONS) as IconName[]

const SWATCHES = [
  ["Rahmah Indigo", "--gf-indigo"],
  ["Indigo Night", "--gf-indigo-night"],
  ["Lavender Mist", "--gf-mist"],
  ["Lavender Whisper", "--gf-whisper"],
  ["Sunrise Orange", "--gf-orange"],
  ["Sunrise Deep", "--gf-orange-deep"],
  ["Go green", "--gf-green"],
  ["Alert red", "--gf-red"],
] as const

// The prototype's Illustrations card (v38): style C, with what each picture is for.
const ILLUSTRATIONS: { name: IllustrationName; kind: "Empty" | "Loading" | "Working" | "Error" | "No access" | "Not found"; title: string; caption: string }[] = [
  { name: "search", kind: "Empty", title: "Nothing found", caption: "No applicant matches. Clear the filter to see everyone." },
  { name: "done", kind: "Empty", title: "All caught up", caption: "Nothing is due today. New work shows up here." },
  { name: "inbox", kind: "Empty", title: "No requests", caption: "Discount and reopening requests will be listed here." },
  { name: "finding", kind: "Loading", title: "Finding the family", caption: "Loading: the lens sweeps the list until the record opens." },
  { name: "sending", kind: "Working", title: "Sending invites", caption: "Working: the plane bobs and its trail runs until the batch is done." },
  { name: "oops", kind: "Error", title: "Something went wrong", caption: "Shown with Try again. Your answers are kept." },
  { name: "locked", kind: "No access", title: "You don’t have access", caption: "A role can’t see a page or its data. Shown with Request access." },
  { name: "notfound", kind: "Not found", title: "This page does not exist", caption: "A link that is wrong or out of date. Shown with Go back, or Home." },
]
const KIND_TONE = { Empty: "line", Loading: "wait", Working: "wait", Error: "bad", "No access": "line", "Not found": "line" } as const

// Kit quiet text on each tint a box may take (#380): InsetBox's tint tones set --kit-quiet.
const TINTS = [
  ["whisper", "Lavender Whisper"],
  ["chrome", "Lavender Chrome"],
  ["mist", "Lavender Mist"],
] as const

const PROGRESS_STEPS = [3, 3, 2]
const PROGRESS_LABELS = ["Students", "Custodians", "Finish"]

const noSubscribe = () => () => {}

/** Tanzania's date once the page is live in the browser; "" while it is being drawn on the server. */
function useToday() {
  return useSyncExternalStore(noSubscribe, () => tanzaniaToday(), () => "")
}

/** A colour swatch labelled with its token's value, read from app/tokens.css as the browser sees it. */
function Swatch({ name, token }: { name: string; token: string }) {
  const value = useSyncExternalStore(
    noSubscribe,
    () => getComputedStyle(document.documentElement).getPropertyValue(token).trim(),
    () => "",
  )
  return (
    <div>
      <i style={{ background: `var(${token})` }} />
      <b>{name}</b>
      {value}
    </div>
  )
}

// ---------- Foundations ----------

function ColourCard() {
  return (
    <Card stack id="colour" title="Colour">
      <div className="kit-swatches">
        {SWATCHES.map(([name, token]) => (
          <Swatch key={token} name={name} token={token} />
        ))}
      </div>
      <p className="kit-spec">
        Page background: the lavender wash, <code>135deg</code> from a fainter Whisper through a third of Mist to white.
      </p>
    </Card>
  )
}

/** The design site's own text (#508 gap 4, owner "yes to all", 10 Dec 2026): kept in the kit as the site drew it. */
function DocsTextCard() {
  return (
    <Card stack id="docs-text" title="Design docs text">
      <div className="kit-prose">
        <p>
          A rule&apos;s reading text: 15px Ink at 1.55, at most 78 characters wide, a <b>strong word</b> in Indigo Night and <code>code</code> in a Whisper chip.
        </p>
        <ul>
          <li>Bullets 6px apart.</li>
          <li>
            A <a href="#docs-text">link</a> underlined in Indigo.
          </li>
        </ul>
      </div>
      <p className="kit-spec">
        A part&apos;s spec line (<code>kit-spec</code>): 13px Slate Soft, its <code>code</code> in a Whisper chip.
      </p>
      <p className="kit-reading">A reading-text sample at 16px (<code>kit-reading</code>), as the Type card shows it.</p>
      <div className="kit-outs">
        <div className="kit-out">
          <span>wholeTzs(600000)</span>
          <output>TZS 600,000</output>
        </div>
      </div>
      <div className="kit-addr">
        <Icon name="link" />
        <span>
          /staff/applicants?<b>status=Visited</b>
        </span>
      </div>
      <div className="kit-standin">A grey stand-in for a card</div>
      <p className="kit-spec">
        <code>kit-prose</code> for a rule&apos;s text, <code>kit-spec</code> under a demo, <code>kit-reading</code>, <code>kit-swatches</code> (the Colour card),{" "}
        <code>kit-outs</code> and <code>kit-out</code> for a helper&apos;s call and what it gives, <code>kit-addr</code> for an address, <code>kit-standin</code> for a
        grey card in a layout demo (<code>data-tall</code>: 96px at least). Used on one site: the design site.
      </p>
    </Card>
  )
}

function TypeCard() {
  return (
    <Card stack id="type" title="Type">
      <TaskTitle as="h3">Mwanafunzi anaitwa nani?</TaskTitle>
      <p className="kit-spec">
        Headings and questions: <code>Exo 800 italic</code>. Buttons and the current tab: <code>Exo 600–700 italic</code>. Exo is never upright.
      </p>
      <p className="kit-reading">Reading text, tables and what people type are Geist, upright, so long names stay easy to read.</p>
      <p className="kit-text">
        Body text: <span className="kit-strong">a strong word</span>, an Admission Number <span className="kit-strong kit-num">2027-0042</span>, and a date kept on one
        line, <span className="kit-nowrap">9 Dec 2026</span>.
      </p>
      <p className="kit-text kit-pre">{"A note kept as typed:\nits line breaks stay."}</p>
      <p className="kit-text kit-break">A long word breaks rather than running out of its box: APPLICANTS_IMPORT_2027_STD3_STREAM_B_FINAL_COPY.xlsx</p>
      <p className="kit-quiet kit-measure">Quiet text: the student had no parent on file, so the form was matched by full name, class and year.</p>
      <p className="kit-small">Small text: Recorded by ZAINAB ALI on 8 Dec 2026</p>
      <p className="kit-text">
        <span className="kit-strong">AMINA HAMISI JUMA</span> <span className="kit-meta">· STD 3</span>
      </p>
      <p className="kit-spec">
        Three text styles: <code>kit-text</code> Body 14px Ink, <code>kit-quiet</code> Quiet 14px Slate Quiet, <code>kit-small</code> Small 12.5px Slate
        Quiet. Screens also use <code>kit-strong</code>, <code>kit-pre</code>, <code>kit-nowrap</code>, <code>kit-measure</code> (the quiet line above, at most 62 characters wide, as on a re-application) and{" "}
        <code>kit-num</code>, and{" "}
        <code>kit-meta</code> for quiet words inside a line at its own size, as the class after a name above or a table cell&apos;s &ldquo;None&rdquo;.{" "}
        <code>kit-break</code> breaks a long word anywhere: a record on the delete sheet, a file name on the Applicants import sheet, a follow-up&apos;s
        reason, an entry in the applicant&apos;s Recent activity and a re-application&apos;s answers.
      </p>
    </Card>
  )
}

function EyebrowCard() {
  return (
    <Card stack id="eyebrow" title="Eyebrow">
      <Eyebrow>Wednesday 9 December</Eyebrow>
      <p className="kit-spec">
        A line above a page&apos;s first part (<code>Eyebrow</code>): Exo 700 italic 13px in capitals, 0.06em apart, Sunrise Deep. Used on one screen: Home&apos;s
        date.
      </p>
    </Card>
  )
}

function IconsCard() {
  return (
    <Card stack id="icons" title="Icons: indigo at rest, the detail orange in use" data-bento="full">
      <p className="kit-spec">
        Set 1 · Two lines: the main shape and its detail. Indigo at rest, never grey; hovered, current or pressed, the detail turns orange. 24px grid, 2px round
        stroke. Hover them.
      </p>
      <div className="kp-icg" data-icons="hover">
        {ICON_NAMES.map((name) => (
          <SampleTile key={name} title={name} data-icon-host="">
            <Icon name={name} />
            <small className="kit-small">{name}</small>
          </SampleTile>
        ))}
      </div>
      <div className="kp-rowx kp-icsz" data-icons="featured">
        {([16, 20, 24] as const).map((size) => (
          <span key={size}>
            <Icon name="applicants" size={size} featured />
            <small className="kit-small">{size}px</small>
          </span>
        ))}
        <SampleTile tone="indigo" data-icon-host="indigo">
          <Icon name="applicants" size={24} />
          <small className="kit-small">On indigo</small>
        </SampleTile>
        <SampleTile tone="indigo" data-icon-host="indigo">
          <Icon name="applicants" size={24} featured />
          <small className="kit-small">In use</small>
        </SampleTile>
      </div>
      <p className="kit-spec">16 in small buttons and rows, 20 in buttons and fields, 24 on their own. On indigo, white with a light orange detail in use.</p>
      <p className="kit-spec">
        The guided form’s own <code>Icon</code> (see Guided form) draws the same set with both lines in the text colour, for the public forms. <code>small</code> is 16px.
      </p>
      <GuidedIcons />
    </Card>
  )
}

function IllustrationsCard() {
  return (
    <Card stack id="illustrations" title="Illustrations" data-bento="full">
      <p className="kit-spec">
        C · Soft circle, for empty lists, loading and longer work: each picture sits on a lavender circle with white fills and one peach highlight. Line drawings in
        our colours, never isometric. The loading and working pictures move until the wait is over.
      </p>
      <div className="kp-ilg">
        {ILLUSTRATIONS.map(({ name, kind, title, caption }) => (
          <SampleTile as="figure" tone="line" key={name}>
            <Illustration name={name} size={132} />
            <figcaption>
              <Tag tone={KIND_TONE[kind]}>{kind}</Tag>
              <span className="kit-text kit-strong">{title}</span>
              <span className="kit-small">{caption}</span>
            </figcaption>
          </SampleTile>
        ))}
      </div>
    </Card>
  )
}

// ---------- Actions ----------

function ButtonsCard() {
  const page = useDesignPage()
  return (
    <Card stack id="buttons" title="Buttons">
      <Button size="wide" chevron>
        Continue
      </Button>
      <Button variant="ghost" size="wide" icon="plus">
        Yes, add a student
      </Button>
      <div className="kp-rowx">
        <Button size="small">Find</Button>
        <Button variant="ghost" size="small">
          Review
        </Button>
        <RoundButton icon="back" label="Back" />
        <RoundButton icon="reset" label="Start over" />
        <RoundButton icon="menu" label="Menu" />
      </div>
      <Button variant="bad" size="wide">
        Yes, clear the form
      </Button>
      <div className="kp-rowx">
        <Button variant="bad" size="small">
          Decline application
        </Button>
        <Button variant="warn" size="small">
          Withdraw request
        </Button>
      </div>
      <Button variant="ghost" size="slim" icon="copy">
        Copy message
      </Button>
      <Button variant="ghost" size="slim" chevron wrap>
        This account is for staff. Open the staff portal
      </Button>
      <p className="kit-spec">
        One orange button per screen: the next step. Everything else is outlined; only the orange action is ever filled. A red outline closes or removes; a dark
        orange outline is a step back that can be undone. Slim is the 52px pill for plain actions stacked in a card; <code>wrap</code> lets a long label
        take a second line, centred. <code>ButtonLink newTab</code> opens an outside address (a WhatsApp message) in a new tab, and{" "}
        <code>TextLinkTo</code> is the text link to a page inside a line (&quot;Already set a password? Sign in&quot;). With <code>inText</code> it takes the
        size of the line or cell it sits in, as the staff screens&apos; links do (Open Family, an Admission Number in a table, a mobile number as a <code>tel:</code> link); <code>external</code> opens
        another site in a new tab (a WhatsApp link); <code>ink</code> keeps the colour of an error line around it (a re-application&apos;s &quot;already on
        file&quot;). <code>heading</code> is a card title that opens its page, in the title&apos;s own font and colour,
        underlined only under the mouse (a class&apos;s name on Seats).
      </p>
      <p className="kit-text">
        Admission Number <TextLinkTo href="#buttons" inText className="kit-num kit-nowrap">AR/2027/0148</TextLinkTo>
      </p>
      <FieldError
        id="kp-ink-link"
        alignStart
        small
        message={
          <>
            That would make this student match{" "}
            <TextLinkTo href="#buttons" inText ink>
              <NumberText>AR/2027/0148</NumberText>
            </TextLinkTo>
            , already on file. Nothing was saved.
          </>
        }
      />
      <BackPill href={page}>Home</BackPill>
      <p className="kit-spec">
        <code>BackPill</code>: the outlined pill on white above a sub-page that goes back to a fixed page. Used on two screens: Register students and Check-in.
        The sub-page itself is <code>SubPage</code>: the Back pill or Round Back, the header and the body one under another, spaced by the parts themselves
        (Register students, Check in the family, Family). While it opens, <code>SkeletonPage sub</code> lays out the same way, and{" "}
        <code>SkeletonBackPill</code> stands for the Back pill.
      </p>
      <p className="kit-spec">
        Every control shows the 3px focus ring, 2px out. A control drawn outside the kit takes it with the <code>kit-focus</code> class: the
        Kiswahili | English switch.
      </p>
    </Card>
  )
}

function ButtonStatesCard() {
  const page = useDesignPage()
  const [finding, setFinding] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return (
    <Card stack id="button-states" title="Button states">
      <div className="kp-rowx">
        <Button
          pending={finding}
          chevron
          onClick={() => {
            setFinding(true)
            timer.current = window.setTimeout(() => setFinding(false), 1500)
          }}
        >
          {finding ? "Finding the family…" : "Find the family"}
        </Button>
        <ButtonLink href={page} size="small" chevron>
          Open Applicants
        </ButtonLink>
        <Button disabled chevron>
          Continue
        </Button>
      </div>
      <div className="kp-rowx">
        <RoundButton icon="bell" label="New requests" size={40} />
        <RoundButton icon="x" label="Close" size={36} />
        <RoundButtonLink href="#button-states" icon="back" label="Back" size={40} />
        <QuietRoundButton />
        <TextLink>Edit</TextLink>
        <TextLink>Add</TextLink>
        <TextLink>Clear</TextLink>
        <TextLink tap>Not known yet</TextLink>
        <TextLink disabled>Send again in 0:42</TextLink>
        <QuietLink href="#button-states">Forgot your password?</QuietLink>
      </div>
      <p className="kit-spec">
        A text link that can&apos;t act yet (<code>disabled</code>, Send again during its countdown) is Slate Quiet with no underline. The quiet Round button (<code>RoundButton quiet</code>), the shell&apos;s sidebar toggle: no outline or fill at rest, its icon 19px indigo; Lavender Chrome on hover; a Lavender Whisper circle while pressed (<code>aria-pressed</code>).
      </p>
    </Card>
  )
}

function ChipButtonsCard() {
  const [payment, setPayment] = useState<string | null>(null)
  const [language, setLanguage] = useState<string | null>("English")
  return (
    <Card stack id="chip-buttons" title="Chip buttons">
      <ChipButtons label="What kind of payment is it?" options={PAYMENT_KINDS.map((k) => ({ value: k, label: k }))} value={payment} onChange={setPayment} />
      <ChipButtons
        align="start"
        label="Language"
        options={["English", "Kiswahili"].map((k) => ({ value: k, label: k }))}
        value={language}
        onChange={setLanguage}
      />
      <p className="kit-spec">
        The rows are centred. Under a label on the left, as in a Promo code&apos;s share view, they start at the left (<code>align=&quot;start&quot;</code>).
      </p>
    </Card>
  )
}

// ---------- Inputs ----------

function FieldsCard() {
  return (
    <Card stack id="fields" title="Fields">
      <p className="kit-spec">No label above a box. The label’s words are the grey words inside, and go when you type; the same words name the box for screen readers.</p>
      <Field placeholder="Full name" aria-label="Full name" />
      <Field icon="phone" inputMode="tel" placeholder="Mobile" aria-label="Mobile" />
      <Field icon="mail" type="email" placeholder="Email (optional)" aria-label="Email (optional)" />
      <Field defaultValue="Not a name" invalid aria-label="Example field with an error" aria-describedby="kp-field-error" />
      <FieldError id="kp-field-error" alignStart message="Type the full name, at least two names." />
      <FieldError id="kp-field-error-small" alignStart small message="The change could not be confirmed. Reload the page." />
      <p className="kit-spec">In a table cell the line is <code>small</code>: 12.5px and at most 32ch wide, as in a re-application&apos;s Apply column.</p>
      <Field size="compact" alignStart unit="TZS" inputMode="numeric" placeholder="Amount" aria-label="Amount in TZS" />
      <p className="kit-spec">An amount keeps its unit inside the box, quiet, at the start.</p>
      <Field size="compact" alignStart width="code" placeholder="Referral code" aria-label="Referral code" defaultValue="aan-132" aria-describedby="kp-code-line" />
      <FieldHint id="kp-code-line" inset tone="ink">
        HALIMA SALUM ALLY · Approved
      </FieldHint>
      <Field size="compact" alignStart code placeholder="Code parents type" aria-label="Code parents type" aria-describedby="kp-code-free" />
      <FieldHint id="kp-code-free" inset>
        Capital letters, numbers and hyphens.
      </FieldHint>
      <p className="kit-spec">
        A code box: monospace capitals with a little letter-spacing, the grey words in ordinary letters. <code>code</code> keeps the box&apos;s
        width (Promo codes, Add Marketing Agent); <code>width=&quot;code&quot;</code> makes it at most 12rem (the Referral code). Its line is a{" "}
        <code>FieldHint inset</code>, 20px in, Ink when it names what was found, red when it refuses.
      </p>
      <Field size="compact" alignStart caps placeholder="School name" aria-label="School name" defaultValue="Tumaini Primary" />
      <p className="kit-spec">
        <code>caps</code>: a name in capitals, the previous school on an applicant&apos;s record. Save it in capitals too.
      </p>
      <p className="kit-spec">
        The public forms draw the same box with the guided form’s own <code>FieldInput</code> (see Guided form). A staff screen uses <code>Field</code>.
      </p>
      <NamedField id="kp-named-empty" name="Label" icon="tag" placeholder="C" />
      <NamedField id="kp-named-filled" name="Seats" icon="seats" inputMode="numeric" defaultValue="40" />
      <NamedField id="kp-named-score" name="Score" icon="reports" size="compact" unit="%" inputMode="numeric" defaultValue="78" />
      <DateField id="kp-named-date" label="Paid on" defaultValue="2026-12-02" />
      <DateTimeField id="kp-named-when" label="When" icon="clock" defaultValue="2026-12-02T09:30" />
      <NamedField id="kp-named-words" name="Full name" icon="user" size="compact" words defaultValue="SALUM KHAMIS OMARY" />
      <NamedField id="kp-named-email" name="Email" icon="mail" size="compact" words type="email" defaultValue="salum.omary@example.com" />
      <p className="kit-spec">
        The named field keeps its name inside the box when it holds a value, for a box that opens already filled. A number or a date stays centred. Words, such as a
        name, a mobile or an email, start after the name instead (<code>words</code>), so a long one fits on a phone. On a phone a named date shows the date alone;
        while it is empty, its name is the grey words.
      </p>
    </Card>
  )
}

const FEE_BANDS = [
  ["Nursery", "900,000", "1,900,000"],
  ["Primary STD 1 to STD 4", "1,200,000", "2,300,000"],
  ["Primary STD 5 to STD 7", "1,400,000", "2,500,000"],
  ["Secondary", "1,800,000", "3,000,000"],
] as const

const INSTALMENTS = [
  ["First", "40", "2027-01-15"],
  ["Second", "40", "2027-04-15"],
  ["Third", "20", "2027-08-15"],
] as const

function FieldTableCard() {
  return (
    <Card stack id="field-table" title="Boxes in columns">
      <FieldTable
        label="Annual school fees, in TZS"
        columns={[{ heading: "Day" }, { heading: "Boarding" }]}
        rows={FEE_BANDS.map(([band]) => band)}
        cell={({ row, column, labelledBy }) => (
          <Field size="compact" alignEnd inputMode="numeric" defaultValue={FEE_BANDS[row][column + 1]} aria-labelledby={labelledBy} />
        )}
      />
      <FieldTable
        label="Instalments"
        shortNames
        columns={[{ heading: "Share", narrow: true }, { heading: "Due date" }]}
        rows={INSTALMENTS.map(([name]) => name)}
        cell={({ row, column, labelledBy }) =>
          column === 0 ? (
            <Field size="compact" unit="%" unitAt="end" inputMode="numeric" defaultValue={INSTALMENTS[row][1]} aria-labelledby={labelledBy} />
          ) : (
            <DateField defaultValue={INSTALMENTS[row][2]} aria-labelledby={labelledBy} />
          )
        }
      />
      <p className="kit-spec">
        One heading for each column and the row’s name at its start, so no box has a label of its own; each box is named by its row and its column. On a phone the
        row’s name sits above its boxes. Short names stay on the line.
      </p>
    </Card>
  )
}

function CompactFieldsCard() {
  return (
    <Card stack id="compact-fields" title="Compact and search fields">
      <Field size="compact" icon="search" alignStart placeholder="Admission Number, e.g. DMSN-90005" aria-label="Admission Number" />
      <Field size="search" icon="search" placeholder="Search a student, an agent code, or something else" aria-label="Search the staff app" />
    </Card>
  )
}

function PasswordFieldCard() {
  return (
    <Card stack id="password-field" title="Password field">
      <PasswordField aria-label="Example password" placeholder="Password" showLabel="Show password" hideLabel="Hide password" autoComplete="off" />
      <PasswordField aria-label="Example password, filled" defaultValue="sample-password" showLabel="Show password" hideLabel="Hide password" autoComplete="off" />
      <p className="kit-spec">
        The lock at the start, and a round eye button inside the right end. Press it: the password shows and the eye is struck through. Its pupil and its slash
        turn orange on hover.
      </p>
    </Card>
  )
}

function SelectorsCard() {
  const [popPressed, setPopPressed] = useState(true)
  const [cls, setCls] = useState<string | null>("STD 6")
  const [sibling, setSibling] = useState<string | null>("sibling")
  return (
    <Card stack id="selectors" title="Selectors">
      <DefaultTile label="FORM 1" tagline="Most parents choose" pressed={popPressed} onClick={() => setPopPressed((p) => !p)} />
      <ChoiceTiles
        name="kp-seg"
        layout="four"
        big
        legend={<span className="sr-only">Example class</span>}
        options={["STD 5", "STD 6", "STD 7", "FORM 2"].map((c) => ({ value: c, label: c }))}
        value={cls}
        onChange={setCls}
      />
      <ChoiceTiles
        name="kp-row"
        legend={<span className="sr-only">Example sibling choice</span>}
        options={[
          { value: "sibling", label: "Sibling of Neema", description: "Father: Juma Salim Mrisho" },
          { value: "none", label: "Not a sibling", description: "A relative’s or a friend’s child" },
        ]}
        value={sibling}
        onChange={setSibling}
      />
    </Card>
  )
}

function ClassPickerCard() {
  const [sheetCls, setSheetCls] = useState<string>("STD 5")
  return (
    <Card stack id="class-picker" title="Class picker">
      <p className="kit-spec">
        The class sheet&rsquo;s body: the levels on the sliding track, then the level&rsquo;s classes. It opens on the level of the picked class. Picked:{" "}
        <b>{sheetCls}</b>.
      </p>
      <ClassPicker
        label="School level"
        levels={[
          { label: "Nursery", classes: ["DAY CARE", "KG 1", "KG 2"] },
          { label: "Primary", classes: ["STD 1", "STD 2", "STD 3", "STD 4", "STD 5", "STD 6", "STD 7"] },
          { label: "Secondary", classes: ["FORM 1", "FORM 2", "FORM 3", "FORM 4"] },
        ]}
        picked={sheetCls}
        onPick={setSheetCls}
      />
    </Card>
  )
}

/** The form parts read the page's ?tab= and today's date in the browser, so the page stays static. */
function FormPartsLive() {
  const page = useDesignPage()
  const tab = useSearchParams().get("tab") ?? ""
  const today = useToday()
  if (!today) return <FormPartsCard page={page} tab="" today={tanzaniaToday()} />
  return <FormPartsCard key={today} page={page} tab={tab} today={today} />
}

function FormPartsSlot() {
  const page = useDesignPage()
  return (
    <Suspense fallback={<FormPartsCard page={page} tab="" today={tanzaniaToday()} />}>
      <FormPartsLive />
    </Suspense>
  )
}

// ---------- Forms and steps ----------

function GuidedFormCard() {
  return (
    <Card stack id="guided-form" title="Guided form" data-bento="full">
      <GuidedDemo />
      <p className="kit-spec">
        A question&apos;s grey hint is the title&apos;s own: <code>QuestionTitle hint</code> sets it 8px under the title (<code>hintId</code> names it
        for <code>aria-describedby</code>), over boxes or in a choice question&apos;s legend alike. A box and its lines sit in a{" "}
        <code>FieldGroup</code>, and the red line under it is the kit <code>FieldError</code>.
      </p>
      <p className="kit-spec">
        The guided form draws its own <code>Icon</code>: the kit&apos;s set, both lines in the text colour; <code>small</code> is 16px.
      </p>
      <GuidedIcons />
      <p className="kit-spec">
        On a phone the box being typed in stays above the keyboard: <code>KeepFocusInView</code> in the root layout does it for every page, and{" "}
        <code>keepInView</code> scrolls one part into view. Folds take <code>foldMs()</code>, none under reduced motion, and <code>buzz()</code> gives a short
        vibration where the phone has one.
      </p>
    </Card>
  )
}

function StepperCard() {
  const [filled, setFilled] = useState(0)
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), [])

  const total = PROGRESS_STEPS.reduce((a, b) => a + b, 0)
  let left = filled
  const groups: ProgressGroup[] = PROGRESS_STEPS.map((steps, i) => {
    const done = Math.min(steps, left)
    left -= done
    return { label: PROGRESS_LABELS[i], steps, done, current: -1 }
  })
  const activeGroup = Math.max(0, groups.findIndex((g) => g.done < g.steps))

  function play() {
    timers.current.forEach((t) => window.clearTimeout(t))
    setFilled(0)
    timers.current = Array.from({ length: total }, (_, i) => window.setTimeout(() => setFilled(i + 1), 420 * (i + 1)))
  }

  return (
    <Card stack id="stepper" title="Stepper: chip bar">
      <ProgressBar still groups={groups} activeGroup={activeGroup} canBack onBack={() => {}} labels={{ back: "Back", reset: "Start over" }} status="" />
      <Button variant="ghost" size="small" onClick={play} style={{ alignSelf: "flex-start" }}>
        Play it
      </Button>
      <p className="kit-spec">
        Chips fill one by one. A finished group closes into one bar, light runs through it, the outline circle draws itself, then its tick, and the number cheers. Folds take{" "}
        <code>300ms</code> on <code>cubic-bezier(0.16, 1, 0.3, 1)</code>. Here it is <code>still</code>: in its line inside the card, not stuck to the top of a
        task card.
      </p>
    </Card>
  )
}

function AnswersChangeCard() {
  return (
    <Card stack id="answers-change" title="Answers with Change">
      <p className="kit-spec">
        A key-value list whose rows each take an action: a Mist line between rows and Change in its own column. Under <code>521px</code> the value goes under its key
        and Change stays on the right. Used on the Family page.
      </p>
      <KeyValueList
        items={[
          { key: "Full name", value: "Neema Juma Mrisho", action: <TextLink>Change</TextLink> },
          { key: "Boy or girl", value: "Girl", action: <TextLink>Change</TextLink> },
          { key: "Previous school", value: "Example Primary School · Public · Dar es Salaam", action: <TextLink>Change</TextLink> },
        ]}
      />
    </Card>
  )
}

function SummaryRowsCard() {
  return (
    <Card stack id="summary-rows" title="Summary rows">
      <p className="kit-spec">
        <code>SummaryRow stacked</code> with <code>ChangeLink small</code>: the question small and grey on top, light Change on its right, and the bold answer full width
        underneath.
      </p>
      <GuidedStack instant>
        <GuidedHead
          key="head"
          aside={
            <ChangeLink small>
              <GuidedIcon name="plus" small />
              Add Student
            </ChangeLink>
          }
        >
          Students
        </GuidedHead>
        <GuidedStep
          key="row-1"
          state="folded"
          summary={
            <SummaryRow stacked label="Full name" value="AMINA JUMA SALIM" sub="Father: JUMA SALIM MRISHO" action={<ChangeLink small>Change</ChangeLink>} />
          }
        >
          {null}
        </GuidedStep>
        <GuidedStep
          key="row-2"
          state="folded"
          summary={
            <SummaryRow
              stacked
              icon={<GuidedIcon name="user" small />}
              label="STD 3 · 2027 · Boarding"
              value="HASSAN JUMA SALIM"
              action={<ChangeLink small>Change</ChangeLink>}
            />
          }
        >
          {null}
        </GuidedStep>
        <GuidedStep
          key="row-3"
          state="folded"
          summary={
            <SummaryRow stacked label="Discount code" value="No code" none action={<ChangeLink small>Change</ChangeLink>} />
          }
        >
          {null}
        </GuidedStep>
        <GuidedStep
          key="row-4"
          state="folded"
          summary={
            <SummaryRow stacked label="Fee" value="TZS 7,500 · with code" action={<OfferPill onClick={() => {}}>TZS 2,500 off</OfferPill>} />
          }
        >
          {null}
        </GuidedStep>
        <GuidedStep
          key="row-5"
          state="folded"
          summary={
            <SummaryRow
              stacked
              label="Custodian of Amina and Hassan"
              value="JUMA SALIM MRISHO · Father · 0712 345 678 · WhatsApp 0754 111 222 · already on file"
              action={<ChangeLink small>Change</ChangeLink>}
            />
          }
        >
          {null}
        </GuidedStep>
        <GuidedStep
          key="row-6"
          state="folded"
          summary={
            <SummaryRow stacked label="Class · from the Admission form" value="STD 5 · 2027" />
          }
        >
          {null}
        </GuidedStep>
        <GuidedNote key="note">
          <Note>A free row in the stack, such as a note, is a GuidedNote.</Note>
        </GuidedNote>
        <GuidedStep
          key="row-7"
          state="folded"
          summary={
            <SummaryRow stacked value="AMINA JUMA SALIM · FORM 1" sub="Without a label, the answer sits on the top line beside Change." action={<ChangeLink small>Change</ChangeLink>} />
          }
        >
          {null}
        </GuidedStep>
      </GuidedStack>
    </Card>
  )
}

// ---------- Layout and lists ----------

function ButtonRowCard() {
  return (
    <Card stack id="button-row" title="Rows of buttons">
      <ButtonRow>
        <Button size="small">Record visit</Button>
        <Button variant="ghost" size="small">
          Cancel
        </Button>
      </ButtonRow>
      <ButtonRow centre>
        <Button size="small">Save</Button>
        <Button variant="ghost" size="small">
          Cancel
        </Button>
      </ButtonRow>
      <ButtonRow links>
        <TextLink>Record the call</TextLink>
        <TextLink>Open the student</TextLink>
        <TextLink>Move to another class</TextLink>
      </ButtonRow>
      <ButtonRow halves>
        <Button variant="ghost" size="slim" wrap>
          Register another student
        </Button>
        <Button variant="ghost" size="slim" wrap>
          View full record
        </Button>
      </ButtonRow>
      <ButtonRow wide>
        <Button variant="bad" size="wide">
          Yes, clear the form
        </Button>
        <Button variant="ghost" size="wide">
          No, keep my answers
        </Button>
      </ButtonRow>
      <ActionLine>
        <p className="kit-text">
          Year <NumberText>2027</NumberText>
        </p>
        <Button variant="ghost" size="small">
          Bring up streams
        </Button>
      </ActionLine>
      <ButtonLine>
        <Button size="small">Send invite</Button>
        <p className="kit-small">They get an email with a link to set their password.</p>
      </ButtonLine>
      <p className="kit-spec">
        <code>ButtonRow</code>: buttons 8px apart, wrapping, left-aligned. <code>links</code>: a row with text links in it, 14px across.{" "}
        <code>centre</code>: only under a centred part; a form in place keeps its row on the left (<code>InPlaceForm</code>). A card head&rsquo;s buttons
        are <code>CardHead</code>&rsquo;s <code>actions</code>, 6px apart. <code>stack</code>: one under another, left-aligned, 8px apart, for a button
        with its error line under it (a re-application&apos;s Not this child). <code>halves</code>: two buttons half the row each, 10px apart, as tall as
        the taller; one alone takes the whole row (Register students&apos; finish, the class-move question). Slim and Wide buttons in a{" "}
        <code>stack</code> keep their full width (the agents&apos; Share and Copy). <code>wide</code>: two Wide buttons one under another, each across
        the row, 12px apart (Clear the form&apos;s Yes and No, the first-visit language card&apos;s Kiswahili and English).
      </p>
      <p className="kit-spec">
        <code>ActionLine</code>: a line with its action at the end, 16px from it; with no room the action wraps under the line, 10px down. Used on one
        screen: Seats&apos; year line with Bring up streams. <code>ButtonLine</code>: a button with a short line beside it, 12px apart, the line
        wrapping under it: Fee schedule&apos;s Edit with its saved line (<code>ReadWithEdit</code>), Staff and roles&apos; Send invite.
      </p>
    </Card>
  )
}

function PageLayoutCard() {
  return (
    <Card stack id="page-layout" title="Page stack and two columns" data-bento="full">
      <Columns>
        <PageStack>
          <div className="kit-standin" data-tall="">A student&rsquo;s card</div>
          <div className="kit-standin">Another student&rsquo;s card</div>
        </PageStack>
        <PageStack>
          <div className="kit-standin">Custodians</div>
          <div className="kit-standin">Fees</div>
        </PageStack>
      </Columns>
      <p className="kit-spec">
        <code>PageStack</code>: a page&rsquo;s cards, 18px apart. A form&rsquo;s or a sheet&rsquo;s fields keep their own 12px.{" "}
        <code>Columns</code>: the main column, then the side, 18px apart; the side is 0.9 of the width, or a fixed 300px with{" "}
        <code>fixedSide</code> (Home). One column under a 1000px window, or when only one column has anything in it; with{" "}
        <code>collapse=&quot;page&quot;</code>, under 820px of the page&rsquo;s own width instead, as Home&rsquo;s check-in row.{" "}
        <code>rail</code>: a 272px list on the left beside what it picks, 16px apart, both as tall as the row; under 768px a strip above it
        (Staff and roles&rsquo; role rail). Used on the Family page, Home, Staff and roles, and the agents&rsquo; Home and student page; every list and record page stacks its cards in a{" "}
        <code>PageStack</code>. <code>as=&quot;section&quot;</code> makes it a named region, as Re-applications&apos; Results, its count 12px under the table.
      </p>
    </Card>
  )
}

function PageHeaderCard() {
  return (
    <Card stack id="page-header" title="Page header" data-bento="full">
      <PageHeader
        level={2}
        title="Applicants"
        subtitle="Every student, from Applied to Enrolled."
        actions={
          <Button size="small" chevron>
            Register students
          </Button>
        }
      />
      <PageHeader level={2} title="Interviews" count={142} countLabel="142 interviews for 2027" />
      <PageHeader level={2} title="Amina Juma Mrisho" trail={[{ label: "Interviews", href: "#page-header" }]} />
      <PageHeader level={2} title="Applicants" count={57} countLabel="57 applicants for 2027" school="secondary" />
      <PageHeader level={2} title="The Saidi family" back={{ fallback: "#page-header", onBack: () => {} }} />
      <PageHeader
        level={2}
        title="HALIMA OMARI SALIM"
        trail={[{ label: "Re-applications", href: "#page-header" }]}
        tags={<StatusChip status="Applied" />}
        subtitle="ADMSN-50142 · Arrived 1 Dec 2026, 23:47 · 2 fields differ"
        actions={
          <Button size="small" variant="ghost">
            Mark reviewed
          </Button>
        }
      />
      <PageHeader level={2} actionsStay title="Students" subtitle="12 students for 2027." actions={<Tag tone="line">2027</Tag>} />
      <p className="kit-spec">
        The title can take a count, in a pill of its height (<code>count</code>), and the pages before it, each a link
        (<code>trail</code>), as on a record opened from a list. For someone who sees one school, the School tag follows the count at its size
        (<code>school</code>). A record&apos;s status tags follow the title (<code>tags</code>). <code>back</code> puts the Round Back (<code>BackButton</code>) left
        of the title; no word, no line under the title. The actions sit on the title&apos;s row, even with a line of facts under it; on a phone they come
        after that line, unless <code>actionsStay</code> keeps them beside the title (the Agents app). <code>flush</code> drops the 26px under the header, for a page that spaces its parts with its own gap, as Audit does; its
        <code>SkeletonHeader</code> takes <code>flush</code> too. <code>PageActions</code> puts an action into the header from a client part of the page;
        with <code>fill</code>, at 860px and narrower, the actions take the header&apos;s whole width (a stream page&apos;s Share through WhatsApp).
      </p>
      <RecordHeader
        back={{ fallback: "#page-header", onBack: () => {} }}
        initials="AM"
        title="AMINA JUMA MRISHO"
        chips={
          <>
            <StatusChip status="Visited" />
            <RecordSince>since 3 Dec 2026</RecordSince>
            <Tag tone="line">Returning family</Tag>
          </>
        }
        number="ADMSN-50142"
        facts={["FORM 1", 2027, "Day", "Visited 3 Dec 2026"]}
        actions={
          <Button size="small" variant="ghost" icon="audit">
            History
          </Button>
        }
      />
      <p className="kit-spec">
        <code>RecordHeader</code>: a student&apos;s record has its own header: the Round Back, the 48px initials disc, the name with its chips (
        <code>RecordSince</code> after the status chip), the facts line under it, the Admission Number first, and the actions on the right.{" "}
        <code>RecordHeaderSkeleton</code> draws it while the page loads. Used on one screen: a student&apos;s record (and its Request reopening page).
      </p>
    </Card>
  )
}

function FilterTableCard({ linkFilter }: { linkFilter: string }) {
  const page = useDesignPage()
  const [filter, setFilter] = useState("All")
  const rows = APPLICANTS.filter((a) => filter === "All" || a.status === filter)
  const filterHref = (f: string) => (f === "All" ? page : `${page}?filter=${f}`)
  return (
    <Card stack id="filter-table" title="Filter pills and table" data-bento="full">
      <FilterPills
        label="Filter by status"
        options={FILTERS.map((f) => ({ value: f, label: f, count: f === "All" ? undefined : APPLICANTS.filter((a) => a.status === f).length }))}
        value={filter}
        onChange={setFilter}
      >
        <Tag tone="line">Previous school not known yet</Tag>
        <TextLink onClick={() => setFilter("All")}>Clear</TextLink>
      </FilterPills>
      {rows.length > 0 ? (
        <Table
          label="Applicants"
          rows={rows}
          rowKey={(a) => a.number}
          rowLabel={(a) => a.name}
          // On a screen a row opens its record (see the Side sheet part). Here it only shows the row that opens.
          onOpen={() => {}}
          columns={[
            {
              header: "Student",
              cell: (a) => (
                <>
                  <b>{a.name}</b>
                  <small>{a.number}</small>
                </>
              ),
            },
            { header: "Class", cell: (a) => a.cls },
            { header: "Custodian", cell: (a) => a.custodian },
            { header: "Status", cell: (a) => <StatusChip status={a.status} /> },
            { header: "Next step", cell: (a) => a.next },
          ]}
        />
      ) : (
        <EmptyState title="No applicant matches" hint="Clear the filter to see everyone." />
      )}
      <FilterPills
        label="Filter by status, as links"
        options={FILTERS.map((f) => ({ label: f, href: filterHref(f) }))}
        current={filterHref(FILTERS.includes(linkFilter) ? linkFilter : "All")}
        scroll={false}
      />
      <p className="kit-spec">
        A pill may carry a count after its words (<code>count</code>), in tabular figures, as Import agents&apos; &ldquo;Refused 3&rdquo;.
      </p>
    </Card>
  )
}

/** The link filter pills read the page's ?filter= in the browser, so the page stays static. */
function FilterTableLive() {
  return <FilterTableCard linkFilter={useSearchParams().get("filter") ?? ""} />
}

function FilterTableSlot() {
  return (
    <Suspense fallback={<FilterTableCard linkFilter="" />}>
      <FilterTableLive />
    </Suspense>
  )
}

function FoldingButtonCard() {
  return (
    <Card stack id="folding-button" title="Folding button">
      <div className="kp-rowx">
        <Button variant="ghost" size="small" icon="upload">
          Import
        </Button>
        <Button variant="ghost" size="small" icon="download">
          Export
        </Button>
        <Button size="small" icon="plus">
          Register students
        </Button>
      </div>
      <div className="kp-rowx">
        <FoldedButton />
        <span className="kit-spec">Folded: 48px round, the white icon on Sunrise Orange. <code>FoldedButton</code> draws it standing still, as here.</span>
      </div>
      <p className="kit-spec">
        A page’s main Go link at a kit size (Home’s Wide, Applicants’ Small). When its place scrolls out of view it folds into the round button in the stage’s top
        right gutter, bottom right on a phone, and unfolds when its place comes back. Under reduced motion it swaps without moving.
      </p>
      <p className="kit-spec">
        While it is folded, a stuck list toolbar ends 8px before it only where they would meet. When the round button sits in the page’s side margin, as on a wide
        screen or with the sidebar folded, the toolbar keeps its full width. Measured again when the window or the sidebar changes size. On a phone nothing moves.
      </p>
      <p className="kit-spec">
        It takes a link (<code>href</code>) to the page it starts, or <code>onClick</code> when it does its job in place, as Add agent opens its sheet. Both look
        and fold the same.
      </p>
    </Card>
  )
}

function TableCard() {
  return (
    <Card stack id="table" title="Table" data-bento="full">
      <Table
        label="Fee schedule"
        rows={FEE_SCHEDULE}
        rowKey={(r) => r[0]}
        columns={[
          { header: "Class", cell: (r) => <b>{r[0]}</b> },
          { header: "Day", cell: (r) => r[1], align: "end" },
          { header: "Boarding", cell: (r) => r[2], align: "end" },
          { header: "Minimum deposit", cell: (r) => r[3], align: "end" },
        ]}
      />
      <Table
        label="Compared with the application"
        rows={COMPARED.filter((r) => r.differs)}
        rowKey={(r) => r.field}
        stack
        more={{
          rows: COMPARED.filter((r) => !r.differs),
          label: (open) => (open ? "Hide the matching fields" : "2 more fields match"),
        }}
        columns={[
          { header: "Field", rowHeader: true, cell: (r) => r.field },
          { header: "On the application", stackLabel: "Application", cell: (r) => r.stored },
          { header: "Sent by the family", stackLabel: "Sent", cell: (r) => (r.differs ? <b>{r.sent}</b> : r.sent) },
        ]}
      />
      <Table
        label="Interviews"
        rows={NAME_CELLS}
        rowKey={(r) => r.number}
        columns={[
          {
            header: "Student",
            rowHeader: true,
            cell: (r) => (
              <NameCell
                name={r.name}
                caption={r.link ? <a href="#table">{r.number}</a> : r.number}
                closed={!!r.closed}
                tags={r.closed && <Tag tone="bad">{r.closed}</Tag>}
              />
            ),
          },
          { header: "Class", cell: (r) => r.cls },
        ]}
      />
      <Table
        label="Promo codes"
        rows={[{ code: "OPEN-DAY", name: "Open day 2027", note: "For families who came to the open day on 14 November and asked about Form One places." }]}
        rowKey={(r) => r.code}
        columns={[
          { header: "Code", rowHeader: true, cell: (r) => r.code },
          { header: "Name", cell: (r) => <NameCell name={r.name} caption={r.note} shortCaption /> },
          { header: "Students", align: "end", cell: () => 3 },
        ]}
      />
      <Table
        label="School fees"
        flush
        rows={FLUSH_FEES}
        rowKey={(r) => r.name}
        columns={[
          {
            header: "Student",
            rowHeader: true,
            cell: (r) => (
              <>
                <b>{r.name}</b>
                <small>{r.detail}</small>
              </>
            ),
          },
          { header: "School fee", cell: (r) => <b>{r.fee}</b>, align: "end" },
        ]}
        total={["New student this year", "TZS 1,450,000"]}
      />
      <Table
        label="Audit entries"
        rows={AUDIT_LINES}
        rowKey={(r) => r.at}
        stack="lines"
        columns={[
          { header: "Date", line: "side", cell: (r) => r.at },
          { header: "Actor", line: "sub-side", cell: (r) => r.who },
          { header: "Event", rowHeader: true, line: "main", cell: (r) => r.event },
          { header: "Record", line: "sub", cell: (r) => <NameCell name={r.record} caption={r.cls} /> },
        ]}
      />
      <Table
        label="Re-application"
        rows={[
          { field: "Class", was: "STD 3", now: "STD 4" },
          { field: "Mobile", was: "0712 345 678", now: "0754 321 987" },
        ]}
        rowKey={(r) => r.field}
        stack
        stackIntro={
          <KeyValueList
            items={[
              { key: "On the application", value: "Last changed 2 Dec 2026" },
              { key: "Sent", value: "9 Dec 2026" },
            ]}
          />
        }
        columns={[
          { header: "Field", rowHeader: true, cell: (r) => r.field },
          { header: "On the application", stackLabel: "Application", cell: (r) => r.was },
          { header: "Sent", stackLabel: "Sent", cell: (r) => r.now },
        ]}
      />
      <Table
        label="Seats in each stream"
        rows={SEAT_GROUPS}
        rowKey={(r) => r.name}
        strongRow={(r) => r.strong}
        columns={[
          { header: "Stream", cell: (r) => r.name },
          { header: "Seats", align: "end", cell: (r) => r.seats },
        ]}
      />
      <p className="kit-spec">
        <code>flush</code> keeps the table inside its column instead of 8px past each side, and puts each <code>small</code> in a cell on a line of its own. Used on
        one screen: Register students&apos; fee step.
      </p>
      <p className="kit-spec">
        The standard list page&apos;s name cell (<code>NameCell</code>): the name in 600 Ink with any tags after it, and a quiet 12.5px line under it, such as the
        Admission Number or a mobile. A link in the line stays a link, as the third row&apos;s Admission Number on Reopening requests. A closed row&apos;s
        name turns Slate Soft. Every table cell with a name over a quiet line uses it: Applicants, Interviews, Marketing Agents, an agent&apos;s students,
        Fee schedule, Audit, Promo codes, Reopening requests and Re-applications. <code>shortCaption</code> wraps the line at 16rem, for a free note
        that would otherwise run across the table: used on one screen, Promo codes.
      </p>
      <p className="kit-text">
        STD 3<CellNote>Typed as std three</CellNote>
        <CellNote>Matches now</CellNote>
      </p>
      <p className="kit-spec">
        A quiet line under a cell&apos;s value (<code>CellNote</code>): the same 12.5px Slate Quiet line, 2px below, one per line. Import applicants&apos;
        rows (a refused row&apos;s reason, a created row&apos;s notes) and the Re-application comparison (Typed as, Matches now).
      </p>
      <p className="kit-spec">
        Rows can wait under a fold row at the end (<code>more</code>), which opens and closes them as a Disclosure does. A table of a few columns
        compared side by side can stack on a phone (<code>stack</code>): one block a row, its name on top, each other cell under its column&apos;s
        words (<code>stackLabel</code>). An <code>end</code> column never wraps, as money must not; a column of counts that may hold words, such as
        Reports&apos; &ldquo;Seats not set&rdquo;, takes <code>wrap</code> so the table fits a phone.
      </p>
      <p className="kit-spec">
        A stacked table hides its headings on a phone, so <code>stackIntro</code> shows above it only then, under 720px: what the headings carried, such as
        the dates each side was written. Used on one screen: a re-application&apos;s comparison.
      </p>
      <p className="kit-spec">
        <code>stack=&quot;lines&quot;</code> folds each row into two short lines on a phone (640px and under), each cell placed by its column&apos;s{" "}
        <code>line</code>: <code>main</code> and <code>side</code> on the first, <code>sub</code> and <code>sub-side</code> on the second. The side
        cells sit right in 12.5px, the main words in 600, every other line quiet 400; a <code>NameCell</code> on the second line runs on as one line, its
        caption after &ldquo; · &rdquo;. Used on one screen: Audit.
      </p>
      <p className="kit-spec">
        <code>strongRow</code> sets a group&apos;s heading row and its subtotal row in 600, as a cell&apos;s bold words: Reports&apos; Seats in each stream, a class, its
        streams, then the class total.
      </p>
    </Card>
  )
}

const AUDIT_LINES = [
  { at: "4 Dec 2026, 10:20", who: "FATUMA ALLY", event: "Payment recorded", record: "AMINA JUMA MRISHO", cls: "FORM 1" },
  { at: "4 Dec 2026, 09:05", who: "System", event: "Interview booked", record: "SALIM HAMISI JUMA", cls: "STD 5" },
]

const SEAT_GROUPS = [
  { name: "FORM 1", seats: "", strong: true },
  { name: "FORM 1 A", seats: "40", strong: false },
  { name: "FORM 1 B", seats: "40", strong: false },
  { name: "FORM 1 total", seats: "80", strong: true },
]

const FLUSH_FEES = [{ name: "AMINA JUMA MRISHO", detail: "FORM 1 · Day · new student", fee: "TZS 1,450,000" }]

const NAME_CELLS = [
  { name: "AMINA JUMA MRISHO", number: "AR-2027-0142", cls: "FORM 1", closed: null, link: false },
  { name: "HAMISI ALLY BAKARI", number: "AR-2027-0098", cls: "STD 3", closed: "Declined", link: false },
  { name: "ZUHURA SAIDI OMARI", number: "AR-2027-0061", cls: "STD 5", closed: null, link: true },
]

const COMPARED = [
  { field: "Father’s full name", stored: "OMARI JUMA SALIM", sent: "OMARI JUMANNE SALIM", differs: true },
  { field: "Class", stored: "FORM 2", sent: "FORM 2", differs: false },
  { field: "Day or boarding", stored: "Boarding", sent: "Boarding", differs: false },
]

function ListRowCard() {
  return (
    <Card stack id="list-row" title="List row" data-bento="full">
      <div>
        {DISCOUNT_REQUESTS.map((d) => (
          <ListRow
            key={d.name}
            icon="discounts"
            title={`${d.name} · ${d.kind}`}
            caption={<CaptionCut text={d.why} after={`· ${d.by}`} />}
            trailing={
              <RowEnd>
                <Tag tone="wait">Waiting</Tag>
                <Button variant="ghost" size="small">
                  Review
                </Button>
              </RowEnd>
            }
          />
        ))}
        {CAMPUS.map((c) => (
          <ListRow
            key={c.name}
            leading={<Tag tone="line">{c.when}</Tag>}
            title={c.name}
            caption={c.about}
            trailing={<StatusChip status={c.status} />}
            onClick={c.checkIn ? () => {} : undefined}
          />
        ))}
        <ListRow title="Brothers and sisters not yet linked" caption="Applicants this year with a sibling on file" href="#list-row" count="12" />
        <ListRow
          wrap
          icon="user"
          title="MWANAISHA SALIMU OMARI"
          caption="STD 4 · ADMSN-2027-0042"
          trailing={
            <Button variant="go" size="small">
              Register for interview
            </Button>
          }
        />
      </div>
      <p className="kit-spec">
        A note too long for the row is cut short with an ellipsis and who asked follows it, or wraps below (<code>CaptionCut</code>). Several things at the end sit
        8px apart (<code>RowEnd</code>). A row can end in a count, Exo 800 italic 20px Indigo (<code>count</code>), as Reports&apos; sibling rows do. A row whose
        end is a long button (<code>wrap</code>, Register for interview) puts the end under the caption under 600px, 48px in after a disc.
      </p>
    </Card>
  )
}

function StatCardCard() {
  return (
    <Card stack id="stat-card" title="Stat card" data-bento="full">
      <div className="kp-stats">
        <StatCard
          title="Interviews today"
          icon="interviews"
          value={14}
          trend={{ change: 3, label: "3 more than the same day last week" }}
          actions={<RoundButton icon="calendar" label="Open the calendar" size={40} />}
        />
        <StatCard
          title="Applied 9–15 Nov"
          icon="applicants"
          value={42}
          trend={{ change: 0, label: "Same as the week before" }}
          actions={
            <>
              <StatCardHoverButton icon="reset" label="Back to this week" onClick={() => {}} />
              <RoundButton icon="filter" label="Show another week" size={40} on />
            </>
          }
        />
        <StatCard
          title="Applied this week"
          icon="applicants"
          value={37}
          trend={{ change: -5, label: "5 fewer than last week" }}
          actions={<RoundButton icon="filter" label="Show another week" size={40} />}
        />
      </div>
      <StatColumn>
        <StatCard title="Interviews today" icon="interviews" value={14} />
        <StatCard title="Applied this week" icon="applicants" value={37} />
      </StatColumn>
      <p className="kit-spec">
        <code>StatColumn</code>: stat cards beside a chart, one under another in the 300px side and sharing the chart&apos;s height, side by side once the column
        runs the page&apos;s width (as here), one under another on a phone. Used on one screen: Home.
      </p>
      <p className="kit-spec">
        An 18px indigo icon before the title, nothing behind it at rest. Hover a card or tab to its button: the icon’s detail turns orange and a round Lavender Whisper
        highlight grows in (it fades in place under reduced motion). The number sits under the icon, Exo 800 italic 48.5px, with its trend (up, no change, down); Home
        puts its 7-day line at the bottom.
      </p>
      <p className="kit-spec">
        <code>StatCardHoverButton</code>: a round button in the actions that shows only while the card is hovered or holds focus, and always on a touch screen. Hover
        the middle card. Used on one screen: Home&apos;s Reset.
      </p>
    </Card>
  )
}

function CardsChipsCard() {
  return (
    <Card stack id="cards-chips" title="Cards and chips">
      <div className="kp-rowx">
        {(["Applied", "Visited", "Interviewed", "Enrolled", "Declined"] as LeadStatus[]).map((s) => (
          <StatusChip key={s} status={s} />
        ))}
        <Tag tone="wait">Waiting</Tag>
      </div>
      <p className="kit-spec">
        White card, <code>0.75px</code> indigo line at 22%, a soft indigo shadow. Only the card that holds the task is lifted. <code>flat</code> drops the
        shadow and keeps 18px 20px inside at every width (Home&apos;s chart); <code>list</code> is 8px above and below, for a card of rows only;{" "}
        <code>log</code> is 20px 22px 16px inside at every width, for a log of rows and its page numbers (used on one screen: Home&apos;s Activity log);{" "}
        <code>snug</code> keeps 8px at the sides at 860px and narrower, for a wide drawing that needs the width (used on one screen: a stream page&apos;s classroom).
      </p>
      <Card
        flat
        title="Sibling group"
        caption="2 children · one family"
        actions={
          <Button variant="ghost" size="small">
            Open family
          </Button>
        }
      >
        <CardStack>
          <p className="kit-text">AMINA JUMA MRISHO and HAMISI JUMA MRISHO share a father.</p>
          <Note tone="good">The 10% sibling discount applies by itself.</Note>
        </CardStack>
      </Card>
      <p className="kit-spec">
        <code>CardHead</code>: the title and caption on the left, the actions top-right, 6px apart; on a phone they wrap under the title. A{" "}
        <code>Card</code> given <code>title</code> and <code>actions</code> draws it; on its own, <code>{"level={3}"}</code> makes the title an h3 inside a section,{" "}
        <code>quiet</code> puts the title in Slate Quiet (a retired role) and <code>note</code> adds a quiet 12.5px line across the head&apos;s full width, under
        the title and actions, such as why Retire role is off (Staff and roles).{" "}
        <code>CardStack</code>: the card&apos;s body, its parts 14px apart, 12px under the title or head; <code>as=&quot;form&quot;</code> when the body is a form.{" "}
        <code>Card stack</code>: a card that is only that stack, its parts 14px apart with no wrapper of their own (the applicant record&apos;s cards, a student on the Family page).
        A title on it is the stack&apos;s first part, 14px above the next.
      {" "}
        <code>Card reading</code>: at most 48rem wide, for a long timeline (an applicant&apos;s History).
      </p>
      <Note tone="good">Fathers’ names match. The 10% sibling discount applies by itself.</Note>
      <Note tone="wait">Fathers’ names don’t match. Ask for proof.</Note>
      <InsetBox>
        <p>Interview S/N 14 for 2027</p>
      </InsetBox>
      <InsetBox tone="wait">
        <p className="kit-text kit-strong">Unconfirmed Family match</p>
      </InsetBox>
      <p className="kit-spec">
        <code>InsetBox</code>: an outlined box inside a card that holds one item on its own, 20px corners and the 1.5px Indigo Line; <code>tone=&quot;wait&quot;</code>{" "}
        gives it the wait note&apos;s tint; <code>&quot;whisper&quot;</code>, <code>&quot;chrome&quot;</code> and <code>&quot;mist&quot;</code> fill it with that
        Lavender tint, no line, and its quiet text turns Quiet on tint (the Sections card); <code>centred</code> centres its parts and words, for one case beside another (Back, and Go back, or Home). Used on one screen: a student&apos;s record (the current and earlier interviews, Pre-Form One, Register for interview, a
        Family step).
      </p>
      <StepCard title="Next step: Record the visit" caption="The family has not visited the school yet.">
        <Button size="small" chevron>
          Record visit
        </Button>
      </StepCard>
      <ClosedCard title="This application is Declined">
        <p className="kit-text">Declined on 2 Dec 2026: No seat available.</p>
      </ClosedCard>
      <p className="kit-spec">
        <code>StepCard</code>: the step to take, its title and a 14px Ink Soft line on the left and the action on the right, which wraps under them on a phone;{" "}
        <code>ClosedCard</code>: why nothing can be done here, 12px apart in 14px text. <code>nested</code> draws either inside another card, with no box of
        its own. Used on one screen: a student&apos;s record (Next step, Record the School fee, Refund the parent, a closed application).
      </p>
      <PersonCardHead
        initial="A"
        name="AMINA JUMA MRISHO"
        nameId="kp-person-head"
        number="ADMSN-50142"
        chips={
          <>
            <StatusChip status="Interviewed" />
            <Tag tone="line">Registered for interview</Tag>
          </>
        }
      />
      <p className="kit-spec">
        <code>PersonCardHead</code>: a card&apos;s head for one person, a 40px initial, the name at 18px with a quiet number under it, and the chips on the right.
        Used on one screen: the Family page.
      </p>
    </Card>
  )
}

/** Import agents' sticky foot, the one CardStickyFoot (#508, a part used once gets its own card). */
function StickyCardFootCard() {
  return (
    <Card stack id="sticky-card-foot" title="Sticky card foot">
      <p className="kit-text">The rows of an uploaded sheet sit above, and the actions stay in view while the page scrolls.</p>
      <p className="kit-spec">
        <code>CardStickyFoot</code>: actions that stick to the bottom of the page&apos;s scroll inside an ordinary card, stretched to its edges over a Mist line;
        it goes last in the card. Used on one screen: Import agents&apos; check.
      </p>
      <CardStickyFoot>
        <Button size="small">Import 12 agents</Button>
        <Button variant="ghost" size="small">
          Upload a different file
        </Button>
      </CardStickyFoot>
    </Card>
  )
}

/** The agents' Students coloured status word, the one StatusWord (#508, a part used once gets its own card). */
function StatusWordCard() {
  return (
    <Card stack id="status-word" title="Status word">
      <p className="kp-rowx">
        STD 3 · <StatusWord>Interviewed</StatusWord> · STD 4 · <StatusWord tone="good">Enrolled</StatusWord> · FORM 1 · <StatusWord tone="bad">Declined</StatusWord>
      </p>
      <p className="kit-spec">
        <code>StatusWord</code>: a status as a coloured word in a caption, not a chip. Used on one screen: the agents&apos; Students list.
      </p>
    </Card>
  )
}

function ApplicantDetail({ a }: { a: Applicant }) {
  return (
    <CardStack>
      <Section title="Student">
        <KeyValueList
          items={[
            { key: "Admission Number", value: a.number, numeric: true },
            { key: "Class", value: a.cls },
            {
              key: "Father’s full name",
              value: (
                <>
                  {a.father} <TextLink>Edit</TextLink>
                </>
              ),
            },
            { key: "Previous school", value: a.school },
          ]}
        />
      </Section>
      <Section title="Custodian">
        <KeyValueList
          items={[
            { key: "Name", value: a.custodian },
            { key: "Relationship", value: a.relationship },
            { key: "Brought by", value: a.broughtBy },
          ]}
        />
      </Section>
      {a.fee && (
        <Section title="School fee">
          <CardStack>
            <KeyValueList
              items={[
                { key: "Fee this year", keyReason: "Band 2, Boarding", value: a.fee, reason: "Full fee", numeric: true },
                { key: "Paid so far", value: a.paid, numeric: true },
              ]}
            />
            <ButtonRow links>
              <Button variant="ghost" size="small">
                Record payment
              </Button>
              <TextLink>Edit fee</TextLink>
            </ButtonRow>
          </CardStack>
        </Section>
      )}
      <Note>Next step: {a.next}.</Note>
    </CardStack>
  )
}

function CardPartsCard() {
  return (
    <Card stack id="card-parts" title="Card part and its heading">
      <p className="kit-text">The family was called on 2 Dec.</p>
      <CardPart>
        <SubHeading>Earlier dates</SubHeading>
        <p className="kit-text">5 Dec moved to 9 Dec.</p>
      </CardPart>
      <CardPart end>
        <Button variant="bad" size="small" icon="trash">
          Delete
        </Button>
      </CardPart>
      <CardPart bare>
        <SubHeading>Earlier requests</SubHeading>
        <p className="kit-text">Approved by FATUMA ALLY on 3 Dec.</p>
      </CardPart>
      <p className="kit-spec">
        <code>CardPart</code>: a later part of a card, a Lavender Mist line over it, 14px down to its first child, its children 12px apart.{" "}
        <code>end</code> sets its children in a row at the right: a lone Delete under the Family page&apos;s student card. <code>bare</code> is the
        same part with no line, where nothing comes above it in the card: a record&apos;s Earlier requests with none waiting, Earlier interviews.{" "}
        <code>foot</code> closes a public card under its form: 16px under it, its words centred (the Discount code sign-up&apos;s Already set a
        password? Sign in).{" "}
        <code>SubHeading</code>: Exo 800 italic 15px in indigo, an h3 by default.
      </p>
    </Card>
  )
}

function EntryListCard() {
  return (
    <Card stack id="entry-list" title="Lists of rows">
      <EntryList aria-label="Enrollment years">
        <li>
          <ListRow href="#entry-list" title="2027" caption="Instalments 50 / 30 / 20%, first due 15 Jan 2027 · Minimum deposit TZS 300,000" />
        </li>
        <li>
          <ListRow href="#entry-list" title="2026" caption="Instalments 50 / 30 / 20%, first due 15 Jan 2026 · Minimum deposit TZS 250,000" />
        </li>
      </EntryList>
      <EntryList ordered aria-label="History">
        <TextLines as="li">
          <p className="kit-text">
            <span className="kit-strong">FATUMA ALLY</span> gave this role Delete records
          </p>
          <EntryMeta>4 Dec 2026, 10:20</EntryMeta>
        </TextLines>
        <TextLines as="li">
          <p className="kit-text">
            <span className="kit-strong">TEST ADMISSIONS</span> renamed the role
          </p>
          <EntryMeta>1 Dec 2026, 08:02</EntryMeta>
        </TextLines>
      </EntryList>
      <p className="kit-spec">
        Every list of rows (<code>EntryList</code>): 11px above and below each row, a Mist line between them, no box and no side inset. The first row
        starts at the list&apos;s top and the last ends at its foot, as both lists above show, so the card&apos;s own spacing frames it. Rows of{" "}
        <code>ListRow</code> sit in it, trimmed at the ends the same way (Discount requests, Fee schedule&apos;s years, above); a row that tints on hover
        keeps its 11px inside the tint, which spills past the list&apos;s ends; <code>CallList</code>, <code>RankedList</code>,{" "}
        <code>MoveList</code>, <code>BringList</code> and <code>CompactList</code> are built on it. Dated entries are 14px, their lines 2px apart in{" "}
        <code>TextLines as=&quot;li&quot;</code>; <code>EntryMeta</code> puts the date or time on its own 12.5px Slate Quiet line (a record&apos;s Recent
        activity, its follow-ups and requests).
      </p>
    </Card>
  )
}

function SectionsCard() {
  return (
    <Card stack id="sections-kv" title="Sections and key-value list">
      <ApplicantDetail a={APPLICANTS[0]} />
      <CardStack>
        <Section as="section" aria-labelledby="kp-sec-sib" titleId="kp-sec-sib" title="Sibling group" actions={<TextLink>Open Family</TextLink>}>
          <p className="kit-text">RAHIM YUSUF SAIDI, FORM 2, and ZUHURA YUSUF SAIDI, STD 5.</p>
        </Section>
        <Section legend title="Which school’s data" note="Staff in this role see only these schools’ students.">
          <TickList>
            <li>
              <Checkbox id="kp-sec-tick-1" checked />
              <TickLabel htmlFor="kp-sec-tick-1">Primary school</TickLabel>
            </li>
            <li>
              <Checkbox id="kp-sec-tick-2" checked={false} />
              <TickLabel htmlFor="kp-sec-tick-2" off>
                Secondary school
              </TickLabel>
            </li>
          </TickList>
        </Section>
        <div>
          <SectionTitle>A title on its own</SectionTitle>
          <p className="kit-text">Over a part that is not a Section of its own, such as a form&apos;s group of fields.</p>
        </div>
        <SectionTitle as="p" rule>
          Father&apos;s name
        </SectionTitle>
      </CardStack>
      <p className="kit-spec">
        <code>Section</code> options: <code>actions</code> puts a link or button at the title&apos;s right on a 32px row (the Sibling group in a sheet, with Open
        Family; <code>null</code> keeps the row when there is no link); <code>legend</code> makes it a fieldset with the title as its legend, for a group of choices (Staff and roles); <code>note</code> puts a quiet 12.5px line under the title, 8px above what follows, and the section&apos;s <code>aria-describedby</code> names it (Staff and roles&apos; Manages the staff in); <code>as=&quot;section&quot;</code>{" "}
        with <code>titleId</code> makes a region named by its title, and <code>as=&quot;form&quot;</code> a section that is one form (Staff and roles&apos; Invite
        someone). <code>SectionTitle</code> is the title alone: an h3, <code>as=&quot;h2&quot;</code> for a
        page&apos;s heading over its cards (Reports), <code>as=&quot;legend&quot;</code> for a fieldset of fields (Fee schedule), and <code>flush</code> without its
        8px below (Reports, where the column spaces its parts). <code>rule</code> runs a dashed Indigo Line from the title to the end of its row, 10px
        after it: the Admission form&apos;s &ldquo;Father&apos;s name&rdquo; over its boxes (<code>as=&quot;p&quot;</code> there, a group&apos;s name, not a heading).
      </p>
      {TINTS.map(([surface, name]) => (
        <InsetBox key={surface} tone={surface}>
          <KeyValueList items={[{ key: name, value: FEE_SCHEDULE[0][1], reason: "Full fee", numeric: true }]} />
        </InsetBox>
      ))}
      <KeyValueList
        items={[
          { key: "Father", value: <EmptyValue /> },
          { key: "Previous school", value: <EmptyValue>Not asked below STD 2</EmptyValue> },
        ]}
      />
      <KeyValueRows>
        <KeyValueList items={[{ key: "Father’s full name", value: <>YUSUF SAIDI MRISHO<TextLink>Edit</TextLink></> }]} />
        <KeyValueList items={[{ key: "Previous school", value: <>Mwenge Primary · Public · Dar es Salaam<TextLink>Edit</TextLink></> }]} />
      </KeyValueRows>
      <p className="kit-spec">
        A key may take 12.5px lines under it (<code>keyReason</code>), such as the fee band under Annual fee, and a value its reason lines (<code>reason</code>);
        each is its own line. A Text link such as Edit or Change may follow a value inside it, 6px after it. Rows that carry on a list, each with its own editor (Father&apos;s full name, Previous school), go in <code>KeyValueRows</code>: 8px apart, as the list&apos;s own rows; <code>join</code> pulls it 6px up in a 14px stack, so it sits 8px under the part above it, the list or a note under the list. A list between notes in a sheet sits in it too, so only the sheet&apos;s 14px spaces it (a discount request&apos;s review). A value not there yet is <code>EmptyValue</code>: a quiet 400 Slate Quiet
        line, &ldquo;Not recorded yet&rdquo; unless it says why. A state such as Missing or Not known yet stays a Tag. <code>valuesEnd</code> puts every
        value at the right, for a list of money and dates (a Fee schedule).
      </p>
      <ChangePreview title="Before you save">
        <ChangePreviewList>
          <ChangePreviewRow here name="AMINA" note="Enrolled · this student" value="TZS 1,350,000">
            <small>10% sibling discount</small>
            <small>was TZS 1,450,000</small>
          </ChangePreviewRow>
          <ChangePreviewRow name="HAMISI" note="Applied" value="No change" dim>
            <small>TZS 980,000</small>
          </ChangePreviewRow>
        </ChangePreviewList>
      </ChangePreview>
      <ChangePreview title="If you grant it">
        <ChangePreviewList>
          <ChangePreviewRow name="AMINA" note="Pays TZS 1,305,000 from the next instalment." value={<Tag tone="ok">Sibling 10%</Tag>} />
          <ChangePreviewRow name="YUSUF" note="The eldest keeps the full fee." value={<Tag tone="line">Full fee</Tag>} />
        </ChangePreviewList>
      </ChangePreview>
      <p className="kit-spec">
        <code>ChangePreview</code>: what a change would do, the people it reaches in a box, the name and a line on the left and the new value on the right, with
        what it was under it; the student of the record in indigo (<code>here</code>), &ldquo;No change&rdquo; in Slate Quiet (<code>dim</code>). The value can be
        a Tag, as &ldquo;If you grant it&rdquo; shows each child&apos;s fee. <code>ChangePreviewNone</code> is the quiet line at its foot. The Sibling fee edit
        (&ldquo;Before you save&rdquo;) and the Sibling group&apos;s request sheet (&ldquo;If you grant it&rdquo;).
      </p>
    </Card>
  )
}

const FAMILIES = [
  { name: "AMINA JUMA MRISHO, FORM 1", contact: "MWANAISHA JUMA", phone: "+255 712 345 678", now: "TZS 1,450,000", after: "TZS 1,350,000" },
  { name: "HAMISI ALLY BAKARI, STD 3", contact: "ALLY BAKARI", phone: "+255 754 112 233", now: "TZS 980,000", after: "TZS 900,000" },
  { name: "ZAINAB OMARI SALIM, KG 2", contact: "OMARI SALIM", phone: "+255 683 400 500", now: "TZS 720,000", after: "TZS 660,000" },
]

function CompactListCard() {
  return (
    <Card stack id="compact-list" title="Compact list">
      <CompactList label="Families not yet Paid">
        {FAMILIES.map((f) => (
          <CompactItem
            key={f.name}
            title={<span className="kit-strong">{f.name}</span>}
            caption={
              <>
                {f.contact} ·{" "}
                <TextLinkTo inText href={`tel:${f.phone.replaceAll(" ", "")}`}>
                  {f.phone}
                </TextLinkTo>{" "}
                · <Change was={f.now} now={f.after} />
              </>
            }
          />
        ))}
      </CompactList>
      <p className="kit-spec">
        A short list inside a sheet: a 13.5px line over a 12.5px quiet caption, in the rows of the Lists of rows. Taller than 12rem, it scrolls
        inside the sheet. Used on Marketing Agents and Promo codes: the families a discount change moves.
      </p>
    </Card>
  )
}

function ReviewRowsCard() {
  return (
    <Card stack id="review-rows" title="Import check rows" data-bento="full">
      <ReviewRows label="Rows">
        <ReviewRow
          label="Row 4"
          title="Row 4"
          tags={<Tag tone="ok">New</Tag>}
          pairs={[
            { key: "name", label: "Full name", value: "amina  juma → AMINA JUMA" },
            { key: "phone", label: "Mobile", value: "0712345678 → +255 712 345 678" },
          ]}
        />
        <ReviewRow
          label="Row 9"
          title="Row 9"
          changed
          tags={
            <>
              <Tag tone="bad">Refused</Tag>
              <Tag tone="wait">Changed since you checked</Tag>
            </>
          }
          reason="This mobile belongs to another agent."
          pairs={[{ key: "phone", label: "Mobile", value: "0754112233" }]}
          foot="Stored: HAMISI ALLY BAKARI, HA-014, +255 754 112 233, no email"
        />
      </ReviewRows>
      <p className="kit-spec">
        One card a row of an uploaded sheet, 10px apart: 20px corners, a 1.5px Indigo Line, 12px × 16px inside. &ldquo;Row 4&rdquo; in 600 with its tags, the reason
        it is refused, each value as uploaded and as it will be saved, and a quiet line under them. A row that changed since it was checked is Orange Tint inside a
        Sunrise Orange line. Used on one screen: Import agents.
      </p>
    </Card>
  )
}

function ContactBlockCard() {
  return (
    <Card stack id="contact-block" title="Custodians">
      <ContactBlock
        name="HALIMA ALLY JUMA"
        relation="Mother"
        action={<TextLink aria-label="Change the custodian HALIMA ALLY JUMA">Change</TextLink>}
        caption="Custodian of Amina and Baraka"
        phones="+255 712 345 678 · WhatsApp +255 712 345 678"
      />
      <ContactPeople label="Brought on the visit by" names={["HALIMA ALLY JUMA"]} />
      <TotalBand label="Total" amount="2,900,000" />
      <p className="kit-spec">
        A person to reach (<code>ContactBlock</code>): the user icon, the name in 600 Ink, &ldquo;· relationship&rdquo; in Ink Soft and a 13px action at the end;
        a quiet 12.5px line; the phone icon and the numbers in tabular figures. A Lavender Mist line comes between blocks, none under the card&apos;s title.{" "}
        <code>ContactPeople</code> lists names under a quiet label. <code>TotalBand</code> is a total on the Chip Peach band with 18px corners, the amount at 17px.
        Used on one screen: Family.
      </p>
    </Card>
  )
}

function WaitingRequestCard() {
  return (
    <Card stack id="waiting-request" title="Waiting request">
      <WaitingRequest
        label="Pending discount request"
        tag="Waiting"
        title="Sibling discount"
        strong
        hint="Requested by you on 7 Dec 2026. Waiting for the Admissions Manager."
        note={"Her brother is in FORM 3.\nThe father's name is spelt two ways."}
      >
        <ButtonRow>
          <Button size="small">Approve</Button>
          <Button variant="ghost" size="small">
            Reject
          </Button>
        </ButtonRow>
      </WaitingRequest>
      <p className="kit-spec">
        A request waiting for a Manager, on the record: the Waiting tag beside its first line (600 when it names the request), who asked and when in quiet
        12.5px, the note as it was written, line breaks kept, then the buttons, 8px apart. Used on one screen: the applicant&apos;s record (discounts and
        reopening).
      </p>
    </Card>
  )
}

function MoneyRowCard() {
  return (
    <Card stack id="money-row" title="Payment rows">
      <EntryList aria-label="Payments">
        <MoneyRow
          title="School fee"
          tags={<Tag tone="line">Adjusted</Tag>}
          caption="Paid 2 Dec 2026."
          amount="TZS 700,000"
          action={
            <Button variant="ghost" size="small">
              Adjust
            </Button>
          }
          trailLabel="Original entry and adjustments"
          trail={
            <>
              <li>Original entry: School fee, TZS 750,000, 1 Dec 2026. Recorded by REHEMA M., 10:42.</li>
              <li>Wrong amount: School fee, TZS 700,000, 2 Dec 2026. Adjusted by REHEMA M., 11:05.</li>
            </>
          }
        />
        <MoneyRow title="Interview fee" tags={<Tag tone="bad">Void</Tag>} caption="No longer counts toward Total paid." amount="TZS 30,000" voided />
      </EntryList>
      <Trail label="Changes">
        <li>Class: STD 2 → STD 3</li>
      </Trail>
      <p className="kit-spec">
        A payment or refund (<code>MoneyRow</code>): its name in 600 with tags, a quiet 12.5px line, and the amount at the end in 600 with an action under it. An
        amount that no longer counts is quiet and struck out. Its <code>Trail</code> lists the original entry and each change in quiet 12.5px after a Lavender
        Mist line on the left; the record&apos;s History uses the same trail for each change. Used on one screen: the applicant&apos;s record.
      </p>
    </Card>
  )
}

function CallRowCard() {
  return (
    <Card stack id="call-row" title="Follow-up row" data-bento="full">
      <CallGroup title="Today" titleId="kp-calls-today">
        <CallList labelledBy="kp-calls-today">
        <CallRow
          icon="followups"
          name="AMINA JUMA MRISHO"
          href="#call-row"
          number="AR-2027-0142"
          chip={<StatusChip status="Interviewed" />}
          line="FORM 1 · 2027"
          when={{ date: "2026-12-09", dateText: "9 Dec 2026", tag: <Tag tone="bad">2 days late</Tag> }}
          note="Call after 5 pm."
          last="Last call 2 Dec: no answer"
          person={{ name: "HALIMA ALLY JUMA", phone: "+255712345678", phoneText: "0712 345 678" }}
        />
        </CallList>
      </CallGroup>
      <p className="kit-spec">
        A row to call about (<code>CallRow</code>): the name is a link that covers the whole row, which tints Chrome on hover; the Admission Number and the status
        chip follow it. Quiet lines under it, the date in 600 Ink with its tag, the note in Ink as written. The person to call sits at the end, the number a{" "}
        <code>tel:</code> link above the row&apos;s own link. On a phone the person goes under the caption. The rows sit in a <code>CallList</code>, one of the Lists of rows;
        a <code>CallGroup</code> puts them under a Section title, such as Today and Later, 12px down, with a line between groups. Used on one screen:
        Follow-ups.
      </p>
    </Card>
  )
}

function SeatRowCard() {
  return (
    <Card stack id="seat-row" title="Seat call row" data-bento="full">
      <CardHead
        level={3}
        title={
          <>
            Orange seats <CardCount>2</CardCount>
          </>
        }
      />
      <CallList label="Seats to call about">
        <SeatRow
          name="AMINA JUMA MRISHO"
          number="AR-2027-0142"
          caption="FORM 1 A · HALIMA ALLY JUMA, 0712 345 678"
          chip={<Tag tone="wait">No date · seat can go</Tag>}
          action={
            <Button variant="ghost" size="small">
              Record the call
            </Button>
          }
        />
        <SeatRow
          name="BARAKA SAIDI MOHAMED"
          href="#seat-row"
          number="AR-2027-0157"
          caption="FORM 1 B · lost on 1 Dec 2026, paid TZS 500,000"
          chip={<Tag tone="line">Called 3 Dec</Tag>}
          action={
            <Button variant="ghost" size="small">
              Record the call
            </Button>
          }
        />
      </CallList>
      <p className="kit-spec">
        A seat to call about (<code>SeatRow</code>): a plain row, the name in 600 and its Admission Number in quiet figures over a caption; the latest
        call&apos;s chip and a small ghost button at the end, 8px × 12px apart, which go under the caption on a phone. A name with <code>href</code> is a link
        that turns Rahmah Indigo and underlines on hover. How many a card holds sits after its title in the same quiet figures (<code>CardCount</code>). Used on
        one screen: Follow-ups&apos; Orange seats and Lost seats.
      </p>
    </Card>
  )
}

function RankedListCard() {
  return (
    <Card stack id="ranked-list" title="Ranked and moving lists" data-bento="full">
      <RankedList>
        <RankedRow
          rank={1}
          name="AMINA JUMA MRISHO"
          href="#ranked-list"
          caption="STD 2 · Orange since 3 Dec 2026"
          action={{ href: "#ranked-list", label: "Decline: No seat for the child", ariaLabel: "Decline AMINA JUMA MRISHO: No seat for the child" }}
        />
        <RankedRow rank={2} name="HAMISI ALLY BAKARI" href="#ranked-list" caption="STD 2" />
      </RankedList>
      <MoveList>
        <MoveRow rank={3} name="ZAINAB OMARI SALIM" to="STD 2 B" />
        <MoveRow rank={4} name="SALUM KHAMIS OMARY" to={null} />
      </MoveList>
      <BringList>
        <BringRow from="STD 1 A · Mixed" to="STD 2 A · Mixed" tag={<Tag tone="line">Mixed</Tag>} caption="0 seats" />
        <BringRow
          from="STD 1 · Girls"
          to="STD 2 B · Girls"
          tag={<Tag tone="line">Girls</Tag>}
          caption="0 seats"
          note="STD 2 already has a stream with no label in 2027, so it comes up as STD 2 B · Girls."
        />
      </BringList>
      <p className="kit-spec">
        Children in order (<code>RankedList</code>): the place in quiet figures in a 1.5rem column, the name as a 600 link over a quiet 12.5px line, and an action at the
        end in Red, underlined, on its own line on a phone. Children a change moves (<code>MoveList</code>), with no box: place, name, then where they go
        after an arrow, or &ldquo;No seat yet&rdquo; in Red. Things that move up a step (<code>BringList</code>): from in quiet words, the up arrow, to in 600, a
        tag, a quiet line, and a note in Sunrise Deep on its own line. All three are Lists of rows. Used on one screen: Seats&apos; streams.
      </p>
    </Card>
  )
}

function RailCardCard() {
  return (
    <Card stack id="rail-card" title="Rail beside a pane">
      <div className="kp-rail">
        <RailCard label="Roles" title="Roles">
          <RailItem>
            <ListRow href="#rail-card" current title="Admissions Manager" caption="Your role" trailing={<Tag tone="line">3</Tag>} />
          </RailItem>
          <RailItem>
            <ListRow href="#rail-card" title="Front desk" trailing={<Tag tone="line">5</Tag>} />
          </RailItem>
          <RailItem>
            <ListRow href="#rail-card" title="Accounts" trailing={<Tag tone="line">Retired</Tag>} />
          </RailItem>
        </RailCard>
      </div>
      <p className="kit-spec">
        A rail of choices beside the chosen one&apos;s pane (<code>RailCard</code>): a filling card with the card&apos;s own padding, its list scrolling inside it, a Section title on top
        and a Lavender Mist line between rows. On a phone the rows are a strip that scrolls sideways, each on one line. Used on one screen: Staff and roles.
      </p>
    </Card>
  )
}

function TickListCard() {
  const [ticked, setTicked] = useState(true)
  return (
    <Card stack id="tick-list" title="Tick list">
      <TickList>
        <li>
          <Checkbox id="kp-tick-1" checked={ticked} onCheckedChange={setTicked} aria-describedby="kp-tick-1-note" />
          <TickText caption="Needs “View fees”. Selecting this selects it too; clearing that clears this." captionId="kp-tick-1-note">
            <TickLabel htmlFor="kp-tick-1" off={!ticked} tag={!ticked && <Tag tone="bad">Removed</Tag>}>
              Record payments
            </TickLabel>
          </TickText>
        </li>
        <li>
          <Checkbox id="kp-tick-2" checked={false} />
          <TickLabel htmlFor="kp-tick-2" off>
            Front desk
          </TickLabel>
        </li>
      </TickList>
      <p className="kit-spec">
        Tick boxes with their names (<code>TickList</code>), two columns from 640px, 14px. A name is Slate Quiet while its box is off, with Added or Removed after it
        once changed (<code>TickLabel</code>); a quiet 12.5px line may go under it (<code>TickText</code>). Read-only, the list holds plain lines. Used on one
        screen: Staff and roles.
      </p>
    </Card>
  )
}

function PersonRowCard() {
  return (
    <Card stack id="person-row" title="People in a list" data-bento="full">
      <PersonList label="People in Front desk">
        <PersonRow
          name="REHEMA MUSSA ALLY"
          you
          email="rehema@example.com"
          tag={<Tag tone="ok">Active</Tag>}
          actions={
            <>
              <Button variant="ghost" size="small">
                Move to…
              </Button>
              <Button variant="ghost" size="small" disabled aria-describedby="kp-person-why">
                Deactivate
              </Button>
            </>
          }
          reasons={["You can’t deactivate yourself."]}
          reasonsId="kp-person-why"
        />
        <PersonRow name="JUMA SALIM HAMISI" off email="juma@example.com" tag={<Tag tone="line">Deactivated</Tag>} />
      </PersonList>
      <p className="kit-spec">
        One person (<code>PersonRow</code>): the name in 600 14.5px, Slate Quiet once switched off, with &ldquo;(you)&rdquo;; the email in quiet 12.5px under it; the
        status tag and small ghost buttons beside them; why a button is off in quiet lines under the row. A Lavender Mist line between people. Used on one screen:
        Staff and roles.
      </p>
    </Card>
  )
}

function LogListCard() {
  return (
    <Card stack id="log-list" title="Day's log" data-bento="full">
      <LogList>
        <LogRow
          time="09:12"
          icon="applicants"
          title="AMINA JUMA MRISHO applied"
          caption="By the family online"
          openLabel="AMINA JUMA MRISHO applied, by the family online. Open the details"
          details="FORM 1 · Day · 2027"
          end={
            <Button variant="ghost" size="small" wrap>
              Book the interview
            </Button>
          }
          onOpen={() => {}}
        />
        <LogRow
          time="10:40"
          icon="interviews"
          title="HAMISI ALLY BAKARI interviewed"
          caption="By REHEMA M."
          openLabel="HAMISI ALLY BAKARI interviewed, by REHEMA M. Open the details"
          details="Passed, 78%"
          done="Called by REHEMA M."
          onOpen={() => {}}
        />
        <LogRow
          before="Still waiting from earlier days"
          time="7 Dec"
          icon="discounts"
          title="Sibling discount asked"
          caption="By JUMA S."
          openLabel="Sibling discount asked, by JUMA S. Open the details"
          details="ZAINAB OMARI SALIM"
          onOpen={() => {}}
        />
      </LogList>
      <p className="kit-spec">
        A day&apos;s log (<code>LogList</code>) in five columns, Time, the icon, Task, Details and Next, under 12px quiet names. The time in 13px 600 figures; the
        icon in a 40px Lavender Whisper disc, a Lavender Mist thread between discs; the task&apos;s name a button in 600 14.5px over a quiet line; the details in
        13.5px Slate Soft; a small button or who took the step at the end. The whole row opens it and turns Lavender Chrome on hover. A quiet line across the
        columns may start a group of rows, the thread stopping above it. Narrower than 714.5px (Home at 760px), the names go and the details and the end move
        under the task. Used on one screen: Home&apos;s Activity log.
      </p>
    </Card>
  )
}

function FilterBarCard() {
  return (
    <Card stack id="filter-bar" title="Filter row with Apply" data-bento="full">
      <FilterBar aria-label="Filter the audit" onSubmit={(event) => event.preventDefault()}>
        <FilterField size="date">
          <DateField id="kp-fbar-from" label="From" name="from" />
        </FilterField>
        <FilterField size="date">
          <DateField id="kp-fbar-to" label="To" name="to" />
        </FilterField>
        <FilterField size="wide">
          <Field id="kp-fbar-record" name="record" aria-label="Record" size="compact" alignStart placeholder="Admission Number or record id" />
        </FilterField>
        <FilterBarActions>
          <Button type="submit">Apply</Button>
          <RoundButton icon="reset" label="Clear filters" />
        </FilterBarActions>
      </FilterBar>
      <p className="kit-spec">
        Filter boxes that send with Apply (<code>FilterBar</code>), aligned at their foot, 10px × 8px apart. Each box takes room by its kind (<code>FilterField</code>):
        a date 260px, a short list 170px or 190px, a record box 300px and growing more. The actions sit at the end; on a phone they take their own line, Apply
        filling it, two dates or two lists share a line and the record box takes its own. Used on one screen: Audit.
      </p>
    </Card>
  )
}

function CodeBlockCard() {
  return (
    <Card stack id="code-block" title="Code block">
      <CodeBlock copyValue={`claude mcp add --transport http alrahmah-design ${DESIGN_ORIGIN}/mcp`} copyLabel="Copy command" copiedMessage="Copied" copyFailedMessage="Couldn’t copy. The text is selected: press Ctrl+C.">
        {`claude mcp add --transport http alrahmah-design \\\n  ${DESIGN_ORIGIN}/mcp`}
      </CodeBlock>
      <CodeBlock
        label="~/.codex/config.toml"
        copyValue={`[mcp_servers.alrahmah-design]\nurl = "${DESIGN_ORIGIN}/mcp"`}
        copyLabel="Copy settings"
        copiedMessage="Copied"
        copyFailedMessage="Couldn’t copy. The text is selected: press Ctrl+C."
      >
        {`[mcp_servers.alrahmah-design]\nurl = "${DESIGN_ORIGIN}/mcp"`}
      </CodeBlock>
      <p className="kit-spec">
        A command or a few lines of settings on Lavender Chrome, with the code chip’s copy button. Long lines scroll sideways inside the block. When the browser refuses
        the clipboard, the text is selected so it can be copied by hand.
      </p>
    </Card>
  )
}

const SAMPLE_MESSAGE =
  `Apply today using the link below to get 20,000/= off your child’s interview fee at Al-Rahmah Schools. Instead of paying 50,000/= you pay only 30,000/= if you use this link.\n\nRemember, this discount is for a limited time, so apply today before it ends: ${PUBLIC_ORIGIN}/apply?ref=AS-135`

function MessageBoxCard() {
  const [message, setMessage] = useState(SAMPLE_MESSAGE)
  return (
    <Card stack id="message-box" title="Message box">
      <MessageBox
        id="kp-message"
        aria-label="Message to send"
        value={message}
        onChange={setMessage}
        copyLabel="Copy message"
        copiedMessage="Message copied"
        copyFailedMessage="Couldn’t copy. The message is selected: press Ctrl+C."
      />
      <p className="kit-spec">
        A ready message to send, which the person can change first. The text area grows with the text, and the code block’s copy button sits in its corner. When
        the browser refuses the clipboard, the message is selected so it can be copied by hand.
      </p>
      <MessageText>{SAMPLE_MESSAGE}</MessageText>
      <p className="kit-spec">
        <code>MessageText</code>: a message that can’t be changed, shown as it will be sent, with its line breaks, scrolling inside past 24rem; a taller message takes keyboard focus and the focus ring, and with a label is a region of that name. The agents&apos;
        share and reminder messages, and the record&apos;s WhatsApp invitation, result message and SMS. <code>label</code> names it as a group (&ldquo;SMS
        text&rdquo;).
      </p>
      <ReadOut label="Read this to each family:" lang="sw">
        Code ya punguzo mliyotumia inatoa punguzo tena. Ada ya usaili sasa ni TZS 27,000 kwa kila mtoto.
      </ReadOut>
      <p className="kit-spec">
        <code>ReadOut</code>: words staff read out to a family, or a ready message to send under its own label, &ldquo;Read this to each
        family:&rdquo; or &ldquo;SMS to 0712 345 123&rdquo; in Small over the message, 6px down. Switch a code back on, Change an agent&apos;s
        discount, the messages in Home&apos;s Activity log sheets and the result SMS on the applicant record. <code>ref</code> is the message&apos;s,
        for a Copy button; <code>name</code> names the message for a screen reader (&ldquo;SMS text&rdquo;).
      </p>
    </Card>
  )
}

// ---------- Feedback ----------

function ChipsCard() {
  return (
    <Card stack id="chips" title="Chips">
      <div className="kp-rowx">
        {(["Applied", "Visited", "Interviewed", "Enrolled", "Declined", "Inactive", "Archived"] as const).map((s) => (
          <StatusChip key={s} status={s} />
        ))}
      </div>
      <div className="kp-rowx">
        <Tag tone="wait">Waiting</Tag>
        <Tag tone="ok">Paid</Tag>
        <Tag tone="bad">Overdue</Tag>
        <Tag tone="line">Tomorrow</Tag>
        <Tag tone="wait">Not known yet</Tag>
        <Tag>Year 2027</Tag>
        <Tag tone="taken">Taken and locked</Tag>
      </div>
      <div className="kp-rowx">
        <RegisteredChip />
        <Tag tone="bad" icon="alert">
          Didn&apos;t go
        </Tag>
      </div>
      <p className="kit-spec">
        <code>icon</code>: a 14px icon before the words, 4px from them, in the tag&apos;s own colour. Used on Check in, the Family page and
        Interviews&apos; Send to many. <code>RegisteredChip</code>: the green Registered for interview tag, on Check in and the Family
        page&apos;s student card.
      </p>
      <TagRow>
        <StatusChip status="Interviewed" />
        <Tag tone="line">Returning family</Tag>
        <Tag tone="line">Imported</Tag>
      </TagRow>
      <p className="kit-spec">
        <code>TagRow</code>: chips side by side, 6px apart, wrapping. The Applicants and Interviews side sheets&apos; heads, a
        record&apos;s title through <code>RecordHeader</code>, a status cell, the Seats class page&apos;s facts and an import&apos;s summary.
      </p>
      <div className="kp-rowx">
        <Tag tone="boys">Boys</Tag>
        <Tag tone="girls">Girls</Tag>
        <Tag tone="line">Mixed</Tag>
      </div>
      <div className="kp-rowx">
        {(["Passed", "Conditional", "Failed"] as const).map((r) => (
          <ResultTag key={r} result={r} />
        ))}
      </div>
      <p className="kp-rowx">
        Activity log <NewBadge>New</NewBadge>
      </p>
      <p className="kit-spec">
        <code>NewBadge</code>: a tiny orange pill after a link&apos;s name. Used on one screen: a page&apos;s sections in the sidebar.
      </p>
    </Card>
  )
}

function FiguresCard() {
  return (
    <Card stack id="figures" title="Key figure and was → now">
      <InsetBox>
        <KeyFigure label="Interview S/N" value={14} after={<span>for 2027</span>}>
          The S/N is the place on the 2027 interview list. It is not the Admission Number, which stays AR/2027/0148.
        </KeyFigure>
      </InsetBox>
      <KeyFigure label="Next follow-up" value="12 Dec 2026" after={<Tag tone="line">In 3 days</Tag>}>
        <p className="kit-text">Ask about the birth certificate.</p>
      </KeyFigure>
      <KeyFigure label="Code" value="ABC-123" after={<Tag tone="ok">Approved</Tag>}>
        <p className="kit-text">
          <span className="kit-quiet">Marketing Agent: </span>HALIMA SALUM ALLY
        </p>
      </KeyFigure>
      <p className="kit-spec">
        <code>KeyFigure</code>: the label above in 13px Slate Quiet, the figure 22px 600 with its tag or word beside it, then its lines
        in 13px, Quiet unless they say <code>kit-text</code>. Used on a record&apos;s Interview, Follow-ups and Referral cards and
        Interviews&apos; side sheet.
      </p>
      <KeyValueList
        items={[
          { key: "Class", value: <Change was="STD 2" now="STD 3" /> },
          { key: "Fee", value: <Change was="TZS 1,450,000" now="TZS 1,305,000" />, numeric: true },
        ]}
      />
      <p className="kit-spec">
        <code>Change</code>: the old value and the arrow in Slate Quiet, the new value 600 Ink; a screen reader hears &ldquo;changed
        to&rdquo;, or <code>said</code>. Used in the Audit log, a student&apos;s history, Staff and roles&apos; History, Import
        Marketing Agents and a discount&apos;s families.
      </p>
    </Card>
  )
}

function YearBandCard() {
  const [open, setOpen] = useState(false)
  return (
    <Card stack id="year-band" title="Joining-year band">
      <YearBand id="kp-yb-line" changeLabel="Change Year" open={open} controls="kp-yb-years" onChange={() => setOpen((o) => !o)}>
        Joining in <b>2027</b>
      </YearBand>
      {open && (
        <p id="kp-yb-years" className="kit-spec">
          The year choices open here: two tiles, This year and Next year.
        </p>
      )}
      <p className="kit-spec">
        <code>YearBand</code>: Lavender Whisper, the calendar icon, the year line in Indigo Night with the year bold, and Change
        Year on the right, a 44px text link. It wraps, centred, under 380px. Over the class question on Register students and the
        Admission form.
      </p>
    </Card>
  )
}

function PriceChangeCard() {
  return (
    <Card stack id="price-change" title="Price that went down">
      <p className="kit-text">
        <Change strike was="50,000" now="40,000" said="" />
      </p>
      <p className="kit-spec">
        <code>Change strike</code>: the old price struck through (1.5px), a spaced arrow, the new price; all of it in the size,
        colour and weight of its line, here the kit&apos;s body text. One screen uses it: the Admission form&apos;s &ldquo;Have a
        code?&rdquo; price box (<code>PriceAnchor</code>), under the saving. Anywhere else a changed value is plain{" "}
        <code>Change</code>.
      </p>
    </Card>
  )
}

function NoteCard() {
  return (
    <Card stack id="note" title="Note">
      <Note>Next step: Release the result.</Note>
      <Note tone="good">The 10% sibling discount is on 2 students.</Note>
      <Note tone="wait" title="Sibling request waiting.">
        Sent by AMINA on 2 Dec. The Admissions Manager decides.
      </Note>
      <Note tone="wait" icon="info">
        Sent from the Admission form. Check-in fills in the missing answers.
      </Note>
      <Note tone="bad">The payment form could not open. Check your connection and try again.</Note>
      <Note pending role="status">
        Checking the code…
      </Note>
      <Note>
        <NoteLines title="Fees that change">
          <span>HAMISI JUMA MRISHO pays the full fee.</span>
          <span>ZAINAB JUMA MRISHO keeps the Sibling 10%.</span>
        </NoteLines>
      </Note>
      <Note>
        <NoteLines title="In Google Sheets" steps>
          <li>Open the template: File, then Import, then Upload.</li>
          <li>Choose File, then Download, then Comma-separated values (.csv).</li>
        </NoteLines>
      </Note>
      <Note
        tone="wait"
        title="The STD 6 streams are full."
        action={
          <Button size="small" variant="go">
            Open a new STD 6 stream
          </Button>
        }
      >
        A child who pays the deposit now goes over the seats of the stream with the fewest students.
      </Note>
      <p className="kit-spec">
        <code>NoteLines</code>: the bold title, then each line on its own, 4px apart; <code>list</code> makes the lines a list for a screen reader; <code>steps</code> numbers them as steps to follow, 20px in (Import agents&apos; In Google Sheets). <code>action</code>: a button or link under the words, 10px down,
        keeping its own colour. Used on: Import applicants, Import agents, Import current students, Staff and roles, a student&apos;s father&apos;s name,
        Home&apos;s account changes, Seats, Follow-ups and Add an agent.
      </p>
      <Note>
        <p className="m-0">This parent or guardian is shared with 2 other children. Saving changes their details too:</p>
        <AffectedList
          items={[
            { id: "a", name: "HAMISI JUMA MRISHO", number: "ADMSN-50143" },
            { id: "b", name: "ZAINAB JUMA MRISHO", number: "ADMSN-50144" },
          ]}
        />
      </Note>
      <p className="kit-spec">
        <code>AffectedList</code>: the children a change also reaches, a bulleted list with each Admission Number in tabular figures, at the size of the text
        around it. A student&apos;s record (a Family step, a shared parent) and the Family page&apos;s custodian sheet.
      </p>
    </Card>
  )
}

function YearPickerCard() {
  return (
    <Card stack id="year-picker" title="Year box">
      <form aria-label="Choose year" onSubmit={(event) => event.preventDefault()}>
        <YearPicker id="kp-year" name="year" aria-label="Enrollment year" defaultValue="2027" />
      </form>
      <p className="kit-spec">
        <code>YearPicker</code>: a compact box 8rem wide, the year centred in even figures, and a small ghost Open year beside it. Put it in a GET form:
        Enter in the box opens the year too. Used on WhatsApp groups and Fee schedule.
      </p>
    </Card>
  )
}

function CallOfficeCard() {
  return (
    <Card stack id="call-office" title="Call the office">
      <CallOffice label="Stuck? Call the office." phone="+255 700 000 000" />
      <CallOffice label="Still need help?" phone="+255 700 000 000" small={{ call: "Call the office" }} />
      <p className="kit-spec">
        <code>CallOffice</code>: a quiet 14px line, then the office&apos;s number as an 18px Exo call link with the phone icon, centred. The Admission form, the agents&apos; Home and the public pages.{" "}
        <code>small</code> is the one under a link request (Forgot password, an expired link): a 13px Exo Slate 500 line, then &quot;Call the office: 0…&quot; as a 14px underlined Exo link with the 16px phone.
      </p>
    </Card>
  )
}

function NumberTextCard() {
  return (
    <Card stack id="number-text" title="Number in a line">
      <p className="kit-quiet">
        A parent or guardian change also reaches <NumberText>AR/2027/0152</NumberText>, who shares this contact.
      </p>
      <FieldError
        id="number-text-error"
        alignStart
        small
        message={
          <>
            That would make this student match <NumberText>AR/2027/0152</NumberText>, already on file. Nothing was saved.
          </>
        }
      />
      <p className="kit-spec">
        <code>NumberText</code>: an Admission Number inside a sentence, 600 tabular figures in the line&apos;s own colour: quiet in a quiet line, red in an error. Used
        on one screen: Re-applications.
      </p>
    </Card>
  )
}

function CodeTextCard() {
  return (
    <Card stack id="code-text" title="Code in a line">
      <p className="kit-spec">
        12 applicants carry <CodeText>AAN-132</CodeText>.
      </p>
      <KeyValueList items={[{ key: "Code", value: <CodeText>AAN-132</CodeText> }]} />
      <p className="kit-spec">
        <code>CodeText</code>: an agent&apos;s or a Promo code shown, not typed: mono 600 in Indigo with a little letter-spacing, the size of its line.
        The agents&apos; Home, Marketing Agents and Promo codes.
      </p>
    </Card>
  )
}

function LinkBoxCard() {
  return (
    <Card stack id="link-box" title="Link box">
      <LinkBox label="The group link families get">https://chat.whatsapp.com/EXAMPLE2027form1</LinkBox>
      <p className="kit-spec">
        <code>LinkBox</code>: a saved link in full under a 13.5px label, in 500 mono Indigo Night on Lavender Whisper, wrapping anywhere. A ghost
        button beside the page&apos;s other actions opens it. Used on WhatsApp groups.
      </p>
    </Card>
  )
}

function StatusLineCard() {
  return (
    <Card stack id="status-line" title="Status line">
      <StatusLine role={false}>Write why the discount is refused.</StatusLine>
      <StatusLine tone="good" role={false}>
        Saved.
      </StatusLine>
      <StatusLine tone="wait" role={false}>
        An earlier link was sent. Families who open it still reach the group.
      </StatusLine>
      <StatusWithLinks links={<QuietLink href="#status-line">Forgot your password?</QuietLink>}>Wrong email, mobile number or password.</StatusWithLinks>
      <p className="kit-spec">
        <code>StatusLine</code>: <code>tone</code> bad (the default), good or wait; <code>centred</code> under a centred card. An error is role alert and a
        saved line role status; with no words it draws nothing and keeps its live region. <code>StatusWithLinks</code> is the centred line with the
        quiet links that answer it, 4px under it: the sign-in card&apos;s wrong password with Forgot your password?
      </p>
    </Card>
  )
}

function EmptyStateCard() {
  return (
    <Card stack id="empty-state" title="Empty state">
      <EmptyState
        title="No applicant matches"
        hint="Clear the filter to see everyone."
        action={
          <Button variant="ghost" size="small">
            Clear the filter
          </Button>
        }
      />
      <EmptyState
        title="No one matching “AMINA” is on the 2027 list with these filters."
        hint="Check the spelling, or search by the Admission Number."
        clear={[<TextLink key="search">Clear the search</TextLink>, <TextLink key="filters">Clear filters</TextLink>]}
      />
      <EmptyState illustration="done" title="All caught up" hint="New work shows up here." />
      <EmptyState size="line" title="Nothing is waiting." />
      <EmptyState size="line" align="center" title="2 more in a school you can’t see." />
      <p className="kit-spec">
        <code>size=&quot;line&quot;</code>: the title alone, one 14px Slate Quiet line, the Quiet text style, where a picture would be too big: the bell, a search&apos;s no match
        under its box, a record&apos;s No follow-up scheduled. A screen never writes its own grey line. <code>role=&quot;status&quot;</code> for a line that changes, such as Loading…
        <code>align=&quot;center&quot;</code> centres it under a table: an agent&apos;s students that sit in a school the caller can&apos;t see. In a list card
        (<code>Card list</code>) it sits 12px above and below, in place of the rows or under them: the agents&apos; No match and Search for more.
      </p>
      <EmptyState illustration="oops" title="Something went wrong" hint="Your answers are kept." action={<Button size="small">Try again</Button>} />
      <EmptyState
        illustration="notfound"
        title="This page does not exist"
        hint="The link may be wrong or out of date."
        action={<GoBackOrHome homeHref="/" cameFromApp onBack={() => {}} size="small" />}
      />
    </Card>
  )
}

function BackButtonCard() {
  const page = useDesignPage()
  const [said, setSaid] = useState("")
  return (
    <Card stack id="back-button" title="Back">
      <p className="kit-spec">
        The 40px Round Back with the left arrow, left of a page title. It goes to the page you came from in the app, as the browser&apos;s back arrow
        does, so filters and scroll are as they were left. Opened straight from a link or a new tab, it goes to the page&apos;s fallback. Every page
        with a Back uses this one part. Click one: it says where it would go.
      </p>
      <div className="kp-gb">
        <InsetBox tone="chrome" centred>
          <small className="kit-small">From a page in the app</small>
          <BackButton fallback={page} cameFromApp onBack={() => setSaid("Back to the page you came from.")} />
        </InsetBox>
        <InsetBox tone="chrome" centred>
          <small className="kit-small">Opened directly</small>
          <BackButton fallback={page} cameFromApp={false} onBack={() => setSaid("To the page’s fallback, such as Applicants.")} />
        </InsetBox>
      </div>
      <p className="kit-spec" role="status">
        {said}
      </p>
    </Card>
  )
}

function GoBackOrHomeCard() {
  const page = useDesignPage()
  return (
    <Card stack id="go-back-or-home" title="Go back, or Home">
      <p className="kit-spec">
        The Go button of a page that does not exist. When the page before it, in the same tab, is one of ours it says Go back and returns there; opened
        directly (typed, a bookmark, a link from WhatsApp or another site) it goes Home. Public pages: Rudi nyuma · Go back, or Rudi mwanzo · Home.
      </p>
      <div className="kp-gb">
        <InsetBox tone="chrome" centred>
          <small className="kit-small">From a page in the app</small>
          <GoBackOrHome homeHref={page} cameFromApp onBack={() => {}} size="small" />
        </InsetBox>
        <InsetBox tone="chrome" centred>
          <small className="kit-small">Opened directly</small>
          <GoBackOrHome homeHref={page} cameFromApp={false} size="small" />
        </InsetBox>
      </div>
      <p className="kit-spec">
        <code>useCameFromApp()</code> answers the question for any part that needs the previous page; <code>PageTrail</code> in the root layout keeps the
        tab&apos;s note.
      </p>
    </Card>
  )
}

function LoadingStateCard() {
  return (
    <Card stack id="loading-state" title="Loading state">
      <LoadingState label="Finding the family…" />
      <LoadingState illustration="sending" label="Sending invites…" />
      <LoadingLine>Reading the record…</LoadingLine>
    </Card>
  )
}

function SkeletonCard() {
  return (
    <Card stack id="skeleton" title="Skeleton">
      <FieldStack>
        <SkeletonBlock width="60%" height={28} />
        <SkeletonBlock width="85%" height={14} />
        <SkeletonBlock width={140} height={36} shape="pill" />
        <SkeletonBlock height={120} shape="card" />
      </FieldStack>
      <FieldStack>
        <p className="kit-spec">
          <code>SkeletonHeader</code> draws a page’s header in PageHeader’s own boxes, so it takes the header’s spacing at every width. Wrap a page’s blocks in{" "}
          <code>SkeletonPage</code>, inside the page’s own layout classes. <code>fill</code> is for a page that fills the stage: its last
          block takes the height left, as the shell gives the real page (Staff and roles).
        </p>
        <SkeletonHeader title={180} count subtitle="min(24rem, 90%)" actions={[110]} actionHeight={36} />
      </FieldStack>
      <FieldStack>
        <p className="kit-spec">
          <code>SheetSkeleton</code>: a side sheet&apos;s record while it loads, blocks where the name, its line, the details and the button will be.
          Applicants and Interviews.
        </p>
        <SheetSkeleton label="Opening the record…" />
      </FieldStack>
      <FieldStack>
        <p className="kit-spec">
          <code>SkeletonList</code>: a list page&apos;s whole outline, the header, the tools at their own widths, the table&apos;s card and the count line.
          Interviews and Applicants; Re-applications with the search and its two pill tabs. <code>status</code> puts the Status box in place of the Enrollment year,
          Class and date boxes: Marketing Agents.
        </p>
        <SkeletonList label="Loading interviews…" title={170} count table={120} />
        <SkeletonList label="Loading Marketing Agents…" title={200} count table={120} status />
      </FieldStack>
      <FieldStack>
        <p className="kit-spec">
          <code>SkeletonTool</code>: one box of a list&apos;s row of tools at its own width, in a <code>ToolsRow</code>: <code>search</code>,{" "}
          <code>year</code>, <code>class</code>, <code>date</code>, <code>status</code> or the round <code>filter</code>. An agent&apos;s record.
        </p>
        <ToolsRow>
          <SkeletonTool box="search" />
          <SkeletonTool box="status" />
          <SkeletonTool box="filter" />
        </ToolsRow>
      </FieldStack>
      <FieldStack>
        <p className="kit-spec">
          <code>SkeletonSectionTitle</code>: a section title&apos;s 20px block with the title&apos;s 8px under it. Reports&apos; Dashboard heading.{" "}
          <code>SkeletonBlock reading</code>: at most 48rem wide, as the <code>Card reading</code> it stands for. An applicant&apos;s History.
        </p>
        <div>
          <SkeletonSectionTitle width={110} />
          <SkeletonBlock height={80} shape="card" reading />
        </div>
      </FieldStack>
      <FieldStack>
        <p className="kit-spec">
          <code>SkeletonReadWithEdit</code>: <code>ReadWithEdit</code> while its page loads, the Edit button&apos;s block over the read-only blocks, 18px
          apart. Fee schedule&apos;s amounts.
        </p>
        <SkeletonReadWithEdit edit={121}>
          <SkeletonBlock height={80} shape="card" />
        </SkeletonReadWithEdit>
      </FieldStack>
      <FieldStack>
        <p className="kit-spec">
          <code>SkeletonSeatTiles</code>: the seat tiles while their page loads, five blocks in the tiles&apos; own grid, two across in a narrow space.
          Seats.
        </p>
        <SkeletonSeatTiles />
      </FieldStack>
      <FieldStack>
        <p className="kit-spec">
          <code>SkeletonGuided</code>: a guided task&apos;s card while it loads, in the task&apos;s 640px centred column. Register students.
        </p>
        <SkeletonGuided height={160} />
      </FieldStack>
      <FieldStack>
        <p className="kit-spec">
          <code>SkeletonRows</code>: a card&apos;s rows while they load, 10px apart and 12px under the card&apos;s title. Home&apos;s Activity log.
        </p>
        <Card title="Activity log" log>
          <SkeletonRows rows={3} />
        </Card>
      </FieldStack>
    </Card>
  )
}

function TaskFinishedCard() {
  return (
    <Card stack id="task-finished" title="Task card and finished state" data-bento="full">
      <TaskCard className="kp-task">
        <FinishedState
          title="2 students registered"
          hint="Give the family these Admission Numbers."
          results={[
            { label: "Bakari Rashidi Kombo Said", value: "DMSN-90013" },
            { label: "Latifa Omari Juma Hassan", value: "DMSN-90014" },
          ]}
        >
          <Note tone="wait">1 discount request waits for the Admissions Manager. Remind the family to bring proof.</Note>
          <Button size="wide" chevron>
            Open Applicants
          </Button>
          <Button variant="ghost" size="wide">
            Register another family
          </Button>
        </FinishedState>
      </TaskCard>
      <p className="kit-spec">
        <code>useFocusFinishedTitle(ref)</code>: when a form gives way to a <code>FinishedState</code> used on its own, the title takes focus so it is read out;{" "}
        <code>GuidedTask</code> does this itself. Used on one screen: Import agents&apos; result. A page of one small card puts it in{" "}
        <code>CardStack narrow=&quot;centre&quot;</code>: at most 36rem and centred (the agents&apos; app&apos;s waiting, welcome and switched-off cards, and a
        student not found).
      </p>
    </Card>
  )
}

// ---------- App parts ----------

function ShellCard() {
  return (
    <Card stack id="shell" title="Shell: frame, top bar and sidebar" data-bento="full">
      <p className="kit-spec">
        Every site’s frame, the one this page sits in. A white frame holds the top bar and one rounded stage with a thin outline; every page sits inside the stage. The
        sidebar opens with its pages in 34px rows, 2px apart, and folds to a 60px rail of icons in circles up to 34px; on a phone it is a drawer. A page with sections lists
        them under its row, in groups that open one at a time, and the section on screen is marked as the page scrolls. On a page change each block of the page
        rises 10px and fades in (<code>data-rise=&quot;page&quot;</code> on the page column); a column or grid marked <code>data-rise=&quot;group&quot;</code>{" "}
        staggers its own blocks.
      </p>
      <div className="kp-rowx">
        <BrandLockup subtitle="Admissions Portal" />
      </div>
      <p className="kit-spec">
        <code>BrandLockup</code>: the round logo and the school&apos;s name over the site&apos;s, at the top of the sidebar and on the bare shell. The shell places it. Its logo is the{" "}
        <code>RoundLogo</code>, which comes in three sizes: 36px with a thin ring here, 34px bare in the agents&apos; top bar Home link, and 44px with the
        ring in the public pages&apos; brand top bar.
      </p>
      <p className="kit-spec">
        <code>Shell</code> takes the site&apos;s rows and groups, the row that is current, the sidebar as its cookies left it, and what the top bar holds: staff pass
        the search, the bell and the person, the agents app its own bar, this site its search and the lock. <code>BareShell</code> is the frame with only the brand
        in the top bar, for a page shown before anyone may go further. This page sits in the shell: fold the sidebar, drag its edge, or narrow the window to see the
        drawer.
      </p>
    </Card>
  )
}

// ---------- the cards by part ----------

const CARDS: Record<string, () => ReactNode> = {
  colour: ColourCard,
  type: TypeCard,
  "docs-text": DocsTextCard,
  eyebrow: EyebrowCard,
  icons: IconsCard,
  illustrations: IllustrationsCard,
  buttons: ButtonsCard,
  "button-states": ButtonStatesCard,
  "folding-button": FoldingButtonCard,
  "back-button": BackButtonCard,
  "go-back-or-home": GoBackOrHomeCard,
  "chip-buttons": ChipButtonsCard,
  fields: FieldsCard,
  "compact-fields": CompactFieldsCard,
  "field-table": FieldTableCard,
  "password-field": PasswordFieldCard,
  "locked-field": LockedFieldCard,
  "field-hint": FieldHintCard,
  "live-name": LiveNameCard,
  "name-pair": NamePairCard,
  selectors: SelectorsCard,
  "class-picker": ClassPickerCard,
  "confirmation-number": ConfirmationNumberCard,
  "last-name": LastNameCard,
  "type-ahead": PlaceListsCard,
  "school-fields": SchoolFieldsCard,
  "two-choices": TwoChoicesCard,
  "year-chip": YearChipCard,
  "popover-list": ListInPopoverCard,
  "field-stack": FieldStackCard,
  "names-codes": NamesCard,
  "form-parts": FormPartsSlot,
  "guided-form": GuidedFormCard,
  stepper: StepperCard,
  "stepper-reset": ChipUpBarCard,
  "answers-change": AnswersChangeCard,
  "summary-rows": SummaryRowsCard,
  "step-track": StepTrackCard,
  slider: SliderCard,
  "sign-up-steps": SignUpPartsCard,
  "page-header": PageHeaderCard,
  "page-layout": PageLayoutCard,
  "button-row": ButtonRowCard,
  "filter-table": FilterTableSlot,
  table: TableCard,
  "standard-table": StandardTableCard,
  "table-toolbar": TableToolbarCard,
  "table-header": TableHeaderCard,
  "column-width": ColumnWidthCard,
  "move-column": MoveColumnCard,
  "row-height": RowHeightCard,
  "overdue-date": OverdueDateCard,
  "column-filters": ColumnFiltersCard,
  "pop-spacing": PopSpacingCard,
  "range-filters": RangeFiltersCard,
  "change-view": ChangeViewCard,
  "cell-states": CellStatesCard,
  "table-save-bar": TableSaveBarCard,
  "save-check": SaveCheckCard,
  "confirm-popup": ConfirmPopupCard,
  "more-button": MoreButtonCard,
  "export-sheet": ExportSheetCard,
  "print-sheet": PrintSheetCard,
  "import-sheet": ImportSheetCard,
  "paper-page": PaperPageCard,
  "list-row": ListRowCard,
  "stat-card": StatCardCard,
  spark: SparkCard,
  "chart-plot": ChartPlotCard,
  "bar-list": BarListCard,
  "ring-chart": RingChartCard,
  "link-tile": LinkTileCard,
  "stat-tiles": StatTilesCard,
  "sample-tile": SampleTileCard,
  "tile-grid": TileGridCard,
  tabs: TabsCard,
  pagination: PaginationCard,
  "cards-chips": CardsChipsCard,
  "save-bar": SaveBarCard,
  "scroll-bar": ScrollBarCard,
  "filter-menu": FilterMenuCard,
  "link-rows": LinkRowsCard,
  "sections-kv": SectionsCard,
  "card-parts": CardPartsCard,
  "link-box": LinkBoxCard,
  "call-office": CallOfficeCard,
  "number-text": NumberTextCard,
  "code-text": CodeTextCard,
  "typed-text": TypedTextCard,
  "plain-list": PlainListCard,
  "change-lines": ChangeLinesCard,
  beside: BesideCard,
  "popover-body": PopoverBodyCard,
  "compare-grid": CompareGridCard,
  "pop-head": PopHeadCard,
  "wide-or-round-button": WideOrRoundButtonCard,
  "sticky-card-foot": StickyCardFootCard,
  "status-word": StatusWordCard,
  "check-in-bar": CheckInBarCard,
  "sheet-foot-summary": SheetFootCountCard,
  "assignee-picker": AssigneePickerCard,
  "lock-card": LockCardCard,
  "danger-section": SheetDeleteSectionCard,
  "declined-step": DeclinedStepCard,
  "entry-list": EntryListCard,
  "compact-list": CompactListCard,
  "review-rows": ReviewRowsCard,
  "contact-block": ContactBlockCard,
  "waiting-request": WaitingRequestCard,
  "money-row": MoneyRowCard,
  "call-row": CallRowCard,
  "seat-row": SeatRowCard,
  "ranked-list": RankedListCard,
  "rail-card": RailCardCard,
  "tick-list": TickListCard,
  "person-row": PersonRowCard,
  "filter-bar": FilterBarCard,
  "log-list": LogListCard,
  accordion: AccordionCard,
  timeline: TimelineCard,
  "seat-tiles": SeatTilesCard,
  "stream-table": StreamTableCard,
  "stream-row": StreamRowCard,
  "seat-capsules": SeatCapsulesCard,
  "table-figure": TableFigureCard,
  "table-pick": TablePickCard,
  "code-block": CodeBlockCard,
  "message-box": MessageBoxCard,
  "search-field": SearchFieldCard,
  "search-match": SearchMatchCard,
  "date-choice": DateChoiceCard,
  "column-header": ColumnHeaderCard,
  "value-list": ValueListCard,
  "key-facts": KeyFactsCard,
  "filter-groups": FilterGroupsCard,
  "select-chips": SelectChipsCard,
  "chip-picker": ChipPickerCard,
  "list-foot": ListFootCard,
  "list-toolbar": ListToolbarCard,
  chips: ChipsCard,
  note: NoteCard,
  figures: FiguresCard,
  "price-change": PriceChangeCard,
  "year-band": YearBandCard,
  "in-place-form": InPlaceFormCard,
  "task-title": TaskTitleCard,
  "guided-subhead": GuidedSubHeadCard,
  "step-group": StepGroupCard,
  "fee-summary": FeeSummaryCard,
  "optional-field": OptionalFieldCard,
  "field-with-button": FieldWithButtonCard,
  "code-display": CodeDisplayCard,
  "logo-loader": LogoLoaderCard,
  "sign-in-fields": SignInFieldsCard,
  "public-card": PublicCardCard,
  "menu-danger-row": MenuDangerRowCard,
  "guided-password": GuidedPasswordCard,
  "icon-disc": IconDiscCard,
  "finished-results": FinishedResultsCard,
  "start-over-sheet": StartOverSheetCard,
  "brand-card": BrandCardCard,
  "language-switch": LanguageSwitchCard,
  "status-line": StatusLineCard,
  "year-picker": YearPickerCard,
  toast: ToastCard,
  tooltips: TooltipsCard,
  "empty-state": EmptyStateCard,
  "no-access": NoAccessCard,
  "page-error": PageErrorCard,
  "other-school-card": OtherSchoolCardCard,
  "sibling-rows": SiblingRowsCard,
  "access-request": AccessRequestCardCard,
  "loading-state": LoadingStateCard,
  skeleton: SkeletonCard,
  finish: FinishCard,
  "task-finished": TaskFinishedCard,
  sheet: SheetCard,
  "side-sheet": SideSheetCard,
  popover: PopoverCard,
  "profile-row": ProfileRowCard,
  shell: ShellCard,
  bell: BellCard,
  "person-pill": PersonPillCard,
  "account-menu": AccountMenuCard,
  "top-bar-search": TopBarSearchCard,
  avatars: AvatarsCard,
  "code-chip": CodeChipCard,
  seat: SeatCard,
  "classroom-map": ClassroomMapCard,
  "class-picture": ClassPictureCard,
  "top-bar-swap": TopBarSwapCard,
  "key-hint": KeyHintCard,
  "search-results": SearchResultsCard,
  "brand-top-bar": BrandTopBarCard,
  "code-picker": CodePickerCard,
  "offer-price": OfferPriceCard,
  "switch-row": SwitchRowCard,
  "language-card": LanguageCardCard,
  money: MoneyCard,
  dates: DatesCard,
  phones: PhonesCard,
  copy: CopyCard,
  whatsapp: WhatsAppCard,
  downloads: DownloadsCard,
  drafts: DraftsCard,
  "leave-guard": LeaveGuardCard,
  "list-address": ListAddressCard,
  "local-formats": LocalFormatsCard,
  "lost-save": LostSaveCard,
  "latest-answer": LatestAnswerCard,
  "latest-request": LatestRequestCard,
  "latest-pick": LatestPickCard,
  "optimistic-save": OptimisticSaveCard,
  "turnstile": TurnstileCard,
  "browser-says-no": BrowserSaysNoCard,
  "save-file": SaveFileCard,
  "bell-seen": BellSeenCard,
  "step-in-address": StepInAddressCard,
  "remembered-rows": RememberedRowsCard,
  "remembered-view": RememberedViewCard,
  "table-address": TableAddressCard,
  "table-drafts": TableDraftsCard,
  "scroll-to-anchor": ScrollToAnchorCard,
  "card-scroll-top": CardScrollTopCard,
  "shell-memory": ShellMemoryCard,
  "open-with-today": OpenWithTodayCard,
  "fresh-open": FreshOpenCard,
  "countdown": CountdownCard,
  "last-shown": LastShownCard,
  "keyboard-lands": KeyboardLandsCard,
  "search-shortcut": SearchShortcutCard,
  "search-box-keys": SearchBoxKeysCard,
  "announcer": AnnouncerCard,
  "motion-provider": MotionProviderCard,
}

/** The ids of the cards: one for every part of the catalogue (lib/design-site/catalog.ts). */
export const KIT_CARD_IDS = Object.keys(CARDS)

/** One part's card alone, on the part's own page (the design docs, 29 Nov 2026). */
export function PartDemo({ id }: { id: string }) {
  const Draw = CARDS[id]
  if (!Draw) return null
  return (
    <Bento data-rise="group">
      <Draw />
    </Bento>
  )
}
