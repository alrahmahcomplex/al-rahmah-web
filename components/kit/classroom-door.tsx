// The classroom's door (#581, prototype "Class Seat Map" v23, after five
// rounds with the owner): a wooden door that leans back like the front
// wall, with a dark top edge, the face toward the room, its end and a soft
// shadow. No door frame. Its origin is the foot of its hinge edge; the short
// wall from the front corner stops where the top of the door touches it, and
// the clear doorway is below. The Classroom map and the Class picture both
// draw it. Copied from the prototype's geometry; do not redesign it.

type Point = readonly [number, number]

const ALONG: Point = [0.985, 0.174]
const LENGTH = 76
const UP: Point = [-15, -36]
const NORMAL: Point = [0.174, -0.985]
const THICK = 5

function at(a: number, t: number, k = 0): Point {
  return [a * LENGTH * ALONG[0] + t * UP[0] + k * NORMAL[0], a * LENGTH * ALONG[1] + t * UP[1] + k * NORMAL[1]]
}

const points = (list: readonly Point[]) => list.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ")

const END = at(1, 0)
const KNOB = at(0.89, 0.5)
const SHADOW_FAR = points([[0, 0], END, [END[0] + 13, END[1] + 14], [13, 14]])
const SHADOW_NEAR = points([[0, 0], END, [END[0] + 7, END[1] + 8], [7, 8]])
const TOP = points([at(0, 1), at(1, 1), at(1, 1, THICK), at(0, 1, THICK)])
const SIDE = points([at(1, 0), at(1, 0, THICK), at(1, 1, THICK), at(1, 1)])
const FACE = points([at(0, 0), at(1, 0), at(1, 1), at(0, 1)])
const PANEL_TOP = points([at(0.1, 0.1), at(0.78, 0.1), at(0.78, 0.44), at(0.1, 0.44)])
const PANEL_FOOT = points([at(0.1, 0.56), at(0.78, 0.56), at(0.78, 0.9), at(0.1, 0.9)])

const wood = { stroke: "var(--gf-door-line)", strokeLinejoin: "round" } as const
const panel = { fill: "var(--gf-door-panel)", fillOpacity: 0.13, stroke: "var(--gf-door-panel-line)", strokeWidth: 1, strokeLinejoin: "round" } as const

/** The door's shapes; `id` names its gradient. The `<svg>` around it uses the view box `-18 -44 112 76`. */
export function DoorShapes({ id }: { id: string }) {
  return (
    <>
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="-15" y2="-36">
          <stop offset="0" style={{ stopColor: "var(--gf-door-wood-1)" }} />
          <stop offset="1" style={{ stopColor: "var(--gf-door-wood-2)" }} />
        </linearGradient>
      </defs>
      <polygon points={SHADOW_FAR} style={{ fill: "var(--gf-room-shade)", opacity: 0.06 }} />
      <polygon points={SHADOW_NEAR} style={{ fill: "var(--gf-room-shade)", opacity: 0.12 }} />
      <polygon points={TOP} style={{ ...wood, fill: "var(--gf-door-top)", strokeWidth: 1.1 }} />
      <polygon points={SIDE} style={{ ...wood, fill: "var(--gf-door-end)", strokeWidth: 1.1 }} />
      <polygon points={FACE} style={{ ...wood, fill: `url(#${id})`, strokeWidth: 1.3 }} />
      <polygon points={PANEL_TOP} style={panel} />
      <polygon points={PANEL_FOOT} style={panel} />
      <circle cx={KNOB[0].toFixed(1)} cy={KNOB[1].toFixed(1)} r="3.6" style={{ fill: "var(--gf-door-knob)", stroke: "var(--gf-door-knob-line)", strokeWidth: 1.1 }} />
      <circle cx={(KNOB[0] - 1).toFixed(1)} cy={(KNOB[1] - 1).toFixed(1)} r="1.1" style={{ fill: "var(--gf-paper)", opacity: 0.8 }} />
    </>
  )
}
