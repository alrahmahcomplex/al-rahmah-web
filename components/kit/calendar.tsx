"use client"

import { useEffect, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes } from "react"
import { DayPicker, type CalendarDay, type Modifiers } from "react-day-picker"

import { Icon } from "@/components/icons"
import { cn } from "@/lib/utils"

import { addDays, isIsoDate, isoOf, localOf, mondayOf, todayIso, withinBounds } from "./dates"
import "./kit.css"

/** The date parts' own words. Pass `words` to change any of them. */
export const DATE_WORDS = {
  wrongDate: "Type the date as day/month/year, for example 25/09/2026.",
  wrongTime: "Type the time as hours:minutes, for example 14:30.",
  openCalendar: "Open the calendar",
  chooseDate: "Choose a date",
  previousMonth: "Previous month",
  nextMonth: "Next month",
  today: "Today",
  date: "Date",
  time: "Time, 24-hour clock",
  weekOf: "Week of",
  months: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  weekdays: ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"],
}

export type DateWords = typeof DATE_WORDS

const noSubscribe = () => () => {}

/**
 * Today on this device, read only in the browser: the server's clock can be in another time
 * zone, so it renders no "today" and the page hydrates without a mismatch (#334's rule).
 */
export function useDeviceToday(): string | null {
  return useSyncExternalStore(noSubscribe, todayIso, () => null)
}

type DayButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { day: CalendarDay; modifiers: Modifiers }

/** A day: today outlined (aria-current="date"), the chosen week pressed; focus follows the keyboard, as react-day-picker's own button does. */
function DayButton({ day, modifiers, ...props }: DayButtonProps) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (modifiers.focused) ref.current?.focus({ preventScroll: true })
  }, [modifiers.focused])
  return (
    <button
      ref={ref}
      {...props}
      data-day={isoOf(day.date)}
      aria-current={modifiers.today ? "date" : undefined}
      // In week mode each day of the chosen week says so, as the prototype's pressed days do; a range's two ends too.
      aria-pressed={modifiers.band || modifiers.rangeEnd ? true : undefined}
    />
  )
}

function Chevron({ orientation }: { orientation?: "up" | "down" | "left" | "right" }) {
  return <Icon name={orientation === "left" ? "back" : orientation === "right" ? "right" : "down"} />
}

export type MonthGridProps = {
  /** `day` chooses a day; `week` chooses the week of any day, Monday to Sunday. */
  mode?: "day" | "week"
  /** The chosen day ("YYYY-MM-DD"), or any day of the chosen week; "" for none. */
  value: string
  /** Called with the clicked day, "YYYY-MM-DD". In week mode the caller turns it into its Monday if it needs one. */
  onPick: (day: string) => void
  /** Days before `min` or after `max` are greyed out and cannot be chosen; so are the month arrows that lead only to them. */
  min?: string
  max?: string
  /** Focus the chosen day (or today) when it appears, as in the date field's popup. */
  autoFocus?: boolean
  /**
   * A From–To range in place of `value` (the standard table's date filter,
   * prototype v10): its two ends pressed in indigo, the days between on
   * Lavender Whisper. "" leaves an end open.
   */
  range?: { from: string; to: string }
  words?: Partial<DateWords>
  className?: string
}

/**
 * The month grid every date part shares (prototype version 18): Monday
 * first, the month and year in Exo between round arrows, 36px round days
 * (40px on a touch screen), Lavender Mist under the pointer, today outlined,
 * the chosen day indigo. Arrow keys move by a day or a week, PageUp and
 * PageDown by a month. In week mode the chosen week is one indigo band with
 * rounded ends and the week under the pointer a Lavender Mist band.
 * On react-day-picker.
 */
export function MonthGrid({ mode = "day", value, onPick, min, max, autoFocus, range, words: wordsProp, className }: MonthGridProps) {
  const words = { ...DATE_WORDS, ...wordsProp }
  const from = range && isIsoDate(range.from) ? range.from : ""
  const to = range && isIsoDate(range.to) ? range.to : ""
  const chosen = range ? from || to : isIsoDate(value) ? value : ""
  const today = useDeviceToday()
  // The month on screen: the chosen day's, else today's once the browser knows it.
  const [picked, setMonth] = useState<Date | null>(() => (chosen ? localOf(chosen) : null))
  const month = picked ?? (today ? localOf(today) : null)
  const [hovered, setHovered] = useState("")

  // A new value from outside opens its month, as the field's typed date does.
  const [shown, setShown] = useState(chosen)
  if (chosen !== shown) {
    setShown(chosen)
    if (chosen) setMonth(localOf(chosen))
  }

  const week = mode === "week" && chosen ? mondayOf(chosen) : ""
  const inWeek = (monday: string) => (date: Date) => !!monday && mondayOf(isoOf(date)) === monday
  const bandStart = (date: Date) => date.getDay() === 1 || date.getDate() === 1
  const bandEnd = (date: Date) => date.getDay() === 0 || isoOf(date) === addDays(isoOf(new Date(date.getFullYear(), date.getMonth() + 1, 1)), -1)
  // A range: both ends pressed; with the ends apart, the days between lit and each end's cell half lit towards the other.
  const spread = !!from && !!to && from !== to
  const rangeModifiers = range
    ? {
        rangeEnd: (date: Date) => [from, to].includes(isoOf(date)),
        rangeIn: (date: Date) => spread && isoOf(date) > from && isoOf(date) < to,
        rangeStart: (date: Date) => spread && isoOf(date) === from,
        rangeStop: (date: Date) => spread && isoOf(date) === to,
      }
    : undefined

  // On the server, with no day chosen, there is no month to show yet; the browser draws it.
  if (!month) return <div className={cn("kit-cal", className)} />

  return (
    <DayPicker
      // A week is a band of modifiers, not a selection; in day mode the chosen day is the selection.
      mode="single"
      selected={mode === "day" && !range && chosen ? localOf(chosen) : undefined}
      onDayClick={(date, modifiers) => {
        if (!modifiers.disabled) onPick(isoOf(date))
      }}
      onDayMouseEnter={mode === "week" ? (date) => setHovered(mondayOf(isoOf(date))) : undefined}
      onDayMouseLeave={mode === "week" ? () => setHovered("") : undefined}
      month={month}
      onMonthChange={setMonth}
      weekStartsOn={1}
      showOutsideDays={false}
      navLayout="around"
      autoFocus={autoFocus}
      // Before the browser knows today, no day is marked as today.
      today={today ? localOf(today) : localOf("1000-01-01")}
      startMonth={min ? localOf(min) : undefined}
      endMonth={max ? localOf(max) : undefined}
      disabled={(date: Date) => !withinBounds(isoOf(date), min, max)}
      modifiers={mode === "week" ? { band: inWeek(week), lit: inWeek(hovered), bandStart, bandEnd } : rangeModifiers}
      modifiersClassNames={{
        band: "kit-cal-band",
        lit: "kit-cal-lit",
        bandStart: "kit-cal-a",
        bandEnd: "kit-cal-z",
        rangeEnd: "kit-cal-on",
        rangeIn: "kit-cal-in",
        rangeStart: "kit-cal-rs",
        rangeStop: "kit-cal-re",
      }}
      formatters={{
        formatCaption: (date) => `${words.months[date.getMonth()]} ${date.getFullYear()}`,
        formatWeekdayName: (date) => words.weekdays[(date.getDay() + 6) % 7],
      }}
      labels={{
        labelPrevious: () => words.previousMonth,
        labelNext: () => words.nextMonth,
        labelGrid: (date) => `${words.months[date.getMonth()]} ${date.getFullYear()}`,
        labelDayButton: (date) => `${mode === "week" ? `${words.weekOf} ` : ""}${date.getDate()} ${words.months[date.getMonth()]} ${date.getFullYear()}`,
      }}
      components={{ DayButton, Chevron }}
      className={cn("kit-cal", mode === "week" && "kit-cal-wk", className)}
      classNames={{
        months: "kit-cal-months",
        month: "kit-cal-month",
        month_caption: "kit-cal-cap",
        caption_label: "kit-cal-title",
        button_previous: "kit-round kit-cal-arrow",
        button_next: "kit-round kit-cal-arrow",
        month_grid: "kit-cal-grid",
        weekdays: "kit-cal-wds",
        weekday: "kit-cal-wd",
        weeks: "kit-cal-weeks",
        week: "kit-cal-week",
        day: "kit-cal-cell",
        day_button: "kit-cal-day",
        today: "kit-cal-today",
        selected: "kit-cal-on",
        disabled: "kit-cal-off",
        hidden: "kit-cal-hidden",
        outside: "kit-cal-out",
        focused: "kit-cal-focus",
      }}
    />
  )
}

export type CalendarProps = Omit<MonthGridProps, "autoFocus"> & {
  /** Names the calendar for a screen reader, such as "Week". */
  label?: string
}

/**
 * The open calendar (prototype version 18): the month grid sitting open in
 * a 22px-corner box inside a filter, with no field. `mode="week"` chooses a
 * week by any of its days; `mode="day"` is the date field's grid without the
 * popup.
 */
export function Calendar({ label, className, ...props }: CalendarProps) {
  return (
    <div role="group" aria-label={label} className={cn("kit-cal-open", className)}>
      <MonthGrid {...props} />
    </div>
  )
}
