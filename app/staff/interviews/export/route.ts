import type { NextRequest } from "next/server"

import { exportTable } from "../../_table/take-out"
import { INTERVIEWS_SOURCE } from "../table-source"

// The Interviews table's download (#811): the Export sheet posts here.
export const dynamic = "force-dynamic"
export const maxDuration = 60

export const POST = (request: NextRequest) => exportTable(INTERVIEWS_SOURCE, request)
