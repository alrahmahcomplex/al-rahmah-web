// The kit charts' shapes, worked out from their numbers (charts.tsx): the
// 7-day line under a stat card, the smooth line, the ring's slices and the
// scale behind columns and lines. Pure maths, no drawing.

// The 7-day line under a stat card's number (#323): a smooth curve through
// one point a day that never overshoots between two days (monotone cubic),
// so a quiet day never dips below zero or a busy one above its count.
export const SPARK_WIDTH = 200
export const SPARK_HEIGHT = 64
const PAD = 7

export type SparkShape = {
  /** The line, in a SPARK_WIDTH × SPARK_HEIGHT box. */
  line: string
  /** The line closed down to the bottom edge, for the soft fill under it. */
  area: string
  /** Each point as a percentage of the box, for the dots. */
  dots: { left: number; top: number }[]
}

const round = (n: number) => Math.round(n * 10) / 10

export function sparkShape(values: readonly number[]): SparkShape {
  const max = Math.max(1, ...values)
  const step = values.length > 1 ? SPARK_WIDTH / (values.length - 1) : 0
  const points = values.map((value, i) => [i * step, PAD + (SPARK_HEIGHT - 2 * PAD) * (1 - value / max)] as const)

  const line = smoothLine(points)
  const last = points[points.length - 1]
  return {
    line,
    area: `${line} L${round(last[0])},${SPARK_HEIGHT} L0,${SPARK_HEIGHT} Z`,
    dots: points.map(([x, y]) => ({ left: round((x / SPARK_WIDTH) * 100), top: round((y / SPARK_HEIGHT) * 100) })),
  }
}

/**
 * A smooth curve through the points that never overshoots between two of
 * them (monotone cubic), as an SVG path starting with M.
 */
export function smoothLine(points: readonly (readonly [number, number])[]): string {
  // The slope at each point: flat at a peak or a valley, else the harmonic
  // mean of the slopes either side (Fritsch–Carlson).
  const slopes = points.map(([x, y], i) => {
    const before = points[i - 1]
    const after = points[i + 1]
    const left = before ? (y - before[1]) / (x - before[0]) : null
    const right = after ? (after[1] - y) / (after[0] - x) : null
    if (left === null) return right ?? 0
    if (right === null) return left
    return left * right <= 0 ? 0 : 2 / (1 / left + 1 / right)
  })

  let line = `M${round(points[0][0])},${round(points[0][1])}`
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]
    const [bx, by] = points[i]
    const dx = (bx - ax) / 3
    line += ` C${round(ax + dx)},${round(ay + slopes[i - 1] * dx)} ${round(bx - dx)},${round(by - slopes[i] * dx)} ${round(bx)},${round(by)}`
  }
  return line
}

/**
 * The Sources ring in the SVG's own units (a 140 box, centred at 70): its
 * middle radius, its width, the gap between slices along the middle, and the
 * small round corners every slice has instead of a round end.
 */
export const RING = { centre: 70, radius: 54, width: 15, gap: 4, corner: 3 } as const

const INNER = RING.radius - RING.width / 2 + RING.corner
const OUTER = RING.radius + RING.width / 2 - RING.corner

/** One source's share of the ring, in radians clockwise from the top, its gaps included. */
export type RingSlice = { index: number; start: number; end: number }

/**
 * The ring's slices, one per source with a number, each its true share of
 * the ring. A source too small to show past its gaps and corners is given
 * just enough to show as a thin sliver, taken from the others in
 * proportion. With one source, or none, the ring is whole: `full` names the
 * shade to draw it in.
 */
export function ringSlices(values: readonly number[]): { full: number | null; slices: RingSlice[] } {
  const live = values.flatMap((value, index) => (value > 0 ? [index] : []))
  if (live.length < 2) return { full: live[0] ?? 0, slices: [] }
  const around = 2 * Math.PI
  // The least a slice can take: its gap, its two corners on the inside edge, and a sliver.
  const least = RING.gap / RING.radius + (2 * RING.corner) / INNER + 2 / RING.radius
  const angles = new Map<number, number>()
  const small = new Set<number>()
  for (;;) {
    const rest = live.filter((index) => !small.has(index))
    const room = around - small.size * least
    const sum = rest.reduce((total, index) => total + values[index], 0)
    for (const index of rest) angles.set(index, (values[index] / sum) * room)
    const tooSmall = rest.filter((index) => angles.get(index)! < least)
    if (tooSmall.length === 0) break
    for (const index of tooSmall) {
      small.add(index)
      angles.set(index, least)
    }
  }
  let start = 0
  const slices = live.map((index) => {
    const slice = { index, start, end: start + angles.get(index)! }
    start = slice.end
    return slice
  })
  return { full: null, slices }
}

const at = (r: number, angle: number) =>
  `${(RING.centre + r * Math.sin(angle)).toFixed(2)},${(RING.centre - r * Math.cos(angle)).toFixed(2)}`

/**
 * A slice as a filled ring piece, its gap taken off both ends and pulled in
 * by its corner, to be drawn with a round-joined stroke of twice the corner:
 * the stroke grows it back to the full width with small round corners.
 */
export function slicePath({ start, end }: RingSlice): string {
  const a0 = start + RING.gap / 2 / RING.radius
  const a1 = end - RING.gap / 2 / RING.radius
  const o0 = a0 + RING.corner / OUTER
  const o1 = a1 - RING.corner / OUTER
  const i0 = a0 + RING.corner / INNER
  const i1 = a1 - RING.corner / INNER
  // Each edge spans its own angle, so each takes its own large-arc flag: a slice just over half the ring can have one edge past π and the other not.
  const outerLarge = o1 - o0 > Math.PI ? 1 : 0
  const innerLarge = i1 - i0 > Math.PI ? 1 : 0
  return `M${at(OUTER, o0)} A${OUTER},${OUTER} 0 ${outerLarge} 1 ${at(OUTER, o1)} L${at(INNER, i1)} A${INNER},${INNER} 0 ${innerLarge} 0 ${at(INNER, i0)} Z`
}

/**
 * Months' line through its points, January first, split for drawing: the
 * solid line, the piece into the month still running (dashed), and the
 * glow under the line. The running month's piece is dashed wherever it
 * falls, also when later months already have applicants; the glow stops
 * before it only when it ends the line. `part` is the running month's
 * index among the points, or -1.
 */
export function monthLine(points: readonly (readonly [number, number])[], part: number, height: number): { solid: string; dashed: string | null; area: string } | null {
  if (points.length < 2) return null
  const line = smoothLine(points)
  // smoothLine's pieces: piece k runs from point k to point k + 1.
  const pieces = line.split(" C").slice(1).map((piece) => `C${piece}`)
  const start = line.slice(0, line.indexOf(" C"))
  const ends = [start.slice(1), ...pieces.map((piece) => piece.slice(piece.lastIndexOf(" ") + 1))]
  const into = part > 0 ? part - 1 : -1
  let solid = ""
  pieces.forEach((piece, k) => {
    if (k === into) return
    solid += solid === "" || k === into + 1 ? `${solid === "" ? "" : " "}M${ends[k]} ${piece}` : ` ${piece}`
  })
  const last = into === pieces.length - 1
  const glow = last ? pieces.slice(0, -1) : pieces
  const area = glow.length > 0 ? `${start} ${glow.join(" ")} L${ends[glow.length].split(",")[0]},${height} L${ends[0].split(",")[0]},${height} Z` : ""
  return { solid, dashed: into >= 0 ? `M${ends[into]} ${pieces[into]}` : null, area }
}

/** A round top for the scale and the step between its lines, at most five steps. */
export function niceScale(max: number): { top: number; step: number } {
  for (const step of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000]) {
    if (Math.ceil(max / step) <= 5) return { top: Math.max(step, Math.ceil(max / step) * step), step }
  }
  const step = Math.ceil(max / 5)
  return { top: step * 5, step }
}
