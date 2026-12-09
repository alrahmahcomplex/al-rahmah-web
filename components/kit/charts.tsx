"use client"

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type MouseEvent, type ReactNode } from "react"

import { monthLine, niceScale, RING, ringSlices, slicePath, sparkShape, SPARK_HEIGHT, SPARK_WIDTH } from "./chart-shapes"
import "./charts.css"

/** A tooltip's two lines: the number in bold, what it is underneath. */
export type ChartTip = { number: string; words: string }

/** One mark on a chart: a column, a dot, a bar, a capsule or a row of the ring's list. */
export type ChartPoint = {
  /** The name in full, for the tooltip. */
  label: string
  /** The label under the mark. */
  short: string
  value: number
  /** Drawn lighter: the month still running. */
  part?: boolean
  /** The tooltip: the number in bold, what it is underneath. */
  tip: ChartTip
}

type ShownTip = ChartTip & { key: string; x: number; y: number }

/** Makes a mark show its tooltip on hover and on keyboard focus: spread what it returns on the mark. */
export type ChartMark = (
  key: string,
  tip: ChartTip,
) => {
  tabIndex: 0
  "data-on"?: ""
  onMouseEnter: (event: MouseEvent<HTMLElement>) => void
  onMouseLeave: () => void
  onFocus: (event: FocusEvent<HTMLElement>) => void
  onBlur: () => void
}

// The tooltip sits over the mark's anchor (its dot, or the mark itself),
// kept inside the chart. Leaving a mark hides it a moment later, so the
// pointer can move onto the tooltip and keep it (WCAG 1.4.13).
function useChartTip() {
  const box = useRef<HTMLDivElement>(null)
  const tipRef = useRef<HTMLSpanElement>(null)
  const leaving = useRef<number | undefined>(undefined)
  const [shown, setShown] = useState<ShownTip | null>(null)
  const keep = () => window.clearTimeout(leaving.current)

  const show = (key: string, tip: ChartTip, element: HTMLElement) => {
    keep()
    const frame = box.current?.getBoundingClientRect()
    if (!frame) return
    const anchor = element.querySelector<HTMLElement>("[data-anchor]") ?? element
    const rect = anchor.getBoundingClientRect()
    setShown({ ...tip, key, x: rect.left - frame.left + rect.width / 2, y: rect.top - frame.top })
  }
  const hide = () => {
    keep()
    setShown(null)
  }
  const hideSoon = () => {
    keep()
    leaving.current = window.setTimeout(() => setShown(null), 150)
  }
  useEffect(() => keep, [])

  useLayoutEffect(() => {
    const tip = tipRef.current
    const frame = box.current
    if (!shown || !tip || !frame) return
    const left = Math.min(frame.clientWidth - tip.offsetWidth, Math.max(0, shown.x - tip.offsetWidth / 2))
    tip.style.left = `${left}px`
    tip.style.top = `${shown.y - tip.offsetHeight - 10}px`
  }, [shown])

  const mark: ChartMark = (key, tip) => ({
    tabIndex: 0,
    "data-on": shown?.key === key ? "" : undefined,
    onMouseEnter: (event) => show(key, tip, event.currentTarget),
    onMouseLeave: hideSoon,
    onFocus: (event) => show(key, tip, event.currentTarget),
    onBlur: hide,
  })
  return { box, tipRef, shown, mark, hide, keep }
}

/**
 * A chart's box and its tooltip (Home's chart card, #405): the light tooltip
 * over a mark, the number in bold over a quiet line, kept inside the box,
 * shown on hover and keyboard focus, held while the pointer is on it, and
 * hidden by Esc. `children` draws the chart with the `mark` it is given.
 * The card around it takes `kit-ch-box`, whose width stands the labels up
 * under 520px.
 */
export function Chart({ children }: { children: (mark: ChartMark) => ReactNode }) {
  const { box, tipRef, shown, mark, hide, keep } = useChartTip()
  return (
    <div className="kit-ch" ref={box} onKeyDown={(event) => event.key === "Escape" && hide()}>
      {children(mark)}
      {shown && (
        <span ref={tipRef} className="kit-ch-tip" aria-hidden="true" style={{ left: shown.x, top: shown.y }} onMouseEnter={keep} onMouseLeave={hide}>
          <b className="kit-num">{shown.number}</b>
          <small>{shown.words}</small>
        </span>
      )}
    </div>
  )
}

/** What a screen reader says for a mark: its number, then what it is. */
export const spokenTip = (tip: ChartTip) => `${tip.number}, ${tip.words}`

/** The scale's lines, top to 0, with their numbers. */
export function ChartGrid({ top, step }: { top: number; step: number }) {
  const lines = Array.from({ length: top / step + 1 }, (_, i) => top - i * step)
  return (
    <div className="kit-ch-grid" aria-hidden="true">
      {lines.map((line) => (
        <span key={line}>
          <small className="kit-num">{line}</small>
        </span>
      ))}
    </div>
  )
}

/**
 * The labels under the marks. On a narrow card they stand up, hanging from
 * the axis. `inset` lines them up under a plot's marks, past its numbers.
 */
export function ChartAxis({ points, gap, inset }: { points: readonly Pick<ChartPoint, "label" | "short">[]; gap: number; inset?: boolean }) {
  return (
    <div className={inset ? "kit-ch-xw" : undefined} aria-hidden="true">
      <div className="kit-ch-x" style={{ "--n": points.length, "--gap": `${gap}px` } as CSSProperties}>
        {points.map((point) => (
          <span key={point.label}>{point.short}</span>
        ))}
      </div>
    </div>
  )
}

const W = 600
const H = 220

/** A thin indigo column a point on a light grid, each named in full under it (Home's Classes). */
export function ColumnChart({ points, mark }: { points: readonly ChartPoint[]; mark: ChartMark }) {
  const { top, step } = niceScale(Math.max(...points.map((point) => point.value)))
  return (
    <>
      <div className="kit-ch-plot">
        <ChartGrid top={top} step={step} />
        <div className="kit-ch-cols" style={{ "--n": points.length } as CSSProperties}>
          {points.map((point) => (
            <div key={point.label} className="kit-ch-col">
              <span
                role="img"
                aria-label={spokenTip(point.tip)}
                className="kit-ch-bar"
                style={{ height: `${Math.max(1, (point.value / top) * 100)}%` }}
                {...mark(point.label, point.tip)}
              />
            </div>
          ))}
        </div>
      </div>
      <ChartAxis points={points} gap={8} inset />
    </>
  )
}

/**
 * A smooth line with a soft glow under it through the first `drawn` points,
 * a dot each (Home's Months). A point marked `part` (the month still
 * running) is a lighter dot, and the line runs into it dashed (see
 * monthLine). The points after the last drawn are left empty.
 */
export function LineChart({ points, drawn: count, mark }: { points: readonly ChartPoint[]; drawn: number; mark: ChartMark }) {
  const glowId = `kit-glow${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const drawn = points.slice(0, count)
  const { top, step } = niceScale(Math.max(...drawn.map((point) => point.value)))
  const n = points.length
  const xy = drawn.map((point, i) => [((i + 0.5) / n) * W, H - (point.value / top) * H] as const)
  const line = monthLine(
    xy,
    drawn.findIndex((point) => point.part),
    H,
  )
  return (
    <>
      <div className="kit-ch-plot">
        <ChartGrid top={top} step={step} />
        <div className="kit-ch-area">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id={glowId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" className="kit-ch-glow" />
                <stop offset="1" className="kit-ch-fade" />
              </linearGradient>
            </defs>
            {line?.area && <path d={line.area} fill={`url(#${glowId})`} />}
            {line?.solid && <path d={line.solid} className="kit-ch-stroke" vectorEffect="non-scaling-stroke" />}
            {line?.dashed && <path d={line.dashed} className="kit-ch-stroke" data-part="" vectorEffect="non-scaling-stroke" />}
          </svg>
          <div className="kit-ch-hits" style={{ "--n": n } as CSSProperties}>
            {points.map((point, i) =>
              i < count ? (
                <span key={point.label} role="img" aria-label={spokenTip(point.tip)} {...mark(point.label, point.tip)}>
                  <i data-anchor="" data-part={point.part ? "" : undefined} style={{ top: `${((xy[i][1] / H) * 100).toFixed(2)}%` }} />
                </span>
              ) : (
                <span key={point.label} aria-hidden="true" />
              ),
            )}
          </div>
        </div>
      </div>
      <ChartAxis points={points} gap={0} inset />
    </>
  )
}

/** A bar a row, each fading in from the left with its number past its end; a `quiet` row is lighter (Home's Status, Declined). */
export function BarList({ rows }: { rows: readonly { label: string; value: number; quiet?: boolean }[] }) {
  const most = Math.max(1, ...rows.map((row) => row.value))
  return (
    <ul className="kit-ch-rows">
      {rows.map((row) => (
        <li key={row.label} data-off={row.quiet ? "" : undefined}>
          <span>{row.label}</span>
          <span className="kit-ch-run">
            <i aria-hidden="true" style={{ "--f": row.value === 0 ? 0 : Math.max(0.03, row.value / most) } as CSSProperties} />
            <b className="kit-num">{row.value}</b>
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * A ring of slices with small round corners and the total in the middle,
 * and its list beside it: shade, name, number and share (Home's Sources).
 * At most four shades; one point, or none, draws the ring whole.
 */
export function RingChart({
  points,
  total,
  totalWords,
  mark,
}: {
  points: readonly (ChartPoint & { percent: number })[]
  total: number
  /** Under the total, such as "applications". */
  totalWords: string
  mark: ChartMark
}) {
  const { full, slices } = ringSlices(points.map((point) => point.value))
  return (
    <div className="kit-ch-ring">
      <div className="kit-ch-rw">
        <svg viewBox="0 0 140 140" role="img" aria-label={points.map((point) => `${point.label} ${point.value}`).join(", ")}>
          {full !== null && <circle cx={RING.centre} cy={RING.centre} r={RING.radius} className="kit-ch-arc" data-shade={full} />}
          {slices.map((slice) => (
            <path key={slice.index} d={slicePath(slice)} className="kit-ch-slice" data-shade={slice.index} strokeWidth={RING.corner * 2} />
          ))}
        </svg>
        <span className="kit-ch-total" aria-hidden="true">
          <b className="kit-num">{total}</b>
          <small>{totalWords}</small>
        </span>
      </div>
      <ul className="kit-ch-legend">
        {points.map((point, i) => (
          <li key={point.label} {...mark(point.label, point.tip)}>
            <i data-shade={i} aria-hidden="true" />
            <span>{point.label}</span>
            <b className="kit-num">{point.value}</b>
            <small className="kit-num">{point.percent}%</small>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A plain Slate Soft line in a chart's card when there is nothing to count, such as "No applicants for 2028 yet." */
export function ChartEmpty({ children }: { children: ReactNode }) {
  return <p className="kit-ch-none">{children}</p>
}

/**
 * The 7-day line at the foot of a stat card (#323): a smooth violet curve
 * with a soft glow, a dot a day and a stronger indigo last dot; hovering a
 * dot shows the chart's tooltip, its number over its day (`words`). Spoken
 * as one picture named by `label`.
 */
export function Spark({ points, label }: { points: readonly { key: string; value: number; words: string }[]; label: string }) {
  // useId can hold characters a url(#…) reference does not take.
  const id = `spark${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const [hovered, setHovered] = useState<number | null>(null)
  const shape = sparkShape(points.map((point) => point.value))
  const tip = hovered === null ? null : shape.dots[hovered]
  return (
    <div className="kit-spark" onMouseLeave={() => setHovered(null)}>
      <svg viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={label}>
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="kit-spark-glow" />
            <stop offset="1" className="kit-spark-fade" />
          </linearGradient>
        </defs>
        <path d={shape.area} fill={`url(#${id}-fill)`} />
        <path d={shape.line} className="kit-spark-line" vectorEffect="non-scaling-stroke" />
      </svg>
      {shape.dots.map((dot, i) => (
        <i
          key={points[i].key}
          aria-hidden="true"
          data-last={i === shape.dots.length - 1 ? "" : undefined}
          style={{ left: `${dot.left}%`, top: `${dot.top}%` }}
          onMouseEnter={() => setHovered(i)}
        />
      ))}
      {tip && hovered !== null && (
        <span
          className="kit-ch-tip kit-spark-tip"
          aria-hidden="true"
          data-edge={hovered === 0 ? "start" : hovered === shape.dots.length - 1 ? "end" : undefined}
          style={{ left: `${tip.left}%`, top: `${tip.top}%` }}
        >
          <b className="kit-num">{points[hovered].value}</b>
          <small>{points[hovered].words}</small>
        </span>
      )}
    </div>
  )
}
