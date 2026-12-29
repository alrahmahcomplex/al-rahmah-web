"use client"

import { useMemo, useState, type ReactNode } from "react"

import {
  ActionMenuItem,
  Button,
  Card,
  ChangeView,
  ChipPanel,
  ChoicesPanel,
  ColumnHeader,
  ColumnValuePanel,
  ConfirmPopup,
  createDraftStore,
  DateRangePanel,
  EditTableButton,
  ExportSheet,
  FilterGroupsMenu,
  FilterLine,
  ImportSheet,
  ListFoot,
  MoreMenu,
  NumberRangePanel,
  PageHeader,
  PaperPages,
  PrintSheet,
  RowsChip,
  SaveCheck,
  SearchField,
  Select,
  StandardTable,
  Switch,
  TableSaveBar,
  Tag,
  toast,
  ToolsRow,
  countDrafts,
  useDrafts,
  useWideScreen,
  wrongCells,
  type CellGetter,
  type DraftChange,
  type ImportReview,
  type RowsPerPage,
  type SaveCheckRow,
  type ScopeCounts,
  type StandardColumn,
  type TableArranging,
  type TableEditing,
} from "@/components/kit"
import { nextSort, pageOf, searchTerms, startsNameWord } from "@/lib/list-board"
import {
  defaultView,
  filterChipsTwoAcross,
  filterOn,
  hideColumn,
  inViewOrder,
  isDefaultView,
  moveColumn,
  passesFilters,
  shownColumns,
  sortTable,
  takesOneValue,
  textOf,
  withFilter,
  writeTableAddress,
  type CellValue,
  type Range,
  type TableAddress,
  type TableFilter,
  type TableView,
} from "@/lib/table-board"
import type { PrintedTable, TableOutput, TableScope } from "@/lib/table-file"

// The standard table and its parts (spec #794, prototype v10; #811, prototype v35), built in
// components/kit/ and shown here before a screen uses them (DESIGN.md, The Kit
// First Rule). Made-up interviews only.

const TODAY = "2026-12-22"
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const shortDay = (day: string) => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`
const CLASSES = ["DAY CARE", "KG 1", "KG 2", "STD 1", "STD 2", "STD 3", "STD 4", "STD 5", "STD 6", "STD 7", "FORM 1", "FORM 2", "FORM 3", "FORM 4"]
const RESULTS = ["Passed", "Conditional", "Failed"]
const TONE: Record<string, "ok" | "wait" | "bad" | "line"> = {
  Passed: "ok",
  Conditional: "wait",
  Failed: "bad",
  Paid: "ok",
  "Not Paid": "wait",
  Declined: "bad",
  Inactive: "line",
}

type Interview = {
  id: string
  sn: number
  reg: string
  name: string
  adm: string
  status: string
  gender: string | null
  cls: string
  db: string
  ivd: string | null
  res: string | null
  score: number | null
  fee: string
  sent: string | null
}

const FIRST = [
  "ASHA",
  "BAKARI",
  "ELIA",
  "AMINA",
  "IDRISA",
  "ZUHURA",
  "RAJABU",
  "NEEMA",
  "HALIMA",
  "OMARI",
  "SAIDA",
  "YUSUFU",
  "MWANAIDI",
  "KASSIM",
  "TATU",
  "HAMISI",
]
const FATHER = ["JUMA", "SALIM", "MOSHI", "KIBWANA", "NYONI", "MRISHO", "SAIDI", "MBWANA", "ATHUMANI", "HASSANI", "SELEMANI"]

function makeRows(): Interview[] {
  const rows: Interview[] = []
  for (let i = 0; i < 64; i++) {
    const sn = 64 - i
    const day = String(1 + (i % 28)).padStart(2, "0")
    const month = i < 28 ? "11" : "10"
    const res = i % 5 === 0 ? null : RESULTS[i % 3]
    rows.push({
      id: `iv-${sn}`,
      sn,
      reg: `2026-${month}-${day}`,
      name: `${FIRST[i % FIRST.length]} ${FATHER[(i * 7) % FATHER.length]} ${FATHER[(i * 3 + 2) % FATHER.length]}`,
      adm: `ADMSN-${String(140 + sn).padStart(5, "0")}`,
      status: i % 17 === 4 ? "Declined" : i % 23 === 9 ? "Inactive" : "Open",
      gender: i % 9 === 3 ? null : i % 2 ? "Girl" : "Boy",
      cls: CLASSES[(i * 5) % CLASSES.length],
      db: i % 4 === 1 ? "Boarding" : "Day",
      ivd: res ? `2026-12-${String(1 + (i % 20)).padStart(2, "0")}` : null,
      res,
      score: res ? 35 + ((i * 13) % 60) + (i % 4 === 2 ? 0.5 : 0) : null,
      fee: i % 3 === 0 ? "Not Paid" : "Paid",
      sent: res && i % 2 === 0 ? `2026-12-${String(2 + (i % 19)).padStart(2, "0")}` : null,
    })
  }
  return rows
}

const ROWS = makeRows()
const quiet = (words: string) => <span className="kit-st-none">{words}</span>
const tag = (value: string) => <Tag tone={TONE[value]}>{value}</Tag>

type Role = "officer" | "primary" | "cashier" | "viewer"
const ROLE_OPTIONS = [
  { value: "officer", label: "Admissions Officer" },
  { value: "primary", label: "Admissions Officer, primary school only" },
  { value: "cashier", label: "Cashier" },
  { value: "viewer", label: "Receptionist" },
]
const CAN: Record<Role, readonly string[]> = {
  officer: ["edit", "rec", "fee"],
  primary: ["edit", "rec", "fee"],
  cashier: ["fee"],
  viewer: [],
}

/** The Interviews columns, as the spec lists them; `can` says which permission edits each. */
function interviewColumns(role: Role): StandardColumn<Interview>[] {
  const may = (perm: string) => CAN[role].includes(perm)
  return [
    {
      key: "sn",
      type: "number",
      label: "S/N",
      width: 64,
      value: (r) => r.sn,
      lockWhy: "Given at registration",
      cell: (r) => <b>{r.sn}</b>,
      placeholders: ["1", "64"],
    },
    {
      key: "reg",
      type: "date",
      label: "Registered",
      width: 124,
      value: (r) => r.reg,
      param: "date",
      sortParam: "registered",
      hidden: true,
      lockWhy: "The day the S/N was given",
      cell: (r) => shortDay(r.reg),
      dayBounds: { max: TODAY },
    },
    {
      key: "name",
      type: "text",
      label: "Student",
      width: 236,
      value: (r) => r.name,
      param: "student",
      frozen: true,
      always: true,
      editable: may("edit"),
      sortWords: {
        lowest: "A to Z",
        highest: "Z to A",
        usual: "back to the newest first",
      },
      cell: (r, v) => <span className="kp-st-name">{textOf(v)}</span>,
    },
    {
      key: "adm",
      type: "text",
      label: "Admission Number",
      width: 156,
      value: (r) => r.adm,
      hidden: true,
      lockWhy: "Given by the system",
    },
    {
      key: "status",
      type: "choice",
      label: "Status",
      width: 112,
      value: (r) => r.status,
      options: ["Open", "Declined", "Inactive"],
      hidden: true,
      lockWhy: "Closed and reopened on the record",
      cell: (r) => (r.status === "Open" ? quiet("Open") : tag(r.status)),
    },
    {
      key: "gender",
      type: "choice",
      label: "Gender",
      width: 104,
      value: (r) => r.gender,
      options: ["Boy", "Girl"],
      noneOption: "Not given",
      noneLast: true,
      noneLabel: "Not given",
      hidden: true,
      editable: may("edit"),
    },
    {
      key: "cls",
      type: "class",
      label: "Class",
      width: 100,
      value: (r) => r.cls,
      options: CLASSES,
      // A class change goes only to the classes of the schools the person sees.
      editOptions: role === "primary" ? () => CLASSES.filter((c) => !c.startsWith("FORM")) : undefined,
      param: "class",
      sortParam: "class",
      editable: may("edit"),
    },
    {
      key: "db",
      type: "choice",
      label: "Day or boarding",
      width: 136,
      value: (r) => r.db,
      options: ["Day", "Boarding"],
      editable: may("edit"),
    },
    {
      key: "ivd",
      type: "date",
      label: "Interviewed",
      width: 124,
      value: (r) => r.ivd,
      noneLabel: "Not yet",
      editable: may("rec"),
      words: (r, v) => (v ? shortDay(String(v)) : "Not yet"),
      cell: (r, v) => (v ? shortDay(String(v)) : quiet("Not yet")),
      dayBounds: { max: TODAY },
      editBounds: (r) => ({ min: r.reg, max: TODAY }),
      blockedWhy: (r, get) => (get("res") ? null : "Pick a Result first. The date and score come with it."),
    },
    {
      key: "res",
      type: "choice",
      label: "Result",
      width: 124,
      value: (r) => r.res,
      options: RESULTS,
      param: "result",
      sortParam: "result",
      codes: { Passed: "passed", Conditional: "conditional", Failed: "failed" },
      noneOption: "No result yet",
      editNone: "No result yet",
      askFirst: (r, to, get) => (r.res && !to && get("res") ? RESET_QUESTION : null),
      editable: may("rec"),
      cell: (r, v) => (v ? tag(String(v)) : quiet("No result yet")),
    },
    {
      key: "score",
      type: "number",
      label: "Score",
      width: 84,
      align: "end",
      value: (r) => r.score,
      editable: may("rec"),
      placeholders: ["0", "100"],
      cell: (r, v) => (v === null || v === "" ? quiet("–") : `${v}%`),
      blockedWhy: (r, get) => (get("res") ? null : "Pick a Result first. The date and score come with it."),
    },
    {
      key: "fee",
      type: "choice",
      label: "Interview fee",
      width: 128,
      value: (r) => r.fee,
      options: ["Paid", "Not Paid"],
      codes: { Paid: "paid", "Not Paid": "not-paid" },
      editable: may("fee"),
      cell: (r, v) => tag(String(v)),
      blockedWhy: (r) => (r.fee === "Paid" ? "A paid fee stays paid. Correct it on the record." : null),
    },
    {
      key: "sent",
      type: "choice",
      label: "Result sent",
      width: 124,
      value: (r) => (r.sent ? "Sent" : "Not sent"),
      options: ["Sent", "Not sent"],
      sortValue: (r) => r.sent,
      lockWhy: "Set when the result is sent by SMS",
      cell: (r) => (r.sent ? shortDay(r.sent) : quiet("Not sent")),
    },
  ]
}

// Taking a saved result back asks first.
const RESET_QUESTION = {
  title: "This student already has a recorded result, and it may have been sent to the parent. Do you still want to reset the result?",
  yes: "Yes, reset the result",
  no: "No, don’t reset the result",
}

// The page's own rules, which the kit only calls.
function checkCell(row: Interview, key: string, get: CellGetter): string | null {
  if (key !== "score") return null
  const score = get("score")
  if (row.res !== null && get("res") === row.res && score === row.score) return null
  if (!get("res")) return null
  if (score === null || score === "") return "Add the score."
  if (typeof score !== "number" || !(score >= 0 && score <= 100)) return "Between 0 and 100."
  if (Math.round(score * 10) !== score * 10) return "One decimal at most."
  return null
}

function afterEdit(row: Interview, key: string, to: CellValue, get: CellGetter): DraftChange[] {
  if (key !== "res") return []
  if (row.res) {
    // Resetting a saved result empties its date and score with it; picking a result again brings them back.
    const both: DraftChange[] = [
      { id: row.id, key: "ivd", from: row.ivd, to: to ? row.ivd : null },
      { id: row.id, key: "score", from: row.score, to: to ? row.score : null },
    ]
    return to ? both.filter((change) => get(change.key) === null) : both
  }
  // A first result brings its date, today, which can be moved earlier; taking it away takes them back.
  if (to) return get("ivd") ? [] : [{ id: row.id, key: "ivd", from: row.ivd, to: TODAY }]
  return [
    { id: row.id, key: "ivd", from: row.ivd, to: row.ivd },
    { id: row.id, key: "score", from: row.score, to: row.score },
  ]
}

function searchHit(row: Interview, terms: readonly string[]): boolean {
  return terms.every((term) => startsNameWord(row.name, term) || row.adm.toLowerCase().includes(term) || String(row.sn) === term)
}

const ALL_COLUMNS = interviewColumns("officer")
const nameOf = (row: Interview) => row.name

function shown(column: StandardColumn<Interview>, value: CellValue): string {
  if (value === null || value === "") return column.noneLabel ?? column.noneOption ?? "–"
  if (column.type === "date") return shortDay(String(value))
  if (column.key === "score") return `${value}%`
  return String(value)
}

/** The hidden columns with one shown or hidden. */
function withColumn(hidden: ReadonlySet<string>, key: string, show: boolean): Set<string> {
  const next = new Set(hidden)
  if (show) next.delete(key)
  else next.add(key)
  return next
}

/** What a drag in edit mode changes in the view. */
function arranging(view: TableView, setView: (change: (now: TableView) => TableView) => void): TableArranging {
  return {
    widths: view.widths,
    rowHeight: view.rowHeight,
    onWidth: (key, width) =>
      setView((now) => {
        const widths = { ...now.widths }
        if (width === null) delete widths[key]
        else widths[key] = width
        return { ...now, widths }
      }),
    onMove: (key, before) => setView((now) => ({ ...now, order: moveColumn(now.order, key, before) })),
    onRowHeight: (rowHeight) => setView((now) => ({ ...now, rowHeight })),
  }
}

export function StandardTableCard() {
  const store = useMemo(() => createDraftStore({ storage: null }), [])
  const drafts = useDrafts(store)
  const wide = useWideScreen()
  const [role, setRole] = useState<Role>("officer")
  const [clash, setClash] = useState(false)
  const [q, setQ] = useState("")
  const [address, setAddress] = useState<TableAddress>({
    filters: {},
    sort: null,
  })
  const [view, setView] = useState<TableView>(() => defaultView(ALL_COLUMNS))
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState<RowsPerPage>(25)
  const [editing, setEditing] = useState(false)
  const [refused, setRefused] = useState<Record<string, Record<string, string>>>({})
  const [dialog, setDialog] = useState<"check" | "discard" | "leave" | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [rows, setRows] = useState<Interview[]>(ROWS)
  const rowIn = (id: string) => rows.find((row) => row.id === id)

  const columns = useMemo(() => interviewColumns(role), [role])
  const canEdit = columns.some((column) => column.editable)
  const editOn = editing && wide && canEdit
  const keys = shownColumns(columns, view.hidden, address)
  const keyList = keys.join(",")
  const onShow = useMemo(
    () => inViewOrder(columns, view.order).filter((column) => keyList.split(",").includes(column.key)),
    [columns, view.order, keyList],
  )
  const terms = searchTerms(q)

  // Changed rows stay in the list whatever the filters say, so a row never leaves while it is being edited.
  const passes = (row: Interview, skip?: string) => !!drafts[row.id] || (searchHit(row, terms) && passesFilters(columns, row, address.filters, skip))
  const listed = sortTable(
    rows.filter((row) => passes(row)),
    columns,
    address.sort,
    (a, b) => b.sn - a.sn,
  )
  const cut = pageOf(listed, page, perPage)
  const narrowed = terms.length > 0 || Object.values(address.filters).some(filterOn)

  const setFilter = (key: string, filter: TableFilter | null) => {
    setAddress((now) => ({
      ...now,
      filters: withFilter(now.filters, key, filter),
    }))
    setPage(1)
  }
  const chipColumns = onShow.filter((column) => column.type === "class" || column.type === "choice")
  const filterWords = onShow
    .filter((column) => filterOn(address.filters[column.key]))
    .map((column) => {
      const filter = address.filters[column.key]
      if ("options" in filter) return filter.options.map((option) => (option === "" ? (column.noneOption ?? "None") : option)).join(", ")
      if ("range" in filter) {
        const show = (end: string) => (column.type === "date" ? shortDay(end) : column.key === "score" ? `${end}%` : end)
        const { from, to } = filter.range
        return `${column.label} ${from && to ? (from === to ? show(from) : `${show(from)} to ${show(to)}`) : from ? `from ${show(from)}` : `up to ${show(to)}`}`
      }
      return `${column.label}: ${filter.pick.keep ? (filter.pick.values.length === 1 ? filter.pick.values[0] : `${filter.pick.values.length} ticked`) : `all but ${filter.pick.values.length}`}`
    })

  const edit: TableEditing<Interview> = {
    store,
    check: checkCell,
    afterEdit,
    refused,
    // Changing a refused cell again lets it be saved again.
    onEdit: (id, key) =>
      setRefused((now) => {
        if (!now[id]?.[key]) return now
        const cells = { ...now[id] }
        delete cells[key]
        return { ...now, [id]: cells }
      }),
    columns,
  }
  const wrong = wrongCells(drafts, rowIn, columns, edit)
  const count = countDrafts(drafts)
  // A refused cell waits until it is changed again: it is left out of the check and the save.
  const waiting = (id: string, key: string) => !!refused[id]?.[key]
  const sendable = Object.fromEntries(
    Object.entries(drafts)
      .map(([id, cells]) => [id, Object.entries(cells).filter(([key]) => !waiting(id, key))] as const)
      .filter(([, cells]) => cells.length > 0),
  )
  const checkRows: SaveCheckRow[] = Object.entries(sendable).map(([id, cells]) => {
    const row = rowIn(id)!
    return {
      id,
      name: row.name,
      note: `S/N ${row.sn}`,
      changes: cells.map(([key, draft]) => {
        const column = columns.find((each) => each.key === key)!
        return {
          label: column.label,
          from: shown(column, draft.from),
          to: shown(column, draft.to),
          warn:
            key === "cls"
              ? "The school fee changes with the class."
              : key === "res" && row.sent
                ? `The result was sent on ${shortDay(row.sent)}. It shows as not sent until you send it again.`
                : undefined,
        }
      }),
    }
  })

  // Writes the saved cells into the made-up rows; a new result is not sent yet.
  const apply = (skip?: { id: string; key: string }) =>
    setRows((now) =>
      now.map((row) => {
        const cells = (sendable[row.id] ?? []).filter(([key]) => !(skip && skip.id === row.id && skip.key === key))
        if (cells.length === 0) return row
        const next = { ...row, ...Object.fromEntries(cells.map(([key, draft]) => [key, draft.to])) } as Interview
        return cells.some(([key]) => key === "res") ? { ...next, sent: null } : next
      }),
    )
  const save = () => {
    setDialog(null)
    const cells = Object.entries(sendable).flatMap(([id, list]) => list.map(([key, draft]) => ({ id, key, draft })))
    // Someone else changed the first: it is refused and stays red; the others save.
    const clashed = clash ? cells[0] : undefined
    apply(clashed)
    for (const cell of cells) if (cell !== clashed) store.drop(cell.id, cell.key)
    if (clashed) {
      const words = `ASHA M. changed this at 10:42. It now says ${shown(columns.find((c) => c.key === clashed.key)!, clashed.draft.from)}.`
      setRefused((now) => ({ ...now, [clashed.id]: { ...now[clashed.id], [clashed.key]: words } }))
      toast(`${cells.length - 1} ${cells.length - 1 === 1 ? "change" : "changes"} saved. 1 refused.`, { tone: "info" })
      return
    }
    toast(`${cells.length} ${cells.length === 1 ? "change" : "changes"} saved.`, { tone: "good" })
  }
  const discard = () => {
    setDialog(null)
    store.clear()
    setRefused({})
    toast("Changes discarded.", { tone: "info" })
  }
  const stopEditing = (next: boolean) => {
    if (!next && count > 0) return setDialog("leave")
    setEditing(next)
  }

  return (
    <Card stack id="standard-table" title="Standard table" data-bento="full">
      <p className="kit-spec">
        Every list page&apos;s table. A column&apos;s type picks its filter, sort and editor. The card fills its box: the column names stay, only the rows
        scroll, the ScrollBar runs down the right edge and sideways under the bottom edge. Every row is one line, 42px tall, and every column fits its longest
        value. Student stays on the left, except on a phone. Press the pencil to edit (not on a phone), and to set the widths, the order and the rows&apos;
        height by hand. Pick who is signed in to see the locks change.
      </p>
      <div className="kp-rowx">
        <Select
          aria-label="Signed in as"
          prefix="Signed in as"
          options={ROLE_OPTIONS}
          value={role}
          onValueChange={(next) => (setRole(next as Role), setEditing(false), store.clear(), setRefused({}))}
        />
        <Switch label="Someone else changed a row" checked={clash} onCheckedChange={setClash} />
      </div>
      <div className="kp-st-demo">
        <ToolsRow table>
          <SearchField
            value={q}
            onChange={(next) => (setQ(next), setPage(1))}
            label="Search the interviews by name or Admission Number"
            placeholder="Search a name or Admission Number"
          />
          <ChangeView
            columns={columns.map((column) => ({
              key: column.key,
              label: column.label,
              always: column.always,
            }))}
            hidden={view.hidden}
            isDefault={isDefaultView(view, columns)}
            onToggle={(key, show) => {
              setView((now) => ({ ...now, hidden: withColumn(now.hidden, key, show) }))
              if (!show) setAddress((now) => hideColumn(now, key))
            }}
            onToggleAll={(show) => {
              const keys = show ? [] : columns.filter((c) => !c.always).map((c) => c.key)
              setView((now) => ({ ...now, hidden: new Set(keys) }))
              setAddress((now) => keys.reduce<TableAddress>(hideColumn, now))
            }}
            onReset={() => setView(defaultView(columns))}
          />
          <FilterGroupsMenu
            title="Filter interviews by"
            groups={chipColumns.map((column) => {
              const filter = address.filters[column.key]
              const none = column.noneOption ? [{ value: "", label: column.noneOption }] : []
              const options = column.options!.map((o) => ({
                value: o,
                label: o,
              }))
              const all = column.noneLast ? [...options, ...none] : [...none, ...options]
              const one = takesOneValue(column)
              return {
                key: column.key,
                label: column.label,
                hint: one ? undefined : column.type === "class" ? "You can select multiple classes." : "You can select more than one.",
                many: true as const,
                one,
                look: "grid" as const,
                half: filterChipsTwoAcross(
                  column.type,
                  all.map((option) => option.label),
                ),
                options: all,
                value: filter && "options" in filter ? filter.options : [],
                onChange: (next: string[]) => setFilter(column.key, next.length ? { options: next } : null),
              }
            })}
            onClear={() => chipColumns.forEach((column) => setFilter(column.key, null))}
            clearLabel="Clear these filters"
          />
          {canEdit && wide && <EditTableButton on={editOn} onChange={stopEditing} />}
        </ToolsRow>
        {editOn && (
          <TableSaveBar
            count={count}
            wrong={wrong.filter((cell) => !cell.refused).length}
            refused={wrong.filter((cell) => cell.refused).length}
            onDiscard={() => setDialog("discard")}
            onSave={() => setDialog("check")}
          />
        )}
        {filterWords.length > 0 && <FilterLine filters={filterWords} onClear={() => setAddress((now) => ({ ...now, filters: {} }))} />}
        <StandardTable
          label="Interviews for 2027"
          columns={onShow}
          rows={cut.rows}
          allRows={rows}
          page={cut.page}
          rowKey={(row) => row.id}
          filters={address.filters}
          onFilter={setFilter}
          sort={address.sort}
          onSort={(key) => setAddress((now) => ({ ...now, sort: nextSort(now.sort, key) }))}
          listValues={(key) => {
            const column = columns.find((each) => each.key === key)!
            return [...new Set(rows.filter((row) => passes(row, key)).map((row) => textOf(column.value(row))))]
          }}
          columnValues={(key) => {
            const column = columns.find((each) => each.key === key)!
            return [...new Set(rows.map((row) => textOf(column.value(row))))]
          }}
          optionCount={(key, option) => {
            const column = columns.find((each) => each.key === key)!
            return rows.filter((row) => passes(row, key) && textOf(column.value(row)) === option).length
          }}
          today={TODAY}
          rowLabel={nameOf}
          onOpen={(row) => toast(`Opens ${row.name}’s interview.`, { tone: "info" })}
          pick={
            role === "officer"
              ? {
                  picked,
                  onChange: setPicked,
                  can: (row) => !!row.res && !row.sent,
                  label: (row) => `Select ${row.name}`,
                  allLabel: "Select every result ready to send on this page",
                }
              : undefined
          }
          editing={editOn}
          edit={edit}
          arrange={arranging(view, setView)}
          words={{ formatDay: shortDay }}
          empty={<p className="kp-st-empty">No interviews match these filters.</p>}
          foot={
            cut.rows.length > 0 && (
              <ListFoot
                summary={
                  <>
                    Showing <RowsChip from={cut.from + 1} to={cut.from + cut.rows.length} value={perPage} onChange={(rows) => (setPerPage(rows), setPage(1))} />{" "}
                    of <b>{listed.length}</b> {narrowed ? "matching " : ""}
                    interviews
                  </>
                }
                pagination={{
                  label: "Interview pages",
                  page: cut.page,
                  pageCount: Math.ceil(listed.length / perPage),
                  onPage: setPage,
                  previousLabel: "Previous page",
                  nextLabel: "Next page",
                  pageLabel: (n) => `Page ${n}`,
                }}
              />
            )
          }
        />
      </div>
      <SaveCheck open={dialog === "check"} rows={checkRows} onSave={save} onBack={() => setDialog(null)} />
      <ConfirmPopup
        open={dialog === "discard"}
        title={`Discard ${count} ${count === 1 ? "change" : "changes"}?`}
        actions={[
          { label: "Discard", onClick: discard },
          { label: "Keep editing", onClick: () => setDialog(null) },
        ]}
        onCancel={() => setDialog(null)}
      />
      <ConfirmPopup
        open={dialog === "leave"}
        title={`Save your ${count} ${count === 1 ? "change" : "changes"}?`}
        actions={[
          {
            label: "Save",
            onClick: () => setDialog(wrong.some((cell) => !cell.refused) || Object.keys(sendable).length === 0 ? null : "check"),
          },
          { label: "Discard", onClick: () => (discard(), setEditing(false)) },
          { label: "Keep editing", onClick: () => setDialog(null) },
        ]}
        onCancel={() => setDialog(null)}
      />
    </Card>
  )
}

export function TableHeaderCard() {
  return (
    <Card stack id="table-header" title="Standard table heading">
      <div className="kp-st-heads">
        <div className="kp-st-head">
          <ColumnHeader label="Score" sort={null} onSort={() => {}} filter={() => null} />
          <small>At rest</small>
        </div>
        <div className="kp-st-head">
          <ColumnHeader label="Score" sort="asc" onSort={() => {}} filter={() => null} />
          <small>Sorted lowest first</small>
        </div>
        <div className="kp-st-head">
          <ColumnHeader label="Score" sort={null} onSort={() => {}} filter={() => null} filterOn />
          <small>Filtered</small>
        </div>
        <div className="kp-st-head">
          <ColumnHeader label="Score" sort={null} onSort={() => {}} filter={() => null} lock="Set when the result is sent by SMS" />
          <small>Edit mode, can&apos;t edit</small>
        </div>
      </div>
      <p className="kit-spec">
        The lock first (edit mode only), then the name that opens the filter, then the sort arrows right beside it. A column is never narrower than its heading
        needs, unless it is dragged narrower; pressing the pencil widens only the columns that gain a lock.
      </p>
    </Card>
  )
}

export function RangeFiltersCard() {
  const [days, setDays] = useState<Range | null>({
    from: "2026-12-08",
    to: "2026-12-12",
  })
  const [scores, setScores] = useState<Range | null>({ from: "50", to: "" })
  return (
    <Card stack id="range-filters" title="Filters by type">
      <div className="kp-st-pops">
        <div className="kit-pop kit-colpop kp-st-pop">
          <DateRangePanel label="Interviewed" value={days} onChange={setDays} formatDay={shortDay} max={TODAY} onDone={() => {}} />
        </div>
        <div className="kit-pop kit-colpop kp-st-pop">
          <NumberRangePanel
            label="Score"
            hint="In %."
            value={scores}
            onChange={setScores}
            placeholders={["0", "100"]}
            clearLabel="Show every score"
            onDone={() => {}}
          />
        </div>
      </div>
      <p className="kit-spec">
        On their own, under a heading: a From–To calendar, where the first day pressed starts and ends the range and the second closes it, and From and To boxes
        for a number. Under a standard table&apos;s column name they take the Column filters look.
      </p>
    </Card>
  )
}

const noFilter = () => {}

/** A filter's card drawn open in place, as it opens under a column's name. */
const Pop = ({ children }: { children: ReactNode }) => <div className="kit-pop kit-colpop kp-st-pop">{children}</div>

const NAMES = [...new Set(ROWS.map((row) => row.name))].sort()
const RESULT_CHOICES = ["", ...RESULTS]
const withResult = (result: string) => ROWS.filter((row) => (row.res ?? "") === result).length

function NameFilter() {
  const [names, setNames] = useState<string[] | null>(null)
  return (
    <ColumnValuePanel
      label="Student"
      values={NAMES}
      value={names}
      onChange={setNames}
      onReset={() => setNames(null)}
      canReset={names !== null}
      clearLabel="Show every student"
      onDone={noFilter}
    />
  )
}

const NOTES = ["", "Asked for a Saturday", "Coming from another town", "Twin sister in STD 3"]

function NoteFilter() {
  const [notes, setNotes] = useState<string[] | null>(null)
  return (
    <ColumnValuePanel
      label="Note"
      values={NOTES}
      value={notes}
      onChange={setNotes}
      onReset={() => setNotes(null)}
      canReset={notes !== null}
      clearLabel="Show every note"
      onDone={noFilter}
    />
  )
}

function DayFilter() {
  const [days, setDays] = useState<Range | null>({ from: "2026-12-08", to: "2026-12-12" })
  return <DateRangePanel label="Interviewed" value={days} onChange={setDays} formatDay={shortDay} max={TODAY} onDone={noFilter} column={{ today: TODAY }} />
}

function ScoreFilter() {
  const [scores, setScores] = useState<Range | null>({ from: "50", to: "" })
  return (
    <NumberRangePanel label="Score" value={scores} onChange={setScores} placeholders={["0", "100"]} clearLabel="Show every score" onDone={noFilter} column />
  )
}

function FeeFilter({ start }: { start: Range | null }) {
  const [fees, setFees] = useState<Range | null>(start)
  return (
    <NumberRangePanel
      label="School fee"
      value={fees}
      onChange={setFees}
      placeholders={["0", "3900000"]}
      clearLabel="Show every school fee"
      onDone={noFilter}
      column
      money
    />
  )
}

function BoardingFilter() {
  const [boarding, setBoarding] = useState<string[]>(["Day"])
  return (
    <ChoicesPanel
      label="Day or boarding"
      many
      one
      options={["Day", "Boarding"].map((value) => ({ value, label: value, count: ROWS.filter((row) => row.db === value).length }))}
      value={boarding}
      onChange={setBoarding}
      clearLabel="Show every day or boarding"
      onDone={noFilter}
      column
    />
  )
}

function ResultFilter() {
  const [results, setResults] = useState<string[]>(["Passed", "Conditional"])
  return (
    <ChoicesPanel
      label="Result"
      many
      options={RESULT_CHOICES.map((value) => ({ value, label: value || "No result yet", count: withResult(value) }))}
      value={results}
      onChange={setResults}
      clearLabel="Show every result"
      onDone={noFilter}
      column
    />
  )
}

function ClassFilter() {
  const [classes, setClasses] = useState<string[]>([])
  return (
    <ChipPanel
      label="Class"
      hint="You can select multiple classes."
      options={CLASSES.map((value) => ({ value, label: value }))}
      value={classes}
      onChange={setClasses}
      clearLabel="Show every class"
      onDone={noFilter}
      column
    />
  )
}

export function ColumnFiltersCard() {
  return (
    <Card stack id="column-filters" title="Column filters" data-bento="full">
      <div className="kp-st-pops">
        <Pop>
          <NameFilter />
        </Pop>
        <Pop>
          <NoteFilter />
        </Pop>
        <Pop>
          <DayFilter />
        </Pop>
        <Pop>
          <ScoreFilter />
        </Pop>
        <Pop>
          <FeeFilter start={null} />
        </Pop>
        <Pop>
          <FeeFilter start={{ from: "1000000", to: "3900000" }} />
        </Pop>
        <Pop>
          <BoardingFilter />
        </Pop>
        <Pop>
          <ResultFilter />
        </Pop>
        <Pop>
          <ClassFilter />
        </Pop>
      </div>
      <p className="kit-spec">
        The filter cards as they open from a column&apos;s name (<code>column</code>), so none has a heading. Text: a tick-box list with search
        and Select all; rows with no value come first, under the words their cells show (<code>noneLabel</code>), or &ldquo;–&rdquo;. Date: the calendar with Any date and Today at its foot, a range by two presses, later days greyed. Number: From and To boxes. Money (<code>money</code>): amounts
        read TZS 3,900,000 as they are typed, up to nine digits, so the two boxes stand one under the other, 8px apart. Two values and no
        choice for an empty cell: rows, All first, one value at a time; a pick closes the card. Any other choice, Status or Result: the same rows
        with tick boxes. Class: chips with All first, under one italic line. The cards elsewhere keep their heading, hint and Done.
      </p>
    </Card>
  )
}

export function PopSpacingCard() {
  return (
    <Card stack id="pop-spacing" title="Pop-up spacing" data-bento="full">
      <div className="kp-st-pops">
        <Pop>
          <ClassFilter />
        </Pop>
        <Pop>
          <BoardingFilter />
        </Pop>
        <Pop>
          <DayFilter />
        </Pop>
      </div>
      <p className="kit-spec">
        One set of numbers for every pop-up card, by kind (<code>data-pop</code>). Framed parts (chips, fields, outlined buttons): 16px from every edge, 8px
        between chips, a name or hint 8px above, 16px between groups, 16px above and below the foot&apos;s line. Rows with a highlight: rows 8px from the edge
        and 2px apart; the foot 16px round its line and from the edges. Calendars: 304px wide, 14px from the edges, 8px above the foot&apos;s line and 10px
        below. A card that scrolls keeps its scrollbar in the edge space, 8px from the border.
      </p>
    </Card>
  )
}

export function TableToolbarCard() {
  const [q, setQ] = useState("")
  const [year, setYear] = useState("2027")
  const [view, setView] = useState<TableView>(() => defaultView(ALL_COLUMNS))
  const [on, setOn] = useState(false)
  const [boarding, setBoarding] = useState<string[]>([])
  return (
    <Card stack id="table-toolbar" title="Standard table toolbar" data-bento="full">
      <ToolsRow table>
        <SearchField value={q} onChange={setQ} label="Search the list by name or Admission Number" placeholder="Search a name or Admission Number" />
        <Select
          aria-label="Enrollment year"
          prefix="Enrollment year"
          fit
          value={year}
          onValueChange={setYear}
          options={[
            { value: "2026", label: "2026", hint: "· 48 interviews" },
            { value: "2027", label: "2027", hint: "· 86 interviews" },
          ]}
        />
        <ViewPill view={view} setView={setView} />
        <FilterGroupsMenu
          title="Filter interviews by"
          groups={[
            {
              key: "db",
              label: "Day or boarding",
              many: true,
              one: true,
              look: "grid",
              half: true,
              options: ["Day", "Boarding"].map((value) => ({ value, label: value })),
              value: boarding,
              onChange: setBoarding,
            },
          ]}
          onClear={() => setBoarding([])}
          clearLabel="Clear these filters"
        />
        <EditTableButton on={on} onChange={setOn} />
      </ToolsRow>
      <p className="kit-spec">
        Over every standard table (<code>table</code>): search, Enrollment year, Change view, Filter and the pencil, in that order. Every control is 44px tall
        and every word on it 16px. The year&apos;s list is as wide as its button and gives each year&apos;s count.
      </p>
    </Card>
  )
}

const ViewPill = ({ view, setView }: { view: TableView; setView: (view: TableView) => void }) => (
  <ChangeView
    columns={ALL_COLUMNS.map((column) => ({ key: column.key, label: column.label, always: column.always }))}
    hidden={view.hidden}
    isDefault={isDefaultView(view, ALL_COLUMNS)}
    onToggle={(key, show) => setView({ ...view, hidden: withColumn(view.hidden, key, show) })}
    onToggleAll={(show) => setView({ ...view, hidden: new Set(show ? [] : ALL_COLUMNS.filter((c) => !c.always).map((c) => c.key)) })}
    onReset={() => setView(defaultView(ALL_COLUMNS))}
  />
)

export function ChangeViewCard() {
  const [view, setView] = useState<TableView>(() => defaultView(ALL_COLUMNS))
  return (
    <Card stack id="change-view" title="Change view">
      <div className="kp-rowx">
        <ViewPill view={view} setView={setView} />
      </div>
      <p className="kit-spec">
        The columns a table shows, a tick box each, Show all columns first; the row&apos;s name is always shown. Lavender while the view isn&apos;t the default.
        Default view puts everything back: the starting columns, their order, their fit widths and 42px rows. The page keeps it in the table&apos;s cookie (
        <code>useRememberedView</code>): only what differs, by column key.
      </p>
    </Card>
  )
}

const ARRANGE_KEYS = ["name", "cls", "db", "ivd", "res"]
const ARRANGE_COLUMNS = ALL_COLUMNS.filter((column) => ARRANGE_KEYS.includes(column.key)).map((column) => ({ ...column, frozen: false }))

/** A small table in edit mode, to drag its widths, its columns and its rows. */
function ArrangeDemo() {
  const store = useMemo(() => createDraftStore({ storage: null }), [])
  const [view, setView] = useState<TableView>(() => defaultView(ARRANGE_COLUMNS))
  const columns = useMemo(() => inViewOrder(ARRANGE_COLUMNS, view.order), [view.order])
  return (
    <div className="kp-st-states">
      <StandardTable
        label="Interviews to arrange"
        columns={columns}
        rows={ROWS.slice(0, 3)}
        rowKey={(row) => row.id}
        filters={{}}
        onFilter={noFilter}
        sort={null}
        onSort={noFilter}
        listValues={() => []}
        columnValues={() => []}
        rowLabel={nameOf}
        editing
        edit={{ store }}
        arrange={arranging(view, setView)}
      />
    </div>
  )
}

export function ColumnWidthCard() {
  return (
    <Card stack id="column-width" title="Column width" data-bento="full">
      <ArrangeDemo />
      <p className="kit-spec">
        The line between two column names. Under the pointer the cursor turns into the resize arrows and a thin indigo line shows; drag it to widen or narrow
        the column. Every column starts at its fit width, wide enough for its name and its longest value; pressing the line twice goes back to that. A value too
        long for its column is cut off, so rows never get taller. Edit mode only, with a mouse, a trackpad or a finger.
      </p>
    </Card>
  )
}

export function MoveColumnCard() {
  return (
    <Card stack id="move-column" title="Move a column" data-bento="full">
      <ArrangeDemo />
      <p className="kit-spec">
        Edit mode only. Hold a column name and drag it sideways. The whole column, its name and its cells, lifts as one card with one soft shadow and follows the
        pointer; its place shows as an empty lane. Once the card covers the next column, that column slides over and the lane moves to where the card will land.
        Escape, or leaving the window, puts it back. Near the card&apos;s edge the table scrolls along.
      </p>
    </Card>
  )
}

export function RowHeightCard() {
  return (
    <Card stack id="row-height" title="Row height" data-bento="full">
      <ArrangeDemo />
      <p className="kit-spec">
        Edit mode only. Rows start at 42px. Drag the line under any row, from 30px to 120px: it turns indigo and only that row grows or shrinks. Let go and every
        row takes the new height, so the rows stay even. Kept on this computer with the widths and the order.
      </p>
    </Card>
  )
}

type Due = { id: string; name: string; due: string }
const DUES: Due[] = [
  { id: "a", name: "AMINA JUMA MRISHO", due: "2026-12-03" },
  { id: "b", name: "KHAMIS ALLY PAZI", due: "2027-04-06" },
]
const DUE_COLUMNS: StandardColumn<Due>[] = [
  { key: "student", type: "text", label: "Student", width: 220, value: (row) => row.name, frozen: true },
  {
    key: "due",
    type: "date",
    label: "Due",
    width: 140,
    value: (row) => row.due,
    overdue: (_row, day) => day < TODAY,
    words: (row) => shortDay(row.due),
    cell: (row) => shortDay(row.due),
  },
]

export function OverdueDateCard() {
  return (
    <Card stack id="overdue-date" title="Overdue date">
      <div className="kp-st-states">
        <StandardTable
          label="Dates due"
          columns={DUE_COLUMNS}
          rows={DUES}
          rowKey={(row) => row.id}
          filters={{}}
          onFilter={() => {}}
          sort={null}
          onSort={() => {}}
          listValues={() => []}
          columnValues={() => []}
          rowLabel={(row) => row.name}
        />
      </div>
      <p className="kit-spec">
        A date column can say which rows are overdue (<code>overdue</code>): the date turns red on its one line, with no tag, and a screen reader says
        &quot;overdue&quot; after it. The page decides which rows are.
      </p>
    </Card>
  )
}

const STATE_COLUMNS: StandardColumn<Interview>[] = [
  {
    key: "a",
    type: "class",
    label: "Can be changed",
    width: 150,
    value: () => "STD 3",
    options: CLASSES,
    editable: true,
  },
  {
    key: "b",
    type: "class",
    label: "Changed",
    width: 150,
    value: () => "STD 3",
    options: CLASSES,
    editable: true,
  },
  {
    key: "c",
    type: "number",
    label: "Wrong",
    width: 150,
    value: () => 64,
    editable: true,
    align: "end",
  },
  {
    key: "d",
    type: "choice",
    label: "Can't be changed",
    width: 150,
    value: () => "Sent",
    options: ["Sent"],
    lockWhy: "Set when the result is sent by SMS",
  },
]

export function CellStatesCard() {
  const store = useMemo(() => {
    const drafts = createDraftStore({ storage: null })
    drafts.set([
      { id: "x", key: "b", from: "STD 3", to: "STD 4" },
      { id: "x", key: "c", from: 64, to: 164 },
    ])
    return drafts
  }, [])
  const [on, setOn] = useState(true)
  return (
    <Card stack id="cell-states" title="Cells in edit mode" data-bento="full">
      <div className="kp-rowx">
        <EditTableButton on={on} onChange={setOn} />
        <EditTableButton on={!on} onChange={(next) => setOn(!next)} />
      </div>
      <div className="kp-st-states">
        <StandardTable
          label="Cell states"
          columns={STATE_COLUMNS}
          rows={[{ ...ROWS[0], id: "x" }]}
          rowKey={(row) => row.id}
          filters={{}}
          onFilter={() => {}}
          sort={null}
          onSort={() => {}}
          listValues={() => []}
          columnValues={() => []}
          rowLabel={() => "ASHA JUMA"}
          editing={on}
          edit={{
            store,
            check: (row, key, get) => (key === "c" && Number(get("c")) > 100 ? "Between 0 and 100." : null),
          }}
        />
      </div>
      <p className="kit-spec">
        The pencil fills indigo while edit mode is on. A cell that can be changed shows a line under the pointer; changed, it is lavender; wrong, red, saying why
        beside it under the pointer or the keyboard, so the row never gets taller; the cell in use has the indigo ring. Text and numbers are typed in the cell, classes and choices picked from chips, days from the calendar,
        each under the cell. Enter, Tab or a pick finishes and stays on the cell; Escape puts it back; the arrow keys move between cells.
      </p>
    </Card>
  )
}

export function TableSaveBarCard() {
  return (
    <Card stack id="table-save-bar" title="Table save bar" data-bento="full">
      <TableSaveBar count={3} onDiscard={() => {}} onSave={() => toast("Opens the Save check.", { tone: "info" })} />
      <TableSaveBar count={3} wrong={1} onDiscard={() => {}} onSave={() => {}} />
      <TableSaveBar count={2} refused={1} onDiscard={() => {}} onSave={() => {}} />
      <p className="kit-spec">
        Under the toolbar while changes wait: how many cells changed, and in red how many are wrong or were refused. Save changes stays off while a cell is red.
      </p>
    </Card>
  )
}

const CHECK_ROWS: SaveCheckRow[] = [
  {
    id: "a",
    name: "ZUHURA SALIM MRISHO",
    note: "S/N 142",
    changes: [
      {
        label: "Class",
        from: "STD 3",
        to: "STD 4",
        warn: "The school fee changes from TZS 1,450,000 to TZS 1,550,000.",
      },
      { label: "Day or boarding", from: "Day", to: "Boarding" },
    ],
  },
  {
    id: "b",
    name: "ELIA JUMA NYONI",
    note: "S/N 140",
    changes: [
      {
        label: "Result",
        from: "Passed",
        to: "Conditional",
        warn: "The result was sent on 12 Dec. It shows as not sent until you send it again.",
      },
    ],
  },
]

// A new Follow-up date needs a reason; a new Assignee doesn't.
const REASON_ROWS: SaveCheckRow[] = [
  {
    id: "a",
    name: "ZUHURA SALIM MRISHO",
    note: "S/N 142",
    changes: [{ label: "Follow-up", from: "28 Dec 2026", to: "4 Jan 2027", needsReason: true }],
  },
  {
    id: "b",
    name: "ELIA JUMA NYONI",
    note: "S/N 140",
    changes: [{ label: "Assignee", from: "ASHA M.", to: "JUMA K." }],
  },
]

export function SaveCheckCard() {
  const [open, setOpen] = useState<"plain" | "reason" | null>(null)
  const close = () => setOpen(null)
  return (
    <Card stack id="save-check" title="Save check">
      <div className="kp-rowx">
        <Button variant="ghost" size="small" onClick={() => setOpen("plain")}>
          Open the Save check
        </Button>
        <Button variant="ghost" size="small" onClick={() => setOpen("reason")}>
          A change needs a reason
        </Button>
      </div>
      <SaveCheck open={open === "plain"} rows={CHECK_ROWS} onSave={() => (close(), toast("3 changes saved.", { tone: "good" }))} onBack={close} />
      <SaveCheck open={open === "reason"} rows={REASON_ROWS} onSave={() => (close(), toast("2 changes saved.", { tone: "good" }))} onBack={close} />
      <p className="kit-spec">
        Each changed row under its name, each change from its old value to the new in bold, and what else it does on an orange line. When a change
        needs a reason (<code>needsReason</code>), one Reason box sits under the list: Save stays off until it is written, and the page&apos;s save gets
        the reason for every change that needs one. <code>reasonMin</code> sets the fewest characters it takes.
      </p>
    </Card>
  )
}

export function ConfirmPopupCard() {
  const [open, setOpen] = useState<"save" | "discard" | "reset" | null>(null)
  const close = () => setOpen(null)
  return (
    <Card stack id="confirm-popup" title="Confirm pop-up">
      <div className="kp-rowx">
        <Button variant="ghost" size="small" onClick={() => setOpen("save")}>
          Leave with changes
        </Button>
        <Button variant="ghost" size="small" onClick={() => setOpen("discard")}>
          Discard
        </Button>
        <Button variant="ghost" size="small" onClick={() => setOpen("reset")}>
          Reset a saved result
        </Button>
      </div>
      <ConfirmPopup
        open={open === "save"}
        title="Save your 3 changes?"
        actions={[
          { label: "Save", onClick: close },
          { label: "Discard", onClick: close },
          { label: "Keep editing", onClick: close },
        ]}
        onCancel={close}
      />
      <ConfirmPopup
        open={open === "discard"}
        title="Discard 3 changes?"
        actions={[
          {
            label: "Discard",
            onClick: () => (close(), toast("Changes discarded.", { tone: "info" })),
          },
          { label: "Keep editing", onClick: close },
        ]}
        onCancel={close}
      />
      <ConfirmPopup
        look="question"
        open={open === "reset"}
        title={RESET_QUESTION.title}
        actions={[
          { label: RESET_QUESTION.yes, onClick: close },
          { label: RESET_QUESTION.no, onClick: close },
        ]}
        onCancel={close}
      />
      <p className="kit-spec">
        The question and the buttons, centred; the card fits them and is at least 320px wide. No words under the title. Before something is taken back
        the question is a 17px sentence, its Yes outlined red, and the keyboard starts on No.
      </p>
    </Card>
  )
}

export function TableAddressCard() {
  const [address, setAddress] = useState<TableAddress>({
    filters: {
      reg: { range: { from: "2026-11-05", to: "2026-11-05" } },
      res: { options: ["", "Passed"] },
    },
    sort: { key: "score", dir: "desc" },
  })
  const params = new URLSearchParams()
  writeTableAddress(params, ALL_COLUMNS, address)
  return (
    <Card stack id="table-address" title="Table state in the address">
      <p className="kit-spec">
        <code>parseTableAddress</code> and <code>writeTableAddress</code> (lib/table-board.ts) keep a table&apos;s filters and sort in the address, one codec
        per column type, keeping today&apos;s Interviews words: <code>date=D</code> reads as Registered from D to D.
      </p>
      <div className="kit-addr" aria-label="Address">
        <span>?{params.toString()}</span>
      </div>
      <div className="kp-rowx">
        <Button
          variant="ghost"
          size="small"
          onClick={() =>
            setAddress({
              filters: { score: { range: { from: "50", to: "" } } },
              sort: null,
            })
          }
        >
          Score from 50
        </Button>
        <Button variant="ghost" size="small" onClick={() => setAddress({ filters: {}, sort: { key: "reg", dir: "asc" } })}>
          Oldest first
        </Button>
      </div>
    </Card>
  )
}

export function TableDraftsCard() {
  return (
    <Card stack id="table-drafts" title="Table changes not saved">
      <p className="kit-spec">
        <code>createDraftStore</code> keeps each changed cell&apos;s value before and now, in the tab&apos;s session storage, so a reload keeps them until they
        are saved or discarded. Only the changed rows and the Save bar draw again (<code>useRowDrafts</code>, <code>useDrafts</code>). Filters and sorts read
        the saved values, and a changed row stays in the list.
      </p>
    </Card>
  )
}

export function RememberedViewCard() {
  return (
    <Card stack id="remembered-view" title="Table view, remembered">
      <p className="kit-spec">
        <code>useRememberedView(table, columns, saved)</code>: the columns a table hides, in one cookie per table (<code>listViewCookie</code>, beside{" "}
        <code>staff-list-rows</code>), holding only what differs from the defaults by column key. The page reads it for the first paint; Default view clears it.
        An address that filters or sorts on a hidden column shows it for the visit. Not run here, so the staff tables keep your own view.
      </p>
    </Card>
  )
}

/** The More button on a page's title row, alone and beside the page's own orange button. */
export function MoreButtonCard() {
  return (
    <Card stack id="more-button" title="More button">
      <p className="kit-spec">
        <code>MoreMenu</code> in <code>PageHeader more</code>: round, 44px, on the title&apos;s row, at the right end. A page with an orange button keeps that at
        the right end, with More just before it and its menu opening from its left (<code>beside</code>).
      </p>
      <PageHeader level={2} flush title="Applicants" count={128} countLabel="128 applicants" more={<TableActions />} />
      <PageHeader
        level={2}
        flush
        title="Applicants"
        count={128}
        countLabel="128 applicants"
        more={<TableActions beside />}
        actions={
          <Button icon="plus" onClick={() => toast("Register Students opens its page.")}>
            Register Students
          </Button>
        }
      />
    </Card>
  )
}

function TableActions({ beside }: { beside?: boolean }) {
  return (
    <MoreMenu beside={beside}>
      <ActionMenuItem icon="upload" onClick={() => toast("Import opens its sheet.")}>
        Import
      </ActionMenuItem>
      <ActionMenuItem icon="download" onClick={() => toast("Export opens its sheet.")}>
        Export
      </ActionMenuItem>
      <ActionMenuItem icon="print" onClick={() => toast("Print opens its sheet.")}>
        Print
      </ActionMenuItem>
    </MoreMenu>
  )
}

const SCOPE_COUNTS: ScopeCounts = {
  current_view: { columns: 8, rows: 31 },
  unfiltered: { columns: 8, rows: 142 },
  full: { columns: 13, rows: 142 },
}

export function ExportSheetCard() {
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<TableScope>("current_view")
  const [output, setOutput] = useState<TableOutput>("xlsx")
  return (
    <Card stack id="export-sheet" title="Export sheet">
      <div className="kp-rowx">
        <Button variant="ghost" size="small" icon="download" onClick={() => setOpen(true)}>
          Export
        </Button>
      </div>
      <ExportSheet
        open={open}
        onOpenChange={setOpen}
        title="Export interviews"
        counts={SCOPE_COUNTS}
        scope={scope}
        onScope={setScope}
        output={output}
        onOutput={setOutput}
        onDownload={() => (setOpen(false), toast(`Exported ${SCOPE_COUNTS[scope].rows} interviews to interviews-2027.${output}.`, { tone: "good" }))}
      />
      <p className="kit-spec">
        <code>ExportSheet</code>: the kit&apos;s choice rows, Current view first and picked. Current view: your columns in your order, only the rows your filters
        and search leave. Current view without filters: your columns in your order, every row. Full table: every column, hidden ones too, and every row of the year.
        Then Excel workbook, CSV or PDF (<code>ChoiceTiles compact</code>).
      </p>
    </Card>
  )
}

export function PrintSheetCard() {
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<TableScope>("current_view")
  return (
    <Card stack id="print-sheet" title="Print sheet">
      <div className="kp-rowx">
        <Button variant="ghost" size="small" icon="print" onClick={() => setOpen(true)}>
          Print
        </Button>
      </div>
      <PrintSheet
        open={open}
        onOpenChange={setOpen}
        title="Print interviews"
        counts={SCOPE_COUNTS}
        scope={scope}
        onScope={setScope}
        onPrint={() => (setOpen(false), toast(`Printing ${SCOPE_COUNTS[scope].rows} interviews.`, { tone: "good" }))}
      />
      <p className="kit-spec">
        <code>PrintSheet</code>: the same three choice rows as Export, Current view first and picked. Print opens the browser&apos;s print window
        (<code>PrintTable</code>): A4 sideways, the school&apos;s header on every page.
      </p>
    </Card>
  )
}

const IMPORT_REVIEW: ImportReview = {
  changes: 15,
  rows: 8,
  refused: [
    { row: 10, why: "No student with Admission Number ADMSN-99999." },
    { row: 11, why: "No Admission Number." },
  ],
  locked: ["Registered", "Result sent"],
}

export function ImportSheetCard() {
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<string | null>(null)
  const [checked, setChecked] = useState(false)
  const close = (words?: string) => {
    setOpen(false)
    if (words) toast(words, { tone: "good" })
  }
  return (
    <Card stack id="import-sheet" title="Import sheet">
      <div className="kp-rowx">
        <Button variant="ghost" size="small" icon="upload" onClick={() => (setFile(null), setChecked(false), setOpen(true))}>
          Import
        </Button>
      </div>
      <ImportSheet
        open={open}
        onOpenChange={setOpen}
        title="Import interviews"
        accept=".xlsx,.csv"
        file={file ? { name: file, rows: 10 } : null}
        onFile={(next) => setFile(next?.name ?? null)}
        onTemplate={() => toast("The template downloads.")}
        onCheck={() => setChecked(true)}
        review={checked ? IMPORT_REVIEW : null}
        onPut={() => close("15 changes from the file. Check them, then Save.")}
        onRefused={() => toast("The rows left out download.")}
      />
      <p className="kit-spec">
        <code>ImportSheet</code>: an Excel workbook or a CSV, picked in the file area (<code>FilePicker look=&quot;area&quot;</code>). Rows are matched by Admission
        Number, and only the columns you can edit are read. The template, or a file exported from the table, both work. The changes go into the table as unsaved
        edits; Save changes checks them as usual. Pick any file here: nothing is read.
      </p>
    </Card>
  )
}

const PAPER: PrintedTable = {
  school: "Al-Rahmah Schools",
  title: "Interviews · 2027",
  stamp: "Exported 23 December 2026",
  by: "NEEMA KOMBO",
  filters: ["STD 1, FORM 1", "Passed"],
  columns: ["S/N", "Student", "Class", "Day or boarding", "Interviewed", "Result", "Score", "Interview fee", "Result sent"],
  nouns: ["interview", "interviews"],
  rows: Array.from({ length: 31 }, (_, at) => [
    String(142 - at),
    ["ZUHURA SALIM MRISHO", "ELIA JUMA NYONI", "AMINA HASSAN BAKARI", "YUSUF OMARI SAID"][at % 4],
    at % 3 ? "STD 1" : "FORM 1",
    at % 2 ? "Day" : "Boarding",
    "15 Dec 2026",
    "Passed",
    `${61 + (at % 30)}%`,
    at % 5 ? "Paid" : "Not Paid",
    at % 4 ? "16 Dec 2026" : "Not sent",
  ]),
}

const WIDE_PAPER: PrintedTable = {
  ...PAPER,
  title: "Enrollments · 2027",
  filters: [],
  columns: ["Status", "Since", "Student", "Admission Number", "Class", "Day or boarding", "Stream", "Gender", "School fee", "Discount", "Paid", "Balance", "Next instalment", "Due", "Custodian", "Custodian phone"],
  repeat: 2,
  nouns: ["student", "students"],
  rows: PAPER.rows.map(([, student, className, boarding], at) => [
    "Enrolled",
    "15 Dec 2026",
    student,
    `ADMSN-${String(142 - at).padStart(5, "0")}`,
    className,
    boarding,
    at % 2 ? "A" : "B",
    at % 2 ? "Boy" : "Girl",
    "TZS 2,050,000",
    at % 4 ? "None" : "Sibling 10%",
    "TZS 820,000",
    "TZS 1,230,000",
    "2nd",
    "3 May 2027",
    ["SALIM OMARI MRISHO", "GRACE PAULO NYONI", "HASSAN ALLY BAKARI", "MARIAM JUMA SAID"][at % 4],
    `+255 700 000 ${String(100 + at)}`,
  ]),
}

export function PaperPageCard() {
  return (
    <Card stack id="paper-page" title="PDF and print page">
      <div className="kit-paper-view">
        <PaperPages table={PAPER} pages={1} />
      </div>
      <div className="kit-paper-view">
        <PaperPages table={WIDE_PAPER} pages={2} />
      </div>
      <p className="kit-spec">
        <code>PaperPages</code>, and <code>lib/table-pdf.ts</code> for the PDF: A4 sideways at 12px with tight rows, 25 rows a page. A wide table gets smaller text,
        9px at the least, but keeps the same row height. One still too wide goes over two pages, or more if it needs them: the columns keep their order, the pages
        come out about as full as each other, and the column that names the row, such as Student, is on each. Both pages of 25 rows come out before the next 25. The school name follows what is in the file: Al-Rahmah Schools, Al-Rahmah Pre &amp; Primary School or
        Al-Rahmah Secondary School. On the right, the day exported or printed, and under it the full name of who did it. The filters under the header. At the foot,
        the rows on the page out of all the rows in the file, and the page number.
      </p>
    </Card>
  )
}
