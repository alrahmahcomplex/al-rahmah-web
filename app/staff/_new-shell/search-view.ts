import type { IconName } from "@/components/icons"
import type { TagTone } from "@/components/kit"
import { RESULT_TONE } from "@/components/kit/chips"
import { spacedPhone, tzs } from "@/lib/format"
import { admissionMarks, nameMarks, searchTerms } from "@/lib/list-board"
import { formatDate } from "@/lib/school-calendar"
import type { LeadClosure, LeadStatus } from "@/lib/services/leads"
import type { SearchArea, StaffSearchResults } from "@/lib/services/staff-search"
import { streamName } from "@/lib/services/streams"
import { BAND_WORDS, codeStart, searchWords, wordMarks, type Mark } from "@/lib/staff-search"
import { EMPTY_TABLE } from "@/lib/table-page"

import { plural } from "../agents/discount-outcome"
import { leadTabHref } from "../applicants/[id]/tabs"
import { bandClasses } from "../fees/format"
import { interviewsHref } from "../interviews/board"
import { agentsListHref } from "../agents/board"
import { applicantsHref } from "../applicants/board"
import { promoStateChip } from "../promo-codes/messages"
import { feeAnchor, seatsAnchor, staffAnchor } from "./search-anchors"

// What the top bar search shows, worked out on the server from the search
// service's rows (prototype KiK2z8WYtqW3ujuhKijF5u v5): each area's page,
// and each row's words, marks, tags and the address it opens. Pure, so the
// tests read the same rows the box draws.

/** A line of text with the stretches the search matched. */
export type Marked = { text: string; marks: Mark[] }

/** A lead's status chip, or another tag. */
export type SearchViewTag = { label: string; tone?: TagTone; status?: LeadStatus | LeadClosure }

export type SearchViewRow = {
  key: string
  href: string
  icon: IconName
  title: Marked
  /** Shown joined by " · ". */
  caption: Marked[]
  tags: SearchViewTag[]
}

export type SearchViewGroup = {
  area: SearchArea | "pages"
  title: string
  count: number
  /** "Open in Applicants": the page's own search, with the words typed. */
  openIn?: { label: string; href: string }
  rows: SearchViewRow[]
}

/** Each area's page, in the order the results show them. */
export const SEARCH_AREA_PAGES: Record<SearchArea, { href: string; title: string; icon: IconName }> = {
  applicants: { href: "/staff/applicants", title: "Applicants", icon: "applicants" },
  interviews: { href: "/staff/interviews", title: "Interviews", icon: "interviews" },
  "follow-ups": { href: "/staff/follow-ups", title: "Follow-ups", icon: "followups" },
  agents: { href: "/staff/agents", title: "Marketing Agents", icon: "agents" },
  "promo-codes": { href: "/staff/promo-codes", title: "Promo codes", icon: "promo" },
  fees: { href: "/staff/fees", title: "Fee schedule", icon: "fees" },
  seats: { href: "/staff/seats", title: "Seats", icon: "seats" },
  roles: { href: "/staff/roles", title: "Staff and roles", icon: "roles" },
}

const plain = (text: string): Marked => ({ text, marks: [] })
const whole = (text: string, on: boolean): Marked => ({ text, marks: on ? [[0, text.length]] : [] })

const PROMO_TONE = { good: "ok", warn: "wait", bad: "bad", plain: undefined } as const

/** The groups for the search service's results, in the service's area order, without the Pages group (the box adds it). */
export function searchViewGroups(query: string, results: StaffSearchResults): SearchViewGroup[] {
  const terms = searchTerms(query)
  const words = searchWords(query)
  const groups: SearchViewGroup[] = []
  const add = (area: SearchArea, count: number, rows: SearchViewRow[], openIn?: SearchViewGroup["openIn"]) => {
    if (rows.length > 0) groups.push({ area, title: SEARCH_AREA_PAGES[area].title, count, rows, openIn })
  }
  const student = (name: string, admissionNumber: string) => ({
    title: { text: name, marks: nameMarks(name, terms) },
    number: { text: admissionNumber, marks: admissionMarks(admissionNumber, terms) },
  })

  if (results.applicants) {
    add(
      "applicants",
      results.applicants.count,
      results.applicants.rows.map((lead) => {
        const { title, number } = student(lead.studentName, lead.admissionNumber)
        return {
          key: `applicant-${lead.leadId}`,
          href: `/staff/applicants/${lead.leadId}`,
          icon: "applicants",
          title,
          caption: [number, plain(lead.className), plain(String(lead.enrollmentYear))],
          tags: [{ label: lead.closure ?? lead.status, status: lead.closure ?? lead.status }],
        }
      }),
      { label: "Open in Applicants", href: applicantsHref(null, { q: query }) },
    )
  }

  if (results.interviews) {
    add(
      "interviews",
      results.interviews.count,
      results.interviews.rows.map((interview) => {
        const { title } = student(interview.student.studentName, interview.student.admissionNumber)
        const tags: SearchViewTag[] = []
        if (interview.result) tags.push({ label: interview.result, tone: RESULT_TONE[interview.result] })
        if (interview.score !== null) tags.push({ label: `${interview.score}%`, tone: "line" })
        return {
          key: `interview-${interview.id}`,
          href: interviewsHref(interview.year, { ...EMPTY_TABLE, open: interview.id }),
          icon: "interviews",
          title,
          caption: [plain(`S/N ${interview.serialNumber}`), plain(interview.student.className), plain(String(interview.year))],
          tags,
        }
      }),
      { label: "Open in Interviews", href: `/staff/interviews?q=${encodeURIComponent(query)}` },
    )
  }

  if (results["follow-ups"]) {
    add(
      "follow-ups",
      results["follow-ups"].count,
      results["follow-ups"].rows.map((followUp) => {
        const { title } = student(followUp.student.studentName, followUp.student.admissionNumber)
        const when = `${followUp.overdue ? "Overdue since" : "Due"} ${formatDate(followUp.dueOn)}`
        return {
          key: `follow-up-${followUp.student.leadId}-${followUp.kind}-${followUp.dueOn}`,
          href: leadTabHref(followUp.student.leadId, "follow-ups", "lead-follow-ups"),
          icon: "followups",
          title,
          caption: [plain(when), ...(followUp.note ? [plain(followUp.note)] : [])],
          tags: followUp.overdue ? [{ label: "Overdue", tone: "bad" }] : [],
        }
      }),
    )
  }

  if (results.agents) {
    add(
      "agents",
      results.agents.count,
      results.agents.rows.map((agent) => {
        const phone = agent.phone ? spacedPhone(agent.phone) : null
        const digits = query.replace(/\D/g, "").replace(/^0+/, "")
        return {
          key: `agent-${agent.id}`,
          href: agentsListHref({ q: agent.code, open: agent.id }),
          icon: "agents",
          title: { text: agent.name, marks: wordMarks(agent.name, words) },
          caption: [
            whole(agent.code, codeStart(agent.code, query)),
            ...(phone ? [whole(phone, digits.length >= 3 && agent.phone!.replace(/\D/g, "").includes(digits))] : []),
            plain(plural(agent.leadCount, "student")),
          ],
          tags: [agent.switchedOff ? { label: "Switched off", tone: "bad" } : { label: agent.status, tone: agent.status === "Approved" ? "ok" : "wait" }],
        }
      }),
      { label: "Open in Marketing Agents", href: agentsListHref({ q: query }) },
    )
  }

  if (results["promo-codes"]) {
    add(
      "promo-codes",
      results["promo-codes"].count,
      results["promo-codes"].rows.map((promo) => {
        const chip = promoStateChip(promo.state)
        return {
          key: `promo-${promo.id}`,
          href: `/staff/promo-codes?open=${promo.id}`,
          icon: "promo",
          title: whole(promo.code, codeStart(promo.code, query)),
          caption: [{ text: promo.name, marks: wordMarks(promo.name, words) }, plain(`${tzs(promo.amount)} off`), plain(plural(promo.studentCount, "student"))],
          tags: [{ label: chip.label, tone: PROMO_TONE[chip.tone] }],
        }
      }),
    )
  }

  if (results.fees) {
    add(
      "fees",
      results.fees.count,
      results.fees.rows.map((fee) => {
        const title = `${BAND_WORDS[fee.band]} · ${bandClasses(fee.band)}`
        return {
          key: `fee-${fee.year}-${fee.band}`,
          href: `/staff/fees/${fee.year}#${feeAnchor(fee.band)}`,
          icon: "fees",
          title: { text: title, marks: wordMarks(title, words) },
          caption: [plain(`Enrollment year ${fee.year}`), plain(`Day ${tzs(fee.amounts.day)}`), plain(`Boarding ${tzs(fee.amounts.boarding)}`)],
          tags: [],
        }
      }),
    )
  }

  if (results.seats) {
    add(
      "seats",
      results.seats.count,
      results.seats.rows.map((seat) => {
        const name = streamName(seat.className, seat.label, seat.takes)
        return {
          key: `seat-${seat.streamId}`,
          href: `/staff/seats?year=${seat.year}#${seatsAnchor(seat.className)}`,
          icon: "seats",
          title: { text: name, marks: wordMarks(name, words) },
          caption: [
            plain(String(seat.year)),
            plain(seat.takes),
            plain(`${seat.placed} of ${seat.seats} seats filled`),
            ...(seat.waiting > 0 ? [plain(`${seat.waiting} waiting for a stream`)] : []),
          ],
          tags: seat.placed >= seat.seats ? [{ label: "Full", tone: "line" }] : [],
        }
      }),
    )
  }

  if (results.roles) {
    add(
      "roles",
      results.roles.count,
      results.roles.rows.map((hit) =>
        hit.kind === "person"
          ? {
              key: `person-${hit.id}`,
              href: `/staff/roles?role=${hit.roleId}#${staffAnchor(hit.id)}`,
              icon: "user",
              title: { text: hit.name, marks: wordMarks(hit.name, words) },
              caption: [whole(hit.email, hit.email.toLowerCase().startsWith(query.trim().toLowerCase())), plain(hit.roleName)],
              tags: hit.active ? [] : [{ label: "Deactivated", tone: "line" }],
            }
          : {
              key: `role-${hit.id}`,
              href: `/staff/roles?role=${hit.id}`,
              icon: "roles",
              title: { text: hit.name, marks: wordMarks(hit.name, words) },
              caption: [plain("Role"), plain(`${hit.holders} ${hit.holders === 1 ? "person" : "people"}`)],
              tags: hit.retired ? [{ label: "Retired", tone: "line" }] : [],
            },
      ),
    )
  }
  return groups
}

/** The Pages group: the pages the person may open whose name the words start ("seat" offers Seats). */
export function pageGroup(query: string, pages: readonly { href: string; label: string; iconName: IconName }[]): SearchViewGroup | null {
  const words = searchWords(query)
  const rows = pages
    .filter((page) => words.length > 0 && words.every((word) => page.label.toLowerCase().split(/\s+/).some((part) => part.startsWith(word))))
    .map((page) => ({
      key: `page-${page.href}`,
      href: page.href,
      icon: page.iconName,
      title: { text: page.label, marks: wordMarks(page.label, words) },
      caption: [plain("Page")],
      tags: [],
    }))
  return rows.length > 0 ? { area: "pages", title: "Pages", count: rows.length, rows } : null
}

/** The groups in their order, the page the person is on first. */
export function orderGroups(groups: readonly SearchViewGroup[], currentHref: string | undefined): SearchViewGroup[] {
  const here = (group: SearchViewGroup) => group.area !== "pages" && SEARCH_AREA_PAGES[group.area].href === currentHref
  return [...groups.filter(here), ...groups.filter((group) => !here(group))]
}
