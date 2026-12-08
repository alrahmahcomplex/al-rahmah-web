import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { LeadClass, LeadStatus, Relationship } from "./leads"
import type { Result } from "./result"

// One agent's students for one admission year, for the agent's record page
// (#670, spec #666 decisions 20–22), read through agent_record_students.
// Only students of the schools the caller sees are listed; the others come
// as two counts (ADR 0011).

export type AgentRecordStudent = {
  id: string
  admissionNumber: string
  studentName: string
  className: LeadClass
  status: LeadStatus
  // Inactive or Archived.
  closed: boolean
  // When the application came in (ISO).
  createdAt: string
  custodian: { name: string; phone: string; relationship: Relationship | null; description: string | null } | null
  // The latest interview's fee is Paid, and what the code took off it.
  feePaid: boolean
  amountOff: number
}

export type AgentRecordStudents = {
  year: number
  // Each year with students the caller sees, newest first.
  years: { year: number; count: number }[]
  students: AgentRecordStudent[]
  // Students in a school the caller can't see: in the year, and in every year.
  hidden: number
  hiddenTotal: number
}

export type AgentRecordStudentsError = "forbidden" | "not-found" | "unavailable"

type Answer = {
  year: number
  years: { year: number; count: number }[]
  students: {
    id: string
    admission_number: string
    student_name: string
    class_name: LeadClass
    status: LeadStatus
    closed: boolean
    created_at: string
    custodian_name: string | null
    custodian_phone: string | null
    custodian_relationship: Relationship | null
    custodian_relationship_description: string | null
    fee_paid: boolean
    amount_off: number
  }[]
  hidden: number
  hidden_total: number
}

export async function getAgentRecordStudents(
  supabase: SupabaseClient,
  agentId: string,
  year: number,
): Promise<Result<AgentRecordStudents, AgentRecordStudentsError>> {
  const { data, error } = await supabase.rpc("agent_record_students", { agent_id: agentId, year })
  if (error) {
    if (error.message === "not_permitted") return { ok: false, error: "forbidden" }
    if (error.message === "not_found") return { ok: false, error: "not-found" }
    console.error("Could not read the agent's students", error)
    return { ok: false, error: "unavailable" }
  }
  const answer = data as Answer
  return {
    ok: true,
    data: {
      year: answer.year,
      years: answer.years.map((each) => ({ year: each.year, count: Number(each.count) })),
      students: answer.students.map((row) => ({
        id: row.id,
        admissionNumber: row.admission_number,
        studentName: row.student_name,
        className: row.class_name,
        status: row.status,
        closed: row.closed,
        createdAt: row.created_at,
        custodian:
          row.custodian_name && row.custodian_phone
            ? { name: row.custodian_name, phone: row.custodian_phone, relationship: row.custodian_relationship, description: row.custodian_relationship_description }
            : null,
        feePaid: row.fee_paid,
        amountOff: Number(row.amount_off),
      })),
      hidden: Number(answer.hidden),
      hiddenTotal: Number(answer.hidden_total),
    },
  }
}
