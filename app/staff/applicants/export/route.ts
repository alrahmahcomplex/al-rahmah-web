import type { NextRequest } from "next/server"

import { exportTable } from "../../_table/take-out"
import { APPLICANTS_SOURCE } from "../table-source"

// The Applicants table's download (#819): the Export sheet posts here.
export const dynamic = "force-dynamic"
export const maxDuration = 60

export const POST = (request: NextRequest) => exportTable(APPLICANTS_SOURCE, request)
