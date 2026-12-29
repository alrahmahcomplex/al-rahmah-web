"use client"

import { useState } from "react"

import {
  Button,
  Card,
  CardStack,
  ChipPanel,
  ChipPicker,
  ColumnHeader,
  DateChoice,
  EmptyState,
  Field,
  FilterChoices,
  FilterGroupsMenu,
  FilterLine,
  Highlight,
  LabelledSearchBar,
  ListFoot,
  RowsChip,
  type RowsPerPage,
  SearchField,
  Select,
  type SortDirection,
  Table,
  TextLink,
  TextLinkTo,
  ToolsRow,
} from "@/components/kit"
import { formatDate } from "@/lib/school-calendar"

// The tools of a long list (Interviews revamp, prototype
// 1MpUKuX27V6pc1CS1z1URz v5), built in components/kit/list-tools.tsx and shown
// here before a screen uses them (DESIGN.md, The Kit First Rule). Fixture data only.
// Small select chips, the chip picker, the reset in each popover's foot and
// the table's fixed, sticky headings come from prototype XmeNSdGyrZk4HWkgc7nJnW v11.

// The page is built ahead of time, so its examples use a fixed day: one read
// from the clock would differ between the build and the visit, and hydration
// would not match.
const EXAMPLE_DAY = "2026-11-19"

const RESULTS = [
  { value: "none", label: "No result yet", count: 51 },
  { value: "Passed", label: "Passed", count: 55 },
  { value: "Conditional", label: "Conditional", count: 16 },
  { value: "Failed", label: "Failed", count: 20 },
]
const ALL_CLASSES = ["DAY CARE", "KG 1", "KG 2", "STD 1", "STD 2", "STD 3", "STD 4", "STD 5", "STD 6", "STD 7", "FORM 1", "FORM 2", "FORM 3", "FORM 4"].map((name) => ({
  value: name,
  label: name,
}))
const RESULT_CHIPS = RESULTS.map(({ value, label }) => ({ value, label }))
const classSummary = (picked: readonly string[]) => (picked.length === 1 ? picked[0] : `${picked.length} classes`)

export function SearchFieldCard() {
  const [q, setQ] = useState("ami")
  return (
    <Card stack id="search-field" title="Search field with Clear">
      <SearchField value={q} onChange={setQ} label="Search the example list" placeholder="Search a name or Admission Number" />
      <p className="kit-spec">
        The compact field with the search icon. The list changes on every letter, with no Search button; the round × shows once
        something is typed, and it and Escape clear the field and keep the cursor in it.
      </p>
    </Card>
  )
}

/** Home's check-in bar, the one LabelledSearchBar (#508, a part used once gets its own card). */
export function CheckInBarCard() {
  const [bar, setBar] = useState("")
  return (
    <Card stack id="check-in-bar" title="Check-in bar">
      <LabelledSearchBar
        icon="checkin"
        label="Check in a family"
        clearable={bar !== ""}
        onClear={() => setBar("")}
        action={
          <Button variant="ghost" size="small">
            Find the family
          </Button>
        }
      >
        <Field
          size="compact"
          icon="search"
          alignStart
          value={bar}
          onChange={(event) => setBar(event.target.value)}
          placeholder="Student name or Admission Number"
          aria-label="Student name or Admission Number"
        />
      </LabelledSearchBar>
      <p className="kit-spec">
        <code>LabelledSearchBar</code>: a big round search bar with its name on the left and one action on the right; it lights up while it holds focus, and on a
        phone only the icon stays. Used on one screen: Home&apos;s check-in bar.
      </p>
    </Card>
  )
}

export function SearchMatchCard() {
  return (
    <Card stack id="search-match" title="Search match">
      <p className="kp-rowx">
        <TextLinkTo href="#search-match">
          <Highlight text="AMINA JUMA MRISHO" marks={[[0, 3]]} />
        </TextLinkTo>
        <TextLinkTo href="#search-match">
          <Highlight text="SAID AMANI NGOWI" marks={[[5, 7]]} />
        </TextLinkTo>
        <span>
          <Highlight text="ADMSN-00142" marks={[[8, 11]]} />
        </span>
      </p>
      <p className="kit-spec">The letters a search matched, in Orange Tint with Sunrise Deep text. Only what matched is marked, never the whole name.</p>
    </Card>
  )
}

export function DateChoiceCard() {
  const today = EXAMPLE_DAY
  const [day, setDay] = useState("")
  const [picked, setPicked] = useState(EXAMPLE_DAY)
  const [shown, setShown] = useState("")
  return (
    <Card stack id="date-choice" title="Date choice">
      <div className="kp-rowx">
        <DateChoice label="Registered on" value={day} onChange={setDay} formatDay={formatDate} today={today} />
        <DateChoice label="Registered on" value={picked} onChange={setPicked} formatDay={formatDate} today={today} />
        <DateChoice
          label="Day shown"
          value={shown}
          onChange={(next) => setShown(next === today ? "" : next)}
          formatDay={formatDate}
          today={today}
          anyLabel="Today"
          max={today}
        />
      </div>
      <p className="kit-spec">
        The Select&apos;s 44px pill with the calendar icon, opening the kit&apos;s month calendar with the reset button (Any date) and
        Today at its foot; the reset stays faded until a day is picked. A picked day turns the pill Lavender Whisper with the indigo
        line, as a filter that is on. One day at a time. With a last day (max), later days are greyed out: the third pill shows a log,
        so it offers today and earlier, and its empty value means today, as the Activity log on Home uses it. On a phone it is a 40px round white button with the calendar alone, like
        Filter; a picked day shows only the orange dot, and the button&apos;s name still says the day.
      </p>
    </Card>
  )
}

type DemoRow = { id: string; sn: number; name: string; className: string; score: number | null }
const DEMO: DemoRow[] = [
  { id: "a", sn: 142, name: "ELIA JUMA NYONI", className: "FORM 3", score: null },
  { id: "b", sn: 141, name: "RAJABU JUMA KASSIM", className: "DAY CARE", score: 64 },
  { id: "c", sn: 140, name: "IDRISA JUMA KIBWANA", className: "FORM 1", score: 82 },
]

export function ColumnHeaderCard() {
  const [sort, setSort] = useState<{ key: "sn" | "score"; dir: SortDirection } | null>(null)
  const [classes, setClasses] = useState<string[]>([])
  const press = (key: "sn" | "score") => setSort((now) => (!now || now.key !== key ? { key, dir: "asc" } : now.dir === "asc" ? { key, dir: "desc" } : null))
  const dir = (key: "sn" | "score") => (sort?.key === key ? sort.dir : null)
  const rows = DEMO.filter((row) => classes.length === 0 || classes.includes(row.className)).sort((a, b) => {
    if (!sort) return b.sn - a.sn
    const sign = sort.dir === "asc" ? 1 : -1
    const x = sort.key === "sn" ? a.sn : (a.score ?? Infinity)
    const y = sort.key === "sn" ? b.sn : (b.score ?? Infinity)
    return x === y ? 0 : (x < y ? -1 : 1) * sign
  })
  return (
    <Card stack id="column-header" title="Sortable column heading" data-bento="full">
      <Table
        label="Example list"
        rowKey={(row) => row.id}
        rows={rows}
        minWidth={420}
        columns={[
          {
            header: <ColumnHeader label="S/N" sort={dir("sn")} onSort={() => press("sn")} />,
            name: "S/N",
            width: 72,
            ariaSort: dir("sn") === "asc" ? "ascending" : dir("sn") === "desc" || !sort ? "descending" : undefined,
            cell: (row) => <b>{row.sn}</b>,
          },
          { header: "Student", rowHeader: true, cell: (row) => row.name },
          {
            header: (
              <ColumnHeader
                label="Class"
                filterOn={classes.length > 0}
                filterWide
                filter={(close) => (
                  <ChipPanel label="Class" hint="You can select multiple classes." options={ALL_CLASSES} value={classes} onChange={setClasses} clearLabel="Show every class" onDone={close} />
                )}
              />
            ),
            name: "Class",
            width: 104,
            cell: (row) => row.className,
          },
          {
            header: <ColumnHeader label="Score" sort={dir("score")} onSort={() => press("score")} />,
            name: "Score",
            width: 96,
            ariaSort: dir("score") === "asc" ? "ascending" : dir("score") === "desc" ? "descending" : undefined,
            align: "end",
            cell: (row) => (row.score === null ? "–" : `${row.score}%`),
          },
        ]}
        empty={
          <EmptyState
            illustration="search"
            title="No interviews match these filters."
            action={<TextLink onClick={() => setClasses([])}>Clear filters</TextLink>}
          />
        }
      />
      <p className="kit-spec">
        After a sortable name, two small chevrons, both faint until pressed. First press: lowest first, ˄ bright. Second: highest
        first, ˅ bright. Third: back to the page&apos;s own order. A name with a dotted line opens that column&apos;s filter; an orange
        dot follows it while the filter is on. The column carries aria-sort. Every column but the name has a fixed width, so the
        headings stay put with rows or without: pick KG 2 to see the empty state under them.
      </p>
    </Card>
  )
}

export function FilterGroupsCard() {
  const [result, setResult] = useState<string[]>(["Conditional"])
  const [fee, setFee] = useState("")
  return (
    <Card stack id="filter-groups" title="Filter button with groups">
      <div className="kp-rowx">
        <FilterGroupsMenu
          title="Filter interviews by"
          onClear={() => {
            setResult([])
            setFee("")
          }}
          groups={[
            { key: "result", label: "Result", hint: "You can select multiple results.", many: true, look: "grid", wideFirst: 2, options: RESULT_CHIPS, value: result, onChange: setResult },
            { key: "fee", label: "Interview fee", look: "grid", options: [{ value: "Paid", label: "Paid" }, { value: "Not Paid", label: "Not Paid" }], value: fee, onChange: setFee },
          ]}
        />
        <p className="kit-spec">
          On: <b>{[RESULTS.filter((r) => result.includes(r.value)).map((r) => r.label).join(", "), fee].filter(Boolean).join(" · ") || "nothing"}</b>
        </p>
      </div>
      <p className="kit-spec">
        The 40px Filter button with the orange dot while any filter is on, opening a title (Filter, what the page lists, by) and
        each group under its name. A group that takes several choices has a faint italic line after its name. Its choices are
        small select chips with no counts; the line under the list says how many match. The reset button (faded until a filter is
        on) and Done sit at the foot; a choice applies at once and the menu stays open.
      </p>
    </Card>
  )
}

export function SelectChipsCard() {
  const [one, setOne] = useState("STD 1")
  const [many, setMany] = useState<string[]>(["KG 1", "FORM 2"])
  return (
    <Card stack id="select-chips" title="Small select chips">
      <FilterChoices label="One class" look="grid" options={ALL_CLASSES.slice(3, 5)} value={one} onChange={setOne} />
      <FilterChoices label="Several results" many look="grid" wideFirst={2} options={RESULT_CHIPS} value={many} onChange={setMany} />
      <p className="kit-spec">
        The forms&apos; rounded rectangle (10px corners) at 36px, three across in a grid, or two across for longer words
        (<code>wideFirst</code>). A table&apos;s Filter menu puts a group two across (<code>half</code>) when it has three choices or fewer, or one of 14 to 16
        letters; a longer one takes a whole row and leaves the others as they are. A pick is Rahmah Indigo with white words, with no tick. All comes
        first and clears the group. One choice or several; no counts.
      </p>
    </Card>
  )
}

export function ChipPickerCard() {
  const [none, setNone] = useState<string[]>([])
  const [picked, setPicked] = useState<string[]>(["KG 1", "STD 3", "FORM 4"])
  return (
    <Card stack id="chip-picker" title="Chip picker">
      <div className="kp-rowx">
        <ChipPicker label="Class" hint="You can select multiple classes." options={ALL_CLASSES} value={none} onChange={setNone} summary={classSummary} clearLabel="Show every class" />
        <ChipPicker label="Class" hint="You can select multiple classes." options={ALL_CLASSES} value={picked} onChange={setPicked} summary={classSummary} clearLabel="Show every class" />
      </div>
      <p className="kit-spec">
        The Select&apos;s pill for a filter that takes several choices: its name on the left, what is picked by the arrow (All, the
        one choice, or how many). It opens the small select chips with the reset and Done. A pick turns it Lavender Whisper with
        the indigo line, as the date choice does. On a phone the name and the value sit close together, and once something is
        picked the pill shows the value alone. In a toolbar, <code>grow</code> lets it take the room the other tools leave in
        their row on a phone, so it keeps one size whatever is picked.
      </p>
    </Card>
  )
}

export function ListFootCard() {
  const [page, setPage] = useState(1)
  const [rows, setRows] = useState<RowsPerPage>(50)
  const from = (page - 1) * rows
  return (
    <Card stack id="list-foot" title="List foot" data-bento="full">
      <ListFoot
        summary={
          <>
            Showing{" "}
            <RowsChip
              from={from + 1}
              to={Math.min(from + rows, 142)}
              value={rows}
              onChange={(next) => {
                setRows(next)
                setPage(Math.floor(from / next) + 1)
              }}
            />{" "}
            of <b>142</b> interviews
          </>
        }
        pagination={{ label: "Example pages", page, pageCount: Math.ceil(142 / rows), onPage: setPage, previousLabel: "Previous page", nextLabel: "Next page", pageLabel: (each) => `Page ${each}` }}
      />
      <ListFoot
        action={
          <Button variant="ghost" onClick={() => {}}>
            Show more
          </Button>
        }
      />
      <p className="kit-spec">
        The count on the left, the page numbers on the right. The rows on show sit in the Rows chip, a small outlined chip that opens Rows per page: 25, 50 or
        100. A new size keeps the first row on screen in view, and the computer remembers it for the next visit. With a search or a filter on, the count is of
        the matches. On a phone the count and the page numbers under it are centred. <code>action</code> sets one link or ghost button at the end in place of
        the page numbers, centred on a phone: the agents&apos; Students list, whose &quot;See all&quot; and Show more sit 12px under its card.
      </p>
    </Card>
  )
}

export function ListToolbarCard() {
  const today = EXAMPLE_DAY
  const [q, setQ] = useState("")
  const [year, setYear] = useState("2027")
  const [classes, setClasses] = useState<string[]>([])
  const [day, setDay] = useState("")
  return (
    <Card stack id="list-toolbar" title="List toolbar" data-bento="full">
      <CardStack>
        <ToolsRow>
        <SearchField value={q} onChange={setQ} label="Search the example list" placeholder="Search a name or Admission Number" />
        <Select
          aria-label="Enrollment year"
          prefix="Enrollment year"
          value={year}
          onValueChange={setYear}
          fit
          options={[
            { value: "2026", label: "2026", hint: "· 4 interviews" },
            { value: "2027", label: "2027", hint: "· 142 interviews" },
            { value: "2028", label: "2028", hint: "· 2 interviews" },
          ]}
        />
        <ChipPicker grow label="Class" hint="You can select multiple classes." options={ALL_CLASSES} value={classes} onChange={setClasses} summary={classSummary} clearLabel="Show every class" />
        <DateChoice label="Registered on" value={day} onChange={setDay} formatDay={formatDate} today={today} />
        <FilterGroupsMenu
          title="Filter interviews by"
          onClear={() => {}}
          groups={[{ key: "result", label: "Result", hint: "You can select multiple results.", many: true, look: "grid", wideFirst: 2, options: RESULT_CHIPS, value: [], onChange: () => {} }]}
        />
        </ToolsRow>
        {classes.length > 0 && <FilterLine filters={classes} onClear={() => setClasses([])} />}
      </CardStack>
      <FilterLine>
        <span>
          Results for <b>&ldquo;asha&rdquo;</b> · 3 · all years
        </span>
        <TextLink onClick={() => {}}>Show all</TextLink>
      </FilterLine>
      <p className="kit-spec">
        One row, edge to edge (<code>ToolsRow</code>): the search field takes the room the others leave. The year&apos;s Select fits its words
        (<code>fit</code>); it names itself inside the pill (<code>prefix</code>) and adds a quiet note to each choice in its list (<code>hint</code>). The chip
        picker follows it. On a page, wrap the row (and the filter line) in <code>StickyTools</code>: once the title scrolls away,
        it stays at the top of the stage, and a <code>sticky</code> Table keeps its headings just under it while the rows scroll.
        On a phone the search takes the first line and the rest share one row under it, as wide as the search: the year&apos;s pill
        shows the value alone, the chip picker takes the room left (<code>grow</code>), and the date choice is a round calendar button like Filter,
        with the orange dot once a day is picked. Under the row, once a filter is on, <code>FilterLine</code> says what is on (&ldquo;Filtered
        by <b>FORM 1</b>&rdquo;, 13.5px Slate Soft, the filters in 600 Ink) with Clear filters; without filters it holds one line of its own in the same
        style, as Interviews&apos; &ldquo;Tick results that are ready to send&rdquo;, or a search&apos;s results with the searched words in 600 Ink, as
        above (the agents&apos; Students, in the page title&apos;s line with <code>as=&quot;span&quot;</code>). Filter pills after the search, as
        Re-applications&apos; Unreviewed and Reviewed, sit in <code>ToolsRow</code> too. Pick a class to see it.
      </p>
    </Card>
  )
}
