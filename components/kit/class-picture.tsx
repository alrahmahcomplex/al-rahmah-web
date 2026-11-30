"use client"

import type { Ref } from "react"

import { cn } from "@/lib/utils"

import { DoorShapes } from "./classroom-door"
import { Padlock, PadlockDefs, SeatShapes, useSvgId, type SeatInfo, type SeatKind } from "./seat"
import { seatLayout } from "./seat-layout"
import "./seat-map.css"

/** The picture is 1080 wide; its height follows the classroom's rows. */
export const CLASS_PICTURE_WIDTH = 1080

/** The two images in the picture's header, from `public/`. */
export const CLASS_PICTURE_IMAGES = { logo: "/Al-Rahmah_Official_Logo.svg", iso: "/iso-9001-2015.png" } as const

/** Every word the picture shows, in one language. */
export type ClassPictureWords = {
  /** The school's name; the pill shows it in capitals. */
  school: string
  /** The class and stream, such as "FORM 1 C (Boys)". */
  title: string
  /** The line under it: seats, empty seats and the date. */
  line: string
  /** Under the whiteboard. */
  front: string
  /** The key: Empty, Occupied, Booked, Taken, Fully paid. */
  key: readonly [string, string, string, string, string]
  /** The green closing line about the padlock. */
  safe: string
  /** The indigo and the orange closing lines. */
  foot: readonly [string, string]
  /** The indigo closing line's size when a language runs longer (36 by default). */
  footSize?: number
  /** What a screen reader hears for the whole picture. */
  label: string
}

export type ClassPictureProps = {
  /** Every seat of the stream in desk order, empty ones included. Admission Numbers only: never a name. */
  seats: readonly SeatInfo[]
  words: ClassPictureWords
  /** The `<svg>`, to turn it into an image. */
  ref?: Ref<SVGSVGElement>
  className?: string
}

const VAR = /var\((--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g

/** Every var(--token) in `text` replaced by its value on `from`, a token inside a value too. */
function resolveTokens(text: string, from: CSSStyleDeclaration): string {
  let out = text
  for (let pass = 0; pass < 4 && out.includes("var("); pass++) {
    out = out.replace(VAR, (_, name: string, fallback?: string) => from.getPropertyValue(name).trim() || (fallback ?? "").trim())
  }
  return out
}

async function asDataUrl(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not read ${url}: ${response.status}`)
  const blob = await response.blob()
  return await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

const familiesOf = (value: string) => value.split(",").map((name) => name.trim().replace(/^["']|["']$/g, "")).filter(Boolean)

/** The page's @font-face rules for the families the picture uses, with each font file inlined. */
async function fontFaces(families: Set<string>): Promise<string> {
  // Each rule with the address its own stylesheet reads a relative url() from.
  const rules: { rule: CSSFontFaceRule; base: string }[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    let list: CSSRuleList
    try {
      list = sheet.cssRules
    } catch {
      continue
    }
    for (const rule of Array.from(list)) {
      if (rule instanceof CSSFontFaceRule && familiesOf(rule.style.getPropertyValue("font-family")).some((name) => families.has(name))) {
        rules.push({ rule, base: sheet.href ?? document.baseURI })
      }
    }
  }
  const faces = await Promise.all(
    rules.map(async ({ rule, base }) => {
      const src = /url\(["']?([^"')]+)["']?\)/.exec(rule.style.getPropertyValue("src"))?.[1]
      if (!src) return ""
      const data = await asDataUrl(new URL(src, base).href)
      const style = rule.style
      return `@font-face{font-family:${style.getPropertyValue("font-family")};src:url(${data});font-style:${style.getPropertyValue("font-style") || "normal"};font-weight:${style.getPropertyValue("font-weight") || "400"};}`
    }),
  )
  return faces.join("")
}

/**
 * The drawn picture as a PNG, 1080 wide, for sharing. An image drawn from SVG
 * reads none of the page's styles, fonts or files, so the tokens are written
 * in as values, the logo and the ISO mark as data, and the two fonts as
 * @font-face rules with their files inside.
 */
export async function classPictureImage(svg: SVGSVGElement): Promise<Blob> {
  const live = getComputedStyle(svg)
  const copy = svg.cloneNode(true) as SVGSVGElement
  const [, , width, height] = (copy.getAttribute("viewBox") ?? "").split(/\s+/).map(Number)
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg")
  copy.setAttribute("width", String(width))
  copy.setAttribute("height", String(height))
  copy.removeAttribute("class")
  const families = new Set<string>()
  for (const element of [copy, ...Array.from(copy.querySelectorAll("*"))]) {
    for (const name of ["style", "fill", "stroke", "filter"]) {
      const value = element.getAttribute(name)
      if (value?.includes("var(")) element.setAttribute(name, resolveTokens(value, live))
    }
    const family = (element as SVGElement).style?.fontFamily
    if (family) for (const name of familiesOf(family)) families.add(name)
  }
  await Promise.all(
    Array.from(copy.querySelectorAll("image")).map(async (image) => {
      const href = image.getAttribute("href")
      if (href && !href.startsWith("data:")) image.setAttribute("href", await asDataUrl(new URL(href, document.baseURI).href))
    }),
  )
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style")
  style.textContent = await fontFaces(families)
  copy.insertBefore(style, copy.firstChild)

  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext("2d")
    if (!context) throw new Error("No canvas")
    context.drawImage(image, 0, 0, width, height)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image"))), "image/png"))
  } finally {
    URL.revokeObjectURL(url)
  }
}

const SANS = 'var(--font-sans), "Geist", system-ui, sans-serif'
const EXO = 'var(--font-exo), "Exo", system-ui, sans-serif'
const display = { fontFamily: EXO, fontStyle: "italic", fontWeight: 800 } as const

const KEY: readonly [SeatKind, boolean][] = [
  ["empty", false],
  ["occupied", false],
  ["booked", false],
  ["taken", false],
  ["taken", true],
]

const n1 = (n: number) => n.toFixed(1)

/** The key's words at the largest size from 22 down to 14 that leaves room between them. */
function keySizes(words: readonly string[]) {
  let size = 22
  let widths: number[] = []
  let gap = 0
  for (; size >= 14; size--) {
    widths = words.map((w) => 50 + w.length * size * 0.6)
    gap = (968 - widths.reduce((a, b) => a + b, 0)) / 4
    if (gap >= 26) break
  }
  if (size < 14) size = 14
  const total = widths.reduce((a, b) => a + b, 0)
  gap = Math.min(gap, 60)
  const xs: number[] = []
  let x = 56 + (968 - total - gap * 4) / 2
  for (const w of widths) {
    xs.push(x)
    x += w + gap
  }
  return { size, xs }
}

/**
 * The Class picture (#581, prototype "Class Seat Map" v23): the image parents
 * get, 1080 wide, as one drawing, so it keeps its shape at any size. The
 * plain logo, the school's pill and the ISO mark; the class and its line;
 * the key; the classroom with every desk; the three closing lines. Desks
 * carry Admission Numbers only. Colours are inline tokens, so the drawing
 * reads the same when it is turned into an image.
 */
export function ClassPicture({ seats, words, ref, className }: ClassPictureProps) {
  const id = useSvgId()
  const layout = seatLayout(seats.length)
  const inner = 10
  const aisle = 46
  const aisles = layout.groups.length - 1
  const seatW = Math.min(93, (916 - aisles * aisle - (layout.cols - 1 - aisles) * inner) / layout.cols)
  const k = seatW / 60
  const cellH = 72 * k
  const rowGap = 16
  const rowW = layout.cols * seatW + aisles * aisle + (layout.cols - 1 - aisles) * inner
  const colX: number[] = []
  let cx = (CLASS_PICTURE_WIDTH - rowW) / 2
  for (const size of layout.groups) {
    for (let j = 0; j < size; j++) {
      colX.push(cx)
      cx += seatW + (j < size - 1 ? inner : 0)
    }
    cx += aisle
  }

  const roomY = 392
  const seatsY = roomY + 100
  const roomH = 100 + layout.rows * cellH + Math.max(0, layout.rows - 1) * rowGap + 48
  const footY = roomY + roomH + 66
  const height = Math.round(footY + 156)

  // The walls: a dark top, then light faces meeting on slanted lines in the corners.
  const wT = 9
  const wF = 15
  const ax0 = 36 + wT
  const ay0 = roomY + wT
  const ax1 = 1044 - wT
  const ay1 = roomY + roomH - wT
  const bx0 = ax0 + wF
  const by0 = ay0 + wF
  const bx1 = ax1 - wF
  const by1 = ay1 - wF
  const poly = (list: number[]) => list.map(n1).join(" ")
  const seam = { stroke: "var(--gf-room-seam)", strokeWidth: 1.3 }
  const windowH = roomH * 0.2
  const doorY = roomY + 70
  const doorH = 72
  const windows = (
    [
      [false, 0.37],
      [false, 0.685],
      [true, 0.2],
      [true, 0.6],
    ] as const
  ).map(([right, at]) => {
    const wx = right ? 1044 - wT + 1.5 : 36 + 1.5
    const wy = roomY + at * roomH
    return (
      <g key={`${right}${at}`}>
        <rect x={right ? bx1 : ax0} y={n1(wy + 4)} width={wF} height={n1(windowH - 8)} style={{ fill: "var(--gf-window-light)", opacity: 0.38 }} />
        <rect x={wx} y={n1(wy)} width={wT - 3} height={n1(windowH)} rx="1.5" style={{ fill: `url(#${id}-glass)`, stroke: "var(--gf-window-frame)", strokeWidth: 1.3 }} />
        <line x1={wx} y1={n1(wy + windowH / 2)} x2={wx + wT - 3} y2={n1(wy + windowH / 2)} style={{ stroke: "var(--gf-window-frame)", strokeWidth: 1.3 }} />
      </g>
    )
  })

  const key = keySizes(words.key)
  const keyItems = KEY.map(([kind, locked], i) => {
    const x = key.xs[i]
    return (
      <g key={i}>
        <g transform={`translate(${n1(x)} 317.2) scale(.6)`}>
          <SeatShapes kind={kind} id={id} />
          {locked && <Padlock id={id} transform="translate(36 -25) scale(1.75)" sharedDefs />}
        </g>
        <text x={n1(x + 50)} y="343" style={{ fontFamily: SANS, fontSize: key.size, fontWeight: 600, fill: "var(--gf-ink)" }}>
          {words.key[i]}
        </text>
      </g>
    )
  })

  const school = words.school.toUpperCase()
  const pillW = 160 + 20 * school.length

  return (
    <svg ref={ref} className={cn("kit-picture", className)} viewBox={`0 0 ${CLASS_PICTURE_WIDTH} ${height}`} role="img" aria-label={words.label}>
      <PadlockDefs id={id} />
      <defs>
        <filter id={`${id}-drop`} x="-5%" y="-5%" width="110%" height="116%">
          <feDropShadow dx="0" dy="12" stdDeviation="11" style={{ floodColor: "var(--gf-room-shade)", floodOpacity: 0.26 }} />
        </filter>
        <linearGradient id={`${id}-top`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--gf-room-shade)", stopOpacity: 0.2 }} />
          <stop offset="1" style={{ stopColor: "var(--gf-room-shade)", stopOpacity: 0 }} />
        </linearGradient>
        <linearGradient id={`${id}-left`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" style={{ stopColor: "var(--gf-room-shade)", stopOpacity: 0.11 }} />
          <stop offset="1" style={{ stopColor: "var(--gf-room-shade)", stopOpacity: 0 }} />
        </linearGradient>
        <linearGradient id={`${id}-glass`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" style={{ stopColor: "var(--gf-window-glass-1)" }} />
          <stop offset=".55" style={{ stopColor: "var(--gf-window-glass-2)" }} />
          <stop offset="1" style={{ stopColor: "var(--gf-window-glass-3)" }} />
        </linearGradient>
      </defs>
      <rect width={CLASS_PICTURE_WIDTH} height={height} style={{ fill: "var(--gf-paper)" }} />

      <image href={CLASS_PICTURE_IMAGES.logo} x="56" y="38" width="176" height="135.2" />
      <rect x={540 - pillW / 2} y="60" width={pillW} height="92" rx="46" style={{ fill: "var(--gf-indigo)" }} />
      <text x="540" y="119" textAnchor="middle" style={{ ...display, fontSize: 37, letterSpacing: 1.2, fill: "var(--gf-paper)" }}>
        {school}
      </text>
      <image href={CLASS_PICTURE_IMAGES.iso} x="892" y="40" width="132" height="132" />

      <text x="540" y="242" textAnchor="middle" style={{ ...display, fontSize: 68, fill: "var(--gf-indigo)" }}>
        {words.title}
      </text>
      <text x="540" y="286" textAnchor="middle" style={{ fontFamily: SANS, fontSize: 26, fill: "var(--gf-ink-soft)" }}>
        {words.line}
      </text>
      {keyItems}

      <rect x="36" y={roomY} width="1008" height={roomH.toFixed(0)} rx="6" style={{ fill: "var(--gf-room-wall)" }} filter={`url(#${id}-drop)`} />
      <polygon points={poly([ax0, ay0, ax1, ay0, bx1, by0, bx0, by0])} style={{ fill: "var(--gf-room-face-top)" }} />
      <polygon points={poly([ax0, ay0, bx0, by0, bx0, by1, ax0, ay1])} style={{ fill: "var(--gf-room-face-left)" }} />
      <polygon points={poly([ax1, ay0, ax1, ay1, bx1, by1, bx1, by0])} style={{ fill: "var(--gf-room-face-right)" }} />
      <polygon points={poly([ax0, ay1, bx0, by1, bx1, by1, ax1, ay1])} style={{ fill: "var(--gf-room-face-bottom)" }} />
      <line x1={ax0} y1={ay0} x2={bx0} y2={by0} style={seam} />
      <line x1={ax1} y1={ay0} x2={bx1} y2={by0} style={seam} />
      <line x1={ax0} y1={n1(ay1)} x2={bx0} y2={n1(by1)} style={seam} />
      <line x1={ax1} y1={n1(ay1)} x2={bx1} y2={n1(by1)} style={seam} />
      <rect x={bx0} y={by0} width={bx1 - bx0} height={n1(by1 - by0)} style={{ fill: "var(--gf-chrome)", stroke: "var(--gf-room-shade)", strokeOpacity: 0.16, strokeWidth: 1.2 }} />
      <rect x={bx0} y={by0} width={bx1 - bx0} height="30" style={{ fill: `url(#${id}-top)` }} />
      <rect x={bx0} y={by0} width="26" height={n1(by1 - by0)} style={{ fill: `url(#${id}-left)` }} />
      {windows}
      <rect x="36" y={doorY - 37} width={wT + wF + 1} height={doorH + 37} style={{ fill: "var(--gf-chrome)" }} />
      <g transform={`translate(${bx0} ${doorY})`}>
        <DoorShapes id={`${id}-door`} />
      </g>
      <rect x="340" y={ay0 + 9} width="400" height={wF + 6} rx="3" style={{ fill: "var(--gf-room-shade)", opacity: 0.16 }} />
      <rect x="340" y={ay0 + 3} width="400" height={wF + 5} rx="2" style={{ fill: "var(--gf-paper)", stroke: "var(--gf-board-line)", strokeWidth: 2 }} />
      <rect x="340" y={ay0 + wF + 8} width="400" height="5" rx="2" style={{ fill: "var(--gf-board-ledge)" }} />
      <text x="540" y={roomY + 80} textAnchor="middle" style={{ fontFamily: SANS, fontSize: 21, fontWeight: 600, fill: "var(--gf-indigo)" }}>
        {words.front}
      </text>

      {seats.map((seat, i) => (
        <g key={i} transform={`translate(${n1(colX[i % layout.cols])} ${n1(seatsY + Math.floor(i / layout.cols) * (cellH + rowGap) + 12 * k)}) scale(${k.toFixed(4)})`}>
          <SeatShapes kind={seat.kind} number={seat.number} locked={seat.locked} id={id} numberSize={15.5} sharedDefs />
        </g>
      ))}

      <text x="540" y={footY.toFixed(0)} textAnchor="middle" style={{ ...display, fontSize: 36, fill: "var(--gf-green)" }}>
        {words.safe}
      </text>
      <text x="540" y={(footY + 50).toFixed(0)} textAnchor="middle" style={{ ...display, fontSize: words.footSize ?? 36, fill: "var(--gf-indigo)" }}>
        {words.foot[0]}
      </text>
      <text x="540" y={(footY + 100).toFixed(0)} textAnchor="middle" style={{ ...display, fontSize: 36, fill: "var(--gf-orange-deep)" }}>
        {words.foot[1]}
      </text>
    </svg>
  )
}
