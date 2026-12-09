"use server"

import { getAgentStudents, type AgentStudentStatus } from "@/lib/services/agent-students"
import { createClient } from "@/utils/supabase/server"

// The agents app's top bar search (#508 step 5): the agent's own students
// whose name matches, in every admission year, as the Students page finds
// them. The database function answers only for the signed-in agent's code.

const SHOWN = 8
const QUERY_MAX = 100

export type AgentSearchStudent = { id: string; name: string; className: string; year: number | null; status: AgentStudentStatus; notActive: boolean }

export async function searchAgentStudentsAction(query: string): Promise<{ ok: true; matched: number; students: AgentSearchStudent[] } | { ok: false }> {
  const typed = typeof query === "string" ? query.trim().slice(0, QUERY_MAX) : ""
  if (typed === "") return { ok: true, matched: 0, students: [] }
  const found = await getAgentStudents(await createClient(), { search: typed, limit: SHOWN, offset: 0 })
  if (!found.ok || found.data.kind !== "active") return { ok: false }
  return {
    ok: true,
    matched: found.data.matched,
    students: found.data.students.map((student) => ({
      id: student.id,
      name: student.name,
      className: student.className,
      year: student.enrollmentYear,
      status: student.status,
      notActive: student.notActive,
    })),
  }
}
