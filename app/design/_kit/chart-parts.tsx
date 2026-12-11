"use client"

import { Icon } from "@/components/icons"
import { Illustration } from "@/components/illustrations"
import {
  BarList,
  Bento,
  Card,
  Chart,
  ChartEmpty,
  ColumnChart,
  CountFigure,
  LineChart,
  LinkTile,
  RingChart,
  RoundButton,
  SampleTile,
  Spark,
  StatCard,
  StatTile,
  StatTiles,
  TileGrid,
  type ChartPoint,
} from "@/components/kit"

// The design site's cards for the kit's charts and tiles (components/kit/charts.tsx, tiles.tsx).

const point = (label: string, value: number, words: string, short = label): ChartPoint => ({ label, short, value, tip: { number: String(value), words } })

const CLASSES: ChartPoint[] = [
  point("Baby Class", 6, "Baby Class", "Baby"),
  point("Middle Class", 9, "Middle Class", "Middle"),
  point("STD 1", 14, "STD 1"),
  point("STD 2", 11, "STD 2"),
  point("STD 3", 8, "STD 3"),
  point("FORM 1", 17, "FORM 1"),
]

const MONTHS: ChartPoint[] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((month, i) => ({
  ...point(month, [4, 9, 7, 12, 16, 13, 0, 0, 0, 0, 0, 0][i], `applied in ${month}`, month.slice(0, 3)),
  part: i === 5,
}))

const SOURCES = [
  { ...point("Admission form", 24, "Admission form"), percent: 48 },
  { ...point("Agents’ Discount codes", 14, "Agents’ Discount codes", "Agents"), percent: 28 },
  { ...point("Promo codes", 7, "Promo codes"), percent: 14 },
  { ...point("Walk-in at the desk", 5, "Walk-in at the desk", "Walk-in"), percent: 10 },
].map((each) => ({ ...each, tip: { number: `${each.value} · ${each.percent}%`, words: each.label } }))

const WEEK_DAYS = ["Mon 7 Dec", "Tue 8 Dec", "Wed 9 Dec", "Thu 10 Dec", "Fri 11 Dec", "Sat 12 Dec", "Sun 13 Dec"]
const WEEK = [3, 5, 2, 6, 4, 8, 7].map((value, i) => ({ key: `day-${i}`, value, words: WEEK_DAYS[i] }))

export function ChartPlotCard() {
  return (
    <Card stack id="chart-plot" title="Column and line charts" data-bento="full">
      <Bento columns={2}>
        <Card flat className="kit-ch-box" aria-label="Classes">
          <Chart>{(mark) => <ColumnChart points={CLASSES} mark={mark} />}</Chart>
        </Card>
        <Card flat className="kit-ch-box" aria-label="Months">
          <Chart>{(mark) => <LineChart points={MONTHS} drawn={6} mark={mark} />}</Chart>
          <ChartEmpty>No applicants for 2028 yet.</ChartEmpty>
        </Card>
      </Bento>
      <p className="kit-spec">
        A light Lavender Mist line for each step of the scale, its number in 11px Slate Quiet on the left, and each mark&apos;s label under it in 11.5px Slate Soft (
        <code>Chart</code>, <code>ChartGrid</code>, <code>ChartAxis</code>). Columns (<code>ColumnChart</code>): a thin indigo column a point, at most 28px wide, 4px
        top corners. The line (<code>LineChart</code>): a smooth 2.5px indigo line with a violet glow under it and a dot a point; the point still running is a lighter
        dot that the line runs into dashed. Every mark shows its number in bold over what it is in a light tooltip on hover and keyboard focus, kept inside the chart,
        held while the pointer is on it, hidden by Esc. On a card under 520px wide (<code>kit-ch-box</code>) the labels stand up. A plain Slate Soft line says when
        there is nothing to count (<code>ChartEmpty</code>). Used on one screen: Home&apos;s chart card.
      </p>
    </Card>
  )
}

export function BarListCard() {
  return (
    <Card stack id="bar-list" title="Bar list" className="kit-ch-box">
      <BarList
        rows={[
          { label: "Applied", value: 50 },
          { label: "Visited", value: 34 },
          { label: "Interviewed", value: 27 },
          { label: "Enrolled", value: 18 },
          { label: "Declined", value: 4, quiet: true },
        ]}
      />
      <p className="kit-spec">
        A 26px bar a row that fades in from the left, its number in 600 Ink past its end; a quiet row is lighter. Names in a 96px column in 13px Slate Soft; on a card under 520px wide, 80px and 12px. Used on one
        screen: Home&apos;s chart card (Status).
      </p>
    </Card>
  )
}

export function RingChartCard() {
  return (
    <Card stack id="ring-chart" title="Ring chart with its list" className="kit-ch-box">
      <Chart>{(mark) => <RingChart points={SOURCES} total={50} totalWords="applications" mark={mark} />}</Chart>
      <p className="kit-spec">
        A 200px ring of slices with small round corners and a soft indigo shadow, the total in Exo 800 italic 34px in the middle, and its list beside it: the shade, the
        name, the number in 600 and the share in quiet figures. A row lights Lavender Whisper on hover or focus and shows the tooltip. Up to four shades, Rahmah Indigo
        first. Used on one screen: Home&apos;s chart card (Sources).
      </p>
    </Card>
  )
}

export function SparkCard() {
  return (
    <Card stack id="spark" title="7-day line">
      <div className="kp-stats">
        <StatCard title="Applied this week" icon="applicants" value={35} actions={<RoundButton icon="filter" label="Show another week" size={40} />}>
          <Spark points={WEEK} label="Last 7 days. Mon: 3, Tue: 5, Wed: 2, Thu: 6, Fri: 4, Sat: 8, Sun: 7" />
        </StatCard>
      </div>
      <p className="kit-spec">
        A smooth violet curve through a point a day that never overshoots, a soft glow under it, a white dot a day and a stronger indigo last dot (<code>Spark</code>).
        Hovering a dot shows the chart&apos;s tooltip: the number in bold over the day, such as Wed 9 Dec. Spoken as one picture. Used on one screen: Home&apos;s stat
        cards.
      </p>
    </Card>
  )
}

export function LinkTileCard() {
  return (
    <Card stack id="link-tile" title="Link tile" data-bento="full">
      <Bento columns={3}>
        <LinkTile href="#link-tile" icon="applicants" title="Register students" caption="Add a family at the desk" />
        <LinkTile href="#link-tile" icon="interviews" title="Interviews" caption="Today’s list" />
        <LinkTile href="#link-tile" icon="followups" title="Follow-ups" />
      </Bento>
      <p className="kit-spec">
        A link (<code>LinkTile</code>): Paper, 22px corners, a Line Soft outline, the featured icon in a 40px Lavender Whisper disc, the title in 600 14px over a 12px
        quiet caption, and a chevron. Hover: Line Strong, a 2px lift and the Card shadow (no lift under reduced motion). Laid out in a Bento. Used on one screen:
        Home&apos;s Quick actions.
      </p>
    </Card>
  )
}

export function StatTilesCard() {
  return (
    <Card stack id="stat-tiles" title="Linked number tiles" data-bento="full">
      <StatTiles>
        <StatTile href="#stat-tiles" label="All applied" value={24} />
        <StatTile href="#stat-tiles" label="Interviewed" value={11} />
        <StatTile href="#stat-tiles" label="Enrolled" value={7} tone="good" />
        <StatTile href="#stat-tiles" label="Declined" value={2} tone="bad" />
      </StatTiles>
      <p className="kit-spec">
        Small linked tiles, four across and two up to 860px (<code>StatTiles</code>, <code>StatTile</code>): a 13px Slate Soft label over an Exo 800 italic 32px
        number, on Lavender Chrome with 20px corners. Hover is Lavender Whisper with a stronger line and a 1px lift. <code>tone</code> turns the number green or red.
        Used on one screen: the agents&apos; Home.
      </p>
    </Card>
  )
}

export function SampleTileCard() {
  return (
    <Card stack id="sample-tile" title="Sample tile" data-bento="full">
      <div className="kp-rowx">
        <SampleTile title="applicants" data-icon-host="">
          <Icon name="applicants" />
          <small className="kit-small">applicants</small>
        </SampleTile>
        <SampleTile tone="indigo" data-icon-host="indigo">
          <Icon name="applicants" size={24} />
          <small className="kit-small">On indigo</small>
        </SampleTile>
        <SampleTile as="figure" tone="line">
          <Illustration name="search" size={96} />
          <figcaption>
            <span className="kit-text kit-strong">No match</span>
            <span className="kit-small">A search found nothing.</span>
          </figcaption>
        </SampleTile>
      </div>
      <p className="kit-spec">
        A picture over its words, centred (<code>SampleTile</code>): <code>chrome</code>, the default, is Lavender Chrome with 14px corners, an icon over its
        name; <code>indigo</code> is Rahmah Indigo with Paper words, an icon on indigo; <code>line</code> is Paper with the soft line and 20px corners, an
        illustration over a <code>figcaption</code> (<code>as=&quot;figure&quot;</code>). Used on the design site only: the Icons and Illustrations galleries.
      </p>
    </Card>
  )
}

export function TileGridCard() {
  return (
    <Card stack id="tile-grid" title="Count cards beside a tall table" data-bento="full">
      <TileGrid
        side={
          <Card title="Applicants by enrollment class">
            <p className="kit-spec">The tall table stands here, three tile rows tall.</p>
          </Card>
        }
      >
        {["Visited applicants", "Interviewed applicants", "Passed interviews"].map((title, i) => (
          <Card key={title} title={title}>
            <CountFigure value={[42, 31, 24][i]} caption="Counted by interview date" />
          </Card>
        ))}
      </TileGrid>
      <p className="kit-spec">
        A count in a card (<code>CountFigure</code>): Geist 600 30px tabular figures over a 12.5px Slate Quiet line saying how it is counted. The cards sit in a{" "}
        <code>TileGrid</code>: one column, two from 640px (a lone last tile spans both), three from 1024px with the tall table in the third column ending level with
        the last tile. The count cards are its children, the table its <code>side</code>, and a card across under them its <code>wide</code>; each
        card fills its place. Used on one screen: Reports.
      </p>
    </Card>
  )
}
