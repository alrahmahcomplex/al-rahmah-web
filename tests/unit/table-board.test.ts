import { describe, expect, it } from "vitest"

import { pickFrom } from "@/lib/list-board"

import {
  chipsTwoAcross,
  defaultView,
  filterChipsTwoAcross,
  filterOn,
  hideColumn,
  inViewOrder,
  isDefaultView,
  moveColumn,
  parseTableAddress,
  parseView,
  passesFilters,
  shownColumns,
  sortTable,
  takesOneValue,
  withFilter,
  writeTableAddress,
  writeView,
  type BoardColumn,
  type TableAddress,
} from "@/lib/table-board"

// The standard table's column-type rules and address (spec #794, ticket #795).

type Row = {
  sn: number
  reg: string
  name: string
  cls: string | null
  res: string | null
  fee: string
  score: number | null
}

const CLASSES = ["Baby Class", "KG 1", "STD 1", "STD 2"]
const RESULTS = ["Passed", "Conditional", "Failed"]

// The Interviews columns with today's address words: `date` is Registered, `class`, `result`, `fee`, and the sort names.
const COLUMNS: BoardColumn<Row>[] = [
  { key: "sn", type: "number", value: (row) => row.sn },
  {
    key: "reg",
    type: "date",
    value: (row) => row.reg,
    param: "date",
    sortParam: "registered",
  },
  {
    key: "name",
    type: "text",
    value: (row) => row.name,
    param: "student",
    sortParam: "name",
  },
  {
    key: "cls",
    type: "class",
    value: (row) => row.cls,
    options: CLASSES,
    param: "class",
  },
  {
    key: "res",
    type: "choice",
    value: (row) => row.res,
    options: RESULTS,
    param: "result",
    codes: { Passed: "passed", Conditional: "conditional", Failed: "failed" },
  },
  {
    key: "fee",
    type: "choice",
    value: (row) => row.fee,
    options: ["Paid", "Not Paid"],
    codes: { Paid: "paid", "Not Paid": "not-paid" },
  },
  { key: "score", type: "number", value: (row) => row.score },
]

const ROWS: Row[] = [
  {
    sn: 1,
    reg: "2026-09-01",
    name: "ASHA ALI",
    cls: "STD 1",
    res: "Passed",
    fee: "Paid",
    score: 81,
  },
  {
    sn: 2,
    reg: "2026-09-03",
    name: "BAKARI JUMA",
    cls: "KG 1",
    res: null,
    fee: "Not Paid",
    score: null,
  },
  {
    sn: 3,
    reg: "2026-09-05",
    name: "ÉLIA MOSHI",
    cls: "STD 2",
    res: "Failed",
    fee: "Paid",
    score: 40.5,
  },
  {
    sn: 4,
    reg: "2026-09-05",
    name: "AMINA SAIDI",
    cls: null,
    res: "Conditional",
    fee: "Not Paid",
    score: 62,
  },
]

const read = (query: string) => parseTableAddress(new URLSearchParams(query), COLUMNS)
const write = (address: TableAddress) => {
  const params = new URLSearchParams()
  writeTableAddress(params, COLUMNS, address)
  return params.toString()
}
const shown = (address: TableAddress) => ROWS.filter((row) => passesFilters(COLUMNS, row, address.filters)).map((row) => row.sn)

describe("old Interviews addresses", () => {
  it("reads date=D as Registered from D to D", () => {
    const address = read("date=2026-09-05")
    expect(address.filters.reg).toEqual({
      range: { from: "2026-09-05", to: "2026-09-05" },
    })
    expect(shown(address)).toEqual([3, 4])
    expect(write(address)).toBe("date=2026-09-05")
  })

  it("keeps class, result and fee words, none standing for no result", () => {
    const address = read("class=STD+1,KG+1&result=none,passed&fee=paid")
    expect(address.filters.cls).toEqual({ options: ["STD 1", "KG 1"] })
    expect(address.filters.res).toEqual({ options: ["", "Passed"] })
    expect(shown(address)).toEqual([1])
    expect(write(address)).toBe("class=KG+1%2CSTD+1&result=none%2Cpassed&fee=paid")
  })

  it("keeps a number column's old list of values", () => {
    expect(shown(read("sn=1&sn=3"))).toEqual([1, 3])
    expect(shown(read("sn-not=2"))).toEqual([1, 3, 4])
    expect(shown(read("score-none=1"))).toEqual([])
    expect(shown(read("score="))).toEqual([2])
    expect(write(read("sn=3&sn=1"))).toBe("sn=1&sn=3")
  })

  it("keeps the student list's ticks", () => {
    expect(shown(read("student=ASHA+ALI&student=AMINA+SAIDI"))).toEqual([1, 4])
    expect(shown(read("student-not=ASHA+ALI"))).toEqual([2, 3, 4])
  })

  it("keeps the sort words", () => {
    expect(read("sort=registered&dir=desc").sort).toEqual({
      key: "reg",
      dir: "desc",
    })
    expect(read("sort=name&dir=asc").sort).toEqual({ key: "name", dir: "asc" })
    expect(write({ filters: {}, sort: { key: "reg", dir: "asc" } })).toBe("sort=registered&dir=asc")
  })

  it("ignores what it can't read", () => {
    expect(read("date=2026-13-40&class=Form+9&result=maybe&sort=colour&dir=asc&sn=1..x&score=..")).toEqual({ filters: {}, sort: null })
    expect(read("sort=name&dir=up").sort).toBeNull()
  })
})

describe("ranges", () => {
  it("reads and writes number ranges, open at either end", () => {
    expect(read("score=50..70").filters.score).toEqual({
      range: { from: "50", to: "70" },
    })
    expect(shown(read("score=50..70"))).toEqual([4])
    expect(shown(read("score=60.."))).toEqual([1, 4])
    expect(shown(read("score=..50"))).toEqual([3])
    expect(
      write({
        filters: { score: { range: { from: "60", to: "" } } },
        sort: null,
      }),
    ).toBe("score=60..")
  })

  it("reads a range of one value back as that range", () => {
    const address = { filters: { score: { range: { from: "40.5", to: "40.5" } } }, sort: null }
    expect(write(address)).toBe("score=40.5")
    expect(read("score=40.5").filters.score).toEqual({ range: { from: "40.5", to: "40.5" } })
    expect(shown(read("score=40.50"))).toEqual([3])
    expect(shown(read("sn=1"))).toEqual([1])
  })

  it("filters a typed range as its address reads back", () => {
    const typed = (from: string, to: string) => ROWS.filter((row) => passesFilters(COLUMNS, row, { score: { range: { from, to } } })).map((row) => row.sn)
    expect(typed("70", "50")).toEqual(shown(read("score=70..50")))
    expect(typed("70", "50")).toEqual([4])
    expect(typed("1e2", "")).toEqual([1, 2, 3, 4])
    expect(filterOn({ range: { from: "1e2", to: "" } })).toBe(false)
    expect(filterOn({ range: { from: "60", to: "1e2" } })).toBe(false)
    expect(filterOn({ range: { from: "60", to: "" } })).toBe(true)
    expect(withFilter({}, "score", { range: { from: "1e2", to: "" } })).toEqual({ score: { range: { from: "1e2", to: "" } } })
    expect(withFilter({ score: { range: { from: "1", to: "" } } }, "score", { range: { from: "", to: "" } })).toEqual({})
    expect(shown(read("score=1e2.."))).toEqual([1, 2, 3, 4])
  })

  it("puts the ends in order", () => {
    expect(read("date=2026-09-05..2026-09-01").filters.reg).toEqual({
      range: { from: "2026-09-01", to: "2026-09-05" },
    })
    expect(read("sn=9..2").filters.sn).toEqual({
      range: { from: "2", to: "9" },
    })
  })

  it("leaves out a row with no value", () => {
    expect(shown(read("score=0.."))).toEqual([1, 3, 4])
  })

  it("round-trips every filter at once", () => {
    const query = "sn=2..4&date=2026-09-03..2026-09-05&student-not=BAKARI+JUMA&result=failed&score=..99"
    const address = read(query)
    expect(write(address)).toBe(query)
    expect(shown(address)).toEqual([3])
  })
})

describe("a text column's pick in a narrowed list", () => {
  it("keeps the names the list leaves out, as the table makes it over the whole column", () => {
    const whole = ["A", "B", "C", "D", "E"]
    const listed = ["A", "B", "C"]
    const once = pickFrom(["A", "C"], listed, whole, null)
    expect(once).toEqual({ keep: false, values: ["B"] })
    expect(pickFrom(["A"], listed, whole, once)).toEqual({ keep: false, values: ["B", "C"] })
  })

  it("keeps the names left out when every name on show is ticked", () => {
    const whole = ["A", "B", "C", "D", "E"]
    expect(pickFrom(["A", "B"], ["A", "B"], whole, { keep: true, values: ["A"] })).toEqual({ keep: true, values: ["A", "B"] })
    expect(pickFrom(["A", "B", "C"], ["A", "B", "C"], whole, { keep: false, values: ["B"] })).toBeNull()
  })
})

describe("sortTable", () => {
  const own = (a: Row, b: Row) => b.sn - a.sn
  const order = (key: string, dir: "asc" | "desc") => sortTable(ROWS, COLUMNS, { key, dir }, own).map((row) => row.sn)

  it("sorts classes and choices in their order, empty values last", () => {
    expect(order("cls", "asc")).toEqual([2, 1, 3, 4])
    expect(order("cls", "desc")).toEqual([3, 1, 2, 4])
    expect(order("res", "asc")).toEqual([1, 4, 3, 2])
  })

  it("sorts text by its plain letters", () => {
    expect(order("name", "asc")).toEqual([4, 1, 2, 3])
  })

  it("keeps the page's own order with no sort, or a sort on no column", () => {
    expect(sortTable(ROWS, COLUMNS, null, own).map((row) => row.sn)).toEqual([4, 3, 2, 1])
    expect(sortTable(ROWS, COLUMNS, { key: "gone", dir: "asc" }, own).map((row) => row.sn)).toEqual([4, 3, 2, 1])
  })
})

describe("the view cookie", () => {
  const VIEW = [{ key: "sn" }, { key: "reg", hidden: true }, { key: "name", always: true }, { key: "adm", hidden: true }, { key: "cls" }]

  const usual = defaultView(VIEW)

  it("keeps only what differs from the defaults", () => {
    const view = { ...usual, hidden: new Set(["adm", "cls"]) }
    expect(writeView(view, VIEW)).toBe("+reg.-cls")
    expect(parseView("+reg.-cls", VIEW)).toEqual(view)
  })

  it("keeps the widths, the order and the rows' height beside the hidden columns", () => {
    const view = { hidden: new Set(["adm"]), order: ["name", "sn", "reg", "cls", "adm"], widths: { sn: 64, cls: 120 }, rowHeight: 48 }
    expect(writeView(view, VIEW)).toBe("+reg|w:sn=64.cls=120|o:name.sn.reg.cls.adm|h:48")
    expect(parseView(writeView(view, VIEW)!, VIEW)).toEqual(view)
    expect(parseView(writeView({ ...usual, rowHeight: 60 }, VIEW)!, VIEW)).toEqual({ ...usual, rowHeight: 60 })
  })

  it("clears for the default view", () => {
    expect(writeView(usual, VIEW)).toBeNull()
    expect(isDefaultView(parseView(undefined, VIEW), VIEW)).toBe(true)
    expect(isDefaultView({ ...usual, widths: { sn: 80 } }, VIEW)).toBe(false)
    expect(isDefaultView({ ...usual, order: moveColumn(usual.order, "cls", "sn") }, VIEW)).toBe(false)
  })

  it("ignores unknown keys, an always-shown column and broken tokens", () => {
    expect(parseView("-gone.-name.*sn.-SN.+adm", VIEW)).toEqual({ ...usual, hidden: new Set(["reg"]) })
    expect(parseView("|w:gone=90.sn=wide.cls=12.name=9999|o:gone|h:tall", VIEW)).toEqual(usual)
    expect(parseView("|h:900", VIEW).rowHeight).toBe(42)
  })

  it("puts a column a saved order doesn't know after the one before it", () => {
    expect(parseView("|o:cls.name.sn", VIEW).order).toEqual(["cls", "name", "adm", "sn", "reg"])
  })

  it("moves a column before another, or last", () => {
    expect(moveColumn(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"])
    expect(moveColumn(["a", "b", "c"], "a", null)).toEqual(["b", "c", "a"])
    expect(inViewOrder([{ key: "a" }, { key: "b" }, { key: "c" }], ["c", "a", "b"]).map((column) => column.key)).toEqual(["c", "a", "b"])
  })

  it("shows a hidden column the address filters or sorts on, for the visit", () => {
    const address = read("date=2026-09-05&sort=sn&dir=asc")
    expect(shownColumns(VIEW, new Set(["reg", "adm", "sn"]), address)).toEqual(["sn", "reg", "name", "cls"])
    expect(shownColumns(VIEW, new Set(["reg", "adm"]), { filters: {}, sort: null })).toEqual(["sn", "name", "cls"])
  })

  it("keeps a shown hidden column while its range boxes hold anything", () => {
    const typing = { filters: { sn: { range: { from: "1", to: "1.12345" } } }, sort: null }
    expect(shownColumns(VIEW, new Set(["reg", "adm", "sn"]), typing)).toEqual(["sn", "name", "cls"])
  })

  it("drops a column's filter and sort as it is hidden", () => {
    const address = read("date=2026-09-05&class=KG+1&sort=registered&dir=asc")
    const after = hideColumn(address, "reg")
    expect(after.filters).toEqual({ cls: { options: ["KG 1"] } })
    expect(after.sort).toBeNull()
  })
})

describe("filterChipsTwoAcross", () => {
  it("puts three choices or fewer two across, and a class column never", () => {
    expect(filterChipsTwoAcross("choice", ["Day", "Boarding"])).toBe(true)
    expect(filterChipsTwoAcross("choice", ["No result yet", "Passed", "Conditional", "Failed"])).toBe(false)
    expect(filterChipsTwoAcross("class", ["KG 1", "KG 2"])).toBe(false)
  })

  it("puts a group two across when a choice is too long for three across", () => {
    expect(filterChipsTwoAcross("choice", ["None", "Not invited", "Email to confirm", "Joined"])).toBe(true)
  })

  it("leaves a group alone when the long choice takes a whole row", () => {
    expect(filterChipsTwoAcross("choice", ["Open", "Declined", "Inactive", "Declined and Inactive"])).toBe(false)
  })
})

describe("takesOneValue", () => {
  it("is a choice between two with no third for an empty cell", () => {
    expect(takesOneValue({ type: "choice", options: ["Day", "Boarding"] })).toBe(true)
    expect(takesOneValue({ type: "choice", options: ["A", "B"], noneOption: "Waiting for a stream" })).toBe(false)
    expect(takesOneValue({ type: "choice", options: ["Passed", "Conditional", "Failed"] })).toBe(false)
  })
})

describe("chipsTwoAcross", () => {
  it("puts four or fewer choices two across, and a class column never", () => {
    expect(chipsTwoAcross("choice", ["Passed", "Conditional", "Failed", "No result yet"])).toBe(true)
    expect(chipsTwoAcross("choice", ["Day", "Boarding", "Weekly", "Other", "None"])).toBe(false)
    expect(chipsTwoAcross("class", ["KG 1", "KG 2"])).toBe(false)
  })

  it("puts a list two across when one choice is too long for three across", () => {
    expect(chipsTwoAcross("choice", ["Open", "Declined", "Inactive", "Archived", "Declined and Inactive", "Declined and Archived"])).toBe(true)
  })
})
