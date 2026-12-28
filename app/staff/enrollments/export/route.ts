import type { NextRequest } from "next/server"

import { exportTable } from "../../_table/take-out"
import { ENROLLMENTS_SOURCE } from "../table-source"

// The Enrollments table's download (#826): the Export sheet posts here.
export const dynamic = "force-dynamic"
export const maxDuration = 60

export const POST = (request: NextRequest) => exportTable(ENROLLMENTS_SOURCE, request)
