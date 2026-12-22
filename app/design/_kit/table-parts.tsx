"use client"

import { useMemo, useState } from "react"

import {
  Button,
  Card,
  ChangeView,
  ColumnHeader,
  ConfirmPopup,
  createDraftStore,
  DateRangePanel,
  EditTableButton,
  FilterGroupsMenu,
  FilterLine,
  ListFoot,
  NumberRangePanel,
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
  type RowsPerPage,
  type SaveCheckRow,
  type StandardColumn,
  type TableEditing,
} from "@/components/kit"
import { nextSort, pageOf, searchTerms, startsNameWord } from "@/lib/list-board"
import {
  chipsTwoAcross,
  filterOn,
  hideColumn,
  isDefaultView,
  passesFilters,
  shownColumns,
  sortTable,
  textOf,
  withFilter,
  writeTableAddress,
  type CellValue,
  type Range,
  type TableAddress,
  type TableFilter,
} from "@/lib/table-board"

// The standard table and its parts (spec #794, prototype v10), built in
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
      filterHint: "In %.",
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
  if (key !== "res" || row.res) return []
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
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(ALL_COLUMNS.filter((c) => c.hidden).map((c) => c.key)))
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
  const keys = shownColumns(columns, hidden, address)
  const keyList = keys.join(",")
  const onShow = useMemo(() => columns.filter((column) => keyList.split(",").includes(column.key)), [columns, keyList])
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
        scroll, the ScrollBar runs down the right edge and sideways under the bottom edge. Student stays on the left. Press the pencil to edit (not on a phone).
        Pick who is signed in to see the locks change.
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
        <ToolsRow>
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
            hidden={hidden}
            isDefault={isDefaultView(hidden, columns)}
            onToggle={(key, show) => {
              const next = new Set(hidden)
              if (show) next.delete(key)
              else {
                next.add(key)
                setAddress((now) => hideColumn(now, key))
              }
              setHidden(next)
            }}
            onReset={() => setHidden(new Set(columns.filter((c) => c.hidden).map((c) => c.key)))}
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
              return {
                key: column.key,
                label: column.label,
                hint: column.type === "class" ? "You can select multiple classes." : "You can select more than one.",
                many: true as const,
                look: "grid" as const,
                noAll: true,
                half: chipsTwoAcross(column.type, all.map((option) => option.label)),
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
        needs; pressing the pencil widens only the columns that gain a lock.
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
        A date column: a From–To calendar; the first day pressed starts and ends the range, the second closes it. A number column: From and To boxes. Text
        columns take the tick-box value list; class and choice columns small select chips with no All chip.
      </p>
    </Card>
  )
}

export function ChangeViewCard() {
  const view = ALL_COLUMNS.map((column) => ({
    key: column.key,
    label: column.label,
    always: column.always,
  }))
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(ALL_COLUMNS.filter((c) => c.hidden).map((c) => c.key)))
  return (
    <Card stack id="change-view" title="Change view">
      <div className="kp-rowx">
        <ChangeView
          columns={view}
          hidden={hidden}
          isDefault={isDefaultView(hidden, ALL_COLUMNS)}
          onToggle={(key, show) => {
            const next = new Set(hidden)
            if (show) next.delete(key)
            else next.add(key)
            setHidden(next)
          }}
          onReset={() => setHidden(new Set(ALL_COLUMNS.filter((c) => c.hidden).map((c) => c.key)))}
        />
      </div>
      <p className="kit-spec">
        The columns a table shows, a tick box each; the row&apos;s name is always shown. Lavender while the view isn&apos;t the default. The page keeps it in
        the table&apos;s cookie (<code>useRememberedView</code>): only what differs, by column key.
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
        The pencil fills indigo while edit mode is on. A cell that can be changed shows a line under the pointer; changed, it is lavender; wrong, red with why
        under it; the cell in use has the indigo ring. Text and numbers are typed in the cell, classes and choices picked from chips, days from the calendar,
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

export function SaveCheckCard() {
  const [open, setOpen] = useState(false)
  return (
    <Card stack id="save-check" title="Save check">
      <div className="kp-rowx">
        <Button variant="ghost" size="small" onClick={() => setOpen(true)}>
          Open the Save check
        </Button>
      </div>
      <SaveCheck open={open} rows={CHECK_ROWS} onSave={() => (setOpen(false), toast("3 changes saved.", { tone: "good" }))} onBack={() => setOpen(false)} />
      <p className="kit-spec">Each changed row under its name, each change from its old value to the new in bold, and what else it does on an orange line.</p>
    </Card>
  )
}

export function ConfirmPopupCard() {
  const [open, setOpen] = useState<"save" | "discard" | null>(null)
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
      <p className="kit-spec">The question and the buttons, centred; the card fits them and is at least 320px wide. No words under the title.</p>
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
