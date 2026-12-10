"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useState } from "react"

import { MonthGrid, Popover, RoundButton, Spark as KitSpark, StatCard as KitStatCard, StatCardHoverButton } from "@/components/kit"
import { mondayOf } from "@/components/kit/dates"

import { shortDay, type StatCard as StatCardData } from "./stats"

/** The 7 days ending on the day or week shown, with the number of a day on hover. */
function Spark({ days }: { days: StatCardData["days"] }) {
  return (
    <KitSpark
      points={days.map((day) => ({ key: day.date, value: day.value, words: shortDay(day.date) }))}
      label={`Last 7 days. ${days.map((day) => `${shortDay(day.date)}: ${day.value}`).join(", ")}`}
    />
  )
}

/**
 * One of Home's two stat cards (#323), in the kit's stat card (#520): the
 * icon and title on top with the picker in the round button, the number and
 * its trend under them, and the 7-day line at the bottom. Once a past day or
 * week is shown, Reset sits beside the picker and brings back today or this
 * week by dropping `param` from the address.
 */
export function StatCard({
  card,
  param,
  today,
  picked,
  words,
}: {
  card: StatCardData
  /** `day` picks a past day in the calendar; `week` picks a past week in its week mode. */
  param: "day" | "week"
  /** Today in Tanzania, "YYYY-MM-DD". */
  today: string
  /** The past day, or the Monday of the past week, the card shows; null for today or this week. */
  picked: string | null
  words: { pick: string; choose: string; close: string; reset: string }
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [open, setOpen] = useState(false)

  function show(value: string | null) {
    const next = new URLSearchParams(params)
    if (value) next.set(param, value)
    else next.delete(param)
    const query = next.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }

  function pick(day: string) {
    setOpen(false)
    if (param === "day") show(day < today ? day : null)
    else show(mondayOf(day) < mondayOf(today) ? mondayOf(day) : null)
  }

  const spokenChange =
    card.change === 0
      ? `Same as ${card.comparedWith}`
      : `${Math.abs(card.change)} ${card.change > 0 ? "more" : "fewer"} than ${card.comparedWith}`

  return (
    <KitStatCard
      title={card.label}
      icon={param === "day" ? "interviews" : "applicants"}
      value={card.value}
      trend={{ change: card.change, label: spokenChange }}
      actions={
        <>
          {picked && <StatCardHoverButton icon="reset" label={words.reset} onClick={() => show(null)} />}
          <Popover
            open={open}
            onOpenChange={setOpen}
            title={<span className="sr-only">{words.choose}</span>}
            closeLabel={words.close}
            trigger={<RoundButton icon={param === "day" ? "calendar" : "filter"} label={words.pick} size={40} on={!!picked} />}
          >
            <MonthGrid mode={param} value={picked ?? today} max={today} onPick={pick} autoFocus />
          </Popover>
        </>
      }
    >
      <Spark days={card.days} />
    </KitStatCard>
  )
}
