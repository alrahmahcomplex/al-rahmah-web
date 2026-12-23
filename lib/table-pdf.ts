import "server-only"

import { readFile } from "node:fs/promises"
import { join } from "node:path"

import PDFDocument from "pdfkit"

import { fitText, pageFoot, pagesOf, type PrintedTable } from "./table-file"

// A standard table as a PDF (#811, prototype AWArJ7kASGbcg3GeC7UyVM v35):
// the same A4 sideways page the printer gets (components/kit/paper-table.tsx),
// drawn in points from the same measures.

const MM = 72 / 25.4
const PX = 0.75
const PAGE = { width: 297 * MM, height: 210 * MM }
const PAD = { top: 10 * MM, side: 12 * MM, bottom: 7 * MM }
const ROOM = PAGE.width - PAD.side * 2
const GAP = 3 * MM
const LOGO = 15 * MM
const CELL = { x: 2 * MM, y: 1 * MM }
const ROW = 6.23 * MM
const LINE = 1.25

const COLOURS = { indigo: "#0900bb", ink: "#1a1a2e", meta: "#555555", foot: "#777777", head: "#bbbbbb", row: "#e4e4ee" }

const FONTS = {
  text: "node_modules/@fontsource/geist/files/geist-latin-400-normal.woff",
  bold: "node_modules/@fontsource/geist/files/geist-latin-700-normal.woff",
  school: "node_modules/@fontsource/exo/files/exo-latin-800-italic.woff",
  title: "node_modules/@fontsource/exo/files/exo-latin-600-italic.woff",
} as const
type Face = keyof typeof FONTS

/** The files the PDF needs beside the code, for the route's own function (next.config.ts). */
export const PDF_FILES = [...Object.values(FONTS), "public/brand/logo-round.png"]

// next.config.ts names these files for the deployment, so the build need not trace them (and with them, the whole project) from here.
const fromRoot = (path: string) => readFile(join(/* turbopackIgnore: true */ process.cwd(), path))

/** Letters outside the fonts' Latin set lose their marks rather than turn into empty boxes. */
const plain = (text: string) => text.replace(/[\u0100-\u024f\u1e00-\u1eff]/g, (letter) => letter.normalize("NFD").replace(/\p{M}/gu, ""))

export async function tablePdf(table: PrintedTable): Promise<Uint8Array<ArrayBuffer>> {
  const faces = Object.keys(FONTS) as Face[]
  const [logo, ...files] = await Promise.all([fromRoot("public/brand/logo-round.png"), ...faces.map((face) => fromRoot(FONTS[face]))])
  const doc = new PDFDocument({
    size: [PAGE.width, PAGE.height],
    margin: 0,
    autoFirstPage: false,
    // No built-in font: every word is set in the school's own.
    font: undefined,
    info: { Title: `${table.school}: ${table.title}`, Author: table.by },
  })
  const chunks: Buffer[] = []
  const done = new Promise<void>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk))
    doc.on("end", () => resolve())
    doc.on("error", reject)
  })
  faces.forEach((face, at) => doc.registerFont(face, files[at]))

  const width = (text: string, face: Face, px: number) => doc.font(face, px * PX).widthOfString(plain(text))
  /** One line of text whose box starts at `top`, its letters centred in a line box as a browser sets them. */
  const line = (text: string, face: Face, px: number, colour: string, x: number, top: number, box: number, align: "left" | "right" = "left", room = Infinity) => {
    const size = px * PX
    doc.font(face, size)
    let words = plain(text)
    if (doc.widthOfString(words) > room) {
      while (words.length > 1 && doc.widthOfString(`${words}…`) > room) words = words.slice(0, -1)
      words = `${words.trimEnd()}…`
    }
    const at = align === "right" ? x - doc.widthOfString(words) : x
    doc.fillColor(colour).text(words, at, top + (box - doc.currentLineHeight()) / 2, { lineBreak: false })
  }

  // The widest cell of each column, at 1px, then the text size that fits them all.
  const cells = table.columns.map((label, at) => {
    const head = width(label, "bold", 100) / 100
    return table.rows.reduce((most, row) => Math.max(most, width(row[at], "text", 100) / 100), head)
  })
  const natural = (px: number) => cells.map((each) => each * px + CELL.x * 2)
  const sum = (each: number[]) => each.reduce((a, b) => a + b, 0)
  const px = fitText((size) => sum(natural(size)), ROOM)
  // A page's room is shared out by width, as a browser lays a table out.
  const wide = natural(px).map((each, _, all) => (each * ROOM) / sum(all))
  const starts = wide.map((_, at) => PAD.side + sum(wide.slice(0, at)))

  const pages = pagesOf(table.rows)
  pages.forEach((rows, page) => {
    doc.addPage()
    let y = PAD.top
    // Cut to its circle: the see-through corners would leave a faint ring.
    doc.save().circle(PAD.side + LOGO / 2, y + LOGO / 2, LOGO / 2 - PX).clip()
    doc.image(logo, PAD.side, y, { width: LOGO, height: LOGO }).restore()
    const names = PAD.side + LOGO + 4 * MM
    // Both blocks of words stand centred against the logo.
    const name = y + (LOGO - 42 * PX) / 2
    line(table.school, "school", 20, COLOURS.indigo, names, name, 24 * PX)
    line(table.title, "title", 15, COLOURS.indigo, names, name + 24 * PX, 18 * PX)
    const right = PAGE.width - PAD.side
    const stamp = y + (LOGO - 34.8 * PX) / 2
    line(table.stamp, "text", 12, COLOURS.meta, right, stamp, 17.4 * PX, "right")
    line(`by ${table.by}`, "text", 12, COLOURS.meta, right, stamp + 17.4 * PX, 17.4 * PX, "right")
    y += LOGO + 3 * MM
    doc.rect(PAD.side, y, ROOM, 1.5 * PX).fill(COLOURS.indigo)
    y += 1.5 * PX + GAP
    if (table.filters.length) {
      line(`Filtered by ${table.filters.join(" · ")}`, "text", 12, COLOURS.meta, PAD.side, y, 12 * LINE * PX, "left", ROOM)
      y += 12 * LINE * PX + GAP
    }

    const head = px * LINE * PX + CELL.y * 2
    table.columns.forEach((label, at) => line(label, "bold", px, COLOURS.indigo, starts[at] + CELL.x, y, head, "left", wide[at] - CELL.x * 2))
    y += head
    doc.rect(PAD.side, y, ROOM, PX).fill(COLOURS.head)
    y += PX
    for (const row of rows) {
      row.forEach((text, at) => line(text, "text", px, COLOURS.ink, starts[at] + CELL.x, y, ROW, "left", wide[at] - CELL.x * 2 + 0.5))
      y += ROW
      doc.rect(PAD.side, y - 0.5 * PX, ROOM, 0.5 * PX).fill(COLOURS.row)
    }

    const foot = 11 * LINE * PX
    const [count, of] = pageFoot(table, page)
    const at = Math.max(PAGE.height - PAD.bottom - foot, y + GAP)
    line(count, "text", 11, COLOURS.foot, PAD.side, at, foot)
    line(of, "text", 11, COLOURS.foot, right, at, foot, "right")
  })
  doc.end()
  await done
  return new Uint8Array(Buffer.concat(chunks))
}
