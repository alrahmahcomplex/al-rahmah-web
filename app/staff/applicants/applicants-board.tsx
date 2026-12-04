"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import {
  Card,
  ChipPanel,
  ChipPicker,
  ChoicesPanel,
  ColumnHeader,
  DateChoice,
  DatePanel,
  EmptyState,
  FilterGroupsMenu,
  FoldingButton,
  Highlight,
  ListFoot,
  PageHeader,
  parseRows,
  RowsChip,
  SearchField,
  Select,
  StatusChip,
  StickyTools,
  Table,
  Tag,
  TextLink,
  toast,
  ValuePanel,
  type FilterChoice,
  type RowsPerPage,
  type TableColumn,
} from "@/components/kit"
import {
  admissionMarks,
  listedValues,
  nameMarks,
  nextSort,
  pageCount,
  pageKeeping,
  pageOf,
  pickedValues,
  pickFrom,
  pickWords,
  searchTerms,
} from "@/lib/list-board"
import { formatDate } from "@/lib/school-calendar"
import type { AssignableStaff } from "@/lib/services/applicant-assignees"
import { DAY_OR_BOARDING, LEAD_CLASSES, LEAD_STATUSES, type LeadClass, type LeadStatus, type SiblingFollowUp } from "@/lib/services/leads"

import { LIST_ROWS_COOKIE, readCookie, sidebarCookie } from "../shell-cookies"
import { ApplicantSheet, type SheetApplicant } from "./applicant-sheet"
import { applicantsHref, narrowed, NOT_ASSIGNED, parseBoard, passes, sortRows, type ApplicantRow, type BoardState, type FilterKey, type SortKey } from "./board"
import { ExportSheet } from "./export-sheet"
import type { ExportOptions } from "./export/options"
import { ImportSheet } from "./import-sheet"
import { recordFromApplicants } from "./record-link"
import { assignApplicantAction, loadApplicantSheet } from "./sheet-actions"
import type { ApplicantSheetAnswer } from "./sheet-view"

const STATUS_CHOICES: FilterChoice[] = LEAD_STATUSES.map((status) => ({ value: status, label: status }))
const DB_CHOICES: FilterChoice[] = DAY_OR_BOARDING.map((each) => ({ value: each, label: each }))
const CLASS_CHOICES: FilterChoice[] = LEAD_CLASSES.map((name) => ({ value: name, label: name }))

const CLASS_HINT = "You can select multiple classes."
const STATUS_HINT = "You can select multiple statuses."

// What a sort button says the next press does, for the columns sorted by words.
const NAME_SORT_WORDS = { lowest: "A to Z", highest: "Z to A", usual: "back to the newest first" }
const DATE_SORT_WORDS = { lowest: "soonest first", highest: "latest first", usual: "back to the newest first" }

// The columns filtered by the tick-box value list (#666 decision 12): each row's value, "" for none, and what "Filtered by" counts them as.
type ValueKey = "student" | "referral" | "next"
const VALUE_COLUMNS: Record<ValueKey, { label: string; noun: string; value: (row: ApplicantRow) => string; none?: string }> = {
  student: { label: "Student", noun: "students", value: (row) => row.studentName },
  referral: { label: "Referral", noun: "codes", value: (row) => row.referralCode ?? "", none: "None" },
  next: { label: "Next step", noun: "steps", value: (row) => row.nextStep ?? "", none: "No next step" },
}

// The Sibling follow-up lists Reports opens (#311), as the "Filtered by" line names them.
const FOLLOW_UP_LABELS: Record<SiblingFollowUp, string> = {
  fee_edit_needed: "Granted: fee edit needed",
  no_full: "Enrolled at 10%, no sibling Enrolled at full",
  not_known: "Previous school not known yet",
  missing: "Previous school missing",
  kept_ten: "Kept the 10% from the old family rule",
}

const LOST: ApplicantSheetAnswer = { status: "failed" }
const REGISTER_HREF = "/staff/check-in/new"

/** What the Class box says: the one class picked, or how many. */
const classSummary = (picked: readonly string[]) => (picked.length === 1 ? picked[0] : `${picked.length} classes`)

// Told when the Rows chip saves a new rows per page in its cookie.
const rowsSaved = new Set<() => void>()
const onRowsSaved = (listener: () => void) => {
  rowsSaved.add(listener)
  return () => {
    rowsSaved.delete(listener)
  }
}

/**
 * The Applicants list (prototype D7FoCbSoow7QWMMDAf1MVf v5, the standard list
 * page): the whole enrollment year, searched, filtered, sorted and paged here
 * as staff type. The state is the address, written with replaceState, so
 * nothing goes back to the server until the year changes or a save refreshes
 * the rows.
 */
export function ApplicantsBoard({
  year,
  years,
  rows,
  today,
  savedRows,
  siblingIds,
  importLabel,
  stepsMissing,
  assignable,
  canImport,
  staffName,
  exportOptions,
  exportYears,
  canRegister,
}: {
  year: number
  // Each year with its number of applicants, oldest first.
  years: { year: number; count: number }[]
  rows: ApplicantRow[]
  // Today in Tanzania, "YYYY-MM-DD".
  today: string
  // Rows per page this computer last picked (its cookie), for an address that doesn't say.
  savedRows: RowsPerPage
  // The applicants a Sibling follow-up count from Reports names, while the address asks for one.
  siblingIds: readonly string[] | null
  // What the "Filtered by" line says while the list shows one import's applicants.
  importLabel: string | null
  // The next steps could not all be worked out.
  stepsMissing: boolean
  // The staff the signed-in person may assign; null without leads.assign.
  // Each with the classes their role sees: an applicant offers only those who see its class (ADR 0011).
  assignable: AssignableStaff[] | null
  canImport: boolean
  staffName: string
  exportOptions: ExportOptions
  exportYears: number[]
  canRegister: boolean
}) {
  const router = useRouter()
  const params = useSearchParams()
  // The cookie as the browser holds it now, so a list Back brings from the router's cache still shows what was picked last.
  const rowsHere = useSyncExternalStore(onRowsSaved, () => parseRows(readCookie(document.cookie, LIST_ROWS_COOKIE)) ?? savedRows, () => savedRows)
  // A Sibling follow-up list the page didn't read (it needs payments.view) is no filter at all.
  const state = useMemo(() => {
    const fromAddress = parseBoard(params, rowsHere)
    return fromAddress.sibling && !siblingIds ? { ...fromAddress, sibling: null } : fromAddress
  }, [params, rowsHere, siblingIds])
  const terms = useMemo(() => searchTerms(state.q), [state.q])
  const sibling = useMemo(() => (siblingIds ? new Set(siblingIds) : null), [siblingIds])

  const set = (changes: Partial<BoardState>) => {
    // A new search or filter starts at the first page.
    const page = "page" in changes ? changes.page! : changes.open !== undefined || changes.sort !== undefined ? state.page : 1
    const next = { ...state, ...changes, page }
    // The list's own address always names its rows per page, so a shared or saved address shows the same rows on any computer.
    window.history.replaceState(null, "", applicantsHref(year, next, null))
  }

  const shown = useMemo(() => sortRows(rows.filter((row) => passes(row, state, terms, sibling)), state.sort), [rows, state, terms, sibling])
  const { page, rows: pageRows, from } = pageOf(shown, state.page, state.rows)

  // A new rows per page keeps the first row on screen in view, and this computer remembers it.
  const setRows = (next: RowsPerPage) => {
    document.cookie = sidebarCookie(LIST_ROWS_COOKIE, String(next))
    set({ rows: next, page: pageKeeping(from, next) })
    rowsSaved.forEach((listener) => listener())
  }
  const count = (key: FilterKey, test: (row: ApplicantRow) => boolean) => rows.filter((row) => passes(row, state, terms, sibling, key) && test(row)).length

  // The Assignee column's list: nobody yet, then everyone assigned in this year, by name.
  const assignees = useMemo(() => {
    const byId = new Map<string, string>()
    for (const row of rows) if (row.assignee) byId.set(row.assignee.id, row.assignee.name)
    return [...byId].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => ({ id, name }))
  }, [rows])
  const choices = {
    status: STATUS_CHOICES.map((c) => ({ ...c, count: count("status", (row) => row.status === c.value) })),
    assignee: [
      { value: NOT_ASSIGNED, label: "Not assigned", count: count("assignee", (row) => row.assignee === null) },
      ...assignees.map((each) => ({ value: each.id, label: each.name, count: count("assignee", (row) => row.assignee?.id === each.id) })),
    ],
  }
  const pickedClasses = [...state.classes].sort((a, b) => LEAD_CLASSES.indexOf(a) - LEAD_CLASSES.indexOf(b))
  const setClasses = (value: string[]) => set({ classes: value as LeadClass[] })
  const setStatus = (value: string[]) => set({ status: LEAD_STATUSES.filter((each) => value.includes(each)) })
  const setDb = (value: string) => set({ db: value as BoardState["db"] })
  const setAssignee = (value: string[]) => set({ assignee: value })
  // Each value column's list: the values of the rows the other filters leave, and any it has picked.
  const listed = (key: ValueKey) => listedValues(rows.filter((row) => passes(row, state, terms, sibling, key)).map(VALUE_COLUMNS[key].value), state[key])
  const lists = { student: listed("student"), referral: listed("referral"), next: listed("next") }
  // Each value column's values in the whole year, so a pick means the same rows whatever else is on.
  const wholes = useMemo(
    () => ({
      student: [...new Set(rows.map(VALUE_COLUMNS.student.value))],
      referral: [...new Set(rows.map(VALUE_COLUMNS.referral.value))],
      next: [...new Set(rows.map(VALUE_COLUMNS.next.value))],
    }),
    [rows],
  )
  const valueWords = (key: ValueKey) => {
    const column = VALUE_COLUMNS[key]
    const pick = state[key]
    return pick && `${column.label}: ${pickWords(pick, lists[key], column.noun, (value) => (value === "" ? (column.none ?? value) : value))}`
  }
  const valuePanel = (key: ValueKey, clearLabel: string) => {
    const column = VALUE_COLUMNS[key]
    return {
      on: state[key] !== null,
      draw: (close: () => void) => (
        <ValuePanel
          label={column.label}
          values={lists[key]}
          value={pickedValues(state[key], lists[key])}
          onChange={(picked) => {
            const change: Partial<BoardState> = {}
            change[key] = pickFrom(picked, lists[key], wholes[key], state[key])
            set(change)
          }}
          show={(value) => (value === "" ? <span className="iv-quiet">{column.none}</span> : value)}
          text={(value) => (value === "" ? (column.none ?? "") : value)}
          clearLabel={clearLabel}
          onDone={close}
        />
      ),
    }
  }
  // A link's list (one import, a Reports count) holds only its own rows: leaving it asks the server for the year's.
  const linkList = state.importBatch !== null || state.sibling !== null
  const clearFilters = () => {
    const cleared = {
      date: "",
      classes: [],
      status: [],
      db: "",
      assignee: [],
      student: null,
      referral: null,
      next: null,
      due: "",
      importBatch: null,
      sibling: null,
    } satisfies Partial<BoardState>
    if (linkList) router.push(applicantsHref(year, { ...state, ...cleared, page: 1, open: null }, null))
    else set(cleared)
  }
  // The Filter menu's reset clears only the menu's own groups.
  const clearMenu = () => set({ status: [], db: "" })

  const assigneeWords = state.assignee.map((want) => (want === NOT_ASSIGNED ? "Not assigned" : (assignees.find((each) => each.id === want)?.name ?? "Someone")))
  const on = [
    state.date && `Applied ${formatDate(state.date)}`,
    valueWords("student"),
    pickedClasses.length > 0 && pickedClasses.join(", "),
    state.status.length > 0 && state.status.join(", "),
    state.db,
    valueWords("referral"),
    valueWords("next"),
    state.due && `Follow-up ${formatDate(state.due)}`,
    assigneeWords.length > 0 && `Assignee: ${assigneeWords.join(", ")}`,
    state.importBatch && (importLabel ?? "One import’s applicants"),
    state.sibling && FOLLOW_UP_LABELS[state.sibling],
  ].filter(Boolean) as string[]

  const sortOf = (key: SortKey) => (state.sort?.key === key ? state.sort.dir : null)
  const ariaSort = (key: SortKey) => {
    const dir = sortOf(key) ?? (state.sort === null && key === "applied" ? "desc" : null)
    return dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined
  }
  const header = (
    label: string,
    key: SortKey,
    filter?: { on: boolean; wide?: boolean; draw: (close: () => void) => ReactNode },
    sortWords?: typeof NAME_SORT_WORDS,
  ) => (
    <ColumnHeader
      label={label}
      sort={sortOf(key)}
      onSort={() => set({ sort: nextSort(state.sort, key) })}
      filter={filter?.draw}
      filterOn={filter?.on}
      filterWide={filter?.wide}
      sortWords={sortWords}
    />
  )

  // Fixed widths, so the headings never move; Student takes the rest (prototype v5).
  const columns: TableColumn<ApplicantRow>[] = [
    {
      name: "Applied",
      width: 108,
      header: header("Applied", "applied", {
        on: state.date !== "",
        wide: true,
        draw: (close) => (
          <DatePanel
            value={state.date}
            today={today}
            onPick={(day) => {
              set({ date: day })
              close()
            }}
          />
        ),
      }),
      ariaSort: ariaSort("applied"),
      cell: (row) => <span className="ap-nowrap">{formatDate(row.appliedOn)}</span>,
    },
    {
      // The name, and its Admission Number under it; the whole row opens the sheet.
      name: "Student",
      header: header("Student", "name", valuePanel("student", "Show every student"), NAME_SORT_WORDS),
      ariaSort: ariaSort("name"),
      rowHeader: true,
      cell: (row) => (
        <span className="iv-student">
          <span className="iv-student-top">
            <span className="iv-name" data-closed={row.closed ? "" : undefined}>
              <Highlight text={row.studentName} marks={nameMarks(row.studentName, terms)} />
            </span>
            {row.closed?.text && <Tag tone="line">{row.closed.text}</Tag>}
          </span>
          <span className="iv-adm">
            <Highlight text={row.admissionNumber} marks={admissionMarks(row.admissionNumber, terms)} />
          </span>
        </span>
      ),
    },
    {
      name: "Class",
      width: 86,
      header: header("Class", "class", {
        on: state.classes.length > 0,
        wide: true,
        draw: (close) => <ChipPanel label="Class" hint={CLASS_HINT} options={CLASS_CHOICES} value={pickedClasses} onChange={setClasses} clearLabel="Show every class" onDone={close} />,
      }),
      ariaSort: ariaSort("class"),
      cell: (row) => (
        <span className="ap-class">
          {row.className}
          <small>{row.dayOrBoarding}</small>
        </span>
      ),
    },
    {
      name: "Status",
      width: 108,
      header: header("Status", "status", {
        on: state.status.length > 0,
        draw: (close) => <ChoicesPanel label="Status" many options={choices.status} value={state.status} onChange={setStatus} clearLabel="Clear the Status filter" onDone={close} />,
      }),
      ariaSort: ariaSort("status"),
      cell: (row) => <StatusChip status={row.status} />,
    },
    {
      name: "Referral",
      width: 104,
      header: header("Referral", "referral", valuePanel("referral", "Show every referral"), NAME_SORT_WORDS),
      ariaSort: ariaSort("referral"),
      cell: (row) => (row.referralCode ? <b className="ap-code">{row.referralCode}</b> : <span className="iv-quiet">None</span>),
    },
    {
      name: "Next step",
      width: 120,
      header: header("Next step", "next", valuePanel("next", "Show every next step"), NAME_SORT_WORDS),
      ariaSort: ariaSort("next"),
      cell: (row) => (row.nextStep ? <span className="ap-next">{row.nextStep}</span> : null),
    },
    {
      name: "Follow-up",
      width: 108,
      header: header(
        "Follow-up",
        "followup",
        {
          on: state.due !== "",
          wide: true,
          draw: (close) => (
            <DatePanel
              value={state.due}
              today={today}
              onPick={(day) => {
                set({ due: day })
                close()
              }}
            />
          ),
        },
        DATE_SORT_WORDS,
      ),
      ariaSort: ariaSort("followup"),
      cell: (row) =>
        row.followUpOn && (
          <span className="ap-due" data-late={row.followUpOn < today ? "" : undefined}>
            {formatDate(row.followUpOn)}
            {row.followUpOn < today ? <small>Overdue</small> : row.followUpOn === today ? <small>Today</small> : null}
          </span>
        ),
    },
    {
      name: "Assignee",
      width: 108,
      header: header(
        "Assignee",
        "assignee",
        {
          on: state.assignee.length > 0,
          draw: (close) => (
            <ChoicesPanel label="Assignee" many options={choices.assignee} value={state.assignee} onChange={setAssignee} clearLabel="Clear the Assignee filter" onDone={close} />
          ),
        },
        NAME_SORT_WORDS,
      ),
      ariaSort: ariaSort("assignee"),
      cell: (row) => (row.assignee ? <span className="ap-assignee">{row.assignee.name}</span> : <span className="iv-quiet">Not assigned</span>),
    },
  ]

  // ---------- the side sheet ----------

  // The open applicant is the address's (`open`); its record is read when it opens, and again after a change.
  const openId = state.open
  const openRow = openId ? (rows.find((row) => row.id === openId) ?? null) : null
  // The staff who may be assigned an applicant in this class.
  const seeing = (className: LeadClass) => assignable?.filter((each) => each.classes.includes(className)) ?? null
  // A sibling opened from the sheet may be in another year, so not in the rows.
  const [member, setMember] = useState<SheetApplicant | null>(null)
  const [answer, setAnswer] = useState<{ id: string; answer: ApplicantSheetAnswer } | null>(null)
  const asked = useRef(0)
  // The applicant open now, for answers that come back after the sheet moved on.
  const openNow = useRef(openId)
  useEffect(() => {
    openNow.current = openId
  }, [openId])
  const applicantOf = (row: ApplicantRow): SheetApplicant => ({
    id: row.id,
    studentName: row.studentName,
    status: row.status,
    closure: row.closed?.text ? (row.closed.text as SheetApplicant["closure"]) : null,
    tags: row.tags,
  })
  // The record read for the open applicant, once it has come.
  const view = answer && answer.id === openId && answer.answer.status === "ready" ? answer.answer.view : null
  // A sibling from another year is not in the rows: what the sheet's own read says stands in, so a saved or shared address opens it too.
  const sheetApplicant = openRow
    ? applicantOf(openRow)
    : member?.id === openId
      ? member
      : view
        ? { id: view.id, studentName: view.studentName, status: view.status, closure: view.closure }
        : null

  // Reads the open applicant. A call for anyone else (a save that finished after the sheet moved on)
  // does nothing, so it never cancels the open applicant's own read.
  const read = (id: string) => {
    if (id !== openNow.current) return Promise.resolve()
    const ask = ++asked.current
    return loadApplicantSheet(id)
      .catch(() => LOST)
      .then((found) => {
        // A later read wins, and only the applicant still open takes an answer.
        if (ask === asked.current && id === openNow.current) setAnswer({ id, answer: found })
      })
  }
  // The sheet opens from the address too (a shared address, Back): read what it names.
  useEffect(() => {
    if (openId) void read(openId)
    // Only a different applicant asks again; a change in the sheet reads it itself.
  }, [openId])
  const show = (applicant: SheetApplicant) => {
    if (!rows.some((row) => row.id === applicant.id)) setMember(applicant)
    set({ open: applicant.id })
  }

  // After a change made in the sheet: the applicant again, and the list.
  async function reloadSheet() {
    // The applicant open now: another may have opened while the change was saving.
    if (openNow.current) await read(openNow.current)
    router.refresh()
  }

  async function assign(staffId: string | null) {
    const id = openId
    if (!id) return
    const answer = await assignApplicantAction(id, staffId)
    if (!answer.ok) {
      toast(answer.message, { tone: "bad" })
      return
    }
    if (answer.changed) toast(staffId ? `Assigned to ${assignable?.find((each) => each.id === staffId)?.name ?? "them"}` : "Not assigned now")
    // The sheet reads it again (a sibling from another year has no row), and the list.
    // Read again only if it is still the applicant open: another may have opened meanwhile.
    if (openNow.current === id) await read(id)
    router.refresh()
  }

  const matching = narrowed(state)
  const search = state.q.trim()
  const listHref = applicantsHref(year, { ...state, open: null }, null)

  return (
    <>
      <PageHeader
        title="Applicants"
        count={rows.length}
        countLabel={`${rows.length} ${rows.length === 1 ? "applicant" : "applicants"} ${state.importBatch || state.sibling ? "on this list" : `for ${year}`}`}
        actions={
          <>
            {canImport && <ImportSheet staffName={staffName} />}
            <ExportSheet key={year} options={exportOptions} shownIds={shown.map((row) => row.id)} years={exportYears} defaultYear={exportYears.includes(year) ? year : undefined} />
            {canRegister && <FoldingButton href={REGISTER_HREF} label="Register students" size="small" />}
          </>
        }
      />
      <div className="iv-stack">
        {stepsMissing && (
          <p className="ap-warn" role="alert">
            Some next steps could not be worked out. Try again in a moment.
          </p>
        )}
        <StickyTools>
          <div className="iv-toolbar">
            <SearchField
              value={state.q}
              onChange={(q) => set({ q })}
              label={`Search the ${year} applicants by name or Admission Number`}
              placeholder="Search a name or Admission Number"
              className="iv-search"
            />
            <Select
              aria-label="Enrollment year"
              prefix="Enrollment year"
              className="iv-year"
              value={String(year)}
              options={years.map((each) => ({ value: String(each.year), label: String(each.year), hint: `· ${each.count} ${each.count === 1 ? "applicant" : "applicants"}` }))}
              onValueChange={(value) => router.push(applicantsHref(Number(value)))}
            />
            <ChipPicker label="Class" hint={CLASS_HINT} options={CLASS_CHOICES} value={pickedClasses} onChange={setClasses} summary={classSummary} clearLabel="Show every class" />
            <DateChoice label="Applied on" value={state.date} onChange={(date) => set({ date })} formatDay={formatDate} today={today} />
            <FilterGroupsMenu
              title="Filter applicants by"
              onClear={clearMenu}
              groups={[
                { key: "status", label: "Status", hint: STATUS_HINT, many: true, look: "grid", wideFirst: 6, options: STATUS_CHOICES, value: state.status, onChange: setStatus },
                { key: "db", label: "Day or boarding", look: "grid", options: DB_CHOICES, value: state.db, onChange: setDb },
              ]}
            />
          </div>

          {on.length > 0 && (
            <p className="iv-fline">
              Filtered by <b>{on.join(" · ")}</b>
              <TextLink onClick={clearFilters}>Clear filters</TextLink>
            </p>
          )}
          <p className="sr-only" aria-live="polite">
            {matching ? `${shown.length} ${shown.length === 1 ? "match" : "matches"}` : ""}
          </p>
        </StickyTools>

        {/* The headings stay with rows or without, and stay in view as the rows scroll. */}
        <Card role={shown.length === 0 ? "status" : undefined}>
          <Table
            label={`Applicants for ${year}`}
            columns={columns}
            rows={pageRows}
            rowKey={(row) => row.id}
            onOpen={(row) => show(applicantOf(row))}
            rowLabel={(row) => `${row.studentName}, ${row.admissionNumber}: open the applicant`}
            sticky
            compact
            minWidth={970}
            empty={
              <EmptyState
                illustration="search"
                title={
                  rows.length === 0 && !linkList
                    ? `No one has applied for ${year} yet.`
                    : search
                      ? `No one matching “${search}” is on the ${year} list${on.length ? " with these filters" : ""}.`
                      : "No applicants match these filters."
                }
                hint={rows.length > 0 && search ? "Check the spelling, or search by the Admission Number." : undefined}
                action={
                  (rows.length > 0 || linkList) && (
                    <span className="iv-acts">
                      {search && <TextLink onClick={() => set({ q: "" })}>Clear the search</TextLink>}
                      {on.length > 0 && <TextLink onClick={clearFilters}>Clear filters</TextLink>}
                    </span>
                  )
                }
              />
            }
          />
        </Card>
        {shown.length > 0 && (
          <ListFoot
            summary={
              <>
                Showing <RowsChip from={from + 1} to={from + pageRows.length} value={state.rows} onChange={setRows} /> of <b>{shown.length}</b>{" "}
                {matching ? `matching ${shown.length === 1 ? "applicant" : "applicants"}` : shown.length === 1 ? "applicant" : "applicants"}
              </>
            }
            pagination={{
              label: "Applicant pages",
              page,
              pageCount: pageCount(shown.length, state.rows),
              onPage: (each) => {
                set({ page: each })
                document.querySelector("[data-stage-scroll]")?.scrollTo({ top: 0 })
              },
              previousLabel: "Previous page",
              nextLabel: "Next page",
              pageLabel: (each) => `Page ${each}`,
            }}
          />
        )}
      </div>

      <ApplicantSheet
        applicant={sheetApplicant}
        answer={answer && answer.id === openId ? answer.answer : null}
        open={sheetApplicant !== null}
        onOpenChange={(next) => {
          if (!next) set({ open: null })
        }}
        onChanged={reloadSheet}
        onOpenMember={(each) => show({ id: each.leadId, studentName: each.studentName, status: each.status as LeadStatus, closure: null })}
        fullRecordHref={(id) => recordFromApplicants(id, listHref)}
        assignee={
          openRow
            ? { current: openRow.assignee, staff: openRow.closed ? null : seeing(openRow.className), onAssign: assign }
            : view
              ? { current: view.assignee, staff: view.open ? seeing(view.className) : null, onAssign: assign }
              : null
        }
      />
    </>
  )
}
