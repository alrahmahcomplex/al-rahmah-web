// The one Audit line a deleted record leaves (#644, #648, prototype
// FEW1HMECDosyQwSExZUNBr v6): what was deleted, in one line, and the reason.
// Its new_values hold only an allow-list of keys (finish_record_delete).

export const RECORD_DELETED_EVENT: Readonly<Record<string, string>> = {
  student: "Student record deleted",
  marketing_agent: "Marketing agent deleted",
  promo_code: "Promo code deleted",
  fee_schedule: "Fee schedule deleted",
  group_link: "WhatsApp group link deleted",
}

const str = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value : null)
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null)
const tzs = (amount: number) => `TZS ${amount.toLocaleString("en-US")}`
const counted = (n: number, one: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`

// "chat.whatsapp.com/K3fE…Lq": the link without https://, its invite code shortened.
export function shortLink(url: string): string {
  const bare = url.replace(/^https?:\/\//, "")
  const slash = bare.lastIndexOf("/")
  if (slash < 0) return bare
  const code = bare.slice(slash + 1)
  return code.length > 8 ? `${bare.slice(0, slash + 1)}${code.slice(0, 4)}…${code.slice(-2)}` : bare
}

// What the record was, in one line: "ZAINAB JUMA HASSAN · ADMSN-40153 · STD 3 · Interviewed".
export function recordDeletedLine(values: Readonly<Record<string, unknown>>): string {
  const students = num(values.students)
  const amount = num(values.amount)
  switch (values.kind) {
    case "student": {
      const fees = typeof values.school_fees === "object" && values.school_fees !== null ? (values.school_fees as Record<string, unknown>) : {}
      const paid = num(fees.count) ?? 0
      const total = num(fees.total)
      return [
        str(values.name),
        str(values.number),
        str(values.class),
        str(values.status),
        paid > 0 ? `${counted(paid, "payment")}${total !== null ? `, ${tzs(total)}` : ""}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    }
    case "marketing_agent":
      return [
        str(values.name),
        str(values.number),
        str(values.status),
        students !== null ? (students > 0 ? counted(students, "student") : "no students") : null,
      ]
        .filter(Boolean)
        .join(" · ")
    case "promo_code":
      return [
        str(values.number),
        str(values.name),
        amount !== null ? `${tzs(amount)} off` : null,
        students !== null ? (students > 0 ? counted(students, "student") : "no students") : null,
      ]
        .filter(Boolean)
        .join(" · ")
    case "fee_schedule":
      return `Fee schedule ${str(values.name) ?? ""}`.trim()
    case "group_link": {
      const link = str(values.link)
      return [`WhatsApp group link ${str(values.name) ?? ""}`.trim(), link ? shortLink(link) : null].filter(Boolean).join(" · ")
    }
    default:
      return str(values.name) ?? "A record"
  }
}

// The Audit page's record column for the line.
export function recordDeletedRecord(values: Readonly<Record<string, unknown>>): {
  kind: "Applicant" | "Agent" | "Name"
  title: string
  subtitle: string | null
} {
  const name = str(values.name) ?? "Deleted record"
  switch (values.kind) {
    case "student":
      return { kind: "Applicant", title: `${name} · deleted`, subtitle: str(values.number) }
    case "marketing_agent":
      return { kind: "Agent", title: `${name} · deleted`, subtitle: str(values.number) }
    case "promo_code":
      return { kind: "Name", title: `${str(values.number) ?? name} · deleted`, subtitle: "Promo code" }
    case "fee_schedule":
      return { kind: "Name", title: `${name} · deleted`, subtitle: "Fee schedule" }
    case "group_link":
      return { kind: "Name", title: `${name} · deleted`, subtitle: "WhatsApp group link" }
    default:
      return { kind: "Name", title: `${name} · deleted`, subtitle: null }
  }
}
