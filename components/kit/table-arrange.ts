import { boundRowHeight, boundWidth } from "@/lib/table-board"

// How a standard table is arranged by hand in edit mode (#811, prototype
// AWArJ7kASGbcg3GeC7UyVM v11-v35): the line between two column names sets a
// width, holding a column name moves the column, and the line under any row
// sets every row's height. All three change only how the table looks to this
// person. They draw straight on the page while the pointer moves, so nothing
// is rendered until it lets go, and then the table is told once.
//
// StandardTable draws what this file looks for: a `[data-col]` heading with a
// `[data-width-line]`, cells by `[data-cell]` with a `[data-row-line]`, and a
// <col> for each column in the same order.

export type ArrangeHandlers = {
  /** The width a drag left a column at, or null once its line was pressed twice: the fit width again. */
  onWidth: (key: string, width: number | null) => void
  /** A column let go in a new place: before another one, or last. */
  onMove: (key: string, before: string | null) => void
  onRowHeight: (height: number) => void
  /** Closes the open editor and the filter pop-ups, keeping what is typed, as a drag starts. */
  onStart: () => void
}

/** A second press on the same line within this fits the column. */
const TWICE = 400
/** A click this soon after a drag is the drag's own, and does nothing. */
const AFTER_DRAG = 400
/** A press held this long on a column name picks the column up. */
const HOLD = 220
/** How long the card takes to settle into its place. */
const SETTLE = 170
/** Near the card's edge the table scrolls along, this much a move. */
const EDGE = 48
const EDGE_STEP = 16

type Lane = { left: number; right: number; width: number }

type Move = {
  key: string
  pointerId: number
  x: number
  y: number
  timer: number
  /** The column is lifted: the rest of the fields hold. */
  up: boolean
  /** A shortcut or leaving the window froze the drag; letting go puts the column back. */
  held: boolean
  keys: string[]
  from: number
  to: number
  lanes: Lane[]
  cells: HTMLElement[][]
  card: HTMLElement | null
  left: number
  scrollLeft: number
  /** How far the empty lane has moved. */
  gap: number
}

/** Whether a table is being arranged, on this page: the reason on a red cell waits. */
export const isArranging = () => ["kit-st-moving", "kit-st-sizing", "kit-st-rowing"].some((name) => document.body.classList.contains(name))

/** Takes the drags on one table; returns what lets them go. `handlers` is read at each drag, so it may change. */
export function arrangeTable(wrap: HTMLElement, handlers: () => ArrangeHandlers): () => void {
  const scroller = wrap.querySelector<HTMLElement>(".kit-st-scroll")
  const table = wrap.querySelector<HTMLTableElement>(".kit-st-tbl")
  if (!scroller || !table) return () => {}

  const stop = new AbortController()
  const { signal } = stop
  let move: Move | null = null
  let settling = 0
  let ended = 0
  let lastLine: { key: string; at: number } | null = null

  const heading = (key: string) => table.querySelector<HTMLElement>(`thead [data-col="${CSS.escape(key)}"]`)
  const headings = () => Array.from(table.querySelectorAll<HTMLElement>("thead [data-col]"))
  const cellsOf = (key: string) => Array.from(table.querySelectorAll<HTMLElement>(`thead [data-col="${CSS.escape(key)}"], tbody [data-cell="${CSS.escape(key)}"]`))

  // ---------- the thin indigo line ----------

  const line = document.createElement("div")
  line.className = "kit-st-line"
  line.hidden = true
  document.body.append(line)
  const lineOff = () => {
    line.hidden = true
    delete line.dataset.kind
  }
  const lineBeside = (th: HTMLElement) => {
    const box = scroller.getBoundingClientRect()
    line.dataset.kind = "column"
    Object.assign(line.style, { left: `${th.getBoundingClientRect().right - 0.5}px`, top: `${box.top}px`, width: "1px", height: `${box.height}px` })
    line.hidden = false
  }
  const lineUnder = (tr: HTMLElement) => {
    const box = scroller.getBoundingClientRect()
    line.dataset.kind = "row"
    Object.assign(line.style, { left: `${box.left}px`, top: `${tr.getBoundingClientRect().bottom - 0.5}px`, width: `${box.width}px`, height: "1px" })
    line.hidden = false
  }

  /** Follows one pointer until it lets go or came up where we couldn't see it. `kept` is false when Escape or the browser took the drag back. */
  const follow = (el: HTMLElement, id: number, onDrag: (event: PointerEvent) => void, onEnd: (kept: boolean) => void) => {
    try {
      el.setPointerCapture(id)
    } catch {
      // The pointer has gone already; the first move or release ends it.
    }
    const drag = new AbortController()
    const end = (kept: boolean) => {
      if (drag.signal.aborted) return
      drag.abort()
      ended = Date.now()
      onEnd(kept)
    }
    const options = { signal: drag.signal }
    signal.addEventListener("abort", () => drag.abort(), options)
    el.addEventListener(
      "pointermove",
      (event) => {
        if (event.pointerId !== id) return
        if (event.pointerType === "mouse" && event.buttons === 0) end(true)
        else onDrag(event)
      },
      options,
    )
    el.addEventListener("pointerup", () => end(true), options)
    for (const name of ["pointercancel", "lostpointercapture"] as const) el.addEventListener(name, () => end(false), options)
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape") return
        event.preventDefault()
        event.stopPropagation()
        end(false)
      },
      { ...options, capture: true },
    )
  }

  // ---------- a row's height ----------

  const startRow = (event: PointerEvent, strip: HTMLElement) => {
    const tr = strip.closest("tr")
    if (!tr) return
    handlers().onStart()
    const from = tr.getBoundingClientRect().height
    let height = from
    let moved = false
    document.body.classList.add("kit-st-rowing")
    lineUnder(tr)
    follow(
      strip,
      event.pointerId,
      (now) => {
        if (!moved && Math.abs(now.clientY - event.clientY) < 2) return
        moved = true
        // Only this row grows or shrinks until it is let go.
        height = boundRowHeight(from + now.clientY - event.clientY)
        tr.style.height = `${height}px`
        lineUnder(tr)
      },
      (kept) => {
        document.body.classList.remove("kit-st-rowing")
        lineOff()
        tr.style.height = ""
        if (moved && kept) handlers().onRowHeight(height)
      },
    )
  }

  // ---------- a column's width ----------

  const startWidth = (event: PointerEvent, handle: HTMLElement) => {
    const th = handle.closest<HTMLElement>("[data-col]")
    const key = th?.dataset.col
    if (!th || !key) return
    const now = Date.now()
    if (lastLine?.key === key && now - lastLine.at < TWICE) {
      lastLine = null
      ended = now
      handlers().onWidth(key, null)
      return
    }
    lastLine = { key, at: now }
    handlers().onStart()
    const col = table.querySelectorAll<HTMLElement>("col")[Array.from(th.parentElement!.children).indexOf(th)]
    // The table is never narrower than its card, so a column may stand wider than its own width.
    const others = Array.from(table.querySelectorAll<HTMLElement>("col")).reduce((sum, each) => (each === col ? sum : sum + parseFloat(each.style.width)), 0)
    const from = th.getBoundingClientRect().width
    const before = { column: col.style.width, table: table.style.width }
    let width = from
    let moved = false
    handle.dataset.drag = ""
    document.body.classList.add("kit-st-sizing")
    lineBeside(th)
    follow(
      handle,
      event.pointerId,
      (at) => {
        if (!moved && Math.abs(at.clientX - event.clientX) < 2) return
        moved = true
        width = boundWidth(from + at.clientX - event.clientX)
        col.style.width = `${width}px`
        table.style.width = `${others + width}px`
        lineBeside(th)
      },
      (kept) => {
        delete handle.dataset.drag
        document.body.classList.remove("kit-st-sizing")
        lineOff()
        if (!moved) return
        lastLine = null
        if (!kept) {
          col.style.width = before.column
          table.style.width = before.table
          return
        }
        handlers().onWidth(key, width)
      },
    )
  }

  // ---------- a column's place ----------

  /** The lifted column: a copy of its heading and of the rows on show, as one card over the table. */
  const cardOf = (key: string, th: HTMLElement): HTMLElement => {
    const box = th.getBoundingClientRect()
    const area = scroller.getBoundingClientRect()
    const copy = (el: HTMLElement) => {
      const next = el.cloneNode(true) as HTMLElement
      for (const name of ["data-frozen", "data-act", "tabindex", "id"]) next.removeAttribute(name)
      next.querySelectorAll("[data-width-line], [data-row-line]").forEach((each) => each.remove())
      return next
    }
    const sheet = (part: "thead" | "tbody") => {
      const el = document.createElement("table")
      el.className = table.className
      el.dataset.editing = ""
      el.style.cssText = `width:${box.width}px;--kit-st-row:${table.style.getPropertyValue("--kit-st-row")}`
      const group = document.createElement("colgroup")
      const col = document.createElement("col")
      col.style.width = `${box.width}px`
      group.append(col)
      const body = document.createElement(part)
      el.append(group, body)
      return { el, body }
    }
    const card = document.createElement("div")
    card.className = "kit-st-card-up"
    card.setAttribute("aria-hidden", "true")
    Object.assign(card.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${area.bottom - box.top}px` })
    const top = sheet("thead")
    const headRow = document.createElement("tr")
    headRow.append(copy(th))
    top.body.append(headRow)
    const rows = sheet("tbody")
    rows.el.style.transform = `translateY(${-scroller.scrollTop}px)`
    for (const tr of table.querySelectorAll<HTMLElement>("tbody tr[data-row]")) {
      const cell = tr.querySelector<HTMLElement>(`[data-cell="${CSS.escape(key)}"]`)
      if (!cell) continue
      const row = document.createElement("tr")
      row.dataset.row = ""
      row.style.height = `${tr.getBoundingClientRect().height}px`
      row.append(copy(cell))
      rows.body.append(row)
    }
    const view = document.createElement("div")
    view.style.top = `${box.height}px`
    view.append(rows.el)
    card.append(top.el, view)
    return card
  }

  const lift = () => {
    if (!move || move.up) return
    handlers().onStart()
    const th = heading(move.key)
    if (!th) {
      move = null
      return
    }
    const list = headings()
    const wide = list.map((each) => each.getBoundingClientRect().width)
    move.up = true
    move.keys = list.map((each) => each.dataset.col ?? "")
    move.from = move.to = list.indexOf(th)
    const before = wide.slice(0, move.from).reduce((sum, width) => sum + width, 0)
    // The frozen column lifted while others are scrolled under it: they come back out first, so it starts from its own place.
    if (th.dataset.frozen !== undefined && scroller.scrollLeft > before) scroller.scrollLeft = before
    const box = th.getBoundingClientRect()
    // Each column's own place in the row; the frozen one may stand elsewhere on screen.
    let edge = table.getBoundingClientRect().left
    move.lanes = wide.map((width) => {
      const left = edge
      edge += width
      return { left, right: edge, width }
    })
    move.cells = move.keys.map(cellsOf)
    move.left = box.left
    move.scrollLeft = scroller.scrollLeft
    // One card at a time: one left behind goes.
    document.querySelectorAll(".kit-st-card-up").forEach((each) => each.remove())
    const card = cardOf(move.key, th)
    move.card = card
    document.body.append(card)
    for (const cell of move.cells[move.from]) cell.dataset.lane = ""
    document.body.classList.add("kit-st-moving")
    requestAnimationFrame(() => {
      card.dataset.up = ""
    })
  }

  /** The columns between the old place and the new one slide over; the empty lane goes where the card will land. */
  const slide = (now: Move) => {
    const width = now.lanes[now.from].width
    now.gap = 0
    now.cells.forEach((cells, at) => {
      if (at === now.from) return
      const by = now.from < at && at <= now.to ? -width : now.to <= at && at < now.from ? width : 0
      if (by) now.gap += by < 0 ? now.lanes[at].width : -now.lanes[at].width
      for (const cell of cells) cell.style.transform = by ? `translateX(${by}px)` : ""
    })
    for (const cell of now.cells[now.from]) cell.style.transform = now.gap ? `translateX(${now.gap}px)` : ""
  }

  const carry = (now: Move, x: number) => {
    const area = scroller.getBoundingClientRect()
    if (x > area.right - EDGE) scroller.scrollLeft += EDGE_STEP
    else if (x < area.left + EDGE) scroller.scrollLeft -= EDGE_STEP
    now.card?.style.setProperty("--kit-st-by", `${x - now.x}px`)
    const scrolled = now.scrollLeft - scroller.scrollLeft
    const left = now.left + x - now.x
    const right = left + now.lanes[now.from].width
    let to = now.from
    // A column moves aside only once the card covers all of it.
    if (left > now.lanes[now.from].left + scrolled) {
      for (let at = now.from + 1; at < now.lanes.length && right >= now.lanes[at].right + scrolled - 2; at++) to = at
    } else {
      for (let at = now.from - 1; at >= 0 && left <= now.lanes[at].left + scrolled + 2; at--) to = at
    }
    if (to === now.to) return
    now.to = to
    slide(now)
  }

  const tidy = (now: Move) => {
    now.card?.remove()
    document.body.classList.remove("kit-st-moving", "kit-st-settling")
    for (const cell of now.cells.flat()) {
      cell.style.transform = ""
      delete cell.dataset.lane
    }
  }

  /** Lets the column go: into the lane, or back where it started. The card glides there first. */
  const drop = (keep: boolean) => {
    const now = move
    move = null
    if (!now) return
    window.clearTimeout(now.timer)
    if (!now.up) return
    ended = Date.now()
    if (!keep && now.to !== now.from) {
      now.to = now.from
      slide(now)
    }
    document.body.classList.add("kit-st-settling")
    if (now.card) {
      delete now.card.dataset.up
      now.card.style.setProperty("--kit-st-by", `${now.gap - (scroller.scrollLeft - now.scrollLeft)}px`)
    }
    settling = window.setTimeout(() => {
      settling = 0
      tidy(now)
      if (now.to === now.from) return
      const before = now.to > now.from ? (now.keys[now.to + 1] ?? null) : now.keys[now.to]
      handlers().onMove(now.key, before)
    }, SETTLE)
    landing = now
  }
  let landing: Move | null = null

  /** A shortcut (a screenshot, Ctrl+F) or leaving the window keeps everything still; letting go then puts it back. */
  const hold = () => {
    if (!move) return
    if (move.up) move.held = true
    else {
      window.clearTimeout(move.timer)
      move = null
    }
  }

  // ---------- the pointer, the keys and the window ----------

  wrap.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button !== 0 || move || settling || !(event.target instanceof Element)) return
      const strip = event.target.closest<HTMLElement>("[data-row-line]")
      if (strip) {
        event.preventDefault()
        event.stopPropagation()
        startRow(event, strip)
        return
      }
      const handle = event.target.closest<HTMLElement>("[data-width-line]")
      if (handle) {
        event.preventDefault()
        event.stopPropagation()
        startWidth(event, handle)
        return
      }
      const th = event.target.closest<HTMLElement>("thead [data-col]")
      if (!th?.dataset.col) return
      move = {
        key: th.dataset.col,
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        timer: window.setTimeout(lift, HOLD),
        up: false,
        held: false,
        keys: [],
        from: 0,
        to: 0,
        lanes: [],
        cells: [],
        card: null,
        left: 0,
        scrollLeft: 0,
        gap: 0,
      }
    },
    { capture: true, signal },
  )
  document.addEventListener(
    "pointermove",
    (event) => {
      if (!move || event.pointerId !== move.pointerId) return
      // The button came up where we couldn't see it (another window, a screenshot tool): the column goes back.
      if (event.pointerType === "mouse" && event.buttons === 0) return drop(false)
      const across = Math.abs(event.clientX - move.x)
      if (!move.up) {
        // On a touch screen a quick swipe still scrolls the table: only holding still picks the column up.
        if (event.pointerType === "touch") {
          if (across > 8 || Math.abs(event.clientY - move.y) > 8) hold()
        } else if (across > 5) lift()
      }
      if (move?.up) {
        event.preventDefault()
        if (!move.held) carry(move, event.clientX)
      }
    },
    { passive: false, signal },
  )
  document.addEventListener("pointerup", (event) => move && event.pointerId === move.pointerId && drop(!move.held), { signal })
  document.addEventListener("pointercancel", (event) => move && event.pointerId === move.pointerId && drop(false), { signal })
  window.addEventListener("blur", hold, { signal })
  document.addEventListener("visibilitychange", () => document.hidden && hold(), { signal })
  document.addEventListener(
    "keydown",
    (event) => {
      if (!move) return
      if (!move.up) return hold()
      // The table's own keys stay quiet; the browser's shortcuts still work.
      event.stopPropagation()
      if (event.key === "Escape") {
        event.preventDefault()
        drop(false)
      } else hold()
    },
    { capture: true, signal },
  )
  // Once a column is up, the page must not scroll under the finger, nor its long-press menu open.
  document.addEventListener("touchmove", (event) => move?.up && event.preventDefault(), { passive: false, signal })
  document.addEventListener("contextmenu", (event) => move?.up && event.preventDefault(), { signal })
  wrap.addEventListener(
    "click",
    (event) => {
      if (Date.now() - ended >= AFTER_DRAG) return
      event.preventDefault()
      event.stopPropagation()
    },
    { capture: true, signal },
  )

  // The line under a row shows as the pointer comes to it.
  wrap.addEventListener(
    "pointerover",
    (event) => {
      if (isArranging() || !(event.target instanceof Element)) return
      const tr = event.target.closest("[data-row-line]")?.closest("tr")
      if (tr) lineUnder(tr)
      else if (line.dataset.kind === "row") lineOff()
    },
    { signal },
  )
  wrap.addEventListener("pointerleave", () => !isArranging() && lineOff(), { signal })
  scroller.addEventListener("scroll", () => !isArranging() && line.dataset.kind === "row" && lineOff(), { passive: true, signal })

  return () => {
    stop.abort()
    window.clearTimeout(settling)
    if (move) window.clearTimeout(move.timer)
    for (const now of [move, landing]) if (now?.up) tidy(now)
    line.remove()
    document.body.classList.remove("kit-st-sizing", "kit-st-rowing")
  }
}
