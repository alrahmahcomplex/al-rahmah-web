// How every screen writes a number, an amount, a phone or a name's initials
// (kit inventory #508, step 4). One copy, so the screens cannot drift apart.
// Times and dates in Tanzania are in lib/school-calendar.ts.

/** A count with thousands grouped: 1284 is "1,284". */
export function formatCount(n: number): string {
  return n.toLocaleString("en-US")
}

/** A count and its noun: "1 row", "3 rows", "1,284 families". */
export function counted(n: number, one: string, many = `${one}s`): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`
}

/** An amount in shillings: 1100000 is "TZS 1,100,000". */
export function tzs(amount: number): string {
  return `TZS ${formatCount(amount)}`
}

/** A phone stored as +255700000401, shown as "+255 700 000 401"; any other number as it is. */
export function spacedPhone(phone: string): string {
  const match = /^\+255(\d{3})(\d{3})(\d{3})$/.exec(phone)
  return match ? `+255 ${match[1]} ${match[2]} ${match[3]}` : phone
}

/** A stored Tanzanian mobile as people write it here: "+255712345678" is "0712 345 678". Anything else stays as it is. */
export function localMobile(phone: string): string {
  const match = /^\+255(\d{3})(\d{3})(\d{3})$/.exec(phone)
  return match ? `0${match[1]} ${match[2]} ${match[3]}` : phone
}

/** Up to two initials, from the first two words: "Test Admissions" is "TA", "ZAINABU ALI MSHAMU" is "ZA". */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("")
}

/** The first letters of the first and last names: "ZAINABU ALI MSHAMU" is "ZM". */
export function firstLastInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const first = words[0]?.[0] ?? ""
  const last = words.length > 1 ? (words[words.length - 1][0] ?? "") : ""
  return `${first}${last}`.toUpperCase()
}

/** An amount rounded to whole shillings first: 1234.6 is "TZS 1,235". */
export function wholeTzs(amount: number): string {
  return tzs(Math.round(amount))
}

// Seconds as minutes and seconds: 75 is "1:15", 9 is "0:09".
export function formatSeconds(total: number): string {
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`
}
