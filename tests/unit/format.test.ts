import { describe, expect, it } from "vitest"

import { counted, firstLastInitials, formatCount, initials, localMobile, spacedPhone, tzs, wholeTzs } from "@/lib/format"
import { formatDate, formatDateIn, tanzaniaClock, tanzaniaDay, tanzaniaDayMonth, tanzaniaTime, tanzaniaToday } from "@/lib/school-calendar"

// The shared formatters replaced copies that each screen kept (#508, step 4).
// Each check compares a shared formatter with the copy it replaced, so no
// screen's words or numbers moved.

const TANZANIA = "Africa/Dar_es_Salaam"
const NUMBERS = [0, 1, 7, 999, 1000, 1234, 50_000, 1_100_000, 12_345_678, -2500, 1234.5, 0.25]
// Around midnight in Tanzania (21:00 UTC), in every month, and a leap day.
const MOMENTS = [
  ...Array.from({ length: 12 }, (_, month) => new Date(Date.UTC(2026, month, 9, 20, 59))),
  ...Array.from({ length: 12 }, (_, month) => new Date(Date.UTC(2026, month, 28, 21, 1))),
  new Date(Date.UTC(2028, 1, 29, 6, 5)),
  new Date(Date.UTC(2026, 11, 31, 23, 59)),
]

describe("numbers and amounts", () => {
  it("groups a count as both the en-US and the en-GB copies did", () => {
    for (const n of NUMBERS) {
      expect(formatCount(n)).toBe(n.toLocaleString("en-US"))
      expect(formatCount(n)).toBe(n.toLocaleString("en-GB"))
      expect(formatCount(n)).toBe(new Intl.NumberFormat("en-US").format(n))
      expect(formatCount(n)).toBe(new Intl.NumberFormat("en-GB").format(n))
    }
    expect(formatCount(1_100_000)).toBe("1,100,000")
  })

  it("writes an amount as the TZS copies did", () => {
    for (const n of NUMBERS) {
      expect(tzs(n)).toBe(`TZS ${n.toLocaleString("en-US")}`)
      expect(wholeTzs(n)).toBe(`TZS ${Math.round(n).toLocaleString("en-US")}`)
    }
    expect(tzs(50_000)).toBe("TZS 50,000")
    expect(wholeTzs(1234.6)).toBe("TZS 1,235")
  })

  it("puts a count before its noun", () => {
    for (const n of NUMBERS) {
      expect(counted(n, "row", "rows")).toBe(`${n.toLocaleString("en-US")} ${n === 1 ? "row" : "rows"}`)
      expect(counted(n, "family", "families")).toBe(`${n.toLocaleString("en-US")} ${n === 1 ? "family" : "families"}`)
      expect(counted(n, "student")).toBe(`${n.toLocaleString("en-US")} ${n === 1 ? "student" : "students"}`)
    }
  })
})

describe("phones and initials", () => {
  it("spaces a stored +255 number and leaves any other as it is", () => {
    const old = (phone: string) => {
      const match = /^\+255(\d{3})(\d{3})(\d{3})$/.exec(phone)
      return match ? `+255 ${match[1]} ${match[2]} ${match[3]}` : phone
    }
    for (const phone of ["+255700000401", "+255612345678", "0712345678", "+25571234567", "+2557123456789", "+447700900123", ""]) {
      expect(spacedPhone(phone)).toBe(old(phone))
    }
    expect(spacedPhone("+255700000401")).toBe("+255 700 000 401")
  })

  it("writes a stored +255 mobile as people here do, 0712 345 678, and leaves any other as it is", () => {
    expect(localMobile("+255712345678")).toBe("0712 345 678")
    expect(localMobile("+255612345678")).toBe("0612 345 678")
    for (const phone of ["0712345678", "+25571234567", "+447700900123", ""]) expect(localMobile(phone)).toBe(phone)
  })

  it("takes up to two initials as the top bar and the access request did", () => {
    const topBar = (name: string) =>
      name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0].toUpperCase())
        .join("")
    const accessRequest = (name: string) =>
      name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => word[0] ?? "")
        .join("")
        .toUpperCase()
    for (const name of ["Test Admissions", "ZAINABU MSHAMU", "zainabu ali mshamu", "  Asha  ", "Juma", ""]) {
      expect(initials(name)).toBe(topBar(name))
      expect(initials(name)).toBe(accessRequest(name))
    }
    expect(initials("ZAINABU ALI MSHAMU")).toBe("ZA")
  })

  it("takes the first and last initials as the student mark did", () => {
    expect(firstLastInitials("ZAINABU ALI MSHAMU")).toBe("ZM")
    expect(firstLastInitials("  juma  ")).toBe("J")
    expect(firstLastInitials("")).toBe("")
  })
})

describe("times in Tanzania", () => {
  const old = (options: Intl.DateTimeFormatOptions, locale = "en-GB") => new Intl.DateTimeFormat(locale, { ...options, timeZone: TANZANIA })

  it("writes a moment, its day, its day and month, and its clock as the copies did", () => {
    const moment = old({ dateStyle: "medium", timeStyle: "short" })
    const day = old({ dateStyle: "medium" })
    const dayParts = old({ day: "numeric", month: "short", year: "numeric" })
    const dayMonth = old({ day: "numeric", month: "short" })
    const clock = old({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    for (const at of MOMENTS) {
      expect(tanzaniaTime(at)).toBe(moment.format(at))
      expect(tanzaniaTime(at.toISOString())).toBe(moment.format(at))
      expect(tanzaniaDay(at)).toBe(day.format(at))
      expect(tanzaniaDay(at)).toBe(dayParts.format(at))
      expect(tanzaniaDayMonth(at.toISOString())).toBe(dayMonth.format(at))
      expect(tanzaniaClock(at.toISOString())).toBe(clock.format(at))
    }
    expect(tanzaniaTime("2026-10-06T06:30:00Z")).toBe("6 Oct 2026, 09:30")
    expect(tanzaniaClock("2026-12-31T21:05:00Z")).toBe("00:05")
  })

  it("keys a moment's day in Tanzania as the en-CA copies did", () => {
    const plain = new Intl.DateTimeFormat("en-CA", { timeZone: TANZANIA })
    for (const at of MOMENTS) expect(tanzaniaToday(at)).toBe(plain.format(at))
    expect(tanzaniaToday(new Date("2026-03-05T22:00:00Z"))).toBe("2026-03-06")
  })

  it("writes a date-only day as the promo code copy did", () => {
    const promo = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" })
    for (const day of ["2026-01-01", "2026-09-06", "2026-12-31", "2028-02-29"]) {
      expect(formatDate(day)).toBe(promo.format(new Date(`${day}T00:00:00Z`)))
    }
  })
})

describe("dates in two languages", () => {
  it("writes a day in English or Kiswahili as the agents app's two copies did", () => {
    const old = (date: string, language: "en" | "sw") => {
      const [y, m, d] = date.split("-").map(Number)
      return new Intl.DateTimeFormat(language === "sw" ? "sw-TZ" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
        new Date(Date.UTC(y, m - 1, d)),
      )
    }
    for (const date of ["2026-01-01", "2026-12-06", "2028-02-29"]) {
      for (const language of ["en", "sw"] as const) expect(formatDateIn(date, language)).toBe(old(date, language))
    }
    expect(formatDate("2026-12-06")).toBe("6 Dec 2026")
    expect(formatDateIn("not a date", "sw")).toBe("not a date")
  })
})
