import { currentAdmissionYear } from "@/lib/school-calendar"
import type { AgentStudents, AgentYear } from "@/lib/services/agent-students"

// The admission-year view of the agents app (prototype 93qdTgmXvcfSSBWa8Pw13G
// v3, 28 Nov 2026): Home and Students open on the current admission year;
// `?year=` picks another.

type Active = Extract<AgentStudents, { kind: "active" }>

/** `?year=` as an admission year, or null when it is missing or not a year. */
export function yearFrom(value: string | string[] | undefined): number | null {
  if (typeof value !== "string" || !/^\d{4}$/.test(value)) return null
  const year = Number(value)
  return year >= 2000 && year <= 2100 ? year : null
}

/** The year the database listed and the school's current one. An older database sends neither. */
export function shownYears(data: Active): { shown: number; current: number } {
  const current = data.currentYear ?? currentAdmissionYear()
  return { shown: data.year ?? current, current }
}

/** Every year with students on the code, and the current year even before it has any, newest first. */
export function yearList(data: Active, current: number): AgentYear[] {
  const years = [...data.years]
  if (!years.some((each) => each.year === current)) years.push({ year: current, total: 0, enrolled: 0 })
  return years.sort((a, b) => b.year - a.year)
}

/** A link to a page of the agents app with the year left out when it is the current one. */
export function withYear(path: string, year: number, current: number, params: Record<string, string | null | undefined> = {}): string {
  const next = new URLSearchParams()
  if (year !== current) next.set("year", String(year))
  for (const [key, value] of Object.entries(params)) if (value) next.set(key, value)
  const text = next.toString()
  return text ? `${path}?${text}` : path
}
